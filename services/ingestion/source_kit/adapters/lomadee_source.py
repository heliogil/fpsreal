"""Adaptador Lomadee API oficial implementando ``SourceAdapter`` (Spike 2, Etapa 1).

Base URL documentada: ``https://api.lomadee.com.br``
Autenticacao: header ``x-api-key`` lido EXCLUSIVAMENTE de ``LOMADEE_API_KEY``.
Nunca grava, retorna ou loga a chave. Preco e disponibilidade sao DADOS de
coleta — o link de afiliado exibido permanece sendo o do programa direto do
dono (ex.: Terabyte PJ ``?p=``).
"""
from __future__ import annotations

import os
import time
from typing import Any, Callable, Optional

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

LOMADEE_API_BASE = "https://api.lomadee.com.br"
LOMADEE_PRODUCTS_PATH = "/affiliate/products"
USER_AGENT = "ReiDoFPS-SourceKit/0.2 (+https://reidofps.com.br)"
# Limite documentado da API de produtos da Lomadee: 10 req/min por chave
LOMADEE_MIN_INTERVAL_S = 6.0


# IDs verificados ao vivo em GET /affiliate/brands (2026-12-26)
LOMADEE_KNOWN_ORG_IDS: dict[str, str] = {
    "terabyte": "7ca3d59d-fd91-4759-82f4-cc4f4ce65d42",
}


class LomadeeSourceAdapter:
    """Adaptador isolado para a API oficial de afiliados da Lomadee."""

    adapter_slug = "lomadee"

    def __init__(
        self,
        api_key: Optional[str] = None,
        base_url: str = LOMADEE_API_BASE,
        store_filter: Optional[str] = None,
        timeout_s: float = 20.0,
        http_get: Optional[Callable[[str, dict[str, Any], dict[str, str]], tuple[int, Any, Optional[str]]]] = None,
    ) -> None:
        self._api_key = (api_key if api_key is not None else os.environ.get("LOMADEE_API_KEY", "")).strip()
        self.base_url = base_url.rstrip("/")
        self.store_filter = (store_filter or "").strip().lower() or None
        self.timeout_s = timeout_s
        self._http_get = http_get
        self.contract = AdapterContract(
            adapter_slug=self.adapter_slug,
            min_price_brl=10.0,
            max_price_brl=200000.0,
            require_identity=True,
        )

    def _missing_key_response(self, operation: str) -> SourceResponse:
        return SourceResponse(
            self.adapter_slug,
            operation,
            SourceStatus.BLOQUEADO,
            method=ExtractionMethod.API_FEED.value,
            http_status=0,
            elapsed_ms=0.0,
            requests_made=0,
            error_code="missing_api_key",
            detail="LOMADEE_API_KEY nao configurada no ambiente da VPS.",
        )

    def _request_products(self, params: dict[str, Any]) -> tuple[int, Any, float, Optional[str]]:
        url = f"{self.base_url}{LOMADEE_PRODUCTS_PATH}"
        headers = {
            "Accept": "application/json",
            "User-Agent": USER_AGENT,
            "x-api-key": self._api_key,
        }
        t0 = time.perf_counter()
        if self._http_get is not None:
            status, payload, err = self._http_get(url, params, headers)
            return status, payload, round((time.perf_counter() - t0) * 1000, 2), err
        try:
            r = httpx.get(url, params=params, headers=headers, timeout=self.timeout_s)
            elapsed = round((time.perf_counter() - t0) * 1000, 2)
            try:
                body = r.json()
            except Exception:
                body = None
            return r.status_code, body, elapsed, None
        except Exception as exc:  # noqa: BLE001
            elapsed = round((time.perf_counter() - t0) * 1000, 2)
            return 0, None, elapsed, f"network_error:{exc.__class__.__name__}"

    def _parse_product_row(self, row: Any) -> Optional[SourceOffer]:
        if not isinstance(row, dict):
            return None
        title = str(row.get("name") or row.get("title") or "").strip()
        # Lomadee API real (2026-12-26) coloca preco/ean/disponibilidade dentro de options[0].pricing[0]
        first_opt: Optional[dict[str, Any]] = None
        opts = row.get("options")
        if isinstance(opts, list) and opts and isinstance(opts[0], dict):
            first_opt = opts[0]

        raw_price = row.get("price")
        if isinstance(raw_price, dict):
            raw_price = raw_price.get("pix") or raw_price.get("discounted") or raw_price.get("amount") or raw_price.get("value")
        if raw_price is None and first_opt is not None:
            pricing = first_opt.get("pricing")
            if isinstance(pricing, list) and pricing and isinstance(pricing[0], dict):
                raw_price = pricing[0].get("price") or pricing[0].get("listPrice")
            elif isinstance(pricing, dict):
                raw_price = pricing.get("price") or pricing.get("listPrice")
        if raw_price is None and isinstance(row.get("offers"), list) and row["offers"]:
            first_offer = row["offers"][0]
            if isinstance(first_offer, dict):
                raw_price = first_offer.get("price") or first_offer.get("value")
        price = parse_price_value(raw_price)

        product_url = str(row.get("url") or row.get("productUrl") or row.get("link") or "").strip()
        if not title or price is None or not product_url.startswith(("http://", "https://")):
            return None

        avail_raw = row.get("available")
        if avail_raw is None and first_opt is not None:
            avail_raw = first_opt.get("available")
        if avail_raw is None:
            avail_raw = row.get("inStock")
        if avail_raw is None:
            stock_txt = str(row.get("stockStatus") or row.get("availability") or "").lower()
            if "out" in stock_txt or "unavail" in stock_txt or "indispon" in stock_txt:
                in_stock = False
            elif stock_txt:
                in_stock = True
            else:
                in_stock = True
        else:
            in_stock = bool(avail_raw)

        brand_raw = row.get("brand")
        if isinstance(brand_raw, dict):
            brand = str(brand_raw.get("name") or "").strip() or None
        else:
            brand = str(brand_raw).strip() if brand_raw else None

        image_raw = row.get("thumbnail") or row.get("image") or row.get("imageUrl") or row.get("images")
        if image_raw is None and first_opt is not None:
            image_raw = first_opt.get("images")
        if isinstance(image_raw, list) and image_raw:
            image_raw = image_raw[0]
        if isinstance(image_raw, dict):
            image_raw = image_raw.get("url")
        image_url = str(image_raw).strip() if isinstance(image_raw, str) and image_raw.startswith(("http://", "https://")) else None

        ext_id = str(row.get("id") or row.get("productId") or (first_opt.get("id") if first_opt else "") or "").strip() or None
        ean = str(row.get("ean") or row.get("gtin") or (first_opt.get("ean") if first_opt else "") or "").strip() or None
        mpn = str(row.get("mpn") or row.get("sku") or "").strip() or None

        return SourceOffer(
            adapter_slug=self.adapter_slug,
            title=title,
            price_brl=price,
            currency=str(row.get("currency") or "BRL").upper().strip() or "BRL",
            in_stock=in_stock,
            url=product_url,
            external_id=ext_id or ean or mpn,
            mpn=mpn,
            gtin=ean,
            brand=brand,
            image_url=image_url,
            method=ExtractionMethod.API_FEED.value,
            raw_source=str(
                row.get("storeName")
                or row.get("advertiser")
                or ((row.get("store") or {}).get("name") if isinstance(row.get("store"), dict) else "")
                or row.get("organizationId")
                or ""
            ) or None,
        )

    def _resolved_org_id(self) -> Optional[str]:
        if not self.store_filter:
            return None
        if self.store_filter in LOMADEE_KNOWN_ORG_IDS:
            return LOMADEE_KNOWN_ORG_IDS[self.store_filter]
        # UUID direto (ex.: "7ca3d59d-fd91-4759-82f4-cc4f4ce65d42")
        if len(self.store_filter) == 36 and self.store_filter.count("-") == 4:
            return self.store_filter
        return None

    def _matches_store_filter(self, row: dict[str, Any]) -> bool:
        if not self.store_filter:
            return True
        org_id = self._resolved_org_id()
        if org_id and str(row.get("organizationId") or "").lower() == org_id.lower():
            return True
        store = row.get("store")
        names = [
            str(row.get("storeName") or ""),
            str(row.get("advertiser") or ""),
            str(row.get("brandSlug") or ""),
            str(row.get("url") or ""),
            str(row.get("organizationId") or ""),
            str(store.get("name") or "") if isinstance(store, dict) else str(store or ""),
        ]
        blob = " ".join(names).lower()
        return self.store_filter in blob

    def _extract_rows(self, payload: Any) -> Optional[list[Any]]:
        """Extrai lista de produtos; retorna None se o schema estiver quebrado."""
        if isinstance(payload, dict):
            for key in ("products", "data", "items", "results"):
                val = payload.get(key)
                if isinstance(val, list):
                    return val
            return None
        if isinstance(payload, list):
            return payload
        return None

    def _fetch(self, operation: str, params: dict[str, Any]) -> SourceResponse:
        if not self._api_key:
            return self._missing_key_response(operation)
        # Validacao do limite documentado da Lomadee (1..100)
        lim = int(params.get("limit", 20))
        params = {**params, "limit": max(1, min(100, lim))}

        http_status, payload, elapsed_ms, err = self._request_products(params)
        if err:
            return SourceResponse(
                self.adapter_slug, operation, SourceStatus.NAO_ENCONTRADO,
                method=ExtractionMethod.API_FEED.value, http_status=http_status,
                elapsed_ms=elapsed_ms, requests_made=1, error_code=err, detail="Falha de rede na API Lomadee",
            )
        if http_status in (401, 403, 429):
            code = "rate_limit_429" if http_status == 429 else f"auth_blocked_{http_status}"
            return SourceResponse(
                self.adapter_slug, operation, SourceStatus.BLOQUEADO,
                method=ExtractionMethod.API_FEED.value, http_status=http_status,
                elapsed_ms=elapsed_ms, requests_made=1, error_code=code,
                detail=f"API Lomadee respondeu HTTP {http_status}",
            )
        if http_status == 404:
            return SourceResponse(
                self.adapter_slug, operation, SourceStatus.NAO_ENCONTRADO,
                method=ExtractionMethod.API_FEED.value, http_status=http_status,
                elapsed_ms=elapsed_ms, requests_made=1, error_code="http_404",
            )
        if http_status != 200:
            return SourceResponse(
                self.adapter_slug, operation, SourceStatus.CONTRATO_QUEBRADO,
                method=ExtractionMethod.API_FEED.value, http_status=http_status,
                elapsed_ms=elapsed_ms, requests_made=1, error_code=f"http_{http_status}",
                detail=f"Status inesperado da API Lomadee: {http_status}",
            )

        rows = self._extract_rows(payload)
        if rows is None:
            return SourceResponse(
                self.adapter_slug, operation, SourceStatus.CONTRATO_QUEBRADO,
                method=ExtractionMethod.API_FEED.value, http_status=http_status,
                elapsed_ms=elapsed_ms, requests_made=1, error_code="invalid_envelope",
                detail="Payload JSON da Lomadee sem lista de produtos esperada.",
            )

        offers: list[SourceOffer] = []
        for row in rows:
            if not isinstance(row, dict):
                return SourceResponse(
                    self.adapter_slug, operation, SourceStatus.CONTRATO_QUEBRADO,
                    method=ExtractionMethod.API_FEED.value, http_status=http_status,
                    elapsed_ms=elapsed_ms, requests_made=1, error_code="invalid_item_type",
                    detail="Item de produto fora do tipo dict esperado.",
                )
            if not self._matches_store_filter(row):
                continue
            offer = self._parse_product_row(row)
            if offer is None:
                return SourceResponse(
                    self.adapter_slug, operation, SourceStatus.CONTRATO_QUEBRADO,
                    method=ExtractionMethod.API_FEED.value, http_status=http_status,
                    elapsed_ms=elapsed_ms, requests_made=1, error_code="invalid_product_fields",
                    detail="Produto da Lomadee sem campos obrigatorios validos (titulo/preco/url).",
                )
            offers.append(offer)

        if not offers:
            return SourceResponse(
                self.adapter_slug, operation, SourceStatus.NAO_ENCONTRADO,
                method=ExtractionMethod.API_FEED.value, http_status=http_status,
                elapsed_ms=elapsed_ms, requests_made=1, detail="Nenhum produto retornado para o filtro/consulta.",
            )
        status = SourceStatus.OK if any(o.in_stock for o in offers) else SourceStatus.SEM_ESTOQUE
        return SourceResponse(
            self.adapter_slug, operation, status,
            offers=offers, method=ExtractionMethod.API_FEED.value,
            http_status=http_status, elapsed_ms=elapsed_ms, requests_made=1,
        )

    def buscar(self, query: str, limit: int = 10) -> SourceResponse:
        q = (query or "").strip()
        if not q:
            return SourceResponse(self.adapter_slug, "buscar", SourceStatus.NAO_ENCONTRADO, error_code="empty_query")
        params: dict[str, Any] = {"search": q, "limit": limit}
        org_id = self._resolved_org_id()
        if org_id:
            params["organizationIds"] = org_id
        return self._fetch("buscar", params)

    def preco(self, ref: str) -> SourceResponse:
        r = (ref or "").strip()
        if not r:
            return SourceResponse(self.adapter_slug, "preco", SourceStatus.NAO_ENCONTRADO, error_code="empty_ref")
        # Aceita EAN numerico (8..14 digitos) ou termo/ID
        if r.isdigit() and 8 <= len(r) <= 14:
            params: dict[str, Any] = {"ean": r, "limit": 5}
        else:
            params = {"search": r, "limit": 5}
        org_id = self._resolved_org_id()
        if org_id:
            params["organizationIds"] = org_id
        return self._fetch("preco", params)

    def disponibilidade(self, ref: str) -> AvailabilityResult:
        resp = self.preco(ref)
        if resp.status == SourceStatus.OK and resp.offers:
            return AvailabilityResult(self.adapter_slug, ref, resp.offers[0].in_stock, SourceStatus.OK)
        if resp.status == SourceStatus.SEM_ESTOQUE:
            return AvailabilityResult(self.adapter_slug, ref, False, SourceStatus.SEM_ESTOQUE, detail=resp.detail)
        return AvailabilityResult(self.adapter_slug, ref, None, resp.status, detail=resp.detail)
