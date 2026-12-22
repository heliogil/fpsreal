"""Adaptador KaBuM! via Feed Oficial Awin (metodo PRIMARIO da KaBuM! no source_kit).

- Le ``AWIN_FEED_URL`` exclusivamente de variavel de ambiente.
- NUNCA imprime, retorna ou persiste a URL do feed, chave ou publisher ID.
- Valida todas as ofertas pelo ``AdapterContract`` padrao do ``source_kit``.
"""
from __future__ import annotations

import csv
import gzip
import io
import os
import time
from typing import Any, Optional

import httpx

from ..jsonld import parse_price_value
from ..types import (
    AdapterContract,
    AvailabilityResult,
    ExtractionMethod,
    SourceOffer,
    SourceResponse,
    SourceStatus,
)


def _is_in_stock(row: dict[str, Any]) -> bool:
    flag = (row.get("in_stock") or row.get("stock_status") or "1").strip().lower()
    return flag in ("1", "true", "yes", "sim", "in stock", "available")


class KabumAwinFeedAdapter:
    """Metodo primario da KaBuM!: feed gzip/CSV oficial da Awin."""

    adapter_slug = "kabum"

    def __init__(self, feed_url: Optional[str] = None, timeout_s: float = 45.0) -> None:
        self._feed_url = (feed_url if feed_url is not None else os.environ.get("AWIN_FEED_URL", "")).strip()
        self.timeout_s = timeout_s
        self.contract = AdapterContract(
            adapter_slug=self.adapter_slug,
            min_price_brl=10.0,
            max_price_brl=150000.0,
            require_identity=True,
        )
        self._cached_rows: Optional[list[dict[str, Any]]] = None
        self.last_modified: Optional[str] = None

    def _load_rows(self) -> tuple[Optional[list[dict[str, Any]]], Optional[int], float, Optional[str]]:
        if self._cached_rows is not None:
            return self._cached_rows, 200, 0.0, None
        if not self._feed_url:
            return None, 0, 0.0, "awin_feed_url_not_configured"
        t0 = time.perf_counter()
        try:
            r = httpx.get(
                self._feed_url,
                headers={"User-Agent": "ReiDoFPS-SourceKit/0.1 (+https://reidofps.com.br)"},
                timeout=self.timeout_s,
                follow_redirects=True,
            )
            elapsed = round((time.perf_counter() - t0) * 1000, 2)
            if r.status_code != 200:
                return None, r.status_code, elapsed, f"http_{r.status_code}"
            self.last_modified = r.headers.get("last-modified")
            payload = r.content
            if payload[:2] == b"\x1f\x8b":
                payload = gzip.decompress(payload)
            reader = csv.DictReader(io.StringIO(payload.decode("utf-8-sig", errors="replace")))
            self._cached_rows = list(reader)
            return self._cached_rows, r.status_code, elapsed, None
        except Exception as exc:  # noqa: BLE001
            elapsed = round((time.perf_counter() - t0) * 1000, 2)
            # Nao vaza URL/chave em detalhe de erro
            return None, 0, elapsed, f"feed_error:{exc.__class__.__name__}"

    def _row_to_offer(self, row: dict[str, Any]) -> Optional[SourceOffer]:
        title = (row.get("product_name") or row.get("title") or "").strip()
        price = parse_price_value(row.get("search_price") or row.get("store_price") or row.get("display_price"))
        url = (row.get("merchant_deep_link") or row.get("aw_deep_link") or "").strip()
        ext_id = (row.get("merchant_product_id") or row.get("aw_product_id") or "").strip() or None
        if not title or price is None or not url.startswith(("http://", "https://")):
            return None
        return SourceOffer(
            adapter_slug=self.adapter_slug,
            title=title,
            price_brl=price,
            currency="BRL",
            in_stock=_is_in_stock(row),
            url=url,
            external_id=ext_id,
            image_url=(row.get("merchant_image_url") or row.get("aw_image_url") or "").strip() or None,
            method=ExtractionMethod.API_FEED.value,
        )

    def buscar(self, query: str, limit: int = 10) -> SourceResponse:
        rows, http_status, elapsed, err = self._load_rows()
        if err or rows is None:
            status = SourceStatus.BLOQUEADO if (http_status in (401, 403, 429) or err == "awin_feed_url_not_configured") else SourceStatus.NAO_ENCONTRADO
            return SourceResponse(
                self.adapter_slug, "buscar", status,
                method=ExtractionMethod.API_FEED.value,
                http_status=http_status, elapsed_ms=elapsed, requests_made=1,
                error_code=err, detail="Feed Awin indisponivel",
            )
        tokens = [t for t in query.lower().split() if len(t) >= 2]
        hits: list[SourceOffer] = []
        for row in rows:
            title = (row.get("product_name") or "").lower()
            if tokens and all(tok in title for tok in tokens):
                offer = self._row_to_offer(row)
                if offer is not None:
                    hits.append(offer)
                    if len(hits) >= max(1, min(limit, 50)):
                        break
        if not hits:
            return SourceResponse(
                self.adapter_slug, "buscar", SourceStatus.NAO_ENCONTRADO,
                method=ExtractionMethod.API_FEED.value,
                http_status=http_status, elapsed_ms=elapsed, requests_made=1,
                detail="Nenhum item correspondente no feed Awin",
            )
        return SourceResponse(
            self.adapter_slug, "buscar", SourceStatus.OK,
            offers=hits, method=ExtractionMethod.API_FEED.value,
            http_status=http_status, elapsed_ms=elapsed, requests_made=1,
        )

    def preco(self, ref: str) -> SourceResponse:
        rows, http_status, elapsed, err = self._load_rows()
        if err or rows is None:
            return SourceResponse(
                self.adapter_slug, "preco", SourceStatus.BLOQUEADO,
                method=ExtractionMethod.API_FEED.value,
                http_status=http_status, elapsed_ms=elapsed, requests_made=1,
                error_code=err, detail="Feed Awin indisponivel",
            )
        target = ref.strip()
        for row in rows:
            if (row.get("merchant_product_id") or "").strip() == target or (row.get("merchant_deep_link") or "").strip() == target:
                offer = self._row_to_offer(row)
                if offer is not None:
                    return SourceResponse(
                        self.adapter_slug, "preco",
                        SourceStatus.OK if offer.in_stock else SourceStatus.SEM_ESTOQUE,
                        offers=[offer], method=ExtractionMethod.API_FEED.value,
                        http_status=http_status, elapsed_ms=elapsed, requests_made=1,
                    )
        return SourceResponse(
            self.adapter_slug, "preco", SourceStatus.NAO_ENCONTRADO,
            method=ExtractionMethod.API_FEED.value,
            http_status=http_status, elapsed_ms=elapsed, requests_made=1,
            detail="ID/URL nao encontrado no feed Awin",
        )

    def disponibilidade(self, ref: str) -> AvailabilityResult:
        resp = self.preco(ref)
        if resp.status == SourceStatus.OK and resp.offers:
            return AvailabilityResult(self.adapter_slug, ref, resp.offers[0].in_stock, SourceStatus.OK)
        if resp.status == SourceStatus.SEM_ESTOQUE:
            return AvailabilityResult(self.adapter_slug, ref, False, SourceStatus.SEM_ESTOQUE, detail=resp.detail)
        return AvailabilityResult(self.adapter_slug, ref, None, resp.status, detail=resp.detail)
