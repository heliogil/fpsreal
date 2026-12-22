"""Adaptador isolado Pichau implementando ``SourceAdapter`` (JSON-LD primeiro)."""
from __future__ import annotations

import re
import time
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
PICHAU_BASE = "https://www.pichau.com.br"
PICHAU_FALLBACK = HtmlFallbackSelectors(
    title_xpath=("//h1//text()",),
    external_id_regex=r"pichau\.com\.br/([a-z0-9\-]+)",
)
_SLUG_RE = re.compile(r"pichau\.com\.br/([a-zA-Z0-9\-]+)")


class PichauSourceAdapter:
    """Adaptador Pichau — JSON-LD primeiro, respeita robots.txt (sem ?* e sem /api/)."""

    adapter_slug = "pichau"

    def __init__(self, timeout_s: float = 15.0) -> None:
        self.timeout_s = timeout_s
        self.contract = AdapterContract(
            adapter_slug=self.adapter_slug,
            min_price_brl=10.0,
            max_price_brl=150000.0,
            require_identity=True,
        )

    def _get(self, url: str) -> tuple[int, str, float, Optional[str]]:
        t0 = time.perf_counter()
        try:
            r = httpx.get(
                url,
                headers={"User-Agent": USER_AGENT, "Accept-Language": "pt-BR,pt;q=0.9"},
                timeout=self.timeout_s,
                follow_redirects=True,
            )
            elapsed = round((time.perf_counter() - t0) * 1000, 2)
            return r.status_code, r.text, elapsed, None
        except Exception as exc:  # noqa: BLE001
            elapsed = round((time.perf_counter() - t0) * 1000, 2)
            return 0, "", elapsed, f"{exc.__class__.__name__}: {str(exc)[:180]}"

    def preco(self, ref: str) -> SourceResponse:
        url = ref if ref.startswith("http") else f"{PICHAU_BASE}/{ref.lstrip('/')}"
        http_status, body, elapsed_ms, err = self._get(url)
        if err:
            return SourceResponse(
                self.adapter_slug, "preco", SourceStatus.NAO_ENCONTRADO,
                http_status=http_status, elapsed_ms=elapsed_ms, requests_made=1,
                error_code="network_error", detail=err,
            )
        block = detect_block_page(body, http_status)
        if block:
            return SourceResponse(
                self.adapter_slug, "preco", SourceStatus.BLOQUEADO,
                http_status=http_status, elapsed_ms=elapsed_ms, requests_made=1,
                error_code=block, detail=f"Bloqueio detectado em Pichau: {block}",
            )
        if http_status == 404:
            return SourceResponse(
                self.adapter_slug, "preco", SourceStatus.NAO_ENCONTRADO,
                http_status=http_status, elapsed_ms=elapsed_ms, requests_made=1,
                error_code="http_404", detail="Produto nao encontrado na Pichau",
            )
        if http_status != 200:
            return SourceResponse(
                self.adapter_slug, "preco", SourceStatus.BLOQUEADO,
                http_status=http_status, elapsed_ms=elapsed_ms, requests_made=1,
                error_code=f"http_{http_status}", detail=f"HTTP inesperado: {http_status}",
            )

        parsed = extract_product_jsonld(body, page_url=url, fallback=PICHAU_FALLBACK)
        if parsed is None:
            return SourceResponse(
                self.adapter_slug, "preco", SourceStatus.CONTRATO_QUEBRADO,
                http_status=http_status, elapsed_ms=elapsed_ms, requests_made=1,
                error_code="extraction_failed", detail="Nenhum JSON-LD Product nem fallback HTML encontrado",
            )
        if parsed.price_brl is None:
            return SourceResponse(
                self.adapter_slug, "preco", SourceStatus.SEM_ESTOQUE,
                method=parsed.method, http_status=http_status, elapsed_ms=elapsed_ms,
                requests_made=1, detail="Produto sem preco disponivel na pagina",
            )

        ext_id = parsed.external_id
        if not ext_id:
            m = _SLUG_RE.search(url)
            if m:
                ext_id = m.group(1)

        in_stock = True if parsed.in_stock is None else parsed.in_stock
        offer = SourceOffer(
            adapter_slug=self.adapter_slug,
            title=parsed.title or "",
            price_brl=parsed.price_brl,
            currency=parsed.currency,
            in_stock=in_stock,
            url=parsed.url or url,
            external_id=ext_id,
            mpn=parsed.mpn,
            gtin=parsed.gtin,
            brand=parsed.brand,
            image_url=parsed.image_url,
            method=parsed.method,
        )
        status = SourceStatus.OK if in_stock else SourceStatus.SEM_ESTOQUE
        return SourceResponse(
            self.adapter_slug, "preco", status,
            offers=[offer], method=parsed.method, http_status=http_status,
            elapsed_ms=elapsed_ms, requests_made=1,
        )

    def buscar(self, query: str, limit: int = 5) -> SourceResponse:
        # robots.txt da Pichau proibe /*?* (incluindo /search?q=). Descoberta
        # permitida e via sitemap oficial https://www.pichau.com.br/media/sitemap.xml
        return SourceResponse(
            self.adapter_slug,
            "buscar",
            SourceStatus.BLOQUEADO,
            method=ExtractionMethod.NONE.value,
            error_code="robots_disallow_query_search",
            detail="robots.txt da Pichau proibe /*?*; use descoberta via sitemap.xml e preco(url).",
        )

    def disponibilidade(self, ref: str) -> AvailabilityResult:
        resp = self.preco(ref)
        if resp.status == SourceStatus.OK and resp.offers:
            return AvailabilityResult(self.adapter_slug, ref, resp.offers[0].in_stock, SourceStatus.OK)
        if resp.status == SourceStatus.SEM_ESTOQUE:
            return AvailabilityResult(self.adapter_slug, ref, False, SourceStatus.SEM_ESTOQUE, detail=resp.detail)
        return AvailabilityResult(self.adapter_slug, ref, None, resp.status, detail=resp.detail)
