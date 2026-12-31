"""Coletor semanal de indicativo de preco de usado (OLX + ML usado, separados).

Reusa o padrao de ``D:\\venture\\olx-intel-price\\olx_ads.py``:
- Sem token, sem API de busca do ML, SEM contornar bloqueio (se bloquear, registra
  status='blocked' e segue para a proxima fonte).
- OLX via curl + extracao do payload RSC ``"ads":[...]``.
- ML usado via HTML publico de busca de usados (se bloquear/desafio, registra 'blocked').
- Regras duras em ``used_prices_math.py``: dedup, <=45 dias, IQR, mediana/p25/p75, N>=10.

Uso:
    python -m seed.collect_used_prices             # dry-run (nao grava no banco)
    python -m seed.collect_used_prices --apply     # grava em used_price_indicatives
"""
from __future__ import annotations

import json
import random
import re
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone
from urllib.parse import quote_plus

from used_prices_math import compute_used_indicative

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
CURL = shutil.which("curl.exe") or shutil.which("curl")

# Consultas por SKU da onda (termos especificos para reduzir falso positivo).
SKU_QUERIES: dict[str, dict] = {
    "gpu-rx-6600":        {"q": "rx 6600 8gb",      "must": ["6600"], "forbid": ["6600 xt", "6600xt", "6650", "pc gamer", "computador"]},
    "gpu-rx-6600-xt":     {"q": "rx 6600 xt",       "must": ["6600", "xt"], "forbid": ["pc gamer", "computador"]},
    "gpu-rx-6650-xt":     {"q": "rx 6650 xt",       "must": ["6650", "xt"], "forbid": ["pc gamer", "computador"]},
    "gpu-rtx-3050-8gb":   {"q": "rtx 3050 8gb",     "must": ["3050", "8"], "forbid": ["6gb", "notebook", "pc gamer"]},
    "gpu-rtx-3050-6gb":   {"q": "rtx 3050 6gb",     "must": ["3050", "6"], "forbid": ["8gb", "notebook", "pc gamer"]},
    "gpu-gtx-1660-super": {"q": "gtx 1660 super",   "must": ["1660", "super"], "forbid": ["pc gamer", "computador"]},
    "gpu-rx-6700-xt":     {"q": "rx 6700 xt",       "must": ["6700", "xt"], "forbid": ["pc gamer", "computador"]},
    "gpu-rtx-4060":       {"q": "rtx 4060",         "must": ["4060"], "forbid": ["4060 ti", "4060ti", "notebook", "pc gamer"]},
    "gpu-rx-7600":        {"q": "rx 7600",          "must": ["7600"], "forbid": ["7600 xt", "7600xt", "ryzen", "pc gamer"]},
    "gpu-arc-b580":       {"q": "intel arc b580",   "must": ["b580"], "forbid": ["pc gamer", "computador"]},
    "gpu-arc-b570":       {"q": "intel arc b570",   "must": ["b570"], "forbid": ["pc gamer", "computador"]},
    "gpu-arc-a770-16gb":  {"q": "intel arc a770 16gb", "must": ["a770"], "forbid": ["pc gamer"]},
    "gpu-arc-a750":       {"q": "intel arc a750",   "must": ["a750"], "forbid": ["pc gamer"]},
    "gpu-arc-a580":       {"q": "intel arc a580",   "must": ["a580"], "forbid": ["pc gamer"]},
    "gpu-rx-580-2304sp":  {"q": "rx 580 8gb 2304",  "must": ["580", "2304"], "forbid": ["2048", "pc gamer"]},
    "gpu-rx-580-2048sp":  {"q": "rx 580 2048sp",    "must": ["580", "2048"], "forbid": ["2304", "pc gamer"]},
    "gpu-rx-570":         {"q": "rx 570 4gb",       "must": ["570"], "forbid": ["5700", "pc gamer", "computador"]},
    "gpu-gtx-1060-6gb":   {"q": "gtx 1060 6gb",     "must": ["1060", "6"], "forbid": ["3gb", "pc gamer", "computador"]},
    "gpu-gtx-1650":       {"q": "gtx 1650 4gb",     "must": ["1650"], "forbid": ["super", "notebook", "pc gamer"]},
    "gpu-gtx-1650-super": {"q": "gtx 1650 super",   "must": ["1650", "super"], "forbid": ["pc gamer", "computador"]},
    "gpu-rx-5500-xt-8gb": {"q": "rx 5500 xt 8gb",   "must": ["5500", "8"], "forbid": ["4gb", "pc gamer", "computador"]},
}


def parse_price_brl(value: object) -> float | None:
    if not value:
        return None
    digits = re.sub(r"[^\d,]", "", str(value))
    if not digits:
        return None
    if "," in digits:
        digits = digits.replace(".", "").replace(",", ".")
    else:
        digits = digits.replace(".", "")
    try:
        v = float(digits)
        return v if v > 0 else None
    except ValueError:
        return None


def extract_olx_ads_array(page_html: str) -> list[dict]:
    """Mesmo extrator RSC de olx_ads.py (payload "ads":[...] escapado)."""
    marker = '\\"ads\\":['
    i = page_html.find(marker)
    if i < 0:
        return []
    start = i + len(marker) - 1
    depth = 0
    end = None
    for k in range(start, len(page_html)):
        ch = page_html[k]
        if ch == "[":
            depth += 1
        elif ch == "]":
            depth -= 1
            if depth == 0:
                end = k
                break
    if end is None:
        return []
    raw = page_html[start : end + 1]
    fixed = raw.replace('\\"', '"').replace("\\\\", "\\")
    try:
        data = json.loads(fixed)
    except json.JSONDecodeError:
        return []
    return data if isinstance(data, list) else []


def _curl_html(url: str, referer: str) -> tuple[int, str]:
    if not CURL:
        return 0, ""
    args = [
        CURL, "-sS", "-L", "--compressed", "--max-time", "25",
        "-A", UA,
        "-H", "Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "-H", "Accept-Language: pt-BR,pt;q=0.9",
        "-H", f"Referer: {referer}",
        "-w", "\n%{http_code}", url,
    ]
    proc = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=35)
    payload, _, code = (proc.stdout or "").rpartition("\n")
    try:
        http_code = int(code.strip())
    except ValueError:
        http_code = 0
    return http_code, payload


def _matches_title(title: str, rule: dict) -> bool:
    t = (title or "").lower()
    if any(f in t for f in rule.get("forbid", [])):
        return False
    return all(m in t for m in rule.get("must", []))


def fetch_olx_sku(sku: str, rule: dict) -> tuple[str, list[dict]]:
    url = f"https://www.olx.com.br/informatica/placas-de-video?q={quote_plus(rule['q'])}"
    code, html_txt = _curl_html(url, "https://www.olx.com.br/informatica/placas-de-video")
    if code in (403, 429, 503) or "cf-chl" in html_txt or "Just a moment" in html_txt:
        return "blocked", []
    if code != 200 or not html_txt:
        return "error", []
    ads = []
    for raw in extract_olx_ads_array(html_txt):
        title = raw.get("subject") or ""
        if not _matches_title(title, rule):
            continue
        price = parse_price_brl(raw.get("priceValue"))
        if price is None:
            continue
        ads.append({
            "list_id": raw.get("listId"),
            "title": title,
            "price_brl": price,
            "listed_at": raw.get("date"),
            "url": raw.get("url"),
        })
    return "ok", ads


def fetch_ml_usado_sku(sku: str, rule: dict) -> tuple[str, list[dict]]:
    """Coleta publica de anuncios de usado no ML (SEM API de busca, SEM bypass)."""
    slug = quote_plus(rule["q"]).replace("+", "-")
    url = f"https://lista.mercadolivre.com.br/informatica/componentes-pc/placas-video/{slug}_ITEM*CONDITION_2230581"
    code, html_txt = _curl_html(url, "https://www.mercadolivre.com.br/")
    if code in (401, 403, 429, 503) or "account-verification" in html_txt or "captcha" in html_txt.lower():
        return "blocked", []
    if code != 200 or not html_txt:
        return "error", []
    # Extrai blocos JSON-LD ou precos basicos se a pagina publica vier liberada.
    ads: list[dict] = []
    for m in re.finditer(r'property="itemprop".*?content="(\d+(?:\.\d+)?)"', html_txt):
        p = parse_price_brl(m.group(1))
        if p:
            ads.append({"list_id": f"ml-{len(ads)}", "title": rule["q"], "price_brl": p, "listed_at": None})
    return "ok", ads


def run(apply: bool = False, skus: list[str] | None = None) -> list[dict]:
    targets = {k: v for k, v in SKU_QUERIES.items() if not skus or k in skus}
    now = datetime.now(timezone.utc)
    results: list[dict] = []

    for sku, rule in targets.items():
        for source, fn in (("olx", fetch_olx_sku), ("ml_usado", fetch_ml_usado_sku)):
            src_status, ads = fn(sku, rule)
            if src_status == "blocked":
                rec = {
                    "product_sku": sku,
                    "source": source,
                    "n_raw": 0,
                    "n_valid": 0,
                    "n_stale_45d_removed": 0,
                    "n_outliers_removed": 0,
                    "median_brl": None,
                    "p25_brl": None,
                    "p75_brl": None,
                    "is_published": False,
                    "status": "blocked",
                    "collected_at": now.isoformat(),
                }
            elif src_status == "error":
                rec = {
                    "product_sku": sku,
                    "source": source,
                    "n_raw": 0,
                    "n_valid": 0,
                    "n_stale_45d_removed": 0,
                    "n_outliers_removed": 0,
                    "median_brl": None,
                    "p25_brl": None,
                    "p75_brl": None,
                    "is_published": False,
                    "status": "error",
                    "collected_at": now.isoformat(),
                }
            else:
                stats = compute_used_indicative(ads, now_ts=now.timestamp())
                rec = {
                    "product_sku": sku,
                    "source": source,
                    **stats,
                    "collected_at": now.isoformat(),
                }
            results.append(rec)
            print(f"[{source:8s}] {sku:20s} status={rec['status']:19s} raw={rec['n_raw']:3d} valid={rec['n_valid']:3d} med={rec['median_brl']}")
            time.sleep(0.4 + random.uniform(0.1, 0.4))

    if apply:
        from seed.run_seed import _connect

        con = _connect()
        try:
            cur = con.cursor()
            for r in results:
                cur.execute(
                    """INSERT INTO used_price_indicatives
                         (product_sku, source, n_raw, n_valid, n_stale_45d_removed, n_outliers_removed,
                          median_brl, p25_brl, p75_brl, is_published, status, collected_at, meta)
                       VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, NOW(), %s::jsonb)""",
                    (
                        r["product_sku"], r["source"], r["n_raw"], r["n_valid"],
                        r["n_stale_45d_removed"], r["n_outliers_removed"],
                        r["median_brl"], r["p25_brl"], r["p75_brl"],
                        r["is_published"], r["status"],
                        json.dumps({"query": SKU_QUERIES[r["product_sku"]]["q"]}),
                    ),
                )
            con.commit()
            print(f"COMMIT OK — {len(results)} registros gravados")
        finally:
            con.close()
    return results


if __name__ == "__main__":
    apply_flag = "--apply" in sys.argv
    run(apply=apply_flag)
