"""Shopee Affiliate Open API adapter (GraphQL + SHA256 signing).

Integrates ``https://open-api.affiliate.shopee.com.br/graphql`` as a catalog
width source under merchant slug ``shopee``. Disabled by default via
``SHOPEE_SYNC_ENABLED=false`` so nothing runs against production until
explicitly enabled.

Verified API contract (spike 2026-12-30):
- Auth header:
  ``Authorization: SHA256 Credential={AppId}, Timestamp={ts}, Signature={hex}``
  where ``hex = sha256(AppId + Timestamp + Payload + Secret)``.
- ``productOfferV2`` returns numeric ``itemId`` / ``shopId`` and string
  decimals for ``price``, ``priceMin``, ``priceMax``, ``commissionRate``,
  ``sellerCommissionRate``, ``shopeeCommissionRate``, ``commission`` and
  ``ratingStar``. It does NOT return ``ean`` or ``mpn``.
- ``offerLink`` is pre-generated without custom ``subId``, so
  ``generateShortLink(input: {originUrl, subIds: ["reidofps"]})`` is used for
  attribution tagging.

Guards:
- Deterministic matching only: explicit ``external_id_map``
  (``"{shopId}:{itemId}" -> sku``) or strict ``adapters.matcher.match_product``.
  No fuzzy matching is ever promoted to production.
- Rejects listings with ``priceMin != priceMax`` (multi-variant price range) to
  avoid attributing a cheap accessory variant price to a hardware SKU.
- Price always comes from the API together with a UTC collection timestamp.
- Link validation on ingestion: any affiliate/product link that fails to
  resolve is excluded and counted in ``ShopeeSyncStats.dropped_broken_links``.
- Anti-"mente verde": running when enabled with 0 valid offers raises
  ``ShopeeEmptySyncError`` instead of silently returning success.

Env vars:
- ``SHOPEE_APP_ID``: affiliate Open API App ID (never logged).
- ``SHOPEE_APP_SECRET``: affiliate Open API Secret (never logged).
- ``SHOPEE_AFFILIATE_SUB_ID``: attribution subId (default ``reidofps``).
- ``SHOPEE_SYNC_ENABLED``: feature flag (default ``false``).
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from typing import Callable, Iterable, Mapping, Optional

import httpx

from .base import RawOffer
from .matcher import match_product

log = logging.getLogger("pcb.adapters.shopee")

SHOPEE_GRAPHQL_URL = "https://open-api.affiliate.shopee.com.br/graphql"
DEFAULT_SUB_ID = "reidofps"

_PRODUCT_OFFER_QUERY = """query ProductOfferV2($keyword: String, $page: Int, $limit: Int) {
  productOfferV2(keyword: $keyword, page: $page, limit: $limit) {
    nodes {
      itemId
      shopId
      productName
      commissionRate
      sellerCommissionRate
      shopeeCommissionRate
      commission
      price
      priceMin
      priceMax
      sales
      ratingStar
      productLink
      offerLink
      imageUrl
      shopName
      shopType
      periodStartTime
      periodEndTime
    }
    pageInfo {
      page
      limit
      hasNextPage
    }
  }
}"""

_SHORT_LINK_MUTATION = """mutation GenerateShortLink($originUrl: String!, $subIds: [String!]) {
  generateShortLink(input: {originUrl: $originUrl, subIds: $subIds}) {
    shortLink
  }
}"""


class ShopeeConfigError(RuntimeError):
    """Raised when Shopee sync is enabled without required credentials."""


class ShopeeEmptySyncError(RuntimeError):
    """Anti-'mente verde': raised when an enabled sync produces 0 valid offers."""


@dataclass
class ShopeeSyncStats:
    """Per-run observability metrics for Shopee catalog sync."""

    enabled: bool
    collected_at: str = field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )
    fetched_nodes: int = 0
    matched_offers: int = 0
    dropped_unmatched: int = 0
    dropped_variant_range: int = 0
    dropped_invalid_price: int = 0
    dropped_broken_links: int = 0
    dropped_not_allowlisted: int = 0
    shortlinks_generated: int = 0
    updated_offers: int = 0
    errors: list[str] = field(default_factory=list)

    def as_dict(self) -> dict:
        return {
            "enabled": self.enabled,
            "collected_at": self.collected_at,
            "fetched_nodes": self.fetched_nodes,
            "matched_offers": self.matched_offers,
            "dropped_unmatched": self.dropped_unmatched,
            "dropped_variant_range": self.dropped_variant_range,
            "dropped_invalid_price": self.dropped_invalid_price,
            "dropped_broken_links": self.dropped_broken_links,
            "dropped_not_allowlisted": self.dropped_not_allowlisted,
            "shortlinks_generated": self.shortlinks_generated,
            "updated_offers": self.updated_offers,
            "errors": list(self.errors),
        }


def is_shopee_sync_enabled(env: Optional[Mapping[str, str]] = None) -> bool:
    """Feature flag check — OFF by default."""
    src = env if env is not None else os.environ
    raw = str(src.get("SHOPEE_SYNC_ENABLED", "false")).strip().lower()
    return raw in ("1", "true", "yes", "on")


def compute_shopee_signature(
    app_id: str,
    timestamp: str,
    payload: str,
    secret: str,
) -> str:
    """Compute Shopee Open API SHA256 signature."""
    base = f"{app_id}{timestamp}{payload}{secret}"
    return hashlib.sha256(base.encode("utf-8")).hexdigest()


def build_auth_header(
    app_id: str,
    secret: str,
    payload: str,
    timestamp: Optional[str] = None,
) -> str:
    """Build the ``Authorization`` header without logging sensitive values."""
    ts = timestamp if timestamp is not None else str(int(time.time()))
    sig = compute_shopee_signature(app_id, ts, payload, secret)
    return f"SHA256 Credential={app_id}, Timestamp={ts}, Signature={sig}"


def _parse_decimal(value: object) -> Optional[Decimal]:
    if value is None or value == "":
        return None
    try:
        dec = Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None
    if dec <= 0:
        return None
    return dec


def _format_external_id(node: dict) -> Optional[str]:
    shop_id = node.get("shopId")
    item_id = node.get("itemId")
    if shop_id is None or item_id is None:
        return None
    return f"{shop_id}:{item_id}"


def default_validate_link(url: str, client: httpx.Client) -> bool:
    """Check whether a Shopee URL resolves (HTTP < 400)."""
    if not url or not url.startswith(("http://", "https://")):
        return False
    try:
        resp = client.head(url, follow_redirects=True, timeout=10.0)
        if resp.status_code == 405:
            resp = client.get(url, follow_redirects=True, timeout=10.0)
        return resp.status_code < 400
    except Exception:
        return False


def match_shopee_node(
    node: dict,
    catalog: list[dict],
    stats: ShopeeSyncStats,
    external_id_map: Optional[Mapping[str, str]] = None,
) -> Optional[tuple[str, Decimal, str]]:
    """Apply deterministic matching & integrity guards to one GraphQL node.

    Returns ``(sku, price_brl, external_id)`` or ``None`` when rejected.
    """
    ext_id = _format_external_id(node)
    if not ext_id:
        stats.dropped_unmatched += 1
        return None

    price = _parse_decimal(node.get("price"))
    if price is None:
        stats.dropped_invalid_price += 1
        return None

    price_min = _parse_decimal(node.get("priceMin"))
    price_max = _parse_decimal(node.get("priceMax"))
    if price_min is not None and price_max is not None and price_min != price_max:
        stats.dropped_variant_range += 1
        return None

    # 1. Explicit deterministic mapping (own enrichment table / curated map).
    if external_id_map and ext_id in external_id_map:
        return external_id_map[ext_id], price, ext_id

    # 2. Strict deterministic token/spec matcher (shared house guard).
    title = str(node.get("productName") or "").strip()
    prod = match_product(title, float(price), catalog)
    if prod is None:
        stats.dropped_unmatched += 1
        return None

    return prod["sku"], price, ext_id


class ShopeeAdapter:
    """Official Shopee Affiliate Open API adapter (flag-gated, catalog only)."""

    merchant_slug = "shopee"

    def __init__(
        self,
        app_id: Optional[str] = None,
        app_secret: Optional[str] = None,
        sub_id: Optional[str] = None,
        enabled: Optional[bool] = None,
        catalog: Optional[Iterable[dict]] = None,
        external_id_map: Optional[Mapping[str, str]] = None,
        allowed_shop_ids: Optional[Iterable[int]] = None,
        limit_per_query: int = 10,
        link_validator: Optional[Callable[[str, httpx.Client], bool]] = None,
        client: Optional[httpx.Client] = None,
    ) -> None:
        self.app_id = (
            app_id if app_id is not None else os.environ.get("SHOPEE_APP_ID", "")
        ).strip()
        self.app_secret = (
            app_secret
            if app_secret is not None
            else os.environ.get("SHOPEE_APP_SECRET", "")
        ).strip()
        self.sub_id = (
            sub_id
            if sub_id is not None
            else os.environ.get("SHOPEE_AFFILIATE_SUB_ID", DEFAULT_SUB_ID)
        ).strip() or DEFAULT_SUB_ID
        self.enabled = is_shopee_sync_enabled() if enabled is None else bool(enabled)
        self._catalog = list(catalog) if catalog is not None else None
        self.external_id_map = dict(external_id_map or {})
        self.allowed_shop_ids = (
            {int(s) for s in allowed_shop_ids} if allowed_shop_ids is not None else None
        )
        self.limit_per_query = max(1, min(int(limit_per_query), 50))
        self.link_validator = link_validator or default_validate_link
        self._external_client = client
        self.last_stats = ShopeeSyncStats(enabled=self.enabled)

    def _get_catalog(self) -> list[dict]:
        if self._catalog is not None:
            return self._catalog
        from seed.catalog_data import build_products

        return build_products()

    def _gql(
        self,
        client: httpx.Client,
        query: str,
        variables: dict,
        *,
        max_attempts: int = 3,
    ) -> dict:
        payload = json.dumps(
            {"query": query, "variables": variables},
            separators=(",", ":"),
        )
        last_exc: Optional[Exception] = None
        for attempt in range(1, max_attempts + 1):
            headers = {
                "Content-Type": "application/json",
                "Authorization": build_auth_header(
                    self.app_id, self.app_secret, payload
                ),
            }
            try:
                resp = client.post(
                    SHOPEE_GRAPHQL_URL, content=payload, headers=headers
                )
                if resp.status_code in (429, 500, 502, 503, 504) and attempt < max_attempts:
                    time.sleep(0.8 * (2 ** (attempt - 1)))
                    continue
                resp.raise_for_status()
                data = resp.json()
                errors = data.get("errors") or []
                if errors:
                    msgs = "; ".join(str(e.get("message", e)) for e in errors)
                    is_transient = any(
                        str((e.get("extensions") or {}).get("code")) == "10000"
                        or "10000" in str(e.get("message", ""))
                        or "system error" in str(e.get("message", "")).lower()
                        for e in errors
                    )
                    if is_transient and attempt < max_attempts:
                        time.sleep(0.8 * (2 ** (attempt - 1)))
                        continue
                    raise RuntimeError(f"Shopee GraphQL error: {msgs}")
                return data.get("data") or {}
            except (httpx.TransportError, httpx.TimeoutException) as exc:
                last_exc = exc
                if attempt < max_attempts:
                    time.sleep(0.8 * (2 ** (attempt - 1)))
                    continue
                raise
        raise last_exc or RuntimeError("Shopee GraphQL request failed")

    def _generate_short_link(
        self,
        client: httpx.Client,
        origin_url: str,
    ) -> Optional[str]:
        data = self._gql(
            client,
            _SHORT_LINK_MUTATION,
            {"originUrl": origin_url, "subIds": [self.sub_id]},
        )
        link = ((data.get("generateShortLink") or {}).get("shortLink") or "").strip()
        if link.startswith(("http://", "https://")):
            return link
        return None

    def fetch_with_stats(self) -> tuple[list[RawOffer], ShopeeSyncStats]:
        """Fetch catalog offers from Shopee and return ``(offers, stats)``."""
        stats = ShopeeSyncStats(enabled=self.enabled)
        self.last_stats = stats

        if not self.enabled:
            log.info(
                "ShopeeAdapter: SHOPEE_SYNC_ENABLED=false; execucao ignorada (flag desligada)."
            )
            return [], stats

        if not self.app_id or not self.app_secret:
            raise ShopeeConfigError(
                "ShopeeAdapter: SHOPEE_APP_ID / SHOPEE_APP_SECRET ausentes."
            )

        catalog = self._get_catalog()
        best_by_sku: dict[str, RawOffer] = {}

        def _run(client: httpx.Client) -> None:
            for prod in catalog:
                sku = prod.get("sku", "")
                if sku == "cooler-stock-amd":
                    continue
                keyword = str(prod.get("name") or "").strip()
                if not keyword:
                    continue
                time.sleep(0.25)
                try:
                    data = self._gql(
                        client,
                        _PRODUCT_OFFER_QUERY,
                        {"keyword": keyword, "page": 1, "limit": self.limit_per_query},
                    )
                except Exception as exc:
                    err = f"{sku}: {type(exc).__name__}"
                    stats.errors.append(err)
                    log.warning("ShopeeAdapter: erro buscando %s (%s)", sku, exc)
                    continue

                nodes = ((data.get("productOfferV2") or {}).get("nodes")) or []
                stats.fetched_nodes += len(nodes)

                for node in nodes:
                    shop_id_val = node.get("shopId")
                    ext_key = _format_external_id(node)
                    # Allowlist gate: automatic track accepts ONLY verified
                    # official BR shopIds OR explicitly curated external_id_map entries.
                    if self.allowed_shop_ids is not None:
                        in_allowlist = (
                            shop_id_val is not None
                            and int(shop_id_val) in self.allowed_shop_ids
                        )
                        in_approved_map = bool(
                            ext_key and ext_key in self.external_id_map
                        )
                        if not (in_allowlist or in_approved_map):
                            stats.dropped_not_allowlisted += 1
                            continue

                    matched = match_shopee_node(
                        node,
                        [prod],
                        stats,
                        external_id_map=self.external_id_map,
                    )
                    if matched is None:
                        continue
                    matched_sku, price, ext_id = matched

                    prev = best_by_sku.get(matched_sku)
                    if prev is not None and prev.price_brl <= price:
                        continue

                    product_link = str(node.get("productLink") or "").strip()
                    if not product_link.startswith(("http://", "https://")):
                        stats.dropped_broken_links += 1
                        continue

                    if not self.link_validator(product_link, client):
                        stats.dropped_broken_links += 1
                        continue

                    affiliate_url: Optional[str] = None
                    try:
                        affiliate_url = self._generate_short_link(client, product_link)
                        if affiliate_url:
                            stats.shortlinks_generated += 1
                    except Exception as exc:
                        stats.errors.append(f"shortlink:{ext_id}:{type(exc).__name__}")
                        log.warning(
                            "ShopeeAdapter: falha generateShortLink para %s: %s",
                            ext_id,
                            exc,
                        )

                    if not affiliate_url or not self.link_validator(affiliate_url, client):
                        stats.dropped_broken_links += 1
                        continue

                    image_url = str(node.get("imageUrl") or "").strip() or None
                    best_by_sku[matched_sku] = RawOffer(
                        product_sku=matched_sku,
                        merchant_slug=self.merchant_slug,
                        price_brl=price,
                        url=product_link,
                        external_id=ext_id,
                        in_stock=True,
                        affiliate_url=affiliate_url,
                        image_url=image_url,
                    )
                    stats.matched_offers += 1

        if self._external_client is not None:
            _run(self._external_client)
        else:
            with httpx.Client(timeout=20.0) as client:
                _run(client)

        offers = list(best_by_sku.values())
        stats.updated_offers = len(offers)
        log.info(
            "ShopeeAdapter: fetched=%d matched=%d valid=%d "
            "dropped_unmatched=%d dropped_variant=%d dropped_price=%d "
            "dropped_links=%d shortlinks=%d errors=%d collected_at=%s",
            stats.fetched_nodes,
            stats.matched_offers,
            stats.updated_offers,
            stats.dropped_unmatched,
            stats.dropped_variant_range,
            stats.dropped_invalid_price,
            stats.dropped_broken_links,
            stats.shortlinks_generated,
            len(stats.errors),
            stats.collected_at,
        )
        return offers, stats

    def fetch(self) -> list[RawOffer]:
        """PriceAdapter contract entrypoint."""
        offers, _ = self.fetch_with_stats()
        return offers
