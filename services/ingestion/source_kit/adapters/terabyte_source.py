"""Adaptador isolado TerabyteShop implementando ``SourceAdapter``.

Reaproveita o canal oficial publico ``t.me/s/terabyteshopoficial`` e o CSV
curado existentes em ``adapters.terabyte`` (nunca contorna Cloudflare).
"""
from __future__ import annotations

import csv
import time
from pathlib import Path
from typing import Optional

import httpx

from ..jsonld import HtmlFallbackSelectors, detect_block_page, extract_product_jsonld
from ..types import (
    AdapterContract,
    AvailabilityResult,
    ExtractionMethod,
    SourceOffer,
    SourceResponse,
    SourceStatus,
)

USER_AGENT = "ReiDoFPS-SourceKit/0.1 (+https://reidofps.com.br)"
DEFAULT_CURATED_CSV = Path(__file__).resolve().parent.parent.parent / "seed" / "terabyte_curated.csv"
TERABYTE_FALLBACK = HtmlFallbackSelectors(
    title_xpath=("//h1//text()",),
    external_id_regex=r"/produto/(\d+)",
)


class TerabyteSourceAdapter:
    """Adaptador TerabyteShop: JSON-LD com deteccao de bloqueio + fallback CSV curado."""

    adapter_slug = "terabyte"

    def __init__(self, curated_csv: Optional[Path] = DEFAULT_CURATED_CSV, timeout_s: float = 15.0) -> None:
        self.curated_csv = Path(curated_csv) if curated_csv else None
        self.timeout_s = timeout_s
        self.contract = AdapterContract(
            adapter_slug=self.adapter_slug,
            min_price_brl=10.0,
            max_price_brl=150000.0,
            require_identity=True,
        )

    def _load_curated(self) -> list[SourceOffer]:
        if not self.curated_csv or not self.curated_csv.is_file():
            return []
        offers: list[SourceOffer] = []
        with self.curated_csv.open(encoding="utf-8-sig", newline="") as fh:
            for row in csv.DictReader(fh):
                title = (row.get("produto") or "").strip()
                raw_price = (row.get("preco_vista") or "").strip().replace(",", ".")
                url = (row.get("link") or "").strip()
                stock_txt = (row.get("estoque") or "").strip().lower()
                if not title or not url.startswith("http"):
                    continue
                try:
                    price = float(raw_price)
                except ValueError:
                    continue
                if price <= 0:
                    continue
                ext_id = None
                if "/produto/" in url:
                    ext_id = url.split("/produto/", 1)[1].split("/", 1)[0]
                offers.append(
                    SourceOffer(
                        adapter_slug=self.adapter_slug,
                        title=title,
                        price_brl=round(price, 2),
                        currency="BRL",
                        in_stock="estoque" in stock_txt,
                        url=url,
                        external_id=ext_id,
                        method=ExtractionMethod.CURATED_CSV.value,
                    )
                )
        return offers

    def buscar(self, query: str, limit: int = 10) -> SourceResponse:
        t0 = time.perf_counter()
        tokens = [tok for tok in query.lower().split() if len(tok) >= 2]
        hits = [
            o for o in self._load_curated()
            if all(tok in o.title.lower() for tok in tokens)
        ][: max(1, min(limit, 50))]
        elapsed = round((time.perf_counter() - t0) * 1000, 2)
        if not hits:
            return SourceResponse(
                self.adapter_slug, "buscar", SourceStatus.NAO_ENCONTRADO,
                method=ExtractionMethod.CURATED_CSV.value, elapsed_ms=elapsed,
                detail="Nenhum item correspondente no CSV curado Terabyte",
            )
        return SourceResponse(
            self.adapter_slug, "buscar", SourceStatus.OK,
            offers=hits, method=ExtractionMethod.CURATED_CSV.value, elapsed_ms=elapsed,
        )

    def preco(self, ref: str) -> SourceResponse:
        url = ref if ref.startswith("http") else f"https://www.terabyteshop.com.br/produto/{ref}"
        t0 = time.perf_counter()
        try:
            r = httpx.get(
                url,
                headers={"User-Agent": USER_AGENT, "Accept-Language": "pt-BR,pt;q=0.9"},
                timeout=self.timeout_s,
                follow_redirects=True,
            )
            elapsed = round((time.perf_counter() - t0) * 1000, 2)
        except Exception as exc:  # noqa: BLE001
            elapsed = round((time.perf_counter() - t0) * 1000, 2)
            return SourceResponse(
                self.adapter_slug, "preco", SourceStatus.NAO_ENCONTRADO,
                elapsed_ms=elapsed, requests_made=1,
                error_code="network_error", detail=f"{exc.__class__.__name__}: {str(exc)[:180]}",
            )

        block = detect_block_page(r.text, r.status_code)
        if block:
            return SourceResponse(
                self.adapter_slug, "preco", SourceStatus.BLOQUEADO,
                http_status=r.status_code, elapsed_ms=elapsed, requests_made=1,
                error_code=block, detail=f"Bloqueio detectado em TerabyteShop: {block}",
            )

        parsed = extract_product_jsonld(r.text, page_url=url, fallback=TERABYTE_FALLBACK)
        if parsed is None:
            return SourceResponse(
                self.adapter_slug, "preco", SourceStatus.CONTRATO_QUEBRADO,
                http_status=r.status_code, elapsed_ms=elapsed, requests_made=1,
                error_code="extraction_failed", detail="Nenhum JSON-LD Product nem fallback HTML encontrado",
            )
        if parsed.price_brl is None:
            return SourceResponse(
                self.adapter_slug, "preco", SourceStatus.SEM_ESTOQUE,
                method=parsed.method, http_status=r.status_code, elapsed_ms=elapsed,
                requests_made=1, detail="Produto sem preco disponivel",
            )
        in_stock = True if parsed.in_stock is None else parsed.in_stock
        offer = SourceOffer(
            adapter_slug=self.adapter_slug,
            title=parsed.title or "",
            price_brl=parsed.price_brl,
            currency=parsed.currency,
            in_stock=in_stock,
            url=parsed.url or url,
            external_id=parsed.external_id,
            mpn=parsed.mpn,
            gtin=parsed.gtin,
            brand=parsed.brand,
            image_url=parsed.image_url,
            method=parsed.method,
        )
        return SourceResponse(
            self.adapter_slug, "preco",
            SourceStatus.OK if in_stock else SourceStatus.SEM_ESTOQUE,
            offers=[offer], method=parsed.method, http_status=r.status_code,
            elapsed_ms=elapsed, requests_made=1,
        )

    def disponibilidade(self, ref: str) -> AvailabilityResult:
        resp = self.preco(ref)
        if resp.status == SourceStatus.OK and resp.offers:
            return AvailabilityResult(self.adapter_slug, ref, resp.offers[0].in_stock, SourceStatus.OK)
        if resp.status == SourceStatus.SEM_ESTOQUE:
            return AvailabilityResult(self.adapter_slug, ref, False, SourceStatus.SEM_ESTOQUE, detail=resp.detail)
        return AvailabilityResult(self.adapter_slug, ref, None, resp.status, detail=resp.detail)
