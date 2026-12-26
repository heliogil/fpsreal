"""Testes do dataset proprio de calibracao multibancada de CPUs (v2.0).

Garante as 5 regras duras:
1. Todo fator e razao em cpu_calibration_dataset.json e re-derivavel dos valores brutos.
2. Equivalencia entre bancadas = mediana das razoes-entre-razoes das CPUs em comum (±5%).
3. Divergencia individual >5% sinalizada, usando sempre a bancada metodologicamente mais forte.
4. Somente graus A e B entram em CPU_CALIBRATION e no crown; grau C e CPUs sem medicao ficam fora.
5. Os 4 stubs liberados (5500, 12400F, 12600KF, 14400F) + 9700X + 5700X batem com performance_data.py.
"""
from __future__ import annotations

import json
import statistics
from pathlib import Path

from seed.crown_reis import is_part_eligible
from seed.performance_data import CPU_CALIBRATION, CPU_CALIBRATION_GRADE

DATASET_PATH = Path(__file__).resolve().parent.parent / "seed" / "cpu_calibration_dataset.json"
ANCHOR = "cpu-r7-9800x3d"


def _load_dataset() -> dict:
    return json.loads(DATASET_PATH.read_text(encoding="utf-8"))


def test_dataset_ratios_and_factors_are_rederivable_from_raw():
    ds = _load_dataset()
    benches = ds["benches"]
    cpus = ds["cpus"]

    # 1. Re-deriva razoes internas das bancadas ancoradas
    re_ratios: dict[str, dict[str, float]] = {}
    for b, meta in benches.items():
        if meta["has_anchor"]:
            anc_raw = cpus[ANCHOR]["raw_by_bench"][b]
            re_ratios[b] = {
                sku: rec["raw_by_bench"][b] / anc_raw
                for sku, rec in cpus.items()
                if b in rec["raw_by_bench"]
            }

    # 2. Re-deriva pontes das bancadas sem ancora
    for b, meta in benches.items():
        if not meta["has_anchor"]:
            tgt = meta["bridge_target_bench"]
            shared = sorted(
                sku for sku, rec in cpus.items()
                if b in rec["raw_by_bench"] and sku in re_ratios[tgt]
            )
            assert shared == meta["bridge_shared_cpus"]
            k = statistics.median(re_ratios[tgt][s] / cpus[s]["raw_by_bench"][b] for s in shared)
            assert abs(k - meta["bridge_scale_k"]) < 1e-7
            re_ratios[b] = {
                sku: rec["raw_by_bench"][b] * k
                for sku, rec in cpus.items()
                if b in rec["raw_by_bench"]
            }

    # 3. Confere cada CPU gravada contra a re-derivacao
    rank = ds["methodology_rank"]
    for sku, rec in cpus.items():
        for b, stored_ratio in rec["ratio_by_bench"].items():
            assert abs(re_ratios[b][sku] - stored_ratio) < 1e-5, f"{sku}@{b}"
        best_bench = next(b for b in rank if b in rec["ratio_by_bench"])
        assert rec["source_bench"] == best_bench
        assert rec["factor_final"] == round(re_ratios[best_bench][sku], 2)


def test_equivalence_pairs_are_rederivable():
    ds = _load_dataset()
    cpus = ds["cpus"]
    tol = ds["equivalence_tolerance_pct"] / 100.0
    for pair in ds["equivalence_pairs"]:
        bA, bB = pair["bench_a"], pair["bench_b"]
        shared = sorted(
            sku for sku, rec in cpus.items()
            if bA in rec["ratio_by_bench"] and bB in rec["ratio_by_bench"]
        )
        assert shared == pair["shared_cpus"]
        med = statistics.median(
            cpus[s]["ratio_by_bench"][bB] / cpus[s]["ratio_by_bench"][bA]
            for s in shared
        )
        assert abs(med - pair["median_drift"]) < 1e-5
        assert pair["equivalent_within_5pct"] is (abs(med - 1.0) <= tol)


def test_only_grades_a_and_b_enter_cpu_calibration_and_crown():
    ds = _load_dataset()
    # Todas as CPUs em CPU_CALIBRATION devem ter grau A ou B
    assert set(CPU_CALIBRATION.keys()) == set(CPU_CALIBRATION_GRADE.keys())
    for sku, grade in CPU_CALIBRATION_GRADE.items():
        assert grade in ("A", "B"), f"{sku} tem grau invalido {grade}"

    # Os 4 stubs + 9700X + 5700X batem exatamente com o dataset
    new_calibrated = (
        "cpu-r5-5500",
        "cpu-i5-12400f",
        "cpu-i5-12600kf",
        "cpu-i5-14400f",
        "cpu-r7-9700x",
        "cpu-r7-5700x",
    )
    valid_specs = {"socket": "AM4", "tdp_w": 65}
    for sku in new_calibrated:
        assert sku in CPU_CALIBRATION
        assert CPU_CALIBRATION[sku][0] == ds["cpus"][sku]["factor_final"]
        assert CPU_CALIBRATION_GRADE[sku] == ds["cpus"][sku]["grade"]
        assert is_part_eligible("cpu", sku, valid_specs) is True

    # CPUs sem calibracao A/B (13400F, 5700X3D) continuam bloqueadas no crown
    assert is_part_eligible("cpu", "cpu-i5-13400f", {"socket": "LGA1700", "tdp_w": 65}) is False
    assert is_part_eligible("cpu", "cpu-r7-5700x3d", {"socket": "AM4", "tdp_w": 105}) is False


def test_grade_c_is_rejected_by_crown(monkeypatch):
    import seed.crown_reis as C
    monkeypatch.setitem(C.CPU_CALIBRATION, "cpu-grade-c-test", (0.50, "mock C", 0))
    monkeypatch.setitem(C.CPU_CALIBRATION_GRADE, "cpu-grade-c-test", "C")
    assert is_part_eligible("cpu", "cpu-grade-c-test", {"socket": "AM4", "tdp_w": 65}) is False


def test_individual_divergence_flags_match_rule_3():
    ds = _load_dataset()
    tol = ds["equivalence_tolerance_pct"] / 100.0
    rank = ds["methodology_rank"]
    pair_map = {
        (p["bench_a"], p["bench_b"]): (p["median_drift"], p["equivalent_within_5pct"])
        for p in ds["equivalence_pairs"]
    }
    for sku, rec in ds["cpus"].items():
        present = [b for b in rank if b in rec["ratio_by_bench"]]
        max_div = 0.0
        for i in range(len(present)):
            for j in range(i + 1, len(present)):
                bA, bB = present[i], present[j]
                vA, vB = rec["ratio_by_bench"][bA], rec["ratio_by_bench"][bB]
                med, eq = pair_map[(bA, bB)]
                vB_corr = vB / med if eq else vB
                max_div = max(max_div, abs(vB_corr - vA) / vA)
        assert rec["divergence_flag"] is (max_div > tol), f"{sku}: max_div={max_div:.4f}"
        if rec["divergence_flag"]:
            assert rec["source_bench"] == present[0]

