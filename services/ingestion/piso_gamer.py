"""Piso Gamer v1 — derivado da ancora gpu-rx-580-2304sp (nunca digitado a mao).

Regras (decisao do Helio em 30/12/2026):
- A ancora ``gpu-rx-580-2304sp`` define o limite minimo de "PC gamer" (``piso_gamer_v1``).
- O limiar e calculado a partir do dataset (media geometrica da suite de 5 jogos em
  1080p: cs2, valorant, fortnite, cyberpunk-2077, rdr2).
- Trocou o FPS da ancora ou da placa, a flag (``acima_do_piso`` / ``abaixo_do_piso``)
  acompanha automaticamente.
- APUs usam ``igpu_fps_1080p_agg`` na mesma comparacao e recebem o rotulo
  ``Base para upgrade`` (nunca ``gamer``).
- A ``gpu-rx-580-2048sp`` nasce ``abaixo_do_piso`` por construcao (24 < 30 agg).
"""
from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Optional

from fps_math import geomean
from seed.performance_data import ANCHOR_GPU_SKU, GAMES, estimate_fps

PISO_GAMER_VERSION = "piso_gamer_v1"
PISO_GAMER_ANCHOR_SKU = "gpu-rx-580-2304sp"
PISO_GAMER_SUITE: tuple[str, ...] = (
    "cs2",
    "valorant",
    "fortnite",
    "cyberpunk-2077",
    "rdr2",
)
# CPU sem gargalo (mesma referencia do catalogo GPU em 1080p: Ryzen 7 9800X3D)
PISO_GAMER_REF_CPU_FACTOR = 1.0

_GPU_DATASET_PATH = Path(__file__).resolve().parent / "seed" / "gpu_calibration_dataset.json"
_GAME_MAP = {slug: (demand, cap) for slug, demand, cap in GAMES}


def is_piso_gamer_enabled() -> bool:
    """Feature flag desligada por padrao; liga apos aprovacao da etapa."""
    return os.environ.get("FEATURE_PISO_GAMER", "false").strip().lower() in (
        "1",
        "true",
        "yes",
        "on",
    )


def _load_gpu_dataset() -> dict:
    return json.loads(_GPU_DATASET_PATH.read_text(encoding="utf-8"))


def get_anchor_gpu_agg(anchor_sku: str = ANCHOR_GPU_SKU) -> float:
    ds = _load_gpu_dataset()
    if anchor_sku == ds.get("anchor_gpu"):
        return float(ds["anchor_fps_1080p_agg"])
    return 204.0


def suite_geomean_1080p(
    fps_1080p_agg: float,
    anchor_agg: float = 204.0,
    suite: tuple[str, ...] = PISO_GAMER_SUITE,
) -> float:
    """Media geometrica em 1080p da suite de 5 jogos usando ``estimate_fps``."""
    if not fps_1080p_agg or fps_1080p_agg <= 0:
        return 0.0
    vals = []
    for slug in suite:
        demand, cap = _GAME_MAP[slug]
        vals.append(
            estimate_fps(
                gpu_agg=float(fps_1080p_agg),
                anchor_agg=float(anchor_agg),
                demand=demand,
                cpu_factor=PISO_GAMER_REF_CPU_FACTOR,
                res_mult=1.0,
                cap=cap,
            )
        )
    return round(geomean(vals), 2)


def get_piso_threshold_fps(
    anchor_piso_agg: Optional[float] = None,
    anchor_agg: float = 204.0,
) -> float:
    """Deriva o FPS de corte (media da suite de 5 jogos em 1080p) da ancora."""
    if anchor_piso_agg is None:
        ds = _load_gpu_dataset()
        anchor_piso_agg = float(ds["gpus"][PISO_GAMER_ANCHOR_SKU]["fps_1080p_agg"])
    return suite_geomean_1080p(anchor_piso_agg, anchor_agg=anchor_agg)


def classify_gpu_piso(
    fps_1080p_agg: Optional[float],
    threshold_fps: Optional[float] = None,
    anchor_agg: float = 204.0,
) -> dict:
    """Classifica uma GPU contra ``piso_gamer_v1`` a partir do FPS do dataset."""
    thr = threshold_fps if threshold_fps is not None else get_piso_threshold_fps(anchor_agg=anchor_agg)
    if fps_1080p_agg is None or float(fps_1080p_agg) <= 0:
        return {
            "version": PISO_GAMER_VERSION,
            "anchor_sku": PISO_GAMER_ANCHOR_SKU,
            "threshold_fps": thr,
            "suite_fps": None,
            "status": "sem_dados",
            "ratio": None,
            "label": "FPS pendente",
            "gamer_eligible": False,
        }
    suite_fps = suite_geomean_1080p(float(fps_1080p_agg), anchor_agg=anchor_agg)
    above = suite_fps >= thr
    return {
        "version": PISO_GAMER_VERSION,
        "anchor_sku": PISO_GAMER_ANCHOR_SKU,
        "threshold_fps": thr,
        "suite_fps": suite_fps,
        "status": "acima_do_piso" if above else "abaixo_do_piso",
        "ratio": round(suite_fps / thr, 3) if thr > 0 else None,
        "label": "Acima do Piso Gamer" if above else "Abaixo do Piso Gamer",
        "gamer_eligible": above,
    }


def classify_apu_piso(
    igpu_fps_1080p_agg: Optional[float],
    threshold_fps: Optional[float] = None,
    anchor_agg: float = 204.0,
) -> dict:
    """Classifica uma APU usando o FPS da iGPU (nunca recebe rotulo 'gamer')."""
    base = classify_gpu_piso(igpu_fps_1080p_agg, threshold_fps=threshold_fps, anchor_agg=anchor_agg)
    base["is_apu"] = True
    base["build_label"] = "Base para upgrade"
    base["gamer_eligible"] = False  # build com APU nunca e rotulada como "gamer"
    return base
