"""Adaptador isolado KaBuM! implementando ``SourceAdapter`` (JSON-LD primeiro)."""
from __future__ import annotations

import re
import time
from typing import Optional
from urllib.parse import quote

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
KABUM_BASE = "https://www.kabum.com.br"
KABUM_FALLBACK = HtmlFallbackSelectors(
    title_xpath=("//h1//text()",),
    price_xpath=("//*[contains(@class,'finalPrice')]//text()",),
    external_id_regex=r"/produto/(\d+)",
)
_KABUM_PROD_LINK_RE = re.compile(r'/produto/(\d+)/[a-zA-Z0-9\-_]+')


class KabumSourceAdapter:
    """Adaptador KaBuM! — respeita robots.txt, JSON-LD primeiro, HTML como reserva."""

    adapter_slug = "kabum"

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
        url = ref if ref.startswith("http") else f"{KABUM_BASE}/produto/{ref}"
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
                error_code=block, detail=f"Bloqueio detectado em KaBuM!: {block}",
            )
        if http_status == 404:
            return SourceResponse(
                self.adapter_slug, "preco", SourceStatus.NAO_ENCONTRADO,
                http_status=http_status, elapsed_ms=elapsed_ms, requests_made=1,
                error_code="http_404", detail="Pagina de produto nao encontrada",
            )
        if http_status != 200:
            return SourceResponse(
                self.adapter_slug, "preco", SourceStatus.BLOQUEADO,
                http_status=http_status, elapsed_ms=elapsed_ms, requests_made=1,
                error_code=f"http_{http_status}", detail=f"HTTP inesperado: {http_status}",
            )

        parsed = extract_product_jsonld(body, page_url=url, fallback=KABUM_FALLBACK)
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
            m = _KABUM_PROD_LINK_RE.search(url)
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
        # Nota: robots.txt da KaBuM! bloqueia /busca/*? (com query string), mas
        # permite /busca/<slug> limpo sem parametros.
        slug = re.sub(r"[^a-z0-9]+", "-", query.strip().lower()).strip("-")
        if not slug:
            return SourceResponse(
                self.adapter_slug, "buscar", SourceStatus.NAO_ENCONTRADO,
                error_code="empty_query", detail="Consulta vazia",
            )
        search_url = f"{KABUM_BASE}/busca/{quote(slug)}"
        http_status, body, elapsed_ms, err = self._get(search_url)
        if err:
            return SourceResponse(
                self.adapter_slug, "buscar", SourceStatus.NAO_ENCONTRADO,
                http_status=http_status, elapsed_ms=elapsed_ms, requests_made=1,
                error_code="network_error", detail=err,
            )
        block = detect_block_page(body, http_status)
        if block:
            return SourceResponse(
                self.adapter_slug, "buscar", SourceStatus.BLOQUEADO,
                http_status=http_status, elapsed_ms=elapsed_ms, requests_made=1,
                error_code=block, detail=f"Bloqueio em busca KaBuM!: {block}",
            )

        links: list[str] = []
        seen: set[str] = set()
        for m in _KABUM_PROD_LINK_RE.finditer(body):
            pid = m.group(1)
            if pid in seen:
                continue
            seen.add(pid)
            links.append(f"{KABUM_BASE}{m.group(0)}")
            if len(links) >= max(1, min(limit, 20)):
                break

        if not links:
            return SourceResponse(
                self.adapter_slug, "buscar", SourceStatus.NAO_ENCONTRADO,
                method=ExtractionMethod.HTML_FALLBACK.value,
                http_status=http_status, elapsed_ms=elapsed_ms, requests_made=1,
                detail="Nenhum link /produto/ encontrado na busca KaBuM!",
            )

        offers: list[SourceOffer] = []
        total_ms = elapsed_ms
        reqs = 1
        for link in links:
            resp = self.preco(link)
            reqs += resp.requests_made
            total_ms += resp.elapsed_ms or 0.0
            if resp.status == SourceStatus.BLOQUEADO:
                return resp
            offers.extend(resp.offers)

        if not offers:
            return SourceResponse(
                self.adapter_slug, "buscar", SourceStatus.NAO_ENCONTRADO,
                http_status=http_status, elapsed_ms=round(total_ms, 2),
                requests_made=reqs, detail="Candidatos sem oferta extraivel",
            )
        return SourceResponse(
            self.adapter_slug, "buscar", SourceStatus.OK,
            offers=offers, method=offers[0].method, http_status=http_status,
            elapsed_ms=round(total_ms, 2), requests_made=reqs,
        )

    def disponibilidade(self, ref: str) -> AvailabilityResult:
        resp = self.preco(ref)
        if resp.status == SourceStatus.OK and resp.offers:
            return AvailabilityResult(self.adapter_slug, ref, resp.offers[0].in_stock, SourceStatus.OK)
        if resp.status == SourceStatus.SEM_ESTOQUE:
            return AvailabilityResult(self.adapter_slug, ref, False, SourceStatus.SEM_ESTOQUE, detail=resp.detail)
        return AvailabilityResult(self.adapter_slug, ref, None, resp.status, detail=resp.detail)
