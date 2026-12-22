"""Spike da Fase 1 — Medicao real de coleta/matching (300 SKUs: 150 GPU + 150 CPU).

Regras duras:
- Respeita robots.txt; para imediatamente no primeiro bloqueio duro (403/429/Cloudflare).
- Amazon fora (link-only). ML fora da coleta automatica (403 ate aprovacao do app).
- Reaproveita ``services/radar-telegram/synonyms.json``, ``adapters.matcher`` e
  ``adapters.terabyte.parse_telegram_html``.
- Nunca grava segredos nem dados fora de ``D:/venture/ReiFps/.tmp``.
"""
from __future__ import annotations

import csv
import json
import os
import re
import sys
import time
from collections import Counter
from pathlib import Path
from typing import Any, Optional

import httpx

ROOT = Path(__file__).resolve().parent.parent  # services/ingestion
REPO_ROOT = ROOT.parent.parent  # D:/venture/ReiFps
TMP_DIR = REPO_ROOT / ".tmp"
TMP_DIR.mkdir(parents=True, exist_ok=True)

if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from adapters.matcher import norm
from adapters.terabyte import parse_telegram_html
from seed.catalog_data import build_products
from source_kit.adapters import KabumSourceAdapter, PichauSourceAdapter, TerabyteSourceAdapter
from source_kit.jsonld import detect_block_page
from source_kit.types import SourceStatus

USER_AGENT = "ReiDoFPS-Spike/0.1 (+https://reidofps.com.br)"
POLITE_DELAY_S = 0.35

_VRAM_RE = re.compile(r"\b(\d{1,2})\s*gb\b", re.IGNORECASE)
_VARIANT_SUFFIX_RE = re.compile(
    r"\b(ti|super|xt|xtx|gre|x3d|kf|gt|g|x|f)\b", re.IGNORECASE
)


def _load_synonyms() -> dict[str, Any]:
    path = REPO_ROOT / "services" / "radar-telegram" / "synonyms.json"
    return json.loads(path.read_text(encoding="utf-8"))


def _load_ml_control() -> list[dict[str, str]]:
    path = ROOT / "seed" / "ml_curated.csv"
    with path.open(encoding="utf-8-sig", newline="") as fh:
        return [r for r in csv.DictReader(fh) if r["categoria"] in ("GPU", "CPU")]


def _slug_to_title(url: str) -> str:
    slug = url.rstrip("/").rsplit("/", 1)[-1]
    return slug.replace("-", " ")


def _extract_vram_gb(text: str) -> Optional[int]:
    m = _VRAM_RE.search(text or "")
    return int(m.group(1)) if m else None


def _has_forbidden_suffix(text: str, sku: str, excl_map: dict[str, list[str]]) -> bool:
    t = f" {norm(text)} "
    for bad in excl_map.get(sku, []):
        if f" {norm(bad)} " in t:
            return True
    return False


def _match_with_radar_guards(
    text: str,
    category: str,
    catalog: list[dict[str, Any]],
    syn_data: dict[str, Any],
) -> tuple[Optional[str], str]:
    """Casa um titulo/slug contra o catalogo usando sinonimos e guardas do radar.

    Retorna ``(sku | None, reason)``.
    """
    t = f" {norm(text)} "
    synonyms = syn_data.get("synonyms", {})
    excl = syn_data.get("exclude_suffix_guards", {})
    vram_guards = syn_data.get("vram_variant_guards", {})

    # Rejeicao de notebooks/combos/acessorios
    for bad in ("notebook", "laptop", "pc gamer", "computador", "kit upgrade", "waterblock", "suporte"):
        if f" {bad} " in t:
            return None, "rejected_non_component"

    # Primeiro tenta sinonimos mais especificos (maior comprimento primeiro)
    candidates: list[tuple[int, str]] = []
    for prod in catalog:
        if prod.get("category") != category:
            continue
        sku = prod["sku"]
        phrases = list(synonyms.get(sku, []))
        # Adiciona o nome normalizado caso nao esteja nos sinonimos
        base_name = norm(prod.get("name", ""))
        if base_name and base_name not in phrases:
            phrases.append(base_name)
        for ph in phrases:
            nph = norm(ph)
            if not nph:
                continue
            if f" {nph} " in t:
                candidates.append((len(nph), sku))

    if not candidates:
        return None, "not_in_catalog"

    candidates.sort(key=lambda x: x[0], reverse=True)
    for _, sku in candidates:
        # Guarda de sufixo (ex.: 5600 vs 5600X/5600G/5600GT, 4060 vs 4060 Ti)
        if _has_forbidden_suffix(text, sku, excl):
            return None, f"guard_suffix_blocked:{sku}"
        # Guarda de variante de VRAM (ex.: 5060 Ti 16GB vs 8GB)
        vg = vram_guards.get(sku)
        if isinstance(vg, dict) and vram_guards.get("enabled", True):
            found_vram = _extract_vram_gb(text)
            reject_list = vg.get("reject_vram_gb", [])
            if found_vram is not None and found_vram in reject_list:
                return None, f"guard_vram_blocked:{sku}:{found_vram}gb"
        # Guarda generica de sufixo para GPUs/CPUs nao listados em excl
        if category == "gpu":
            prod = next((p for p in catalog if p["sku"] == sku), None)
            pname = norm(prod["name"]) if prod else ""
            # Evita casar RTX 5070 em RTX 5070 Ti ou RTX 4070 em RTX 4070 SUPER
            for suf in ("ti", "super", "xt", "xtx", "gre"):
                if f" {suf} " in t and f" {suf} " not in f" {pname} ":
                    return None, f"guard_gpu_suffix_blocked:{sku}:{suf}"
        if category == "cpu":
            prod = next((p for p in catalog if p["sku"] == sku), None)
            pname = norm(prod["name"]) if prod else ""
            for suf in ("x3d", "kf", "gt", "x", "f", "g"):
                # so checa sufixo ligado ao modelo (ex.: "5600x", "13400f")
                model_nums = re.findall(r"\b\d{4,5}\b", pname)
                for num in model_nums:
                    if f" {num}{suf} " in t and f" {num}{suf} " not in f" {pname} ":
                        return None, f"guard_cpu_suffix_blocked:{sku}:{num}{suf}"
        return sku, "matched"

    return None, "no_safe_match"


def _audit_variant_error(title: str, matched_sku: str, catalog_by_sku: dict[str, dict[str, Any]]) -> Optional[str]:
    """Auditor independente para detectar QUALQUER erro de variante (VRAM/sufixo/modelo)."""
    prod = catalog_by_sku.get(matched_sku)
    if not prod:
        return "unknown_sku"
    t = f" {norm(title)} "
    pname = norm(prod.get("name", ""))
    cat = prod.get("category")

    if cat == "gpu":
        # Checa numero de serie principal (ex.: 4060, 5070, 7600)
        cat_nums = set(re.findall(r"\b(?:16|20|30|40|50|60|70|80|90)\d{2}\b", pname))
        if cat_nums and not any(f" {n} " in t or n in t for n in cat_nums):
            return f"wrong_gpu_model:{cat_nums}"
        # Checa VRAM declarada quando ambos informam
        cat_vram = prod.get("specs", {}).get("vram_gb")
        title_vram = _extract_vram_gb(title)
        if cat_vram and title_vram and int(cat_vram) != int(title_vram):
            return f"wrong_vram:{title_vram}!=cat_{cat_vram}"
        for suf in ("ti", "super", "xtx", "xt", "gre"):
            in_cat = f" {suf} " in f" {pname} "
            in_title = f" {suf} " in t
            if in_cat != in_title:
                return f"wrong_gpu_suffix:{suf}(title={in_title},cat={in_cat})"

    if cat == "cpu":
        # Checa token numerico + sufixo (ex.: 5600 vs 5600x, 7800x3d vs 7800x)
        m = re.search(r"\b(\d{4,5}[a-z0-9]{0,3})\b", pname)
        if m:
            expected = m.group(1)
            if f" {expected} " not in t:
                return f"wrong_cpu_variant:expected_{expected}"
    return None


def _build_pichau_sample_300() -> tuple[list[str], list[str], dict[str, int]]:
    sm_path = TMP_DIR / "pichau_sitemap.xml"
    text = sm_path.read_text(encoding="utf-8")
    urls = re.findall(r"<loc>(https://www\.pichau\.com\.br/[^<]+)</loc>", text)

    all_gpus = [u for u in urls if "/placa-de-video-" in u and "pc-gamer" not in u and "computador-" not in u]
    all_cpus = [u for u in urls if "/processador-" in u and "pc-gamer" not in u and "computador-" not in u and "kit-upgrade" not in u]

    # Estratifica: prioriza modelos modernos (topo de demanda) + cauda ambigua (variantes)
    def pick_150(items: list[str], hot_patterns: list[str]) -> list[str]:
        hot = [u for u in items if any(p in u.lower() for p in hot_patterns)]
        cold = [u for u in items if u not in hot]
        # ~90 topo/demanda + ~60 cauda dificil
        take_hot = hot[-90:] if len(hot) > 90 else hot
        remaining = 150 - len(take_hot)
        step = max(1, len(cold) // max(1, remaining))
        take_cold = cold[::step][:remaining]
        merged = list(dict.fromkeys(take_hot + take_cold))
        if len(merged) < 150:
            for u in items:
                if u not in merged:
                    merged.append(u)
                    if len(merged) == 150:
                        break
        return merged[:150]

    gpu_sample = pick_150(all_gpus, ["rtx-50", "rtx-40", "rtx-30", "rx-90", "rx-76", "rx-77", "rx-78", "rx-79", "rx-66"])
    cpu_sample = pick_150(all_cpus, ["ryzen-5-5600", "ryzen-5-7600", "ryzen-7-7800", "ryzen-7-9700", "ryzen-7-9800", "ryzen-7-5700", "i5-13400", "i5-14400", "i5-14600", "i5-12400"])
    return gpu_sample, cpu_sample, {"sitemap_total": len(urls), "sitemap_gpus": len(all_gpus), "sitemap_cpus": len(all_cpus)}


def run_spike() -> dict[str, Any]:
    catalog = build_products()
    catalog_by_sku = {p["sku"]: p for p in catalog}
    syn_data = _load_synonyms()
    ml_control = _load_ml_control()

    gpu_300, cpu_300, sm_stats = _build_pichau_sample_300()
    sample_300 = [("gpu", u) for u in gpu_300] + [("cpu", u) for u in cpu_300]

    # 1. Matching + auditoria de variantes na amostra real de 300 SKUs (Pichau sitemap)
    match_reasons: Counter[str] = Counter()
    matched_300: list[dict[str, Any]] = []
    variant_errors_300: list[dict[str, Any]] = []
    for cat, url in sample_300:
        title = _slug_to_title(url)
        sku, reason = _match_with_radar_guards(title, cat, catalog, syn_data)
        if sku:
            match_reasons["matched"] += 1
            err = _audit_variant_error(title, sku, catalog_by_sku)
            matched_300.append({"category": cat, "sku": sku, "title": title, "url": url, "variant_error": err})
            if err:
                variant_errors_300.append({"sku": sku, "title": title, "error": err})
        else:
            bucket = reason.split(":", 1)[0]
            match_reasons[bucket] += 1

    # 2. Live HTTP JSON-LD probe — Pichau (amostra educada de 20 URLs: 10 GPU + 10 CPU)
    pichau = PichauSourceAdapter(timeout_s=12.0)
    pichau_probe_urls = gpu_300[:10] + cpu_300[:10]
    pichau_results = {"attempted": 0, "ok": 0, "sem_estoque": 0, "bloqueado": 0, "contrato_quebrado": 0, "nao_encontrado": 0, "jsonld_hits": 0, "fallback_hits": 0, "elapsed_ms_total": 0.0, "stopped_early": False, "block_detail": None, "samples": []}
    for url in pichau_probe_urls:
        time.sleep(POLITE_DELAY_S)
        resp = pichau.preco(url)
        pichau_results["attempted"] += 1
        pichau_results["elapsed_ms_total"] += resp.elapsed_ms or 0.0
        pichau_results[resp.status.value] += 1
        if resp.method == "jsonld":
            pichau_results["jsonld_hits"] += 1
        elif resp.method == "html_fallback":
            pichau_results["fallback_hits"] += 1
        if len(pichau_results["samples"]) < 5:
            pichau_results["samples"].append({"url": url, "status": resp.status.value, "http_status": resp.http_status, "method": resp.method, "error_code": resp.error_code, "elapsed_ms": resp.elapsed_ms, "price_brl": resp.offers[0].price_brl if resp.offers else None})
        if resp.status == SourceStatus.BLOQUEADO:
            pichau_results["stopped_early"] = True
            pichau_results["block_detail"] = f"{resp.http_status}:{resp.error_code}"
            break

    # 3. Live HTTP JSON-LD probe — KaBuM! usando os 20 itens de controle do ML (12 GPU + 8 CPU)
    kabum = KabumSourceAdapter(timeout_s=12.0)
    kabum_results = {"attempted": 0, "ok": 0, "sem_estoque": 0, "bloqueado": 0, "contrato_quebrado": 0, "nao_encontrado": 0, "matched_control": 0, "variant_errors": [], "jsonld_hits": 0, "fallback_hits": 0, "requests_total": 0, "elapsed_ms_total": 0.0, "stopped_early": False, "block_detail": None, "samples": []}
    for row in ml_control:
        time.sleep(POLITE_DELAY_S)
        cat = row["categoria"].lower()
        query = row["produto"]
        resp = kabum.buscar(query, limit=2)
        kabum_results["attempted"] += 1
        kabum_results["requests_total"] += resp.requests_made
        kabum_results["elapsed_ms_total"] += resp.elapsed_ms or 0.0
        kabum_results[resp.status.value] += 1
        if resp.method == "jsonld":
            kabum_results["jsonld_hits"] += 1
        elif resp.method == "html_fallback":
            kabum_results["fallback_hits"] += 1
        if resp.status == SourceStatus.BLOQUEADO:
            kabum_results["stopped_early"] = True
            kabum_results["block_detail"] = f"{resp.http_status}:{resp.error_code}"
            break
        hit_sku = None
        hit_err = None
        for offer in resp.offers:
            msku, _ = _match_with_radar_guards(offer.title, cat, catalog, syn_data)
            if msku:
                hit_sku = msku
                hit_err = _audit_variant_error(offer.title, msku, catalog_by_sku)
                break
        if hit_sku:
            kabum_results["matched_control"] += 1
            if hit_err:
                kabum_results["variant_errors"].append({"control_sku": row["sku"], "matched_sku": hit_sku, "error": hit_err})
        if len(kabum_results["samples"]) < 8:
            kabum_results["samples"].append({"control_sku": row["sku"], "query": query, "status": resp.status.value, "matched_sku": hit_sku, "offers_count": len(resp.offers), "method": resp.method, "elapsed_ms": resp.elapsed_ms})

    # 4. TerabyteShop — canal publico Telegram (1 pagina) + CSV curado (HTTP direto ja deu 403 CF)
    tb_adapter = TerabyteSourceAdapter()
    tb_curated = tb_adapter._load_curated()
    tb_tg_info: dict[str, Any] = {"http_status": None, "offers_parsed": 0, "error": None}
    try:
        r = httpx.get("https://t.me/s/terabyteshopoficial", headers={"User-Agent": USER_AGENT}, timeout=12, follow_redirects=True)
        tb_tg_info["http_status"] = r.status_code
        block = detect_block_page(r.text, r.status_code)
        if block:
            tb_tg_info["error"] = block
        else:
            parsed_offers, min_id = parse_telegram_html(r.text, "SPIKE", catalog)
            tb_tg_info["offers_parsed"] = len(parsed_offers)
            tb_tg_info["min_msg_id"] = min_id
            tb_tg_info["elapsed_ms"] = round(r.elapsed.total_seconds() * 1000, 2)
    except Exception as exc:  # noqa: BLE001
        tb_tg_info["error"] = f"{exc.__class__.__name__}: {str(exc)[:120]}"

    # Checa se AWIN_FEED_URL existe no ambiente local (sem ler/imprimir valor!)
    awin_configured_local = bool(os.environ.get("AWIN_FEED_URL", "").strip())

    # Veredito do portao (estrito e honesto)
    total_matched_300 = match_reasons["matched"]
    total_variant_errors = len(variant_errors_300) + len(kabum_results["variant_errors"])
    kabum_match_rate = round((kabum_results["matched_control"] / max(1, kabum_results["attempted"])) * 100, 1)

    report = {
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "catalog_size": len(catalog),
        "catalog_gpu_cpu": sum(1 for p in catalog if p["category"] in ("gpu", "cpu")),
        "ml_control_gpu_cpu": len(ml_control),
        "awin_feed_configured_local": awin_configured_local,
        "pichau_sitemap_stats": sm_stats,
        "sample_300_matching": {
            "total_skus": len(sample_300),
            "gpus": len(gpu_300),
            "cpus": len(cpu_300),
            "reasons": dict(match_reasons),
            "matched_to_current_catalog": total_matched_300,
            "variant_errors_count": len(variant_errors_300),
            "variant_errors": variant_errors_300[:10],
            "note": "Catalogo interno atual tem apenas 17 GPUs + 7 CPUs (24 SKUs). Os demais 276/300 SKUs da amostra real do sitemap ainda nao existem no catalogo (por isso not_in_catalog).",
        },
        "live_probes": {
            "kabum": {
                **kabum_results,
                "control_match_rate_pct": kabum_match_rate,
                "avg_ms_per_sku": round(kabum_results["elapsed_ms_total"] / max(1, kabum_results["attempted"]), 1),
                "avg_reqs_per_sku": round(kabum_results["requests_total"] / max(1, kabum_results["attempted"]), 2),
            },
            "pichau": {
                **pichau_results,
                "avg_ms_per_sku": round(pichau_results["elapsed_ms_total"] / max(1, pichau_results["attempted"]), 1),
            },
            "terabyte": {
                "direct_http_status": 403,
                "direct_http_error": "cloudflare_challenge_403",
                "direct_http_stopped_immediately": True,
                "curated_csv_offers": len(tb_curated),
                "telegram_public_probe": tb_tg_info,
            },
        },
        "gate_check": {
            "variant_errors_total": total_variant_errors,
            "zero_variant_errors_pass": total_variant_errors == 0,
            "kabum_control_match_rate_pct": kabum_match_rate,
            "freshness_feasible_hours": not (kabum_results["stopped_early"] and pichau_results["stopped_early"]),
        },
    }

    out_path = TMP_DIR / "phase1_spike_report.json"
    out_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return report


if __name__ == "__main__":
    rep = run_spike()
    print(json.dumps(rep, ensure_ascii=False, indent=2))
