"""Testes da Onda Brasileiro Medio: dataset GPU, Piso Gamer v1 e usado indicativo."""
from __future__ import annotations

import json
import statistics
from datetime import datetime, timedelta, timezone
from pathlib import Path

from piso_gamer import (
    PISO_GAMER_ANCHOR_SKU,
    PISO_GAMER_VERSION,
    classify_apu_piso,
    classify_gpu_piso,
    get_piso_threshold_fps,
)
from seed.catalog_data import build_products
from seed.crown_reis import is_part_eligible
from seed.performance_data import GPU_CALIBRATION_GRADE
from used_prices_math import (
    compute_used_indicative,
    format_indicative_label,
    is_fresh,
)

DS_PATH = Path(__file__).resolve().parent.parent / "seed" / "gpu_calibration_dataset.json"


def test_gpu_dataset_bridge_is_rederivable():
    ds = json.loads(DS_PATH.read_text(encoding="utf-8"))
    legacy = ds["benches"]["toms_legacy"]
    shared = legacy["bridge_shared_gpus"]
    k = statistics.median(
        ds["gpus"][s]["raw_by_bench"]["toms_2026"] / ds["gpus"][s]["raw_by_bench"]["toms_legacy"]
        for s in shared
    )
    assert abs(k - legacy["bridge_scale_k"]) < 1e-5
    # RX 580 2304SP e 2048SP devem ser SKUs estritamente separados
    assert "gpu-rx-580-2304sp" in ds["gpus"]
    assert "gpu-rx-580-2048sp" in ds["gpus"]
    assert ds["gpus"]["gpu-rx-580-2304sp"]["fps_1080p_agg"] > ds["gpus"]["gpu-rx-580-2048sp"]["fps_1080p_agg"]


def test_wave_skus_complete_and_no_duplicates():
    products = build_products()
    skus = [p["sku"] for p in products]
    assert len(skus) == len(set(skus)), "SKU duplicado em catalog_data.py"
    by_sku = {p["sku"]: p for p in products}
    for sku in ("gpu-rx-580-2304sp", "gpu-rx-580-2048sp", "gpu-arc-b580", "gpu-arc-b570", "gpu-rx-6700-xt", "gpu-rtx-3050-6gb"):
        sp = by_sku[sku]["specs"]
        assert sp["vram_gb"] > 0
        assert sp["tdp_w"] > 0
        assert sp["length_mm"] > 0
        assert sp["power_connector"] is not None
        assert sp["fps_1080p_agg"] > 0
    for apu in ("cpu-r5-5600g", "cpu-r7-5700g", "cpu-r5-8600g", "cpu-r7-8700g"):
        sp = by_sku[apu]["specs"]
        assert sp["is_apu"] is True
        assert sp["igpu_fps_1080p_agg"] > 0
        assert "fps_1080p_agg" not in sp  # campo proprio, distinto de GPU dedicada


def test_piso_gamer_derived_from_anchor_and_dynamic():
    thr = get_piso_threshold_fps()
    anc = classify_gpu_piso(30, threshold_fps=thr)
    assert anc["version"] == PISO_GAMER_VERSION
    assert anc["anchor_sku"] == PISO_GAMER_ANCHOR_SKU
    assert anc["status"] == "acima_do_piso"
    assert anc["ratio"] == 1.0
    assert anc["gamer_eligible"] is True

    # 2048SP nasce abaixo_do_piso por construcao
    s2048 = classify_gpu_piso(24, threshold_fps=thr)
    assert s2048["status"] == "abaixo_do_piso"
    assert s2048["gamer_eligible"] is False

    # Flag acompanha o FPS dinamicamente
    assert classify_gpu_piso(29.9, threshold_fps=thr)["status"] == "abaixo_do_piso"
    assert classify_gpu_piso(30.1, threshold_fps=thr)["status"] == "acima_do_piso"

    # APU nunca recebe rotulo gamer
    apu = classify_apu_piso(23, threshold_fps=thr)
    assert apu["is_apu"] is True
    assert apu["build_label"] == "Base para upgrade"
    assert apu["gamer_eligible"] is False
    assert apu["status"] == "abaixo_do_piso"


def test_grade_c_and_below_piso_blocked_from_crown():
    valid_gpu_specs = {"vram_gb": 8, "tdp_w": 150, "length_mm": 240, "power_connector": "8pin"}
    assert GPU_CALIBRATION_GRADE["gpu-rtx-3050-6gb"] == "C"
    assert is_part_eligible("gpu", "gpu-rtx-3050-6gb", {**valid_gpu_specs, "fps_1080p_agg": 36}) is False
    assert GPU_CALIBRATION_GRADE["gpu-rx-580-2048sp"] == "C"
    assert is_part_eligible("gpu", "gpu-rx-580-2048sp", {**valid_gpu_specs, "fps_1080p_agg": 24}) is False
    assert is_part_eligible("gpu", "gpu-rx-6600-xt", {**valid_gpu_specs, "fps_1080p_agg": 63}) is True
    assert is_part_eligible("gpu", "gpu-gtx-1650", {**valid_gpu_specs, "fps_1080p_agg": 23}) is False
    assert is_part_eligible("cpu", "cpu-r7-8700g", {"socket": "AM5", "tdp_w": 65, "is_apu": True}) is False


def test_used_price_math_dedup_45d_iqr_min_n_and_freshness():
    now = datetime(2026, 12, 30, 12, 0, tzinfo=timezone.utc)
    now_ts = now.timestamp()
    ads = [
        {"list_id": f"ok-{i}", "price_brl": 800 + i * 10, "listed_at": now_ts - 5 * 86400}
        for i in range(12)
    ]
    # duplicata
    ads.append({"list_id": "ok-0", "price_brl": 800, "listed_at": now_ts - 1 * 86400})
    # >45 dias (fora da conta)
    ads.append({"list_id": "stale-1", "price_brl": 300, "listed_at": now_ts - 50 * 86400})
    # outlier extremo (cortado por IQR)
    ads.append({"list_id": "out-hi", "price_brl": 9999, "listed_at": now_ts - 2 * 86400})

    res = compute_used_indicative(ads, now_ts=now_ts)
    assert res["is_published"] is True
    assert res["status"] == "ok"
    assert res["n_valid"] == 12
    assert res["n_dup_removed"] == 1
    assert res["n_stale_45d_removed"] == 1
    assert res["n_outliers_removed"] == 1
    assert res["median_brl"] == 855.0
    assert res["p25_brl"] < res["median_brl"] < res["p75_brl"]

    # Amostra < 10 nao publica
    small = ads[:8]
    r_small = compute_used_indicative(small, now_ts=now_ts)
    assert r_small["is_published"] is False
    assert r_small["median_brl"] is None

    # Frescor 14 dias
    assert is_fresh(now - timedelta(days=13), now=now) is True
    assert is_fresh(now - timedelta(days=15), now=now) is False
    lbl = format_indicative_label("olx", 12, now)
    assert "usado — indicativo OLX" in lbl
    assert "12 anúncios" in lbl
    assert "30/12/2026" in lbl
