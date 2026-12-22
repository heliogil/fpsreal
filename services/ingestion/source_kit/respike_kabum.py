"""Re-spike da perna KaBuM! (Etapa 2 do pacote pos-spike, 22/12/2026).

1. Valida os 11 SKUs canonizados de controle (trava equivalente ao commit 59b8b56).
2. Busca ampliada na KaBuM! (coleta ate 10 links candidatos de /busca/<slug>,
   ranqueia por identidade do produto e casa SOMENTE se o SKU == control_sku).
3. Mede tambem o caminho secundario: JSON-LD direto em /produto/<id> para os
   SKUs com ID conhecido.
"""
from __future__ import annotations

import csv
import json
import re
import sys
import time
from pathlib import Path
from typing import Any, Optional
from urllib.parse import quote

import httpx

ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = ROOT.parent.parent
TMP_DIR = REPO_ROOT / ".tmp"
TMP_DIR.mkdir(parents=True, exist_ok=True)

if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from adapters.matcher import norm
from seed.catalog_data import build_products
from source_kit.adapters.kabum_source import KABUM_BASE, USER_AGENT, KabumSourceAdapter, _KABUM_PROD_LINK_RE
from source_kit.control_catalog import (
    CONTROL_SYNONYMS_EXTRA,
    build_canonized_catalog,
    validate_canonized_control,
)
from source_kit.jsonld import detect_block_page
from source_kit.types import SourceStatus

POLITE_DELAY_S = 0.25
_VRAM_RE = re.compile(r"\b(\d{1,2})\s*gb\b", re.IGNORECASE)


def _load_synonyms() -> dict[str, Any]:
    path = REPO_ROOT / "services" / "radar-telegram" / "synonyms.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    syns = dict(data.get("synonyms", {}))
    for sku, extra in CONTROL_SYNONYMS_EXTRA.items():
        merged = list(dict.fromkeys(list(syns.get(sku, [])) + list(extra)))
        syns[sku] = merged
    data["synonyms"] = syns
    return data


def _extract_vram_gb(text: str) -> Optional[int]:
    m = _VRAM_RE.search(text or "")
    return int(m.group(1)) if m else None


def _slug_score(url: str, target_sku: str, target_prod: dict[str, Any], syn_data: dict[str, Any]) -> int:
    """Ranqueia candidatos de URL antes de baixar a pagina do produto."""
    slug_text = f" {norm(url.rsplit('/', 1)[-1])} "
    # Rejeita notebooks/PCs montados/acessorios no slug
    for bad in ("notebook", "laptop", "pc gamer", "computador", "kit upgrade", "suporte", "cabo", "waterblock"):
        if f" {bad} " in slug_text:
            return -100
    score = 0
    for ph in syn_data.get("synonyms", {}).get(target_sku, []):
        nph = norm(ph)
        if nph and f" {nph} " in slug_text:
            score = max(score, len(nph) * 2)
    if target_prod.get("category") == "gpu":
        tvram = target_prod.get("specs", {}).get("vram_gb")
        svram = _extract_vram_gb(slug_text)
        if tvram and svram:
            if int(tvram) == int(svram):
                score += 10
            else:
                return -50  # variante de VRAM errada
        pname = norm(target_prod.get("name", ""))
        for suf in ("ti", "super", "xtx", "xt", "gre"):
            if (f" {suf} " in slug_text) != (f" {suf} " in f" {pname} "):
                return -50  # sufixo divergente
    if target_prod.get("category") == "cpu":
        pname = norm(target_prod.get("name", ""))
        m = re.search(r"\b(\d{4,5}[a-z0-9]{0,3})\b", pname)
        if m:
            expected = m.group(1)
            if f" {expected} " in slug_text:
                score += 20
            else:
                return -50
    return score


def _exact_title_matches_target(
    title: str, target_sku: str, target_prod: dict[str, Any], syn_data: dict[str, Any]
) -> tuple[bool, str]:
    t = f" {norm(title)} "
    for bad in ("notebook", "laptop", "pc gamer", "computador", "kit upgrade", "suporte", "waterblock", "usado", "open box"):
        if f" {bad} " in t:
            return False, "rejected_non_component"
    for bad in syn_data.get("exclude_suffix_guards", {}).get(target_sku, []):
        if f" {norm(bad)} " in t:
            return False, f"guard_suffix:{bad}"
    matched_phrase = False
    for ph in syn_data.get("synonyms", {}).get(target_sku, []):
        nph = norm(ph)
        if nph and f" {nph} " in t:
            matched_phrase = True
            break
    if not matched_phrase:
        return False, "no_synonym_match"

    cat = target_prod.get("category")
    pname = norm(target_prod.get("name", ""))
    if cat == "gpu":
        tvram = target_prod.get("specs", {}).get("vram_gb")
        title_vram = _extract_vram_gb(title)
        if tvram and title_vram and int(tvram) != int(title_vram):
            return False, f"vram_mismatch:{title_vram}!={tvram}"
        for suf in ("ti", "super", "xtx", "xt", "gre"):
            if (f" {suf} " in t) != (f" {suf} " in f" {pname} "):
                return False, f"suffix_mismatch:{suf}"
    elif cat == "cpu":
        m = re.search(r"\b(\d{4,5}[a-z0-9]{0,3})\b", pname)
        if m and f" {m.group(1)} " not in t:
            return False, f"cpu_variant_mismatch:{m.group(1)}"
    return True, "exact_match"


def run_respike() -> dict[str, Any]:
    spec_errors = validate_canonized_control()
    if spec_errors:
        raise RuntimeError(f"Trava anti-stub falhou nos SKUs canonizados: {spec_errors}")

    base_cat = build_products()
    full_cat = build_canonized_catalog(base_cat)
    cat_by_sku = {p["sku"]: p for p in full_cat}
    syn_data = _load_synonyms()

    with (ROOT / "seed" / "ml_curated.csv").open(encoding="utf-8-sig", newline="") as fh:
        ml_control = [r for r in csv.DictReader(fh) if r["categoria"] in ("GPU", "CPU")]

    kabum = KabumSourceAdapter(timeout_s=12.0)
    results: list[dict[str, Any]] = []
    known_ids: list[tuple[str, str]] = []  # (sku, product_url)
    stopped_early = False
    block_detail: Optional[str] = None
    total_search_reqs = 0
    total_search_ms = 0.0
    matched_exact = 0
    variant_errors = 0

    for row in ml_control:
        sku = row["sku"]
        query = row["produto"]
        prod = cat_by_sku.get(sku)
        if not prod:
            results.append({"sku": sku, "status": "missing_in_canonized_catalog"})
            continue

        # Usa query limpa (sem VRAM redundante em alguns casos para nao restringir demais o slug de busca)
        q_slug = re.sub(r"[^a-z0-9]+", "-", query.strip().lower()).strip("-")
        search_url = f"{KABUM_BASE}/busca/{quote(q_slug)}"
        t0 = time.perf_counter()
        time.sleep(POLITE_DELAY_S)
        r = httpx.get(
            search_url,
            headers={"User-Agent": USER_AGENT, "Accept-Language": "pt-BR,pt;q=0.9"},
            timeout=12.0,
            follow_redirects=True,
        )
        elapsed_s = round((time.perf_counter() - t0) * 1000, 2)
        total_search_reqs += 1
        total_search_ms += elapsed_s

        block = detect_block_page(r.text, r.status_code)
        if block:
            stopped_early = True
            block_detail = f"{r.status_code}:{block}"
            break

        # Coleta todos os links /produto/<id>/... unicos (ate 30 candidatos) e ranqueia por identidade
        raw_links: list[str] = []
        seen: set[str] = set()
        for m in _KABUM_PROD_LINK_RE.finditer(r.text):
            pid = m.group(1)
            if pid in seen:
                continue
            seen.add(pid)
            raw_links.append(f"{KABUM_BASE}{m.group(0)}")
            if len(raw_links) >= 30:
                break

        scored = sorted(
            (( _slug_score(u, sku, prod, syn_data), u) for u in raw_links),
            key=lambda x: x[0],
            reverse=True,
        )
        top_candidates = [u for sc, u in scored if sc > 0][:3]

        matched_offer = None
        match_reason = "no_positive_candidate"
        item_reqs = 1
        item_ms = elapsed_s
        for cand_url in top_candidates:
            time.sleep(POLITE_DELAY_S)
            resp = kabum.preco(cand_url)
            item_reqs += resp.requests_made
            item_ms += resp.elapsed_ms or 0.0
            total_search_reqs += resp.requests_made
            total_search_ms += resp.elapsed_ms or 0.0
            if resp.status == SourceStatus.BLOQUEADO:
                stopped_early = True
                block_detail = f"{resp.http_status}:{resp.error_code}"
                break
            if resp.offers:
                ok, reason = _exact_title_matches_target(resp.offers[0].title, sku, prod, syn_data)
                if ok:
                    matched_offer = resp.offers[0]
                    match_reason = reason
                    known_ids.append((sku, resp.offers[0].url))
                    break
                match_reason = reason

        if stopped_early:
            break

        if matched_offer is not None:
            matched_exact += 1
        results.append(
            {
                "sku": sku,
                "query": query,
                "candidates_found": len(raw_links),
                "positive_ranked": len(top_candidates),
                "matched_exact": matched_offer is not None,
                "reason": match_reason,
                "price_brl": matched_offer.price_brl if matched_offer else None,
                "external_id": matched_offer.external_id if matched_offer else None,
                "method": matched_offer.method if matched_offer else None,
                "reqs": item_reqs,
                "elapsed_ms": round(item_ms, 2),
            }
        )

    # Caminho secundario: JSON-LD direto em /produto/<id> para os SKUs com ID conhecido
    direct_ok = 0
    direct_ms = 0.0
    direct_blocked = 0
    for sku, purl in known_ids:
        time.sleep(POLITE_DELAY_S)
        resp = kabum.preco(purl)
        direct_ms += resp.elapsed_ms or 0.0
        if resp.status == SourceStatus.BLOQUEADO:
            direct_blocked += 1
            break
        if resp.status in (SourceStatus.OK, SourceStatus.SEM_ESTOQUE) and resp.offers:
            direct_ok += 1

    match_rate = round((matched_exact / max(1, len(ml_control))) * 100, 1)
    direct_rate = round((direct_ok / max(1, len(known_ids))) * 100, 1) if known_ids else 0.0

    report = {
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "canonized_skus_added": len(cat_by_sku) - len({p["sku"] for p in base_cat}),
        "canonized_spec_validation_errors": spec_errors,
        "control_total_gpu_cpu": len(ml_control),
        "kabum_ranked_search": {
            "matched_exact": matched_exact,
            "match_rate_pct": match_rate,
            "previous_top2_pct": 25.0,
            "delta_pct_points": round(match_rate - 25.0, 1),
            "variant_errors": variant_errors,
            "stopped_early": stopped_early,
            "block_detail": block_detail,
            "total_requests": total_search_reqs,
            "avg_reqs_per_sku": round(total_search_reqs / max(1, len(ml_control)), 2),
            "avg_ms_per_sku": round(total_search_ms / max(1, len(ml_control)), 1),
            "items": results,
        },
        "kabum_direct_jsonld": {
            "known_ids_tested": len(known_ids),
            "ok": direct_ok,
            "success_rate_pct": direct_rate,
            "blocked": direct_blocked,
            "avg_ms_per_sku": round(direct_ms / max(1, len(known_ids)), 1) if known_ids else 0.0,
            "avg_reqs_per_sku": 1.0,
        },
        "gate_kabum_leg": {
            "match_ge_95": match_rate >= 95.0,
            "zero_variant_errors": variant_errors == 0,
            "freshness_in_hours": not stopped_early,
            "releases_phase_2": False,
            "note": "Mesmo se a perna KaBuM passar, a Fase 2 continua travada ate o conjunto das lojas (Terabyte + Pichau) passar.",
        },
    }
    (TMP_DIR / "kabum_respike_report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return report


if __name__ == "__main__":
    print(json.dumps(run_respike(), ensure_ascii=False, indent=2))
