"""Spike 2 — Etapa 3: Medicao headless conservadora (Playwright, sem evasao).

- Usa Chrome real instalado na maquina em modo headless padrao.
- ZERO plugin stealth, ZERO solver de CAPTCHA, ZERO rotacao de proxy.
- Testa 10 URLs conhecidas da TerabyteShop (CSV curado) e 10 URLs conhecidas
  da Pichau (sitemap oficial).
- Para imediatamente se detectar bloqueio duro consecutivo (2 bloqueios seguidos)
  para respeitar os limites das lojas.
"""
from __future__ import annotations

import csv
import json
import re
import sys
import time
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = ROOT.parent.parent
TMP_DIR = REPO_ROOT / ".tmp"
TMP_DIR.mkdir(parents=True, exist_ok=True)

if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from source_kit.jsonld import detect_block_page, extract_product_jsonld

CHROME_PATH = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
POLITE_DELAY_S = 1.5


def _load_sample_urls() -> tuple[list[str], list[str]]:
    tb_urls: list[str] = []
    with (ROOT / "seed" / "terabyte_curated.csv").open(encoding="utf-8-sig", newline="") as fh:
        for row in csv.DictReader(fh):
            u = (row.get("link") or "").strip()
            if u.startswith("http"):
                tb_urls.append(u)
            if len(tb_urls) >= 10:
                break

    sm_path = TMP_DIR / "pichau_sitemap.xml"
    pi_urls: list[str] = []
    if sm_path.is_file():
        text = sm_path.read_text(encoding="utf-8")
        locs = re.findall(r"<loc>(https://www\.pichau\.com\.br/[^<]+)</loc>", text)
        gpus = [u for u in locs if "/placa-de-video-" in u and "pc-gamer" not in u]
        cpus = [u for u in locs if "/processador-" in u and "pc-gamer" not in u]
        pi_urls = gpus[-5:] + cpus[-5:]
    return tb_urls[:10], pi_urls[:10]


def _probe_store(page: Any, store: str, urls: list[str]) -> dict[str, Any]:
    res: dict[str, Any] = {
        "store": store,
        "sample_size": len(urls),
        "attempted": 0,
        "ok_jsonld": 0,
        "ok_no_jsonld": 0,
        "blocked": 0,
        "errors": 0,
        "stopped_early": False,
        "block_reasons": [],
        "total_ms": 0.0,
        "items": [],
    }
    consec_blocks = 0
    for url in urls:
        time.sleep(POLITE_DELAY_S)
        res["attempted"] += 1
        t0 = time.perf_counter()
        try:
            resp = page.goto(url, wait_until="domcontentloaded", timeout=20000)
            # Espera breve para eventual hidratacao normal (sem contornar desafio)
            page.wait_for_timeout(1200)
            http_status = resp.status if resp else 0
            html = page.content()
            elapsed = round((time.perf_counter() - t0) * 1000, 1)
            res["total_ms"] += elapsed

            block = detect_block_page(html, http_status)
            if block:
                res["blocked"] += 1
                res["block_reasons"].append(block)
                consec_blocks += 1
                res["items"].append({"url": url, "status": "bloqueado", "http_status": http_status, "reason": block, "elapsed_ms": elapsed})
                if consec_blocks >= 2:
                    res["stopped_early"] = True
                    break
                continue

            consec_blocks = 0
            parsed = extract_product_jsonld(html, page_url=url)
            if parsed and parsed.price_brl:
                res["ok_jsonld"] += 1
                res["items"].append({"url": url, "status": "ok", "http_status": http_status, "method": "jsonld", "price_brl": parsed.price_brl, "in_stock": parsed.in_stock, "elapsed_ms": elapsed})
            else:
                res["ok_no_jsonld"] += 1
                res["items"].append({"url": url, "status": "ok_sem_jsonld", "http_status": http_status, "method": "none", "elapsed_ms": elapsed})
        except Exception as exc:  # noqa: BLE001
            elapsed = round((time.perf_counter() - t0) * 1000, 1)
            res["total_ms"] += elapsed
            res["errors"] += 1
            res["items"].append({"url": url, "status": "error", "reason": f"{exc.__class__.__name__}: {str(exc)[:100]}", "elapsed_ms": elapsed})

    res["avg_ms"] = round(res["total_ms"] / max(1, res["attempted"]), 1)
    res["success_rate_pct"] = round((res["ok_jsonld"] / max(1, res["attempted"])) * 100, 1)
    return res


def main() -> int:
    from playwright.sync_api import sync_playwright

    tb_urls, pi_urls = _load_sample_urls()
    report: dict[str, Any] = {
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "mode": "standard_headless_no_evasion",
        "stores": {},
    }
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME_PATH, headless=True)
        context = browser.new_context(locale="pt-BR")
        page = context.new_page()
        report["stores"]["terabyte"] = _probe_store(page, "terabyte", tb_urls)
        report["stores"]["pichau"] = _probe_store(page, "pichau", pi_urls)
        browser.close()

    out = TMP_DIR / "spike2_headless_report.json"
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
