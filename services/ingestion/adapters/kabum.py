"""KaBuM! adapter — official Awin Product Data Feed.

Reads the Awin Create-a-Feed CSV (plain or gzipped) configured via
``AWIN_FEED_URL`` and maps matching in-stock items to ``RawOffer`` rows under
the ``kabum`` merchant. Never scrapes kabum.com.br.

Env vars:
- ``AWIN_FEED_URL``: full Awin Product Data Feed download URL (with feed key).
- ``AWIN_PUBLISHER_ID``: Awin publisher ID (used as fallback for tracking URLs).
"""
from __future__ import annotations

import csv
import gzip
import io
import logging
import os
from decimal import Decimal, InvalidOperation
from typing import Iterable, Optional
from urllib.parse import quote

import httpx

from .base import RawOffer
from .matcher import match_product

log = logging.getLogger("pcb.adapters.kabum")

KABUM_AWIN_MID = "17729"


def _parse_price(raw: str | None) -> Optional[Decimal]:
    if not raw:
        return None
    cleaned = raw.strip().replace("BRL", "").replace("R$", "").strip()
    if "," in cleaned and "." in cleaned:
        cleaned = cleaned.replace(".", "").replace(",", ".")
    elif "," in cleaned:
        cleaned = cleaned.replace(",", ".")
    try:
        val = Decimal(cleaned)
        return val if val > 0 else None
    except InvalidOperation:
        return None


def _is_in_stock(row: dict) -> bool:
    flag = (row.get("in_stock") or row.get("stock_status") or "1").strip().lower()
    return flag in ("1", "true", "yes", "sim", "in stock", "available")


class KabumAdapter:
    merchant_slug = "kabum"

    def __init__(
        self,
        feed_url: str | None = None,
        publisher_id: str | None = None,
        catalog: Iterable[dict] | None = None,
    ) -> None:
        self.feed_url = (feed_url or os.environ.get("AWIN_FEED_URL", "")).strip()
        self.publisher_id = (
            publisher_id or os.environ.get("AWIN_PUBLISHER_ID", "")
        ).strip()
        self._catalog = list(catalog) if catalog is not None else None

    def _get_catalog(self) -> list[dict]:
        if self._catalog is not None:
            return self._catalog
        from seed.catalog_data import build_products
        return build_products()

    def _build_affiliate_url(self, raw_url: str, aw_deep_link: str) -> str:
        if aw_deep_link.startswith(("http://", "https://")):
            return aw_deep_link
        if self.publisher_id and raw_url.startswith(("http://", "https://")):
            return (
                f"https://www.awin1.com/cread.php?awinmid={KABUM_AWIN_MID}"
                f"&awinaffid={self.publisher_id}&ued={quote(raw_url, safe='')}"
            )
        return raw_url

    def fetch(self) -> list[RawOffer]:
        if not self.feed_url:
            log.info("KabumAdapter: AWIN_FEED_URL não configurada; retornando lista vazia.")
            return []

        try:
            resp = httpx.get(self.feed_url, timeout=60.0, follow_redirects=True)
            resp.raise_for_status()
            payload = resp.content
        except Exception as exc:
            log.warning("KabumAdapter: falha ao baixar feed Awin: %s", exc)
            return []

        if payload[:2] == b"\x1f\x8b":
            payload = gzip.decompress(payload)

        text_stream = io.StringIO(payload.decode("utf-8-sig", errors="replace"))
        reader = csv.DictReader(text_stream)
        catalog = self._get_catalog()

        best_by_sku: dict[str, RawOffer] = {}
        for row in reader:
            if not _is_in_stock(row):
                continue
            title = (row.get("product_name") or row.get("title") or "").strip()
            price = _parse_price(
                row.get("search_price") or row.get("store_price") or row.get("price")
            )
            if not title or price is None:
                continue

            prod = match_product(title, float(price), catalog)
            if prod is None:
                continue

            sku = prod["sku"]
            existing = best_by_sku.get(sku)
            if existing is not None and existing.price_brl <= price:
                continue

            merchant_url = (
                row.get("merchant_deep_link")
                or row.get("product_url")
                or row.get("aw_deep_link")
                or ""
            ).strip()
            if not merchant_url.startswith(("http://", "https://")):
                continue

            aff_url = self._build_affiliate_url(
                merchant_url, (row.get("aw_deep_link") or "").strip()
            )
            img_url = (
                row.get("merchant_image_url") or row.get("aw_image_url") or ""
            ).strip() or None
            ext_id = (
                row.get("merchant_product_id") or row.get("aw_product_id") or ""
            ).strip() or None

            best_by_sku[sku] = RawOffer(
                product_sku=sku,
                merchant_slug=self.merchant_slug,
                price_brl=price,
                url=merchant_url,
                external_id=ext_id,
                in_stock=True,
                affiliate_url=aff_url,
                image_url=img_url,
            )

        log.info("KabumAdapter: %d ofertas casadas do feed Awin.", len(best_by_sku))
        return list(best_by_sku.values())
