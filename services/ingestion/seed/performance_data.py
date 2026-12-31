"""Performance & FPS estimate seed — Rei do FPS.

INTEGRITY CONTRACT (non-negotiable, per project rules):
- We NEVER claim FPS was *measured* on hardware. Every ``fps_estimates`` row
  is produced by the documented anchor+scale method and labelled
  ``method='anchor_scale'`` with a confidence band.
- ``performance_index`` carries an explicit source, source_url, source_date
  and confidence so every number is auditable.

Method (cold-start strategy #1 — âncora + escala, com gargalo):
    gpu_limit = gpu_1080p_aggregate_fps * game_demand_factor * res_scale
    cpu_limit = anchor_gpu_1080p_aggregate_fps * game_demand_factor * cpu_scale_factor
    fps       = min(gpu_limit, cpu_limit, engine_fps_cap)

The CPU factor comes from Tom's Hardware's CPU hierarchy, measured with an
RTX 5090 at 1080p — i.e. the CPU-BOUND ceiling. Until 2026-11-18 it was
multiplied into every row, so a GPU-bound card (RTX 4060, RX 6600) was cut by
the CPU factor as if it were the bottleneck: the cheap tronos came out ~40%
below reality and the R$ 8k build always won. Now the CPU only caps FPS when
it is actually the limit (the ceiling it reaches on the fastest GPU), and the
resolution scale only applies to the GPU side (the CPU ceiling doesn't drop
with resolution).

The aggregate 1080p signal is sourced. The per-game demand factors, CPU
scale factors, and resolution scale are all calibrated against real data
where a source exists (see GAME_CALIBRATION / CPU_CALIBRATION / RES_SCALE
below) and fall back to HEURISTIC priors otherwise — every row's ``sources``
says which, with a confidence band that narrows for calibrated entries (or
widens, if the real data shows more spread than assumed — see RES_SCALE's
4K note) and stays at the full ±18% baseline for heuristic ones. They are
the seed for the crowdsourced calibration loop (strategy #3), not a claim
of precision.
"""
from __future__ import annotations

from datetime import date
import json
from pathlib import Path

from .catalog_data import GPUS, CPUS

# ---------------------------------------------------------------------------
# Sourcing metadata (auditable)
# ---------------------------------------------------------------------------
# Recalibrado 2026-08-13 contra Tom's Hardware GPU Benchmarks Hierarchy 2026
# (atualizado 24/06/2026): geometric mean de 11 jogos em 1080p Ultra, MESMA
# bancada (Ryzen 7 9800X3D) pra toda placa testada — elimina o problema que
# matou a tentativa de calibrar por jogo individual via busca (CPU diferente
# por fonte inflava/reduzia o número sem relação com a GPU). Substitui
# thepcbottleneckcalculator.com (metodologia não documentada publicamente)
# como fonte do sinal agregado — os dois concordavam na maioria das placas,
# a maior divergência foi a RX 9070 XT (subestimada em ~20 pontos na fonte
# antiga). Cobre 17 das 20 GPUs do catálogo (as que estão em GPUS, ver
# catalog_data.py); as 3 fora do seed (5050/9070-gre/9050 — divergência
# pré-existente, ver auditoria do wizard 2026-08-12) foram atualizadas à parte
# no banco, exceto a 9050, que a Tom's Hardware não testou ainda.
PERF_SOURCE = "Tom's Hardware — GPU Benchmarks Hierarchy 2026 (11-game 1080p Ultra geomean, fixed Ryzen 7 9800X3D rig)"
PERF_SOURCE_URL = "https://www.tomshardware.com/reviews/gpu-hierarchy,4388.html"
PERF_SOURCE_DATE = date(2026, 6, 24)
PERF_CONFIDENCE = 0.85  # single fixed-rig methodology, não mais agregador de metodologia não documentada

ANCHOR_GPU_SKU = "gpu-rtx-5090"  # index 100

# ---------------------------------------------------------------------------
# Games — GameSlug (must match web types.ts) → demand factor vs the aggregate
# 1080p signal, and an optional hard engine FPS cap.
# Factor > 1: lighter than average (esports); < 1: heavier (AAA).
#
# 5 of these (cs2, apex-legends, fortnite, cyberpunk-2077, gta-v) were
# recalibrated 2026-08-13 against Tom's Hardware's individual game charts
# (same page/rig as PERF_SOURCE — see the "GPU BENCHMARKS: INDIVIDUAL GAME
# CHARTS" section, 1080p gallery). Method: per game, read each current-gen
# GPU's real FPS off the chart, divide by that GPU's 11-game raster
# aggregate (img_02 in the sourcing set, matches fps_1080p_agg's source),
# average the ratio across ~15 GPUs. Apex Legends' saturated cards (RTX 5070
# Ti/5090/etc. all pinned near the 300 cap) were excluded from the average —
# only uncapped mid/low cards give a real ratio there. GTA V Enhanced only
# has an RT chart on Tom's Hardware (no pure-raster entry) and its ranking
# is visibly non-monotonic by GPU tier (RTX 5080 beats the 5090) — i.e. it's
# CPU-bound on their Ryzen 7 9800X3D rig at 1080p, so its factor carries more
# noise than the other four; kept anyway since it's still real measured data,
# not a guess. The other 8 games have no Tom's Hardware equivalent and
# remain heuristic priors, flagged as such in every row's ``sources``.
# ---------------------------------------------------------------------------
GAMES = [
    # slug,                    demand_factor, engine_fps_cap
    ("cs2",                    3.8,  None),   # was 1.9 (heuristic) — real data ~2x higher
    ("valorant",               7.45, None),   # was 2.6 (heuristic) — ComputerBase UE5 test, see GAME_CALIBRATION
    ("league-of-legends",      3.0,  None),
    ("fortnite",               1.0,  None),   # was 1.4 (heuristic)
    ("apex-legends",           2.8,  300),    # was 1.5 (heuristic); cap confirmed by real data
    ("call-of-duty-warzone",   1.1,  None),
    ("gta-v",                  0.95, None),   # was 1.6 (heuristic); noisy/CPU-bound source, see note above
    ("minecraft",              1.7,  None),
    ("the-sims-4",             2.2,  None),
    ("hogwarts-legacy",        0.75, None),
    ("rdr2",                   0.85, None),
    ("cyberpunk-2077",         0.8,  None),   # was 0.60 (heuristic)
    ("elden-ring",             1.0,  60),    # hard-capped at 60 FPS by the engine
]

# ---------------------------------------------------------------------------
# CPU scale factor at 1080p by gaming tier. At 1080p the CPU is a real
# bottleneck, hence the spread. Flagship X3D = reference (1.0). Fallback for
# any sku not covered by CPU_CALIBRATION below (no real data found).
# ---------------------------------------------------------------------------
CPU_TIER_FACTOR = {
    "flagship": 1.00,
    "high":     0.96,
    "mid":      0.92,
    "budget":   0.86,
}

CPU_PERF_SOURCE_URL = "https://www.tomshardware.com/reviews/cpu-hierarchy,4312.html"

# Direct per-CPU overrides, calibrated 2026-08-13 against Tom's Hardware's own
# CPU Benchmarks Hierarchy 2026 (Gaming CPU Benchmarks Rankings — RTX 5090 FE,
# 17-game 1080p geomean, every CPU on ONE fixed GPU: the CPU-side mirror of
# the GPU-hierarchy calibration, same publisher/methodology discipline) and
# expanded 2026-12-26 with the multibench dataset (seed/cpu_calibration_dataset.json).
# Falls back to CPU_TIER_FACTOR for any sku not listed here (e.g. cpu-i5-13400f,
# absent from all audited benches, stays excluded from the crown).
#
# cpu-r7-9800x3d/cpu-r7-7800x3d are read straight off that table (97.0% /
# 85.6%), normalized so 9800X3D=1.00 — consistent with fps_1080p_agg's own
# anchor, since 9800X3D is literally the GPU-hierarchy's test rig, not a
# second independent anchor.
#
# cpu-i5-14600kf has no own listing; the 14600K (same cores/clocks, KF just
# drops the iGPU — a well-documented zero-difference-in-gaming substitution)
# is used as a same-table proxy: 72.8% / 97.0%.
#
# cpu-r5-7600 and cpu-r5-5600 aren't on the 2026 (RTX 5090/Zen5-era) table at
# all — bridged from Tom's Hardware's own SEPARATE 2020-2022 legacy CPU table
# (different GPU/game suite) via the one CPU present on BOTH tables
# (i9-13900K: 76.8% on the 2026 table vs 100% — its own anchor — on the
# legacy table), a x0.768 normalization factor. Cross-checked against two
# other CPUs present on both tables (13600K, 13700K): the bridged value lands
# within ~2 points of their real 2026-table score, so the bridge is trusted
# within that error band — reflected in a smaller confidence tightening than
# the direct reads. cpu-r5-5600 itself isn't on the legacy table either; its
# close sibling 5600X (slightly higher boost clock) is used as the nearest
# proxy, so it's a mild upper-bound estimate stacked on top of the bridge,
# not a direct reading — smallest confidence tightening of the five.
CPU_CALIBRATION = {
    "cpu-r7-9800x3d": (
        1.00,
        "Tom's Hardware CPU Benchmarks Hierarchy 2026, Gaming CPU Benchmarks Rankings — "
        "anchor: this is the exact CPU used as the GPU-hierarchy's test rig.",
        0,
    ),
    "cpu-r7-7800x3d": (
        0.88,
        "Tom's Hardware CPU Benchmarks Hierarchy 2026, Gaming CPU Benchmarks Rankings — "
        "85.6% vs 9800X3D's 97.0%, both read directly off the same table.",
        -4,
    ),
    "cpu-i5-14600kf": (
        0.75,
        "Tom's Hardware CPU Benchmarks Hierarchy 2026 — no direct 14600KF listing; "
        "the 14600K (identical cores/clocks, KF just drops the iGPU) used as a "
        "same-table proxy — 72.8% vs 9800X3D's 97.0%.",
        -3,
    ),
    "cpu-r5-7600": (
        0.63,
        "No 2026-table listing. Bridged from Tom's Hardware's separate 2020-2022 "
        "legacy CPU table (79.74%, different GPU/game suite) via the i9-13900K "
        "datapoint present on both tables (x0.768 normalization). Cross-checked "
        "within ~2 points against two other shared CPUs (13600K, 13700K).",
        -2,
    ),
    "cpu-r5-5600": (
        0.53,
        "Same legacy-table bridge as the 7600, but the 5600 itself isn't listed "
        "there either — its sibling 5600X (slightly higher boost clock) used as "
        "the nearest proxy, so this is a mild upper-bound estimate, not a direct "
        "reading.",
        -1,
    ),
    # --- Dataset próprio multibancada v2.0 (2026-12-26, seed/cpu_calibration_dataset.json) ---
    # Regras: normalização interna pela âncora Ryzen 7 9800X3D na própria bancada;
    # equivalência medida por mediana das razões-entre-razões (±5%); somente graus A e B
    # entram em CPU_CALIBRATION e no crown (grau C fica apenas como referência no dataset).
    "cpu-i5-12600kf": (
        0.63,
        "[Grau A] Dataset multibancada v2.0 — ComputerBase 92391/seite-2 (2025-05-08, "
        "RTX 5090 FE, 720p, média geométrica 17 jogos): razão direta 100 / 159 FPS vs "
        "âncora Ryzen 7 9800X3D na própria bancada (deriva ComputerBase↔Tom's +1,20%, equivalente).",
        -4,
    ),
    "cpu-i5-14400f": (
        0.58,
        "[Grau A] Dataset multibancada v2.0 — ComputerBase 92391/seite-2 (2025-05-08, "
        "RTX 5090 FE, 720p, média geométrica 17 jogos): razão direta 92 / 159 FPS vs "
        "âncora Ryzen 7 9800X3D na própria bancada (cross-check PCGH: 0,57, diff 1,8%).",
        -4,
    ),
    "cpu-r7-9700x": (
        0.78,
        "[Grau A] Dataset multibancada v2.0 — ComputerBase 92391/seite-2 (2025-05-08, "
        "RTX 5090 FE, 720p, média geométrica 17 jogos): razão direta 124 / 159 FPS vs "
        "âncora Ryzen 7 9800X3D na própria bancada (cross-check PCGH: 0,76, diff 2,2%).",
        -4,
    ),
    "cpu-r5-5500": (
        0.49,
        "[Grau B] Dataset multibancada v2.0 — TechSpot/HUB review/3079 (2026-01-13, "
        "RTX 5090, 1080p Medium, média geométrica 14 jogos): 116 FPS via 1 ponte de "
        "equivalência para ComputerBase 92391 (k=0,0042474, âncora implícita 235,44 FPS; "
        "cross-check TechSpot 3073: 0,50, diff 1,7%).",
        -2,
    ),
    "cpu-i5-12400f": (
        0.61,
        "[Grau B] Dataset multibancada v2.0 — TechSpot/HUB review/3079 (2026-01-13, "
        "RTX 5090, 1080p Medium, média geométrica 14 jogos): 143 FPS [DDR5] via 1 ponte de "
        "equivalência para ComputerBase 92391 (paridade DDR5 com LGA1700; cross-check "
        "TechSpot 3073: 0,59, diff 2,4%; [DDR4]=117 FPS registrado no dataset).",
        -2,
    ),
    "cpu-r7-5700x": (
        0.61,
        "[Grau B] Dataset multibancada v2.0 — TechSpot/HUB review/3079 (2026-01-13, "
        "RTX 5090, 1080p Medium, média geométrica 14 jogos): 143 FPS via 1 ponte de "
        "equivalência para ComputerBase 92391 (divergência >5% vs PCGH 0,53 sinalizada "
        "no dataset; prevalece TechSpot 3079 por força metodológica).",
        -2,
    ),
}

# Grau de confiança por SKU calibrado (somente A e B podem coroar; C nunca entra).
CPU_CALIBRATION_GRADE: dict[str, str] = {
    "cpu-r7-9800x3d": "A",
    "cpu-r7-7800x3d": "A",
    "cpu-i5-14600kf": "A",
    "cpu-r5-7600":    "B",
    "cpu-r5-5600":    "B",
    "cpu-i5-12600kf": "A",
    "cpu-i5-14400f":  "A",
    "cpu-r7-9700x":   "A",
    "cpu-r5-5500":    "B",
    "cpu-i5-12400f":  "B",
    "cpu-r7-5700x":   "B",
}

def _load_multibench_source_urls() -> dict[str, str]:
    """Deriva as URLs de fonte das CPUs multibancada a partir do dataset JSON
    (evita duplicar URLs manualmente entre o JSON e performance_data.py)."""
    ds_path = Path(__file__).resolve().parent / "cpu_calibration_dataset.json"
    ds = json.loads(ds_path.read_text(encoding="utf-8"))
    benches = ds["benches"]
    toms_legacy = {"cpu-r7-9800x3d", "cpu-r7-7800x3d", "cpu-i5-14600kf", "cpu-r5-7600", "cpu-r5-5600"}
    return {
        sku: benches[rec["source_bench"]]["url"]
        for sku, rec in ds["cpus"].items()
        if sku in CPU_CALIBRATION and sku not in toms_legacy
    }


CPU_CALIBRATION_SOURCE_URL: dict[str, str] = _load_multibench_source_urls()


def _load_gpu_calibration_grades() -> dict[str, str]:
    """Grau de confianca de FPS por GPU (dataset multibancada da onda).
    Grau C nunca entra em coroa."""
    ds_path = Path(__file__).resolve().parent / "gpu_calibration_dataset.json"
    if not ds_path.exists():
        return {}
    ds = json.loads(ds_path.read_text(encoding="utf-8"))
    return {sku: rec["grade"] for sku, rec in ds.get("gpus", {}).items() if rec.get("grade")}


GPU_CALIBRATION_GRADE: dict[str, str] = _load_gpu_calibration_grades()

# Every CPU in the catalog gets FPS rows (scaled by its tier factor), so any
# build's CPU has real estimates — no tier-mapping hack downstream.
FPS_MATRIX_CPUS = [row[0] for row in CPUS]

# Base confidence band at 1080p, applied to every row before the per-game/
# per-CPU/per-resolution deltas above. Drives fps_low_1pct too
# (fps_low_1pct = fps * (1 - band/100)), so this number does double duty:
# it's both "how far below average is the '1% low'" AND "how uncertain is
# our anchor+scale estimate."
#
# Calibrated 2026-08-13 against real "1% Low" bars on the SAME Tom's
# Hardware chart used for fps_1080p_agg ("11 Game Rasterization Geomean",
# 1080p Ultra — the chart shows both an Average bar and a 1% Low bar per
# GPU). That "1% Low" is a genuine, measured frame-time-consistency metric
# (not a guess), which is exactly what fps_low_1pct is supposed to
# represent — the most directly-grounded of all the calibrations done this
# session, since there's no proxy or bridge involved, just a straight
# reading. Method: (1 - 1%low/average) per GPU, averaged.
#
# Coverage caveat: that chart only covers "current-gen" GPUs (Tom's
# Hardware's own scoping, for chart readability), so only 9 of our 19
# catalog GPUs appear in it (gpu-rtx-5090/5080/5070-ti/5070/5060-ti/5060,
# gpu-rx-9070-xt, gpu-rtx-5050, gpu-rx-9070-gre). The other 10 (older-gen
# RTX 40/30-series and RX 7000/6000-series) fall back to this same
# calibrated average as the best available estimate, not a per-GPU
# measurement — same honest limitation as PERF_CONFIDENCE's single flat
# score.
#
# Result: mean 22.16% across the 9 covered GPUs (was 18.0 heuristic — the
# old guess UNDERSTATED real variance by ~4 points). Real spread is ~13% of
# the mean (17.1% to 28.9%); the high outlier is gpu-rtx-5090 itself — makes
# sense, flagship cards pushing very high frame rates show proportionally
# more frame-time noise than mid-range, GPU-bound cards. Kept in the average
# as real data, not excluded.
#
# NOT recalibrated by this: the "confidence in our anchor+scale METHOD"
# meaning of this same number. That would need real crowdsourced FPS
# submissions compared against our predictions, which don't exist yet
# (is_crowdsourced is still 0 rows across the table). This calibration only
# grounds the "1% low" half of the number's double duty.
CONFIDENCE_BAND_PCT = 22.0


def _gpu_by_sku() -> dict[str, dict]:
    out = {}
    for sku, name, brand, tdp, length, vram, bus, fps, *_ in GPUS:
        out[sku] = {"name": name, "fps_1080p_agg": fps}
    return out


def _cpu_by_sku() -> dict[str, dict]:
    out = {}
    for sku, name, brand, socket, tdp, cores, threads, igpu, tier in CPUS:
        out[sku] = {"name": name, "tier": tier}
    return out


def build_performance_index() -> list[dict]:
    """One gaming_1080p index row per GPU, normalized to the anchor = 100."""
    gpus = _gpu_by_sku()
    anchor_fps = gpus[ANCHOR_GPU_SKU]["fps_1080p_agg"]
    rows: list[dict] = []
    for sku, g in gpus.items():
        index_value = round(g["fps_1080p_agg"] / anchor_fps * 100.0, 2)
        rows.append({
            "product_sku": sku,
            "benchmark_type": "gaming_1080p",
            "index_value": index_value,
            "anchor_product_sku": ANCHOR_GPU_SKU,
            "source": PERF_SOURCE,
            "source_url": PERF_SOURCE_URL,
            "source_date": PERF_SOURCE_DATE,
            "confidence": PERF_CONFIDENCE,
            "notes": "Normalized aggregate 1080p high/ultra FPS. Recalibrate against TechPowerUp relative-performance on next data pull.",
        })
    return rows


# resolution -> (fps multiplier vs 1080p, confidence band %). Higher res = more
# GPU-bound and more uncertain, so the band widens.
#
# Calibrated 2026-08-13 against the SAME Tom's Hardware raster table used for
# fps_1080p_agg (PERF_SOURCE_URL) — that table already reports 1080p/1440p/4K
# Ultra FPS per GPU in one row, so no new source was needed. Method: for the
# 19 GPUs with real fps_1080p_agg coverage (17 catalog + 2 orphans, gpu-rx-9050
# excluded — untested by Tom's Hardware), computed fps_1440p/fps_1080p and
# fps_4k/fps_1080p per GPU, averaged both ratios across all 19.
#
# 1440p: measured mean 0.704 (barely moved from the old 0.68 heuristic — it
# was already a good guess). Real per-GPU spread is ~10% of the mean (~6%
# excluding the one outlier below), so the confidence band only tightens
# slightly (+4 -> +3).
#
# 4K: measured mean 0.369, notably LOWER than the old 0.42 heuristic (the
# heuristic overestimated 4K performance by ~12%). Real per-GPU spread here
# is much larger — ~23% of the mean — because several 8GB-VRAM cards
# (RTX 4060 Ti 8GB, RTX 5060 Ti 8GB, RTX 3070 Ti) fall off a capacity cliff at
# 4K that a flat multiplier can't see. So even though the base number is now
# measured instead of guessed, the confidence band WIDENS (+7 -> +12) to
# honestly reflect that a single flat 4K scalar is less reliable than 1440p's,
# not more.
#
# KNOWN OUTLIER (not corrected, flagged): gpu-rx-6600's real 1440p ratio is
# 0.478 — far below every other GPU in the sample (next-lowest is 0.65) — a
# known weakness of that card (RDNA2, narrow memory bus) scaling worse than
# its raw tier would suggest. Included in the average as real catalog data,
# not excluded as a cherry-pick; it's the main reason the 1440p band isn't
# tightened further than +3.
RES_SCALE = {
    "1080p": (1.00, CONFIDENCE_BAND_PCT),
    "1440p": (0.70, CONFIDENCE_BAND_PCT + 3),   # was 0.68 heuristic
    "4k":    (0.37, CONFIDENCE_BAND_PCT + 12),  # was 0.42 heuristic — overestimated
}

RES_CALIBRATION_NOTE = {
    "1440p": (
        "Resolution scale calibrated 2026-08-13: fps_1440p/fps_1080p averaged "
        "across the 19 GPUs with real Tom's Hardware coverage (same raster "
        "table as fps_1080p_agg). One real outlier (RX 6600, narrow memory "
        "bus) scales notably worse than the rest and widens the observed "
        "spread; kept in the average rather than excluded."
    ),
    "4k": (
        "Resolution scale calibrated 2026-08-13: fps_4k/fps_1080p averaged "
        "across the 19 GPUs with real Tom's Hardware coverage (same raster "
        "table as fps_1080p_agg) — corrected down from the old 0.42 "
        "heuristic. Real per-GPU spread is large (~23%) because several "
        "8GB-VRAM cards hit a capacity cliff at 4K that a flat multiplier "
        "can't capture, hence the wider confidence band."
    ),
}

# Per-game demand_factor sourcing, for the 5 games recalibrated 2026-08-13
# against Tom's Hardware's individual game charts (see the GAMES comment
# above for method). Slugs not listed here still use the plain heuristic
# note and the full CONFIDENCE_BAND_PCT. band_delta tightens the confidence
# band for calibrated games (real per-game data narrows the uncertainty);
# gta-v gets a smaller tightening since its source chart is CPU-bound/noisy.
GAME_CALIBRATION = {
    "valorant": (
        "ComputerBase, 'Valorant mit Unreal Engine 5 im Benchmark-Test' (05/08/2025, after the "
        "29/07/2025 UE5 switch): 16 GPUs on ONE rig (Ryzen 7 9800X3D, DDR5-6000), max details + "
        "4xMSAA, 20 s sequence on Icebox. Factor = WQHD avg FPS / (fps_1080p_agg x RES_SCALE 1440p "
        "0.70), averaged over the 11 catalog GPUs tested (spread ~4%; 4K cross-check gives 7.48). "
        "Measured at 1440p and extrapolated to 1080p; a test sequence, real matches can run lower; "
        "RDNA 4 runs notably slower in this game per the authors (kept in the average, ~0.5% effect).",
        -2,
    ),
    "cs2": (
        "Tom's Hardware individual game chart (Counter-Strike 2, DX11, High) — "
        "avg. ratio to the 11-game raster aggregate across 15 current-gen GPUs.",
        -6,
    ),
    "apex-legends": (
        "Tom's Hardware individual game chart (Apex Legends, DX12, Very High) — "
        "engine-capped GPUs (saturated near 300 FPS) excluded from the ratio average.",
        -6,
    ),
    "fortnite": (
        "Tom's Hardware individual game chart (Fortnite, DX12, High Lumen+Nanite) — "
        "avg. ratio to the 11-game raster aggregate across 15 current-gen GPUs.",
        -6,
    ),
    "cyberpunk-2077": (
        "Tom's Hardware individual game chart (Cyberpunk 2077, DX12, Ultra, no RT) — "
        "avg. ratio to the 11-game raster aggregate across 15 current-gen GPUs.",
        -6,
    ),
    "gta-v": (
        "Tom's Hardware individual game chart (GTA V Enhanced, DXR, Maximum RT — "
        "only RT chart exists for this title). Ranking is non-monotonic by GPU tier "
        "(CPU-bound at 1080p on their rig), so this factor is noisier than the other four.",
        -2,
    ),
}


def _cpu_factor_and_sources(cpu_sku: str, tier: str) -> tuple[float, list[str], int]:
    """CPU 1080p scale factor + its sourcing, preferring a real per-CPU
    calibration over the tier heuristic when one exists."""
    if cpu_sku in CPU_CALIBRATION:
        factor, note, band_delta = CPU_CALIBRATION[cpu_sku]
        src_url = CPU_CALIBRATION_SOURCE_URL.get(cpu_sku, CPU_PERF_SOURCE_URL)
        return factor, [src_url, note], band_delta
    return (
        CPU_TIER_FACTOR[tier],
        ["per-CPU-tier factor: heuristic prior pending real-data calibration"],
        0,
    )


BOTTLENECK_NOTE = (
    "bottleneck model (2026-11-18): fps = min(GPU limit = gpu_agg x game x res, "
    "CPU ceiling = RTX 5090 agg x game x cpu_factor, engine cap)"
)


def estimate_fps(
    gpu_agg: float,
    anchor_agg: float,
    demand: float,
    cpu_factor: float,
    res_mult: float,
    cap: float | None = None,
) -> float:
    """FPS estimate for one GPU x CPU x game x resolution — the single formula.

    The GPU side scales with resolution; the CPU ceiling (what this CPU delivers
    when paired with the anchor GPU, the scenario its factor was measured in)
    does not. Whichever is lower wins, then the engine cap applies.
    """
    gpu_limit = gpu_agg * demand * res_mult
    cpu_limit = anchor_agg * demand * cpu_factor
    fps = min(gpu_limit, cpu_limit)
    if cap is not None:
        fps = min(fps, cap)
    return fps


def build_fps_estimates() -> list[dict]:
    """Anchor+scale FPS matrix: GPU x game x representative CPU x resolution, high preset."""
    gpus = _gpu_by_sku()
    cpus = _cpu_by_sku()
    anchor_agg = gpus[ANCHOR_GPU_SKU]["fps_1080p_agg"]
    rows: list[dict] = []
    for gpu_sku, g in gpus.items():
        base = g["fps_1080p_agg"]
        for game_slug, demand, cap in GAMES:
            calibration_note, game_band_delta = GAME_CALIBRATION.get(
                game_slug,
                ("per-game demand: heuristic prior pending real-data calibration", 0),
            )
            for cpu_sku in FPS_MATRIX_CPUS:
                tier = cpus[cpu_sku]["tier"]
                cpu_factor, cpu_sources, cpu_band_delta = _cpu_factor_and_sources(cpu_sku, tier)
                for resolution, (res_mult, base_band) in RES_SCALE.items():
                    band = base_band + game_band_delta + cpu_band_delta
                    fps = round(estimate_fps(base, anchor_agg, demand, cpu_factor, res_mult, cap), 1)
                    fps_low = round(fps * (1 - band / 100.0), 1)
                    res_note = RES_CALIBRATION_NOTE.get(resolution)
                    rows.append({
                        "cpu_sku": cpu_sku,
                        "gpu_sku": gpu_sku,
                        "game_slug": game_slug,
                        "resolution": resolution,
                        "preset": "high",
                        "fps_estimate": fps,
                        "fps_low_1pct": fps_low,
                        "confidence_band_pct": band,
                        "method": "anchor_scale",
                        "sources": [
                            PERF_SOURCE_URL,
                            BOTTLENECK_NOTE,
                            calibration_note,
                        ] + cpu_sources + ([res_note] if res_note else []),
                        "is_crowdsourced": False,
                    })
    return rows
