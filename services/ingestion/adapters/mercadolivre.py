"""Mercado Livre adapter — official Developers API.

Obtains an OAuth2 token via ``client_credentials`` (``ML_APP_ID`` +
``ML_CLIENT_SECRET``) or uses ``ML_ACCESS_TOKEN`` directly, queries
``/sites/MLB/search`` for each catalog product, and maps the cheapest
matching new listing to ``RawOffer`` under ``mercadolivre``.

Env vars:
- ``ML_APP_ID`` + ``ML_CLIENT_SECRET`` (or ``ML_ACCESS_TOKEN``)
- ``ML_AFFILIATE_TAG`` (e.g. ``GILHLIO``) appended as ``matt_tool`` param.
"""
from __future__ import annotations

import logging
import os
from decimal import Decimal
from typing import Iterable, Optional
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import httpx

from .base import RawOffer
from .matcher import match_product

log = logging.getLogger("pcb.adapters.mercadolivre")

ML_API = "https://api.mercadolibre.com"


def _with_affiliate_tag(url: str, tag: str) -> str:
    if not tag or not url.startswith(("http://", "https://")):
        return url
    parts = urlparse(url)
    qs = dict(parse_qsl(parts.query, keep_blank_values=True))
    qs.setdefault("matt_tool", tag)
    return urlunparse(parts._replace(query=urlencode(qs)))


class MercadoLivreAdapter:
    merchant_slug = "mercadolivre"

    def __init__(
        self,
        access_token: str | None = None,
        app_id: str | None = None,
        client_secret: str | None = None,
        affiliate_tag: str | None = None,
        catalog: Iterable[dict] | None = None,
    ) -> None:
        self.access_token = (
            access_token or os.environ.get("ML_ACCESS_TOKEN", "")
        ).strip()
        self.app_id = (app_id or os.environ.get("ML_APP_ID", "")).strip()
        self.client_secret = (
            client_secret or os.environ.get("ML_CLIENT_SECRET", "")
        ).strip()
        self.affiliate_tag = (
            affiliate_tag or os.environ.get("ML_AFFILIATE_TAG", "")
        ).strip()
        self._catalog = list(catalog) if catalog is not None else None

    def _get_catalog(self) -> list[dict]:
        if self._catalog is not None:
            return self._catalog
        from seed.catalog_data import build_products
        return build_products()

    def _resolve_token(self, client: httpx.Client) -> Optional[str]:
        if self.access_token:
            return self.access_token
        if not self.app_id or not self.client_secret:
            log.info("MercadoLivreAdapter: credenciais ML ausentes; retornando vazio.")
            return None
        try:
            r = client.post(
                f"{ML_API}/oauth/token",
                data={
                    "grant_type": "client_credentials",
                    "client_id": self.app_id,
                    "client_secret": self.client_secret,
                },
            )
            if r.status_code != 200:
                log.warning(
                    "MercadoLivreAdapter: OAuth %s (%s)", r.status_code, r.text[:200]
                )
                return None
            return r.json().get("access_token")
        except Exception as exc:
            log.warning("MercadoLivreAdapter: erro no OAuth: %s", exc)
            return None

    def fetch(self) -> list[RawOffer]:
        catalog = self._get_catalog()
        offers: list[RawOffer] = []

        with httpx.Client(timeout=15.0) as client:
            token = self._resolve_token(client)
            if not token:
                return []

            headers = {"Authorization": f"Bearer {token}"}
            for prod in catalog:
                sku = prod.get("sku", "")
                if sku == "cooler-stock-amd":
                    continue
                query = prod.get("name", "")
                if not query:
                    continue
                try:
                    r = client.get(
                        f"{ML_API}/sites/MLB/search",
                        params={"q": query, "condition": "new", "limit": 6},
                        headers=headers,
                    )
                    if r.status_code in (401, 403):
                        log.warning(
                            "MercadoLivreAdapter: API retornou %s (app pendente ou bloqueado).",
                            r.status_code,
                        )
                        return offers
                    if r.status_code != 200:
                        continue
                    results = r.json().get("results") or []
                except Exception as exc:
                    log.warning("MercadoLivreAdapter: erro buscando %s: %s", sku, exc)
                    continue

                best: Optional[RawOffer] = None
                for item in results:
                    title = str(item.get("title") or "")
                    price_raw = item.get("price")
                    if price_raw is None:
                        continue
                    price = Decimal(str(price_raw))
                    if match_product(title, float(price), [prod]) is None:
                        continue
                    if best is not None and best.price_brl <= price:
                        continue
                    permalink = str(item.get("permalink") or "")
                    if not permalink.startswith(("http://", "https://")):
                        continue
                    thumb = str(item.get("thumbnail") or "").replace(
                        "http://", "https://"
                    )
                    best = RawOffer(
                        product_sku=sku,
                        merchant_slug=self.merchant_slug,
                        price_brl=price,
                        url=permalink,
                        external_id=str(item.get("id") or "") or None,
                        in_stock=True,
                        affiliate_url=_with_affiliate_tag(
                            permalink, self.affiliate_tag
                        ),
                        image_url=thumb or None,
                    )
                if best is not None:
                    offers.append(best)

        log.info("MercadoLivreAdapter: %d ofertas casadas via API ML.", len(offers))
        return offers
