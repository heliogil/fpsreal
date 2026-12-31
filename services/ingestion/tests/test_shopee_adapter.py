"""Unit tests for ShopeeAdapter and sync_shopee guards (zero live network/secrets)."""
from __future__ import annotations

import hashlib
import json
import sys
import unittest
from decimal import Decimal
from pathlib import Path
from unittest.mock import MagicMock

INGESTION_ROOT = Path(__file__).resolve().parent.parent
if str(INGESTION_ROOT) not in sys.path:
    sys.path.insert(0, str(INGESTION_ROOT))

from adapters.shopee import (
    ShopeeAdapter,
    ShopeeEmptySyncError,
    ShopeeSyncStats,
    build_auth_header,
    compute_shopee_signature,
    is_shopee_sync_enabled,
    match_shopee_node,
)
from seed.sync_shopee import run_sync

SAMPLE_CATALOG = [
    {
        "sku": "gpu-rtx-4060",
        "name": "NVIDIA GeForce RTX 4060",
        "category": "gpu",
        "specs": {"vram_gb": 8},
    }
]


def _make_node(**overrides) -> dict:
    base = {
        "itemId": 48771465939,
        "shopId": 411338596,
        "productName": "Placa De Video PCyes Nvidia Geforce RTX 4060 GDDR6 8GB Dual Fan",
        "commissionRate": "0.08",
        "sellerCommissionRate": "0.05",
        "shopeeCommissionRate": "0.03",
        "commission": "285.3592",
        "price": "3566.99",
        "priceMin": "3566.99",
        "priceMax": "3566.99",
        "sales": 2,
        "ratingStar": "5",
        "productLink": "https://shopee.com.br/product/411338596/48771465939",
        "offerLink": "https://s.shopee.com.br/6VQcTeGY1H",
        "imageUrl": "https://cf.shopee.com.br/file/example",
        "shopName": "TRINO.BR__",
        "shopType": [],
        "periodStartTime": 1794234173,
        "periodEndTime": 32503651199,
    }
    base.update(overrides)
    return base


class FakeResponse:
    def __init__(self, status_code: int, payload: dict):
        self.status_code = status_code
        self._payload = payload

    def raise_for_status(self) -> None:
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")

    def json(self) -> dict:
        return self._payload


class ShopeeAdapterTests(unittest.TestCase):
    def test_auth_header_matches_sha256_spec(self):
        payload = json.dumps({"query": "{__typename}"}, separators=(",", ":"))
        ts = "1700000000"
        expected_sig = hashlib.sha256(
            f"12345{ts}{payload}test-secret".encode("utf-8")
        ).hexdigest()

        self.assertEqual(
            compute_shopee_signature("12345", ts, payload, "test-secret"),
            expected_sig,
        )
        header = build_auth_header("12345", "test-secret", payload, timestamp=ts)
        self.assertEqual(
            header,
            f"SHA256 Credential=12345, Timestamp={ts}, Signature={expected_sig}",
        )

    def test_flag_disabled_by_default(self):
        self.assertFalse(is_shopee_sync_enabled({}))
        self.assertFalse(is_shopee_sync_enabled({"SHOPEE_SYNC_ENABLED": "false"}))
        self.assertTrue(is_shopee_sync_enabled({"SHOPEE_SYNC_ENABLED": "true"}))

        client = MagicMock()
        adapter = ShopeeAdapter(
            app_id="12345",
            app_secret="fake-secret",
            enabled=False,
            catalog=SAMPLE_CATALOG,
            client=client,
        )
        offers, stats = adapter.fetch_with_stats()
        self.assertEqual(offers, [])
        self.assertFalse(stats.enabled)
        client.post.assert_not_called()

    def test_guards_reject_accessory_generic_and_variant_range(self):
        stats = ShopeeSyncStats(enabled=True)

        # Accessory cover at R$ 44.90 (observed in Fase 1 spike)
        accessory = _make_node(
            itemId=45968510334,
            productName="Capa Tampa Placa de Video GPU Universal RTX 3060 4060",
            price="44.9",
            priceMin="44.9",
            priceMax="44.9",
        )
        self.assertIsNone(match_shopee_node(accessory, SAMPLE_CATALOG, stats))
        self.assertEqual(stats.dropped_unmatched, 1)

        # Multi-variant range listing (priceMin != priceMax)
        ranged = _make_node(
            itemId=23694797709,
            productName="Placa De Video Gamer RTX 4060",
            price="739.99",
            priceMin="739.99",
            priceMax="749.99",
        )
        self.assertIsNone(match_shopee_node(ranged, SAMPLE_CATALOG, stats))
        self.assertEqual(stats.dropped_variant_range, 1)

        # Valid match
        valid = _make_node()
        res = match_shopee_node(valid, SAMPLE_CATALOG, stats)
        self.assertEqual(
            res,
            ("gpu-rtx-4060", Decimal("3566.99"), "411338596:48771465939"),
        )

        # Deterministic external_id_map override
        mapped = _make_node(
            itemId=999,
            shopId=111,
            productName="Nome Comercial Diferente",
            price="2999.90",
            priceMin="2999.90",
            priceMax="2999.90",
        )
        res_map = match_shopee_node(
            mapped,
            SAMPLE_CATALOG,
            stats,
            external_id_map={"111:999": "gpu-rtx-4060"},
        )
        self.assertEqual(res_map, ("gpu-rtx-4060", Decimal("2999.90"), "111:999"))

    def test_fetch_validates_links_and_tags_shortlink(self):
        client = MagicMock()
        client.post.side_effect = [
            FakeResponse(
                200,
                {
                    "data": {
                        "productOfferV2": {
                            "nodes": [_make_node()],
                            "pageInfo": {"page": 1, "limit": 5, "hasNextPage": False},
                        }
                    }
                },
            ),
            FakeResponse(
                200,
                {
                    "data": {
                        "generateShortLink": {
                            "shortLink": "https://s.shopee.com.br/TESTSHORT"
                        }
                    }
                },
            ),
        ]

        adapter = ShopeeAdapter(
            app_id="12345",
            app_secret="fake-secret",
            sub_id="reidofps",
            enabled=True,
            catalog=SAMPLE_CATALOG,
            link_validator=lambda url, _c: True,
            client=client,
        )
        offers, stats = adapter.fetch_with_stats()
        self.assertEqual(len(offers), 1)
        self.assertEqual(offers[0].merchant_slug, "shopee")
        self.assertEqual(offers[0].product_sku, "gpu-rtx-4060")
        self.assertEqual(offers[0].price_brl, Decimal("3566.99"))
        self.assertEqual(offers[0].external_id, "411338596:48771465939")
        self.assertEqual(offers[0].affiliate_url, "https://s.shopee.com.br/TESTSHORT")
        self.assertEqual(stats.shortlinks_generated, 1)
        self.assertEqual(stats.updated_offers, 1)

        # Ensure subId "reidofps" was sent in the mutation payload
        second_payload = json.loads(client.post.call_args_list[1].kwargs["content"])
        self.assertEqual(second_payload["variables"]["subIds"], ["reidofps"])

    def test_broken_link_drops_offer_and_triggers_anti_mente_verde(self):
        client = MagicMock()
        client.post.return_value = FakeResponse(
            200,
            {
                "data": {
                    "productOfferV2": {
                        "nodes": [_make_node()],
                        "pageInfo": {"page": 1, "limit": 5, "hasNextPage": False},
                    }
                }
            },
        )
        adapter = ShopeeAdapter(
            app_id="12345",
            app_secret="fake-secret",
            enabled=True,
            catalog=SAMPLE_CATALOG,
            link_validator=lambda _url, _c: False,
            client=client,
        )
        offers, stats = adapter.fetch_with_stats()
        self.assertEqual(offers, [])
        self.assertEqual(stats.dropped_broken_links, 1)

        with self.assertRaises(ShopeeEmptySyncError):
            run_sync(adapter, dry_run=True)


if __name__ == "__main__":
    unittest.main()
