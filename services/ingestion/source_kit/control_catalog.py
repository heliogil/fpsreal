"""Catalogo de controle canonizado para o re-spike da Fase 1 (Etapa 2).

Contem SOMENTE os SKUs GPU/CPU do controle ML (`seed/ml_curated.csv`) que nao
constam em `seed/catalog_data.py`, preenchidos com specs oficiais do fabricante
e validados pela trava de specs obrigatorias (equivalente ao commit 59b8b56).

NAO altera `seed/catalog_data.py` nem `pcb_db` (a Fase 2 segue travada).
"""
from __future__ import annotations

from typing import Any

# Specs oficiais verificadas em 2026-12-22:
# - NVIDIA: nvidia.com (RTX 5050, RTX 5060 Ti 8GB)
# - AMD: amd.com (RX 9070 GRE, RX 9050, Ryzen 5 5500, Ryzen 7 5700X, Ryzen 7 5700X3D)
# - Intel: intel.com (Arc B580, Core i5-12400F, Core i5-12600KF, Core i5-14400F)
CANONIZED_CONTROL_SKUS: list[dict[str, Any]] = [
    # --- GPUs (5) ---
    {
        "sku": "gpu-rtx-5050",
        "name": "GeForce RTX 5050 8GB",
        "category": "gpu",
        "brand": "NVIDIA",
        "specs": {
            "tdp_w": 130,
            "vram_gb": 8,
            "bus": "PCIe 5.0",
            "power_connector": "8pin",
            "source": "nvidia.com",
        },
    },
    {
        "sku": "gpu-rtx-5060-ti-8g",
        "name": "GeForce RTX 5060 Ti 8GB",
        "category": "gpu",
        "brand": "NVIDIA",
        "specs": {
            "tdp_w": 180,
            "vram_gb": 8,
            "bus": "PCIe 5.0",
            "power_connector": "8pin",
            "source": "nvidia.com",
        },
    },
    {
        "sku": "gpu-rx-9070-gre",
        "name": "Radeon RX 9070 GRE 12GB",
        "category": "gpu",
        "brand": "AMD",
        "specs": {
            "tdp_w": 220,
            "vram_gb": 12,
            "bus": "PCIe 5.0",
            "power_connector": "8x2",
            "source": "amd.com",
        },
    },
    {
        "sku": "gpu-rx-9050",
        "name": "Radeon RX 9050 8GB",
        "category": "gpu",
        "brand": "AMD",
        "specs": {
            "tdp_w": 100,
            "vram_gb": 8,
            "bus": "PCIe 5.0",
            "power_connector": "8pin",
            "source": "amd.com",
        },
    },
    {
        "sku": "gpu-arc-b580",
        "name": "Intel Arc B580 12GB",
        "category": "gpu",
        "brand": "Intel",
        "specs": {
            "tdp_w": 190,
            "vram_gb": 12,
            "bus": "PCIe 4.0",
            "power_connector": "8pin",
            "source": "intel.com",
        },
    },
    # --- CPUs (6) ---
    {
        "sku": "cpu-r5-5500",
        "name": "Ryzen 5 5500",
        "category": "cpu",
        "brand": "AMD",
        "specs": {
            "socket": "AM4",
            "tdp_w": 65,
            "cores": 6,
            "threads": 12,
            "igpu": False,
            "source": "amd.com",
        },
    },
    {
        "sku": "cpu-r7-5700x",
        "name": "Ryzen 7 5700X",
        "category": "cpu",
        "brand": "AMD",
        "specs": {
            "socket": "AM4",
            "tdp_w": 65,
            "cores": 8,
            "threads": 16,
            "igpu": False,
            "source": "amd.com",
        },
    },
    {
        "sku": "cpu-r7-5700x3d",
        "name": "Ryzen 7 5700X3D",
        "category": "cpu",
        "brand": "AMD",
        "specs": {
            "socket": "AM4",
            "tdp_w": 105,
            "cores": 8,
            "threads": 16,
            "igpu": False,
            "source": "amd.com",
        },
    },
    {
        "sku": "cpu-i5-12400f",
        "name": "Core i5-12400F",
        "category": "cpu",
        "brand": "Intel",
        "specs": {
            "socket": "LGA1700",
            "tdp_w": 65,
            "cores": 6,
            "threads": 12,
            "igpu": False,
            "source": "intel.com",
        },
    },
    {
        "sku": "cpu-i5-12600kf",
        "name": "Core i5-12600KF",
        "category": "cpu",
        "brand": "Intel",
        "specs": {
            "socket": "LGA1700",
            "tdp_w": 125,
            "cores": 10,
            "threads": 16,
            "igpu": False,
            "source": "intel.com",
        },
    },
    {
        "sku": "cpu-i5-14400f",
        "name": "Core i5-14400F",
        "category": "cpu",
        "brand": "Intel",
        "specs": {
            "socket": "LGA1700",
            "tdp_w": 65,
            "cores": 10,
            "threads": 16,
            "igpu": False,
            "source": "intel.com",
        },
    },
]

CONTROL_SYNONYMS_EXTRA: dict[str, list[str]] = {
    "gpu-rtx-5050": ["rtx 5050"],
    "gpu-rtx-5060-ti-8g": ["rtx 5060 ti 8gb", "rtx 5060 ti 8 gb", "rtx 5060 ti"],
    "gpu-rx-9070-gre": ["rx 9070 gre"],
    "gpu-rx-9050": ["rx 9050"],
    "gpu-arc-b580": ["arc b580", "b580 12gb"],
    "cpu-r5-5500": ["ryzen 5 5500", "r5 5500"],
    "cpu-r7-5700x": ["ryzen 7 5700x", "r7 5700x"],
    "cpu-r7-5700x3d": ["ryzen 7 5700x3d", "r7 5700x3d", "5700x3d"],
    "cpu-i5-12400f": ["i5-12400f", "i5 12400f", "12400f"],
    "cpu-i5-12600kf": ["i5-12600kf", "i5 12600kf", "12600kf"],
    "cpu-i5-14400f": ["i5-14400f", "i5 14400f", "14400f"],
}

REQUIRED_SPECS_BY_CAT: dict[str, tuple[str, ...]] = {
    "cpu": ("socket", "tdp_w", "cores", "threads"),
    "gpu": ("tdp_w", "vram_gb", "bus", "power_connector"),
}


def validate_canonized_control(items: list[dict[str, Any]] | None = None) -> list[str]:
    """Trava anti-stub (equivalente ao commit 59b8b56) para os SKUs canonizados."""
    errors: list[str] = []
    for prod in items if items is not None else CANONIZED_CONTROL_SKUS:
        cat = prod.get("category", "")
        specs = prod.get("specs") or {}
        for req in REQUIRED_SPECS_BY_CAT.get(cat, ()):
            val = specs.get(req)
            if val is None or (isinstance(val, str) and not val.strip()):
                errors.append(f"{prod.get('sku')}: spec obrigatoria ausente '{req}'")
    return errors


def build_canonized_catalog(base_catalog: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Une o catalogo base com os 11 SKUs canonizados sem duplicar."""
    by_sku = {p["sku"]: p for p in base_catalog}
    for item in CANONIZED_CONTROL_SKUS:
        if item["sku"] not in by_sku:
            by_sku[item["sku"]] = item
    return list(by_sku.values())
