"""Testes de guarda de variantes no matcher e leitura segura do .env no radar CLI."""
from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

import pytest

INGESTION_DIR = Path(__file__).resolve().parents[1]
if str(INGESTION_DIR) not in sys.path:
    sys.path.insert(0, str(INGESTION_DIR))

from adapters.matcher import match_product

CATALOG_SAMPLE = [
    {
        "sku": "gpu-rtx-5060-ti",
        "name": "GeForce RTX 5060 Ti 16GB",
        "category": "gpu",
        "specs": {"vram_gb": 16},
    },
    {
        "sku": "gpu-rx-9060-xt",
        "name": "Radeon RX 9060 XT 16GB",
        "category": "gpu",
        "specs": {"vram_gb": 16},
    },
    {
        "sku": "cooler-ak400",
        "name": "DeepCool AK400",
        "category": "cooler",
        "specs": {"cooler_type": "tower_65w"},
    },
]


def test_rtx_5060_ti_8gb_rejeita_variante_16gb():
    assert match_product("Placa de Vídeo RTX 5060 Ti 8GB GDDR7 Galax", 2899.0, CATALOG_SAMPLE) is None
    assert match_product("GeForce RTX 5060 Ti 8 GB Twin X2 OC", 2799.0, CATALOG_SAMPLE) is None


def test_rtx_5060_ti_16gb_casa_corretamente():
    got = match_product("Placa de Vídeo GeForce RTX 5060 Ti 16GB GDDR7 MSI Ventus 2X", 3499.0, CATALOG_SAMPLE)
    assert got is not None
    assert got["sku"] == "gpu-rtx-5060-ti"


def test_rx_9060_xt_8gb_rejeita_variante_16gb():
    assert match_product("Placa de Vídeo RX 9060 XT 8GB GDDR6 Sapphire Pulse", 2199.0, CATALOG_SAMPLE) is None
    assert match_product("AMD Radeon RX 9060 XT 8 GB Challenger OC", 2249.0, CATALOG_SAMPLE) is None


def test_rx_9060_xt_16gb_casa_corretamente():
    got = match_product("Placa de Vídeo AMD Radeon RX 9060 XT 16GB GDDR6 XFX Swift", 2799.0, CATALOG_SAMPLE)
    assert got is not None
    assert got["sku"] == "gpu-rx-9060-xt"


def test_cooler_ak400_rejeita_subvariantes_e_teclado():
    assert match_product("Cooler DeepCool AG400", 129.0, CATALOG_SAMPLE) is None
    assert match_product("DeepCool AK400 Digital", 219.0, CATALOG_SAMPLE) is None
    assert match_product("DeepCool AK400 Zero Dark Plus", 249.0, CATALOG_SAMPLE) is None
    assert match_product("Teclado Mecanico AK400 Keycap", 199.0, CATALOG_SAMPLE) is None
    got = match_product("Air Cooler DeepCool AK400 120mm Preto", 179.0, CATALOG_SAMPLE)
    assert got is not None
    assert got["sku"] == "cooler-ak400"


def test_radar_load_db_creds_ignora_permission_error(monkeypatch, tmp_path: Path):
    radar_path = INGESTION_DIR.parent / "radar-telegram" / "radar.py"
    if not radar_path.is_file():
        pytest.skip("radar-telegram fora do container pcb_api")
    spec = importlib.util.spec_from_file_location("radar_cli", radar_path)
    assert spec and spec.loader
    radar = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(radar)

    fake_env = tmp_path / ".env"
    fake_env.write_text("POSTGRES_USER=secret_user\nPOSTGRES_DB=secret_db\n", encoding="utf-8")

    monkeypatch.delenv("POSTGRES_USER", raising=False)
    monkeypatch.delenv("POSTGRES_DB", raising=False)
    monkeypatch.setattr(radar, "ENV_PATH", fake_env)

    orig_read_text = Path.read_text

    def deny_env(self: Path, *args, **kwargs):
        if self == fake_env:
            raise PermissionError("Permission denied")
        return orig_read_text(self, *args, **kwargs)

    monkeypatch.setattr(Path, "read_text", deny_env)
    user, db = radar._load_db_creds()
    assert user == "pcb_user"
    assert db == "pcb_db"
