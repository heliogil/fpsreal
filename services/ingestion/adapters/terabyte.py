"""TerabyteShop adapter — official Telegram offers channel (t.me/s/terabyteshopoficial).

Reads public offer posts from TerabyteShop's official Telegram channel,
matches hardware items against the canonical catalog via ``match_product``,
cleans any third-party tracking params, and appends the affiliate's own
``?p=<TERABYTE_AFFILIATE_ID>`` parameter (confirmed by Terabyte partner support).

Env vars:
- ``TERABYTE_AFFILIATE_ID``: partner ``p=`` ID (e.g. ``3679440``). Required.
- ``TERABYTE_CHANNEL_URL``: optional override for the Telegram web preview URL.
"""
from __future__ import annotations

import csv
import html
import logging
import os
from pathlib import Path
import re
from decimal import Decimal, InvalidOperation
from typing import Iterable, Optional
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import httpx

from .base import RawOffer
from .matcher import match_product

log = logging.getLogger("pcb.adapters.terabyte")

TERABYTE_CHANNEL_URL = "https://t.me/s/terabyteshopoficial"
DEFAULT_CURATED_CSV = Path(__file__).resolve().parent.parent / "seed" / "terabyte_curated.csv"

_POST_SPLIT_RE = re.compile(r'(?=<div class="tgme_widget_message\b)')
_MSG_ID_RE = re.compile(r'data-post="[^"/]+/(\d+)"')
_TEXT_DIV_RE = re.compile(
    r'<div class="tgme_widget_message_text[^"]*"[^>]*>(.*?)</div>',
    re.DOTALL,
)
_PHOTO_URL_RE = re.compile(
    r'tgme_widget_message_photo_wrap[^>]*style="[^"]*background-image:url\(\'([^\']+)\'\)',
    re.DOTALL,
)
_PRODUCT_URL_RE = re.compile(
    r'https?://(?:www\.)?terabyteshop\.com\.br/produto/(\d+)/[^\s"<>]+',
    re.IGNORECASE,
)
_PRICE_RE = re.compile(r"R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})")
_TAG_RE = re.compile(r"<[^>]+>")
_URL_RE = re.compile(r"https?://\S+")
_MULTI_COMBO_RE = re.compile(r"\b(pc gamer|computador gamer|kit upgrade)\b", re.IGNORECASE)


def _strip_html(fragment: str) -> str:
    text = re.sub(r"<br\s*/?>", "\n", fragment, flags=re.IGNORECASE)
    text = _TAG_RE.sub(" ", text)
    text = html.unescape(text).replace("\xa0", " ")
    return re.sub(r"[ \t]+", " ", text).strip()


def _parse_brl_prices(text: str) -> list[Decimal]:
    prices: list[Decimal] = []
    for match in _PRICE_RE.finditer(text):
        raw = match.group(1).replace(".", "").replace(",", ".")
        try:
            val = Decimal(raw)
            if val > 0:
                prices.append(val)
        except InvalidOperation:
            continue
    return prices


def _clean_product_url(raw_url: str) -> str:
    parts = urlparse(html.unescape(raw_url).strip())
    kept = [
        (k, v)
        for k, v in parse_qsl(parts.query, keep_blank_values=True)
        if k.lower() not in ("p", "pl") and not k.lower().startswith("utm_")
    ]
    return urlunparse(parts._replace(query=urlencode(kept)))


def _with_affiliate_id(clean_url: str, affiliate_id: str) -> str:
    parts = urlparse(clean_url)
    qs = dict(parse_qsl(parts.query, keep_blank_values=True))
    qs["p"] = affiliate_id
    return urlunparse(parts._replace(query=urlencode(qs)))


def parse_telegram_html(
    page_html: str,
    affiliate_id: str,
    catalog: Iterable[dict],
) -> tuple[list[RawOffer], Optional[int]]:
    """Parse one Telegram web preview HTML page into RawOffer rows and oldest msg id."""
    offers: list[RawOffer] = []
    min_msg_id: Optional[int] = None
    catalog_list = list(catalog)

    for block in _POST_SPLIT_RE.split(page_html):
        id_match = _MSG_ID_RE.search(block)
        if not id_match:
            continue
        msg_id = int(id_match.group(1))
        if min_msg_id is None or msg_id < min_msg_id:
            min_msg_id = msg_id

        text_match = _TEXT_DIV_RE.search(block)
        if not text_match:
            continue
        raw_html_text = text_match.group(1)

        prod_matches = _PRODUCT_URL_RE.findall(raw_html_text)
        unique_prod_ids = set(prod_matches)
        if len(unique_prod_ids) != 1:
            # Skip posts without a product link or bundling multiple distinct products.
            continue

        url_match = _PRODUCT_URL_RE.search(raw_html_text)
        if not url_match:
            continue
        ext_id = url_match.group(1)
        clean_url = _clean_product_url(url_match.group(0))

        plain_text = _strip_html(raw_html_text)
        if _MULTI_COMBO_RE.search(plain_text):
            continue

        prices = _parse_brl_prices(plain_text)
        if not prices:
            continue
        price = min(prices)

        title_candidate = _URL_RE.sub(" ", plain_text)
        prod = match_product(title_candidate, float(price), catalog_list)
        if prod is None:
            continue

        photo_match = _PHOTO_URL_RE.search(block)
        img_url = html.unescape(photo_match.group(1)) if photo_match else None

        offers.append(
            RawOffer(
                product_sku=prod["sku"],
                merchant_slug="terabyte",
                price_brl=price,
                url=clean_url,
                external_id=ext_id,
                in_stock=True,
                affiliate_url=_with_affiliate_id(clean_url, affiliate_id),
                image_url=img_url,
            )
        )

    return offers, min_msg_id


class TerabyteAdapter:
    merchant_slug = "terabyte"

    def __init__(
        self,
        affiliate_id: str | None = None,
        channel_url: str | None = None,
        max_pages: int = 15,
        curated_csv: Path | str | None = DEFAULT_CURATED_CSV,
        catalog: Iterable[dict] | None = None,
    ) -> None:
        self.affiliate_id = (
            affiliate_id or os.environ.get("TERABYTE_AFFILIATE_ID", "")
        ).strip()
        self.channel_url = (
            channel_url or os.environ.get("TERABYTE_CHANNEL_URL", TERABYTE_CHANNEL_URL)
        ).strip()
        self.max_pages = max(1, max_pages)
        self.curated_csv = Path(curated_csv) if curated_csv else None
        self._catalog = list(catalog) if catalog is not None else None

    def _get_catalog(self) -> list[dict]:
        if self._catalog is not None:
            return self._catalog
        from seed.catalog_data import build_products
        return build_products()

    def _load_curated_csv(self, catalog: list[dict]) -> list[RawOffer]:
        if not self.curated_csv or not self.curated_csv.is_file():
            return []
        offers: list[RawOffer] = []
        with self.curated_csv.open(encoding="utf-8-sig", newline="") as fh:
            for row in csv.DictReader(fh):
                title = (row.get("produto") or "").strip()
                stock = (row.get("estoque") or "").strip().lower()
                raw_url = (row.get("link") or "").strip()
                raw_price = (row.get("preco_vista") or "").strip().replace(",", ".")
                if not title or "open box" in title.lower() or "estoque" not in stock:
                    continue
                if not raw_url.startswith(("http://", "https://")):
                    continue
                try:
                    price = Decimal(raw_price)
                except InvalidOperation:
                    continue
                if price <= 0:
                    continue
                prod = match_product(title, float(price), catalog)
                if prod is None:
                    continue
                url_match = _PRODUCT_URL_RE.search(raw_url)
                ext_id = url_match.group(1) if url_match else None
                clean_url = _clean_product_url(raw_url)
                offers.append(
                    RawOffer(
                        product_sku=prod["sku"],
                        merchant_slug="terabyte",
                        price_brl=price,
                        url=clean_url,
                        external_id=ext_id,
                        in_stock=True,
                        affiliate_url=_with_affiliate_id(clean_url, self.affiliate_id),
                    )
                )
        return offers

    def fetch(self) -> list[RawOffer]:
        if not self.affiliate_id:
            log.info("TerabyteAdapter: TERABYTE_AFFILIATE_ID não configurado; retornando vazio.")
            return []

        catalog = self._get_catalog()
        best_by_sku: dict[str, RawOffer] = {}
        for offer in self._load_curated_csv(catalog):
            existing = best_by_sku.get(offer.product_sku)
            if existing is None or offer.price_brl < existing.price_brl:
                best_by_sku[offer.product_sku] = offer

        before_id: Optional[int] = None

        with httpx.Client(timeout=15.0, follow_redirects=True) as client:
            for _ in range(self.max_pages):
                params = {"before": str(before_id)} if before_id is not None else None
                try:
                    resp = client.get(self.channel_url, params=params)
                    resp.raise_for_status()
                except Exception as exc:
                    log.warning("TerabyteAdapter: falha ao ler canal Telegram: %s", exc)
                    break

                page_offers, min_msg_id = parse_telegram_html(
                    resp.text, self.affiliate_id, catalog
                )
                for offer in page_offers:
                    existing = best_by_sku.get(offer.product_sku)
                    if existing is None or offer.price_brl < existing.price_brl:
                        best_by_sku[offer.product_sku] = offer

                if min_msg_id is None or (before_id is not None and min_msg_id >= before_id):
                    break
                before_id = min_msg_id

        log.info("TerabyteAdapter: %d ofertas casadas do canal Terabyte.", len(best_by_sku))
        return list(best_by_sku.values())
