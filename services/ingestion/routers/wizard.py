"""Wizard endpoint — the core of the product.

Takes a budget + games + a **priority mode** and returns the top complete
builds. For each CPU+GPU pair it auto-selects the cheapest *compatible*
motherboard, RAM, PSU, cooler, case and storage (the selection itself adapts
to the mode), then ranks by a mode-specific metric.

Modes (``priority``):
- ``budget``      — best cost per FPS: maximise ``avg_fps / total_price`` (default).
- ``fps``         — max FPS in budget: maximise ``avg_fps`` (spends up to budget).
- ``quiet``       — FPS per watt: maximise ``avg_fps / system_tdp``; forces an
                    aftermarket cooler with ≥50% TDP headroom (no stock).
- ``future_proof``— longevity: AM5 only + 32GB RAM + PSU ×1.5 headroom + 2TB SSD;
                    ranks by ``avg_fps × VRAM bonus``.

Every FPS figure is an anchor+scale **estimate** (``method`` + confidence band);
the API never claims figures were measured. FPS for any CPU is estimated via its
tier's representative in the seeded matrix.
"""
from __future__ import annotations

from decimal import Decimal
from typing import Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from compat_core import Part, evaluate
from fps_math import geomean
from deps import get_db
from models import CompatibilityRule, FpsEstimate, Offer, Product, ThermalRule, Variant

router = APIRouter(tags=["wizard"])

TIER_TO_MATRIX_SKU = {
    "flagship": "cpu-r7-9800x3d",
    "high": "cpu-r5-7600",
    "mid": "cpu-r5-7600",
    "budget": "cpu-r5-5600",
}
PSU_OVERHEAD_W = 100.0
PSU_HEADROOM = {"future_proof": 1.5}
PSU_HEADROOM_DEFAULT = 1.25
QUIET_COOLER_MULT = 1.5          # quiet mode wants a cooler with big headroom
FUTUREPROOF_MIN_RAM_GB = 32
FUTUREPROOF_MIN_STORAGE_GB = 2000
DEAD_END_SOCKETS = {"AM4"}       # excluded in future_proof (no upgrade path)

_BUILD_SLOTS = ("cpu", "gpu", "motherboard", "ram", "psu", "cooler", "case", "storage")

# Ordem de "força" das classes — usada só pra dizer se a peça ESCOLHIDA atinge
# a recomendação de thermal_rules, nunca pra filtrar (é recomendação, não regra
# de compatibilidade; quem bloqueia build errada é o compat_core).
_COOLER_TIER = {"stock": 0, "tower_65w": 1, "tower_125w": 2, "aio_240": 3, "aio_360": 4}
_AIRFLOW_TIER = {"passive": 0, "low": 1, "medium": 2, "high": 3}


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------


class WizardRequest(BaseModel):
    budget_brl: Decimal = Field(..., gt=0, le=Decimal("100000"))
    games: List[str] = Field(default_factory=list)
    resolution: str = Field("1080p", pattern="^(1080p|1440p|4k)$")
    preset: str = Field("high", pattern="^(low|medium|high|ultra)$")
    priority: str = Field(
        "budget",
        pattern="^(budget|fps|quiet|future_proof)$",
        description="Ranking mode: budget | fps | quiet | future_proof.",
    )
    locked_components: Optional[Dict[str, int]] = Field(
        None,
        max_length=16,
        description="Peças já possuídas pelo usuário (slot -> product_id); contam como R$ 0 no orçamento restante.",
    )


class FpsFigure(BaseModel):
    game_slug: str
    fps_estimate: float
    confidence_band_pct: Optional[float] = None
    method: str = "anchor_scale_estimate"
    sources: Optional[List[str]] = None


class ComponentOut(BaseModel):
    category: str
    product_id: int
    name: str
    cheapest_price_brl: float


class ThermalRecommendation(BaseModel):
    """Recomendação de classe de cooler/fluxo de ar pro TDP do CPU escolhido —
    não é uma checagem de compatibilidade (essa é o compat_core), é uma
    orientação: "pra esse tanto de calor, isso aqui costuma bastar"."""
    min_cooler_type: str
    min_case_airflow: Optional[str]
    note: str
    meets_recommendation: bool


class BuildCandidate(BaseModel):
    cpu_id: int
    gpu_id: int
    total_price_brl: float
    total_tdp_w: float
    avg_fps: float
    fps_per_brl: float
    fps_figures: List[FpsFigure]
    components: List[ComponentOut]
    thermal_recommendation: Optional[ThermalRecommendation] = None
    method: str = "anchor_scale_estimate"


class WizardResponse(BaseModel):
    budget_brl: float
    resolution: str
    preset: str
    priority: str
    candidates: List[BuildCandidate]


# ---------------------------------------------------------------------------
# Endpoint
# ---------------------------------------------------------------------------


@router.post("/", response_model=WizardResponse)
async def run_wizard(body: WizardRequest, db: AsyncSession = Depends(get_db)) -> WizardResponse:
    budget = Decimal(body.budget_brl)
    mode = body.priority
    locked_by_slot: Dict[str, int] = {}
    for k, pid in (body.locked_components or {}).items():
        if pid and pid > 0:
            slot = k[:-3] if k.endswith("_id") else k
            if slot in _BUILD_SLOTS:
                locked_by_slot[slot] = pid
    locked_ids = set(locked_by_slot.values())

    catalog = await _load_catalog(db, locked_ids=locked_ids)
    # Peças já possuídas têm custo marginal R$ 0 no orçamento das peças novas
    locked_parts: Dict[str, dict] = {}
    if locked_by_slot:
        by_pid = {
            p["product_id"]: p
            for items in catalog.values()
            for p in items
            if p["product_id"] in locked_ids
        }
        for slot, pid in locked_by_slot.items():
            if pid in by_pid:
                item = dict(by_pid[pid])
                item["price"] = Decimal("0")
                locked_parts[slot] = item

    cpus = [locked_parts["cpu"]] if "cpu" in locked_parts else catalog.get("cpu", [])
    gpus = [locked_parts["gpu"]] if "gpu" in locked_parts else catalog.get("gpu", [])
    if not cpus or not gpus:
        raise HTTPException(status_code=404, detail="Catalog has no priced CPUs/GPUs yet.")

    # As mesmas regras que a tela de detalhe usa — buscadas uma vez, não a
    # cada candidato. Ver compat_core.py: o wizard NÃO tem mais uma lógica de
    # compatibilidade própria, monta em cima da mesma fonte de verdade.
    rules = (
        await db.execute(select(CompatibilityRule).where(CompatibilityRule.is_active.is_(True)))
    ).scalars().all()

    # Faixas de TDP → classe de cooler/fluxo de ar recomendada. product_id
    # IS NULL = faixa genérica (as 5 seedadas hoje); estava semeado desde o
    # início do projeto e nunca tinha sido lido por nenhum endpoint — achado
    # em auditoria 2026-08-12.
    thermal_bands = (
        await db.execute(
            select(ThermalRule).where(ThermalRule.product_id.is_(None)).order_by(ThermalRule.tdp_min_w)
        )
    ).scalars().all()

    gpus_by_id = {g["product_id"]: g for g in gpus}
    # Every CPU has its own FPS rows now, so use the CPU directly (no tier map).
    fps_map = await _load_fps(
        db, [c["product_id"] for c in cpus], [g["product_id"] for g in gpus],
        body.games, body.resolution, body.preset,
    )

    candidates: List[BuildCandidate] = []
    for cpu in cpus:
        for gpu in gpus:
            if cpu["price"] + gpu["price"] > budget:
                continue
            built = _complete_build(cpu, gpu, catalog, mode, rules, locked=locked_parts)
            if built is None:
                continue
            parts, total = built
            if total > budget or (not locked_parts and total <= 0):
                continue
            figures = fps_map.get((cpu["product_id"], gpu["product_id"]), [])
            if not figures:
                continue
            avg_fps = geomean(f["fps_estimate"] for f in figures)  # média geométrica (ver fps_math.py)
            if avg_fps <= 0:
                continue
            total_tdp = _fnum(cpu["specs"], "tdp_w") + _fnum(gpu["specs"], "tdp_w")
            candidates.append(
                BuildCandidate(
                    cpu_id=cpu["product_id"],
                    gpu_id=gpu["product_id"],
                    total_price_brl=float(total),
                    total_tdp_w=total_tdp,
                    avg_fps=round(avg_fps, 1),
                    fps_per_brl=(avg_fps / float(total)) if total > 0 else 0.0,
                    fps_figures=[FpsFigure(**f) for f in figures],
                    components=[
                        ComponentOut(
                            category=slot,
                            product_id=parts[slot]["product_id"],
                            name=parts[slot]["name"],
                            cheapest_price_brl=float(parts[slot]["price"]),
                        )
                        for slot in _BUILD_SLOTS
                    ],
                    thermal_recommendation=_thermal_recommendation(
                        _fnum(cpu["specs"], "tdp_w"), thermal_bands, parts["cooler"], parts["case"],
                    ),
                )
            )

    # No fit is a valid, honest empty result (200) — not an error.
    candidates.sort(key=lambda c: _metric(mode, c, gpus_by_id), reverse=True)
    return WizardResponse(
        budget_brl=float(budget),
        resolution=body.resolution,
        preset=body.preset,
        priority=mode,
        candidates=candidates[:3],
    )


# ---------------------------------------------------------------------------
# Ranking metric per mode
# ---------------------------------------------------------------------------


def _metric(mode: str, c: BuildCandidate, gpus_by_id: Dict[int, dict]) -> float:
    if mode == "fps":
        return c.avg_fps
    if mode == "quiet":
        return c.avg_fps / max(c.total_tdp_w, 1.0)
    if mode == "future_proof":
        vram = _fnum(gpus_by_id.get(c.gpu_id, {}).get("specs", {}), "vram_gb")
        return c.avg_fps * (1.0 + vram / 24.0)
    return c.fps_per_brl  # budget (default)


def _thermal_recommendation(
    cpu_tdp: float, thermal_bands: List[ThermalRule], cooler: dict, case: dict,
) -> Optional[ThermalRecommendation]:
    """Acha a faixa de TDP do CPU e diz se o cooler/gabinete ESCOLHIDOS batem
    com a classe recomendada. Puramente informativo — nunca filtra nada, só
    explica o porquê da escolha (ou avisa quando ela ficou abaixo do usual).
    Tier desconhecido (fora do dict de ordem) não vira erro nem "não sei":
    trata como atendendo, porque não há base pra dizer que não atende.
    """
    band = next(
        (b for b in thermal_bands if b.tdp_min_w <= cpu_tdp and (b.tdp_max_w is None or cpu_tdp <= b.tdp_max_w)),
        None,
    )
    if band is None:
        return None

    cooler_tier = _COOLER_TIER.get(str(cooler["specs"].get("cooler_type")))
    min_tier = _COOLER_TIER.get(band.min_cooler_type, 0)
    cooler_ok = cooler_tier is None or cooler_tier >= min_tier

    airflow_tier = _AIRFLOW_TIER.get(str(case["specs"].get("airflow_class")))
    min_airflow = _AIRFLOW_TIER.get(band.min_case_airflow or "passive", 0)
    airflow_ok = airflow_tier is None or airflow_tier >= min_airflow

    return ThermalRecommendation(
        min_cooler_type=band.min_cooler_type,
        min_case_airflow=band.min_case_airflow,
        note=band.notes or "",
        meets_recommendation=cooler_ok and airflow_ok,
    )


# ---------------------------------------------------------------------------
# Catalog / build completion
# ---------------------------------------------------------------------------


async def _load_catalog(
    db: AsyncSession, *, locked_ids: Optional[set[int]] = None
) -> Dict[str, List[dict]]:
    """All active, *priced* products by category, each sorted cheapest-first.
    Locked products (already owned by the user) are included even without offers.
    """
    products = (
        await db.execute(select(Product).where(Product.is_active.is_(True)))
    ).scalars().all()
    if not products:
        return {}
    ids = [p.id for p in products]
    offer_rows = (
        await db.execute(
            select(Variant.product_id, Offer.price_brl)
            .join(Offer, Offer.variant_id == Variant.id)
            .where(Variant.product_id.in_(ids), Offer.is_available.is_(True))
            .order_by(Variant.product_id, Offer.price_brl.asc())
        )
    ).all()
    cheapest: Dict[int, Decimal] = {}
    for pid, price in offer_rows:
        if pid not in cheapest:
            cheapest[pid] = Decimal(price)

    locked = locked_ids or set()
    catalog: Dict[str, List[dict]] = {}
    for p in products:
        if p.id not in cheapest and p.id not in locked:
            continue
        catalog.setdefault(p.category, []).append({
            "product_id": p.id, "name": p.name, "sku": p.sku,
            "price": cheapest.get(p.id, Decimal("0")), "specs": p.specs or {},
        })
    for items in catalog.values():
        items.sort(key=lambda x: x["price"])
    return catalog


def _cheapest_where(items: List[dict], pred) -> Optional[dict]:
    for it in items:
        if pred(it):
            return it
    return None


def _fnum(specs: dict, key: str) -> float:
    try:
        return float(specs.get(key))
    except (TypeError, ValueError):
        return 0.0


def _complete_build(
    cpu: dict,
    gpu: dict,
    catalog: Dict[str, List[dict]],
    mode: str,
    rules: list,
    locked: Optional[Dict[str, dict]] = None,
) -> Optional[Tuple[dict, Decimal]]:
    """Cheapest compatible mobo/ram/psu/cooler/case/storage. Selection adapts to mode.

    "Compatible" aqui significa de verdade — cada peça candidata é validada
    contra ``compat_core.evaluate()`` (as mesmas 8 regras + 4 checagens
    calculadas da tela de detalhe) antes de ser aceita, não só os filtros
    locais abaixo (que continuam a existir para o corte grosso — TDP, tipo
    de RAM, orçamento — mas não são mais a única linha de defesa). É o que
    impede, por exemplo, o cooler stock da AMD (grátis, então sempre "mais
    barato") de ser oferecido pra um CPU Intel — bug real, achado em auditoria
    2026-08-12, que a versão anterior desta função cometia sempre que o
    filtro de TDP sozinho deixava passar.
    """
    socket = cpu["specs"].get("socket")
    cpu_tdp = _fnum(cpu["specs"], "tdp_w")
    gpu_tdp = _fnum(gpu["specs"], "tdp_w")
    gpu_len = _fnum(gpu["specs"], "length_mm")

    if mode == "future_proof" and socket in DEAD_END_SOCKETS:
        return None  # no upgrade path

    by_cat: Dict[str, Part] = {
        "cpu": Part(cpu["name"], cpu["specs"]),
        "gpu": Part(gpu["name"], gpu["specs"]),
    }

    def _compat_ok(category: str, candidate: dict) -> bool:
        """True se adicionar `candidate` em `category` não gera nenhum erro
        contra o que já foi escolhido até aqui (avisos não bloqueiam — mesmo
        critério da tela de detalhe: uma build com aviso ainda é oferecível)."""
        trial = dict(by_cat)
        trial[category] = Part(candidate["name"], candidate["specs"])
        return not evaluate(trial, rules)["errors"]

    locked = locked or {}

    mobo = locked.get("motherboard") or _cheapest_where(
        catalog.get("motherboard", []),
        lambda m: m["specs"].get("socket") == socket and _compat_ok("motherboard", m),
    )
    if not mobo or not _compat_ok("motherboard", mobo):
        return None
    by_cat["motherboard"] = Part(mobo["name"], mobo["specs"])

    ram_type = mobo["specs"].get("ram_type")
    ram_min = FUTUREPROOF_MIN_RAM_GB if mode == "future_proof" else 0
    ram = locked.get("ram") or _cheapest_where(
        catalog.get("ram", []),
        lambda r: r["specs"].get("type") == ram_type and _fnum(r["specs"], "capacity_gb") >= ram_min,
    )
    if not ram or not _compat_ok("ram", ram):
        return None
    by_cat["ram"] = Part(ram["name"], ram["specs"])

    headroom = PSU_HEADROOM.get(mode, PSU_HEADROOM_DEFAULT)
    need_w = (cpu_tdp + gpu_tdp + PSU_OVERHEAD_W) * headroom
    psu = locked.get("psu") or _cheapest_where(
        catalog.get("psu", []),
        lambda p: _fnum(p["specs"], "watts") >= need_w and _compat_ok("psu", p),
    )
    if not psu or not _compat_ok("psu", psu):
        return None
    by_cat["psu"] = Part(psu["name"], psu["specs"])

    cool_mult = QUIET_COOLER_MULT if mode == "quiet" else 1.0
    cooler = locked.get("cooler") or _cheapest_where(
        catalog.get("cooler", []),
        lambda c: _fnum(c["specs"], "tdp_rating_w") >= cpu_tdp * cool_mult
        and (mode != "quiet" or c["specs"].get("cooler_type") != "stock")
        and _compat_ok("cooler", c),
    )
    if not cooler or not _compat_ok("cooler", cooler):
        return None
    by_cat["cooler"] = Part(cooler["name"], cooler["specs"])
    cooler_h = _fnum(cooler["specs"], "height_mm")

    case = locked.get("case") or _cheapest_where(
        catalog.get("case", []),
        lambda k: _fnum(k["specs"], "max_gpu_length_mm") >= gpu_len
        and _fnum(k["specs"], "max_cooler_height_mm") >= cooler_h
        and _compat_ok("case", k),
    )
    if not case or not _compat_ok("case", case):
        return None
    by_cat["case"] = Part(case["name"], case["specs"])

    storage_list = catalog.get("storage", [])
    if "storage" in locked:
        storage = locked["storage"]
    elif not storage_list:
        return None
    elif mode == "future_proof":
        storage = _cheapest_where(
            storage_list, lambda s: _fnum(s["specs"], "capacity_gb") >= FUTUREPROOF_MIN_STORAGE_GB
        ) or storage_list[0]
    else:
        storage = storage_list[0]

    parts = {
        "cpu": cpu, "gpu": gpu, "motherboard": mobo, "ram": ram,
        "psu": psu, "cooler": cooler, "case": case, "storage": storage,
    }
    total = sum(p["price"] for p in parts.values())
    return parts, total


async def _load_fps(
    db: AsyncSession,
    matrix_cpu_ids: List[int],
    gpu_ids: List[int],
    games: List[str],
    resolution: str,
    preset: str,
) -> Dict[Tuple[int, int], List[dict]]:
    """One query: (matrix_cpu_id, gpu_id) -> list of FPS figures."""
    if not matrix_cpu_ids or not gpu_ids:
        return {}
    stmt = select(FpsEstimate).where(
        FpsEstimate.cpu_id.in_(matrix_cpu_ids),
        FpsEstimate.gpu_id.in_(gpu_ids),
        FpsEstimate.resolution == resolution,
        FpsEstimate.preset == preset,
    )
    if games:
        stmt = stmt.where(FpsEstimate.game_slug.in_(games))
    rows = (await db.execute(stmt)).scalars().all()
    out: Dict[Tuple[int, int], List[dict]] = {}
    for r in rows:
        out.setdefault((r.cpu_id, r.gpu_id), []).append({
            "game_slug": r.game_slug,
            "fps_estimate": float(r.fps_estimate),
            "confidence_band_pct": (
                float(r.confidence_band_pct) if r.confidence_band_pct is not None else None
            ),
            "method": "anchor_scale_estimate",
            "sources": r.sources or [],
        })
    return out
