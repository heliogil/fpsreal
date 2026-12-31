"""Regression tests for matcher hardening exposed by the Shopee coverage audit.

Proves:
1. Both real false positives (SOYO B550M motherboard x cpu-r5-5600;
   Alphacool waterblock x gpu-rtx-5080) are REJECTED.
2. All 11 clean canonical matches observed in the Fase A measurement
   continue to match deterministically.
"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

INGESTION_ROOT = Path(__file__).resolve().parent.parent
if str(INGESTION_ROOT) not in sys.path:
    sys.path.insert(0, str(INGESTION_ROOT))

from adapters.matcher import match_product
from seed.catalog_data import build_products


class MatcherShopeeGuardsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.catalog = {p["sku"]: p for p in build_products()}

    def test_rejects_motherboard_matched_as_cpu(self) -> None:
        title = (
            "Placa-mãe de jogos SOYO B550M AM4 com ARGB, canal duplo DDR4, "
            "M.2 NVMe, compatível com Ryzen 5 5600"
        )
        self.assertIsNone(match_product(title, 517.44, [self.catalog["cpu-r5-5600"]]))

    def test_rejects_waterblock_alphacool_and_backplate_as_gpu(self) -> None:
        title = "Alphacool Core Geforce RTX 5080 Suprim + Vanguard Com Placa Traseira"
        self.assertIsNone(match_product(title, 2031.50, [self.catalog["gpu-rtx-5080"]]))

    def test_preserves_clean_matches_from_phase_a_measurement(self) -> None:
        clean_cases = [
            ("case-lancool-216", "Gabinete Gamer Lian Li Lancool 216 Airflow ATX / 2 Cooler / RGB - Branco", 1199.99),
            ("case-h5-flow", "Gabinete NZXT, H5 Flow, Branco, CC-H52FW-01 ATX 2x Fans", 700.00),
            ("cooler-pa120", "Air Cooler Thermalright Peerless Assassin 120 ARGB", 115.95),
            ("cpu-r7-7800x3d", "Processador AMD Ryzen 7 7800X3D AM5 4.2GHz (5.0GHz Max Turbo) 104MB C/ Vídeo Sem", 2376.90),
            ("cpu-i5-12600kf", "Processador Intel Core i5 12600KF 3.7GHz LGA1700", 1199.00),
            ("gpu-rtx-5060-ti", "Placa de Vídeo PCYES NVIDIA GeForce RTX 5060 Ti, 16GB, GDDR7, DLSS, Ray Tracing", 6599.00),
            ("gpu-rtx-3060", "Placa de Vídeo NVIDIA GeForce RTX 3060 12GB GDDR6 Dual Fan", 1899.00),
            ("mb-a620m-prime", "Placa Mãe ASUS PRIME A620AM-K, AMD AM5 , mATX, DDR5 - 90MB1GX0-M0EAY0", 455.54),
            ("mb-b760m-p", "Placa Mãe MSI Pro B760M-P - Intel 1700 - DDR5 - MATX - M.2 - VGA/HDMI/DISPLAYPORT", 786.90),
            ("psu-rm750e", "Fonte Corsair RM750e RMe Series 2025, ATX 3.1, PCIe 5.1, Cybenetics Gold Certified", 763.32),
            ("ssd-nv3-1tb", "SSD Kingston NV3 M.2 2280 1TB NVMe PCIe 4.0 - Leitura até 6000 MB/s", 1135.99),
        ]
        for sku, title, price in clean_cases:
            with self.subTest(sku=sku):
                matched = match_product(title, price, [self.catalog[sku]])
                self.assertIsNotNone(matched, f"Expected clean match preserved for {sku}: {title}")
                self.assertEqual(matched["sku"], sku)


if __name__ == "__main__":
    unittest.main()
