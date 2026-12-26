"""Steam BR adapter reusing ``source_kit`` Protocol, contract, and errors.

Polite polling with configurable delay and exponential backoff on 429 / 5xx.
No bypass of any anti-bot/protection mechanism. Always forces ``cc=br`` and
``l=brazilian`` and rejects any non-BRL price before persistence.
"""
from __future__ import annotations

import json
import time
import urllib.parse
from typing import Any, Optional

import httpx

from source_kit.types import (
    AdapterContract,
    AvailabilityResult,
    ExtractionMethod,
    SourceOffer,
    SourceResponse,
    SourceStatus,
)

from .parsers import (
    SearchRowItem,
    parse_browse_item,
    parse_steam_appdetails,
    parse_steam_search_rows,
)

USER_AGENT = "ReiDoFPS-GamesKit/0.1 (+https://reidofps.com.br)"
STORE_BASE = "https://store.steampowered.com"
API_BASE = "https://api.steampowered.com"


class SteamSourceAdapter:
    """Steam BR store adapter implementing ``source_kit.SourceAdapter``."""

    adapter_slug = "steam"

    def __init__(
        self,
        *,
        timeout_s: float = 20.0,
        min_interval_s: float = 0.35,
        max_retries: int = 3,
        client: Optional[httpx.Client] = None,
    ) -> None:
        self.timeout_s = timeout_s
        self.min_interval_s = min_interval_s
        self.max_retries = max_retries
        self._last_req_ts = 0.0
        self._client = client
        self.errors_count = 0
        self.requests_count = 0
        self.contract = AdapterContract(
            adapter_slug=self.adapter_slug,
            currency="BRL",
            min_price_brl=0.01,  # Paid offers in SourceOffer must be > 0 BRL
            max_price_brl=10000.0,
            require_identity=True,
            allowed_url_prefixes=("https://store.steampowered.com/",),
        )

    def _polite_sleep(self) -> None:
        if self.min_interval_s <= 0:
            return
        now = time.monotonic()
        delta = now - self._last_req_ts
        if delta < self.min_interval_s:
            time.sleep(self.min_interval_s - delta)

    def _get(self, url: str, *, follow_redirects: bool = False) -> tuple[Optional[httpx.Response], Optional[str], float]:
        headers = {
            "User-Agent": USER_AGENT,
            "Accept-Language": "pt-BR,pt;q=0.9",
        }
        t0 = time.perf_counter()
        last_err: Optional[str] = None
        for attempt in range(self.max_retries):
            self._polite_sleep()
            try:
                self._last_req_ts = time.monotonic()
                self.requests_count += 1
                if self._client is not None:
                    r = self._client.get(url, headers=headers, timeout=self.timeout_s, follow_redirects=follow_redirects)
                else:
                    r = httpx.get(url, headers=headers, timeout=self.timeout_s, follow_redirects=follow_redirects)
                if r.status_code == 429 or 500 <= r.status_code < 600:
                    last_err = f"http_{r.status_code}"
                    time.sleep(min(8.0, (2 ** attempt) * 0.75))
                    continue
                elapsed = round((time.perf_counter() - t0) * 1000, 2)
                return r, None, elapsed
            except Exception as exc:  # noqa: BLE001
                last_err = f"{exc.__class__.__name__}: {str(exc)[:140]}"
                time.sleep(min(8.0, (2 ** attempt) * 0.75))
        self.errors_count += 1
        elapsed = round((time.perf_counter() - t0) * 1000, 2)
        return None, last_err or "network_error", elapsed

    # ------------------------------------------------------------------
    # SourceAdapter protocol methods
    # ------------------------------------------------------------------

    def buscar(self, query: str, limit: int = 10) -> SourceResponse:
        q = urllib.parse.quote(query)
        count = max(1, min(limit, 50))
        url = f"{STORE_BASE}/search/results/?term={q}&category1=998&cc=br&l=brazilian&infinite=1&start=0&count={count}"
        r, err, elapsed = self._get(url)
        if err or r is None:
            return SourceResponse(
                self.adapter_slug, "buscar", SourceStatus.NAO_ENCONTRADO,
                method=ExtractionMethod.API_FEED.value, elapsed_ms=elapsed,
                requests_made=1, error_code="network_error", detail=err,
            )
        if r.status_code != 200:
            self.errors_count += 1
            return SourceResponse(
                self.adapter_slug, "buscar", SourceStatus.BLOQUEADO if r.status_code == 403 else SourceStatus.CONTRATO_QUEBRADO,
                method=ExtractionMethod.API_FEED.value, http_status=r.status_code,
                elapsed_ms=elapsed, requests_made=1, error_code=f"http_{r.status_code}",
            )
        try:
            payload = r.json()
        except Exception as exc:
            self.errors_count += 1
            return SourceResponse(
                self.adapter_slug, "buscar", SourceStatus.CONTRATO_QUEBRADO,
                method=ExtractionMethod.API_FEED.value, http_status=r.status_code,
                elapsed_ms=elapsed, requests_made=1, error_code="invalid_json", detail=str(exc)[:120],
            )
        rows = parse_steam_search_rows(payload.get("results_html") or "")
        offers = [
            SourceOffer(
                adapter_slug=self.adapter_slug,
                title=row.name,
                price_brl=row.price_final_brl,
                currency=row.currency,
                in_stock=True,
                url=row.url,
                external_id=str(row.appid),
                method=ExtractionMethod.API_FEED.value,
            )
            for row in rows[:limit]
            if row.price_final_brl is not None and row.price_final_brl > 0
        ]
        if not offers:
            return SourceResponse(
                self.adapter_slug, "buscar", SourceStatus.NAO_ENCONTRADO,
                method=ExtractionMethod.API_FEED.value, http_status=r.status_code,
                elapsed_ms=elapsed, requests_made=1,
            )
        return SourceResponse(
            self.adapter_slug, "buscar", SourceStatus.OK,
            offers=offers, method=ExtractionMethod.API_FEED.value,
            http_status=r.status_code, elapsed_ms=elapsed, requests_made=1,
        )

    def preco(self, ref: str) -> SourceResponse:
        appid_str = ref.strip()
        if "/app/" in appid_str:
            appid_str = appid_str.split("/app/", 1)[1].split("/", 1)[0]
        if not appid_str.isdigit():
            return SourceResponse(
                self.adapter_slug, "preco", SourceStatus.NAO_ENCONTRADO,
                error_code="invalid_appid", detail=f"AppID invalido: {ref!r}",
            )
        appid = int(appid_str)
        parsed, err, http_status, elapsed = self.fetch_appdetails(appid)
        if err:
            status = SourceStatus.CONTRATO_QUEBRADO if err in ("invalid_json", "currency_violation") else SourceStatus.NAO_ENCONTRADO
            return SourceResponse(
                self.adapter_slug, "preco", status,
                method=ExtractionMethod.API_FEED.value, http_status=http_status,
                elapsed_ms=elapsed, requests_made=1, error_code=err,
            )
        if parsed is None:
            return SourceResponse(
                self.adapter_slug, "preco", SourceStatus.NAO_ENCONTRADO,
                method=ExtractionMethod.API_FEED.value, http_status=http_status,
                elapsed_ms=elapsed, requests_made=1, detail=f"appdetails vazio para appid={appid}",
            )
        price = parsed.get("price")
        if not price:
            return SourceResponse(
                self.adapter_slug, "preco", SourceStatus.SEM_ESTOQUE,
                method=ExtractionMethod.API_FEED.value, http_status=http_status,
                elapsed_ms=elapsed, requests_made=1, detail="Jogo sem price_overview em BRL (free/unreleased)",
            )
        if price["is_free"]:
            return SourceResponse(
                self.adapter_slug, "preco", SourceStatus.SEM_ESTOQUE,
                method=ExtractionMethod.API_FEED.value, http_status=http_status,
                elapsed_ms=elapsed, requests_made=1, detail="Jogo gratuito (F2P); salvo no catalogo de jogos",
            )
        offer = SourceOffer(
            adapter_slug=self.adapter_slug,
            title=parsed["name"],
            price_brl=price["price_final_brl"],
            currency=price["currency"],
            in_stock=True,
            url=f"{STORE_BASE}/app/{appid}/{parsed['slug']}/",
            external_id=str(appid),
            method=ExtractionMethod.API_FEED.value,
        )
        return SourceResponse(
            self.adapter_slug, "preco", SourceStatus.OK,
            offers=[offer], method=ExtractionMethod.API_FEED.value,
            http_status=http_status, elapsed_ms=elapsed, requests_made=1,
        )

    def disponibilidade(self, ref: str) -> AvailabilityResult:
        resp = self.preco(ref)
        if resp.status == SourceStatus.OK and resp.offers:
            return AvailabilityResult(self.adapter_slug, ref, True, SourceStatus.OK)
        return AvailabilityResult(self.adapter_slug, ref, None, resp.status, detail=resp.detail)

    # ------------------------------------------------------------------
    # Steam BR discovery & batch enrichment endpoints
    # ------------------------------------------------------------------

    def discover_search_page(
        self,
        *,
        specials: bool = False,
        filter_name: Optional[str] = None,
        start: int = 0,
        count: int = 100,
    ) -> tuple[list[SearchRowItem], Optional[int], Optional[str]]:
        params: dict[str, Any] = {
            "query": "",
            "start": start,
            "count": max(1, min(count, 100)),
            "category1": 998,  # Games only
            "cc": "br",
            "l": "brazilian",
            "infinite": 1,
        }
        if specials:
            params["specials"] = 1
        if filter_name:
            params["filter"] = filter_name
        url = f"{STORE_BASE}/search/results/?{urllib.parse.urlencode(params)}"
        r, err, _ = self._get(url)
        if err or r is None:
            return [], None, err or "network_error"
        if r.status_code != 200:
            self.errors_count += 1
            return [], None, f"http_{r.status_code}"
        try:
            payload = r.json()
        except Exception:
            self.errors_count += 1
            return [], None, "invalid_json"
        if payload.get("success") != 1 or "results_html" not in payload:
            self.errors_count += 1
            return [], None, "contrato_quebrado_search_results"
        total_count = payload.get("total_count")
        rows = parse_steam_search_rows(payload.get("results_html") or "")
        return rows, int(total_count) if isinstance(total_count, int) else None, None

    def discover_most_played(self) -> tuple[list[int], Optional[str]]:
        url = f"{API_BASE}/ISteamChartsService/GetMostPlayedGames/v1/"
        r, err, _ = self._get(url)
        if err or r is None:
            return [], err or "network_error"
        if r.status_code != 200:
            self.errors_count += 1
            return [], f"http_{r.status_code}"
        try:
            payload = r.json()
            ranks = payload["response"]["ranks"]
        except Exception:
            self.errors_count += 1
            return [], "contrato_quebrado_most_played"
        return [int(x["appid"]) for x in ranks if isinstance(x, dict) and x.get("appid")], None

    def discover_featured_categories(self) -> tuple[dict[str, list[int]], Optional[str]]:
        url = f"{STORE_BASE}/api/featuredcategories?cc=br&l=brazilian"
        r, err, _ = self._get(url)
        if err or r is None:
            return {}, err or "network_error"
        if r.status_code != 200:
            self.errors_count += 1
            return {}, f"http_{r.status_code}"
        try:
            payload = r.json()
        except Exception:
            self.errors_count += 1
            return {}, "invalid_json"
        out: dict[str, list[int]] = {}
        for key in ("specials", "top_sellers"):
            items = (payload.get(key) or {}).get("items") or []
            out[key] = [int(i["id"]) for i in items if isinstance(i, dict) and i.get("id")]
        return out, None

    def fetch_appdetails(self, appid: int) -> tuple[Optional[dict[str, Any]], Optional[str], Optional[int], float]:
        url = f"{STORE_BASE}/api/appdetails?appids={appid}&cc=br&l=brazilian"
        r, err, elapsed = self._get(url)
        if err or r is None:
            return None, err or "network_error", None, elapsed
        if r.status_code != 200:
            self.errors_count += 1
            return None, f"http_{r.status_code}", r.status_code, elapsed
        try:
            payload = r.json()
        except Exception:
            self.errors_count += 1
            return None, "invalid_json", r.status_code, elapsed
        parsed = parse_steam_appdetails(appid, payload)
        if parsed and parsed.get("currency_violation"):
            self.errors_count += 1
            return parsed, "currency_violation", r.status_code, elapsed
        return parsed, None, r.status_code, elapsed

    def fetch_browse_items_batch(self, appids: list[int]) -> tuple[list[dict[str, Any]], list[dict[str, Any]], Optional[str]]:
        """Batch fetch prices/editions/reviews via ``IStoreBrowseService/GetItems/v1/``."""
        if not appids:
            return [], [], None
        input_json = {
            "ids": [{"appid": int(aid)} for aid in appids],
            "context": {"language": "brazilian", "country_code": "BR"},
            "data_request": {
                "include_basic_info": True,
                "include_reviews": True,
                "include_release": True,
                "include_included_items": True,
            },
        }
        url = f"{API_BASE}/IStoreBrowseService/GetItems/v1/?input_json={urllib.parse.quote(json.dumps(input_json))}"
        r, err, _ = self._get(url)
        if err or r is None:
            return [], [], err or "network_error"
        if r.status_code != 200:
            self.errors_count += 1
            return [], [], f"http_{r.status_code}"
        try:
            payload = r.json()
            raw_items = payload["response"]["store_items"]
        except Exception:
            self.errors_count += 1
            return [], [], "contrato_quebrado_browse_items"

        ok_items: list[dict[str, Any]] = []
        violations: list[dict[str, Any]] = []
        for raw in raw_items:
            parsed = parse_browse_item(raw)
            if parsed is None:
                continue
            if parsed.get("currency_violation"):
                violations.append(parsed)
                self.errors_count += 1
            else:
                ok_items.append(parsed)
        return ok_items, violations, None
