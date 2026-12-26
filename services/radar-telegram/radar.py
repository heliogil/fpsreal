#!/usr/bin/env python3
"""Radar Telegram — Poller stateless de canais publicos do Telegram (Rei do FPS).

Somente leitura via https://t.me/s/<canal> (sem conta, sem login, sem bot, sem MTProto).
Nunca altera tabelas de ofertas/catalogo do site.
"""
from __future__ import annotations

import argparse
import base64
import html as html_lib
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from typing import Any

BASE_DIR = Path(os.environ.get("RADAR_BASE_DIR", "/opt/radar-telegram"))
CHANNELS_PATH = BASE_DIR / "channels.json"
SYNONYMS_PATH = BASE_DIR / "synonyms.json"
SCHEMA_PATH = BASE_DIR / "schema.sql"
ENV_PATH = Path(os.environ.get("RADAR_PCB_ENV", "/opt/pc-builder-br/.env"))
DB_CONTAINER = os.environ.get("RADAR_DB_CONTAINER", "pcb_db")

USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
REQUEST_TIMEOUT_S = 20
DEGRADED_THRESHOLD = 3
DROP_ALERT_PCT = 10.0

REJECT_WORDS = (
    "notebook", "laptop", "usado", "seminovo", "recondicionado",
    "caixa vazia", "suporte ", "adaptador", "cabo ", "adesivo",
    "waterblock", "backplate avulso", "riser", "keycap", "pelicula",
    "computador completo", "pc gamer completo", "pc montado",
)

MIN_PRICE_BRL: dict[str, float] = {
    "gpu": 700.0,
    "cpu": 350.0,
    "motherboard": 300.0,
    "ram": 100.0,
    "storage": 120.0,
    "psu": 180.0,
    "case": 180.0,
    "cooler": 70.0,
}

STORE_PATTERNS: list[tuple[str, str]] = [
    (r"kabum\.com\.br|\bkabum\b|\bkbm\b", "KaBuM!"),
    (r"terabyteshop\.com\.br|\bterabyte\b", "TerabyteShop"),
    (r"pichau\.com\.br|\bpichau\b", "Pichau"),
    (r"mercadolivre\.com\.br|meli\.la|\bmercado\s*livre\b|\bml\b", "Mercado Livre"),
    (r"amazon\.com\.br|amzn\.to|\bamazon\b", "Amazon"),
    (r"magazineluiza\.com\.br|magalu\.com\.br|\bmagalu\b", "Magalu"),
    (r"aliexpress\.com|s\.click\.aliexpress|\baliexpress\b|\bali\b", "AliExpress"),
    (r"shopee\.com\.br|s\.shopee\.com\.br|\bshopee\b", "Shopee"),
    (r"guerradigital\.com\.br|guerra\s*digital", "Guerra Digital"),
    (r"gigantec\.com\.br|\bgigantec\b", "Gigantec"),
    (r"patoloco\.com\.br|\bpatoloco\b", "PatoLoco"),
    (r"gkinfo\.com\.br|gkinfostore|\bgkinfostore\b", "GK InfoStore"),
]


# ---------------------------------------------------------------------------
# PostgreSQL helper (via docker exec pcb_db psql, sem deps extras no host)
# ---------------------------------------------------------------------------

def _load_db_creds() -> tuple[str, str]:
    user = os.environ.get("POSTGRES_USER", "")
    db = os.environ.get("POSTGRES_DB", "")
    if not user or not db:
        try:
            if ENV_PATH.exists():
                raw_env = ENV_PATH.read_text(encoding="utf-8", errors="ignore")
                for raw in raw_env.splitlines():
                    line = raw.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    k, v = line.split("=", 1)
                    k = k.strip()
                    v = v.strip().strip('"').strip("'")
                    if k == "POSTGRES_USER" and not user:
                        user = v
                    elif k == "POSTGRES_DB" and not db:
                        db = v
        except (PermissionError, OSError):
            # Em execucao sem privilegio de leitura no .env, cai para env/defaults
            # em vez de quebrar o CLI com PermissionError.
            pass
    return user or "pcb_user", db or "pcb_db"


def psql_exec(sql: str, json_mode: bool = False) -> str:
    user, db = _load_db_creds()
    cmd = ["docker", "exec", "-i", DB_CONTAINER, "psql", "-v", "ON_ERROR_STOP=1", "-U", user, "-d", db]
    if json_mode:
        cmd.extend(["-t", "-A"])
    proc = subprocess.run(cmd, input=sql, text=True, capture_output=True, check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"psql failed ({proc.returncode}): {proc.stderr.strip()[:500]}")
    return proc.stdout.strip()


def b64_json_expr(payload: Any) -> str:
    raw = json.dumps(payload, ensure_ascii=False, default=str).encode("utf-8")
    b64 = base64.b64encode(raw).decode("ascii")
    return f"convert_from(decode('{b64}', 'base64'), 'UTF8')::jsonb"


def ensure_schema() -> None:
    if not SCHEMA_PATH.exists():
        raise FileNotFoundError(f"Schema not found: {SCHEMA_PATH}")
    psql_exec(SCHEMA_PATH.read_text(encoding="utf-8"))


# ---------------------------------------------------------------------------
# Config & catalog loading
# ---------------------------------------------------------------------------

def load_channels() -> list[dict[str, Any]]:
    data = json.loads(CHANNELS_PATH.read_text(encoding="utf-8"))
    out = []
    for item in data.get("channels", []):
        if isinstance(item, str):
            out.append({"slug": item.strip(), "label": item.strip(), "enabled": True})
        elif isinstance(item, dict) and item.get("enabled", True) and item.get("slug"):
            out.append(item)
    return out


def load_synonyms() -> tuple[dict[str, list[str]], dict[str, list[str]]]:
    if not SYNONYMS_PATH.exists():
        return {}, {}
    data = json.loads(SYNONYMS_PATH.read_text(encoding="utf-8"))
    return data.get("synonyms", {}), data.get("exclude_suffix_guards", {})


def load_catalog() -> list[dict[str, Any]]:
    sql = """
    SELECT COALESCE(json_agg(t), '[]'::json) FROM (
      SELECT
        p.sku,
        p.name,
        p.category,
        p.brand,
        MIN(o.price_brl) FILTER (WHERE o.is_available AND m.slug <> 'amostra') AS preco_referencia_rei
      FROM public.products p
      LEFT JOIN public.variants v ON v.product_id = p.id
      LEFT JOIN public.offers o ON o.variant_id = v.id
      LEFT JOIN public.merchants m ON m.id = o.merchant_id
      WHERE p.is_active AND p.sku <> 'cooler-stock-amd'
      GROUP BY p.id, p.sku, p.name, p.category, p.brand
      ORDER BY p.sku
    ) t;
    """
    out = psql_exec(sql, json_mode=True)
    return json.loads(out or "[]")


def get_channel_state(channel: str) -> dict[str, Any]:
    expr = b64_json_expr({"channel": channel})
    sql = f"""
    SELECT COALESCE(row_to_json(s), '{{}}'::json)
    FROM public.radar_telegram_state s
    WHERE s.channel = ({expr})->>'channel';
    """
    out = psql_exec(sql, json_mode=True)
    return json.loads(out) if out else {}


def get_last_observed_price(sku: str) -> float | None:
    expr = b64_json_expr({"sku": sku})
    sql = f"""
    SELECT preco_post::text
    FROM public.radar_telegram_observations
    WHERE sku = ({expr})->>'sku'
      AND preco_post IS NOT NULL
      AND COALESCE(motivo, '') <> 'variante_divergente'
    ORDER BY observed_at DESC, id DESC
    LIMIT 1;
    """
    out = psql_exec(sql, json_mode=True)
    if not out:
        return None
    try:
        return float(out)
    except ValueError:
        return None


# ---------------------------------------------------------------------------
# Fetching & HTML parsing (t.me/s/<canal>)
# ---------------------------------------------------------------------------

def fetch_channel_html(channel: str) -> tuple[int, str]:
    url = f"https://t.me/s/{channel}"
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/xhtml+xml",
            "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT_S) as resp:
            status = getattr(resp, "status", 200)
            body = resp.read().decode("utf-8", errors="replace")
            return status, body
    except urllib.error.HTTPError as exc:
        body = ""
        try:
            body = exc.read().decode("utf-8", errors="replace")[:200]
        except Exception:
            pass
        raise RuntimeError(f"HTTP {exc.code}: {exc.reason} {body}".strip()) from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"URLError: {exc.reason}") from exc


def _strip_html(fragment: str) -> str:
    text = re.sub(r"<br\s*/?>", "\n", fragment, flags=re.IGNORECASE)
    text = re.sub(r"</?(?:div|p|li|tr)[^>]*>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html_lib.unescape(text)
    lines = [re.sub(r"\s+", " ", ln).strip() for ln in text.splitlines()]
    return "\n".join(ln for ln in lines if ln)


def parse_posts(channel: str, page_html: str) -> list[dict[str, Any]]:
    # Verifica se o canal existe mesmo (quando username nao existe, Telegram redireciona
    # para pagina de preview generica sem tgme_channel_info / data-post).
    if "tgme_widget_message" not in page_html:
        if "tgme_page_title" not in page_html and "tgme_channel_info" not in page_html:
            raise RuntimeError("HTML inesperado ou canal inexistente (sem tgme_widget_message)")
        # Canal pode existir mas nao ter posts publicos
        if f'data-post="{channel}/' not in page_html:
            raise RuntimeError("Canal sem previa publica ou username inexistente (sem data-post)")

    blocks = page_html.split('class="tgme_widget_message_wrap')
    posts: list[dict[str, Any]] = []
    seen_ids: set[int] = set()
    for blk in blocks[1:]:
        m_id = re.search(r'data-post="([^"/]+)/(\d+)"', blk)
        if not m_id:
            continue
        post_ch, post_num = m_id.group(1), int(m_id.group(2))
        if post_ch.lower() != channel.lower() or post_num in seen_ids:
            continue
        seen_ids.add(post_num)

        m_text = re.search(
            r'class="tgme_widget_message_text[^"]*"[^>]*>(.*?)</div>',
            blk,
            flags=re.DOTALL,
        )
        raw_html = m_text.group(1) if m_text else ""
        links = re.findall(r'href="(https?://[^"]+)"', raw_html)
        text = _strip_html(raw_html)
        if not text:
            continue

        posts.append({
            "channel": channel,
            "post_id": post_num,
            "url_post": f"https://t.me/{post_ch}/{post_num}",
            "text": text,
            "links": links,
        })

    posts.sort(key=lambda p: p["post_id"])
    return posts


# ---------------------------------------------------------------------------
# Extraction & SKU matching
# ---------------------------------------------------------------------------

def norm(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9+]+", " ", (text or "").lower())).strip()


def extract_price_brl(text: str) -> float | None:
    """Prioriza 'R$ X.XXX,XX' do corpo do post, ignorando 'de R$...', parcelas e descontos."""
    por_match = re.search(
        r"\bpor(?:\s+apenas)?\s*[:\-]?\s*R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d{1,3}(?:\.\d{3})+|\d+)",
        text,
        flags=re.IGNORECASE,
    )
    if por_match:
        raw_num = por_match.group(1)
        val = float(raw_num.replace(".", "").replace(",", ".")) if "," in raw_num else float(raw_num.replace(".", ""))
        if val > 0:
            return val

    candidates_primary: list[float] = []
    candidates_fallback: list[float] = []

    for m in re.finditer(r"R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d{1,3}(?:\.\d{3})+|\d+)", text, flags=re.IGNORECASE):
        raw_num = m.group(1)
        start = m.start()
        prefix = text[max(0, start - 28):start].lower()
        is_noise = bool(re.search(r"(\d+\s*x\s*(de)?|parcela|economiz|desconto\s+de|off\s+de|frete|cashback|cupom\s+de|\bde)\s*$", prefix))
        if "," in raw_num:
            val = float(raw_num.replace(".", "").replace(",", "."))
        else:
            val = float(raw_num.replace(".", ""))
        if val <= 0:
            continue
        if is_noise:
            continue
        if "," in raw_num:
            candidates_primary.append(val)
        else:
            candidates_fallback.append(val)

    if candidates_primary:
        return candidates_primary[0]
    if candidates_fallback:
        return candidates_fallback[0]
    return None


def extract_store(text: str, links: list[str]) -> str | None:
    haystack = (text + " " + " ".join(links)).lower()
    for pat, label in STORE_PATTERNS:
        if re.search(pat, haystack, flags=re.IGNORECASE):
            return label
    return None


def extract_coupon(text: str) -> str | None:
    patterns = [
        r"(?:use\s+o\s+|aplique\s+o\s+|c[oó]digo\s+|cupom[:\s]+)([A-Z0-9][A-Z0-9_-]{2,24})\b",
        r"🎟️?\s*cupom\s*[:\-]?\s*([A-Z0-9][A-Z0-9_-]{2,24})\b",
    ]
    ignore = {"NO", "NA", "DO", "DA", "DE", "EM", "APP", "SITE", "LINK", "AQUI", "MAIS", "PARA", "COM", "SEM", "FRETE", "OFF", "DE", "HOJE", "PIX", "CARRINHO"}
    for pat in patterns:
        for m in re.finditer(pat, text, flags=re.IGNORECASE):
            token = m.group(1).strip()
            if token.upper() in ignore:
                continue
            # Preferir tokens que contenham digito ou estejam em MAIUSCULAS no post original
            if any(c.isdigit() for c in token) or token.isupper():
                return token
    return None


def extract_product_title(text: str) -> str:
    for ln in text.splitlines():
        clean = re.sub(r"^[🔥⚡💥🛒🚨🏷️💸✅🎁📌⭐📣\s\-•*]+", "", ln).strip()
        if len(clean) >= 6:
            return clean[:200]
    return text.strip()[:200]


def extract_vram_gb_set(text: str) -> set[int]:
    """Extrai valores de VRAM (ex.: 8GB, 12 GB, 16GB, 24GB, 32GB) declarados em texto."""
    found: set[int] = set()
    for m in re.finditer(r"\b(\d{1,2})\s*gb\b", text, flags=re.IGNORECASE):
        val = int(m.group(1))
        if val in {4, 6, 8, 10, 11, 12, 16, 20, 24, 32, 48}:
            found.add(val)
    return found


def is_vram_variant_divergent(prod: dict[str, Any], text: str) -> bool:
    """Detecta divergencia de VRAM para GPUs cujo nome de catalogo declara VRAM."""
    if prod.get("category") != "gpu":
        return False
    catalog_vram = extract_vram_gb_set(prod.get("name", ""))
    if not catalog_vram:
        return False
    post_vram = extract_vram_gb_set(text)
    if not post_vram:
        return False
    return catalog_vram.isdisjoint(post_vram)


def match_skus_in_post(
    text: str,
    price_brl: float | None,
    catalog: list[dict[str, Any]],
    synonyms: dict[str, list[str]],
    exclude_guards: dict[str, list[str]],
) -> list[dict[str, Any]]:
    t_norm = norm(text)
    if any(w in t_norm for w in REJECT_WORDS):
        return []
    t_pad = f" {t_norm} "

    matches: list[tuple[int, dict[str, Any], str, bool]] = []
    for prod in catalog:
        sku = prod["sku"]
        cat = prod["category"]
        if price_brl is not None and price_brl < MIN_PRICE_BRL.get(cat, 50.0):
            continue

        guards = exclude_guards.get(sku, [])
        if any(f" {norm(g)} " in t_pad for g in guards):
            continue

        phrases = [prod["name"]] + synonyms.get(sku, [])
        best_phrase = ""
        for phrase in phrases:
            p_norm = norm(phrase)
            if not p_norm or len(p_norm) < 4:
                continue
            if f" {p_norm} " in t_pad:
                if len(p_norm) > len(best_phrase):
                    best_phrase = p_norm
        if best_phrase:
            divergent = is_vram_variant_divergent(prod, text)
            matches.append((len(best_phrase), prod, best_phrase, divergent))

    # Dedupe por especificidade (ex.: se RTX 5060 Ti casou, nao duplicar RTX 5060)
    matches.sort(key=lambda x: x[0], reverse=True)
    selected: list[dict[str, Any]] = []
    covered_phrases: list[str] = []
    seen_skus: set[str] = set()
    for _, prod, phrase, divergent in matches:
        sku = prod["sku"]
        if sku in seen_skus:
            continue
        if any(phrase != cp and phrase in cp for cp in covered_phrases):
            continue
        seen_skus.add(sku)
        covered_phrases.append(phrase)
        item = dict(prod)
        item["_variante_divergente"] = divergent
        selected.append(item)
    return selected


# ---------------------------------------------------------------------------
# Persistence & cycle runner
# ---------------------------------------------------------------------------

def record_channel_success(
    channel: str,
    new_watermark: int,
    http_status: int,
    posts_fetched: int,
    posts_new: int,
    matches_count: int,
    alerts_created: int,
) -> None:
    expr = b64_json_expr({
        "channel": channel,
        "last_post_id": new_watermark,
        "http_status": http_status,
        "posts_fetched": posts_fetched,
        "posts_new": posts_new,
        "matches_count": matches_count,
        "alerts_created": alerts_created,
    })
    sql = f"""
    WITH p AS (SELECT {expr} AS j)
    INSERT INTO public.radar_telegram_state (
        channel, last_post_id, last_ok_at, consecutive_failures, last_error, degraded, updated_at
    )
    SELECT
        j->>'channel',
        (j->>'last_post_id')::bigint,
        now(),
        0,
        NULL,
        false,
        now()
    FROM p
    ON CONFLICT (channel) DO UPDATE SET
        last_post_id = GREATEST(public.radar_telegram_state.last_post_id, EXCLUDED.last_post_id),
        last_ok_at = now(),
        consecutive_failures = 0,
        last_error = NULL,
        degraded = false,
        updated_at = now();

    WITH p AS (SELECT {expr} AS j)
    INSERT INTO public.radar_telegram_runs (
        channel, ok, http_status, posts_fetched, posts_new, matches_count, alerts_created, error
    )
    SELECT
        j->>'channel',
        true,
        (j->>'http_status')::int,
        (j->>'posts_fetched')::int,
        (j->>'posts_new')::int,
        (j->>'matches_count')::int,
        (j->>'alerts_created')::int,
        NULL
    FROM p;
    """
    psql_exec(sql)


def record_channel_failure(channel: str, error_msg: str, http_status: int | None = None) -> None:
    expr = b64_json_expr({
        "channel": channel,
        "error": error_msg[:500],
        "http_status": http_status,
        "threshold": DEGRADED_THRESHOLD,
    })
    sql = f"""
    WITH p AS (SELECT {expr} AS j)
    INSERT INTO public.radar_telegram_state (
        channel, last_post_id, last_failure_at, consecutive_failures, last_error, degraded, updated_at
    )
    SELECT
        j->>'channel',
        0,
        now(),
        1,
        j->>'error',
        (1 >= (j->>'threshold')::int),
        now()
    FROM p
    ON CONFLICT (channel) DO UPDATE SET
        last_failure_at = now(),
        consecutive_failures = public.radar_telegram_state.consecutive_failures + 1,
        last_error = EXCLUDED.last_error,
        degraded = (public.radar_telegram_state.consecutive_failures + 1 >= (SELECT (j->>'threshold')::int FROM p)),
        updated_at = now();

    WITH p AS (SELECT {expr} AS j)
    INSERT INTO public.radar_telegram_runs (
        channel, ok, http_status, posts_fetched, posts_new, matches_count, alerts_created, error
    )
    SELECT
        j->>'channel',
        false,
        NULLIF(j->>'http_status', '')::int,
        0, 0, 0, 0,
        j->>'error'
    FROM p;
    """
    psql_exec(sql)


def save_observation_and_maybe_alert(
    post: dict[str, Any],
    prod: dict[str, Any],
    price_brl: float | None,
    store: str | None,
    coupon: str | None,
    title: str,
) -> tuple[bool, bool]:
    """Insere observacao (dedupe por channel, post_id, sku) e gera alerta se regra bater."""
    sku = prod["sku"]
    divergent = bool(prod.get("_variante_divergente", False))
    prev_seen = None if divergent else get_last_observed_price(sku)
    ref_raw = prod.get("preco_referencia_rei")
    ref_price = float(ref_raw) if ref_raw is not None else None
    obs_motivo = "variante_divergente" if divergent else None

    obs_expr = b64_json_expr({
        "channel": post["channel"],
        "post_id": post["post_id"],
        "url_post": post["url_post"],
        "sku": sku,
        "produto_post": title,
        "preco_post": price_brl,
        "loja": store,
        "cupom": coupon,
        "motivo": obs_motivo,
        "raw_text": post["text"][:4000],
    })
    obs_sql = f"""
    WITH p AS (SELECT {obs_expr} AS j),
    ins AS (
        INSERT INTO public.radar_telegram_observations (
            channel, post_id, url_post, sku, produto_post, preco_post, loja, cupom, motivo, raw_text
        )
        SELECT
            j->>'channel',
            (j->>'post_id')::bigint,
            j->>'url_post',
            j->>'sku',
            j->>'produto_post',
            CASE WHEN j->>'preco_post' IS NULL OR j->>'preco_post' = 'None' THEN NULL ELSE (j->>'preco_post')::numeric END,
            NULLIF(j->>'loja', ''),
            NULLIF(j->>'cupom', ''),
            NULLIF(j->>'motivo', ''),
            j->>'raw_text'
        FROM p
        ON CONFLICT (channel, post_id, sku) DO NOTHING
        RETURNING id
    )
    SELECT count(*) FROM ins;
    """
    obs_inserted = int(psql_exec(obs_sql, json_mode=True) or "0") > 0
    if not obs_inserted:
        return False, False

    if divergent:
        return True, False

    motivo: str | None = None
    diff_pct: float | None = None
    if price_brl is not None:
        if ref_price is not None and ref_price > 0:
            diff_pct = round(((price_brl - ref_price) / ref_price) * 100.0, 2)
            if price_brl < ref_price:
                motivo = "below_rei_offer"
        elif prev_seen is None:
            # Sem base de comparacao no Rei e sem coleta anterior: registra alerta nao_confirmado
            motivo = "no_ref_price"

        if motivo is None and prev_seen is not None and prev_seen > 0:
            drop = ((price_brl - prev_seen) / prev_seen) * 100.0
            if drop <= -DROP_ALERT_PCT:
                motivo = "drop_10pct_vs_last_seen"
                if diff_pct is None:
                    diff_pct = round(drop, 2)

    if motivo is None:
        return True, False

    alert_expr = b64_json_expr({
        "channel": post["channel"],
        "post_id": post["post_id"],
        "url_post": post["url_post"],
        "sku": sku,
        "produto_post": title,
        "preco_post": price_brl,
        "loja": store,
        "cupom": coupon,
        "preco_referencia_rei": ref_price,
        "diferenca_pct": diff_pct,
        "motivo": motivo,
        "raw_text": post["text"][:4000],
    })
    alert_sql = f"""
    WITH p AS (SELECT {alert_expr} AS j),
    ins AS (
        INSERT INTO public.radar_telegram_alerts (
            channel, post_id, url_post, sku, produto_post, preco_post, loja, cupom,
            preco_referencia_rei, diferenca_pct, motivo, raw_text, conferido
        )
        SELECT
            j->>'channel',
            (j->>'post_id')::bigint,
            j->>'url_post',
            j->>'sku',
            j->>'produto_post',
            CASE WHEN j->>'preco_post' IS NULL THEN NULL ELSE (j->>'preco_post')::numeric END,
            NULLIF(j->>'loja', ''),
            NULLIF(j->>'cupom', ''),
            CASE WHEN j->>'preco_referencia_rei' IS NULL THEN NULL ELSE (j->>'preco_referencia_rei')::numeric END,
            CASE WHEN j->>'diferenca_pct' IS NULL THEN NULL ELSE (j->>'diferenca_pct')::numeric END,
            j->>'motivo',
            j->>'raw_text',
            false
        FROM p
        ON CONFLICT (channel, post_id, sku) DO NOTHING
        RETURNING id
    )
    SELECT count(*) FROM ins;
    """
    alert_inserted = int(psql_exec(alert_sql, json_mode=True) or "0") > 0
    return True, alert_inserted


def run_cycle(as_json: bool = False) -> int:
    ensure_schema()
    channels = load_channels()
    synonyms, exclude_guards = load_synonyms()
    catalog = load_catalog()

    summary: list[dict[str, Any]] = []
    any_error = False

    for ch_cfg in channels:
        ch = ch_cfg["slug"]
        ch_result: dict[str, Any] = {
            "channel": ch,
            "ok": False,
            "http_status": None,
            "posts_fetched": 0,
            "posts_new": 0,
            "matches": 0,
            "alerts_created": 0,
            "matched_items": [],
            "error": None,
        }
        try:
            state = get_channel_state(ch)
            watermark = int(state.get("last_post_id") or 0)
            status, body = fetch_channel_html(ch)
            ch_result["http_status"] = status
            if status != 200:
                raise RuntimeError(f"HTTP {status}")

            posts = parse_posts(ch, body)
            ch_result["posts_fetched"] = len(posts)
            new_posts = [p for p in posts if p["post_id"] > watermark]
            ch_result["posts_new"] = len(new_posts)

            max_id = watermark
            for post in new_posts:
                if post["post_id"] > max_id:
                    max_id = post["post_id"]
                price = extract_price_brl(post["text"])
                store = extract_store(post["text"], post["links"])
                coupon = extract_coupon(post["text"])
                title = extract_product_title(post["text"])
                matched_prods = match_skus_in_post(
                    post["text"], price, catalog, synonyms, exclude_guards
                )
                for prod in matched_prods:
                    obs_ok, alert_ok = save_observation_and_maybe_alert(
                        post, prod, price, store, coupon, title
                    )
                    if obs_ok:
                        ch_result["matches"] += 1
                        ch_result["matched_items"].append({
                            "sku": prod["sku"],
                            "post_id": post["post_id"],
                            "url_post": post["url_post"],
                            "preco_post": price,
                            "preco_referencia_rei": float(prod["preco_referencia_rei"]) if prod.get("preco_referencia_rei") is not None else None,
                            "loja": store,
                            "cupom": coupon,
                            "alert_created": alert_ok,
                        })
                    if alert_ok:
                        ch_result["alerts_created"] += 1

            record_channel_success(
                ch,
                max_id,
                status,
                ch_result["posts_fetched"],
                ch_result["posts_new"],
                ch_result["matches"],
                ch_result["alerts_created"],
            )
            ch_result["ok"] = True
        except Exception as exc:
            any_error = True
            err_str = str(exc)
            m_http = re.search(r"HTTP\s+(\d{3})", err_str)
            http_code = int(m_http.group(1)) if m_http else None
            ch_result["http_status"] = http_code
            ch_result["error"] = err_str
            try:
                record_channel_failure(ch, err_str, http_code)
            except Exception as db_exc:
                ch_result["error"] = f"{err_str} | db_log_err={db_exc}"
        summary.append(ch_result)

    if as_json:
        print(json.dumps({"ran_at": datetime.now(timezone.utc).isoformat(), "catalog_skus": len(catalog), "results": summary}, ensure_ascii=False, indent=2))
    else:
        print(f"Radar Telegram — ciclo concluido ({len(catalog)} SKUs ativos carregados)")
        for r in summary:
            flag = "OK" if r["ok"] else "FALHA"
            print(
                f"  [{flag}] {r['channel']:<22} http={r['http_status']} "
                f"lidos={r['posts_fetched']:>2} novos={r['posts_new']:>2} "
                f"casamentos={r['matches']:>2} alertas={r['alerts_created']:>2}"
                + (f" err={r['error']}" if r["error"] else "")
            )
    return 0 if not any_error else 1


def show_status(as_json: bool = False) -> int:
    ensure_schema()
    channels = load_channels()
    configured_slugs = [c["slug"] for c in channels]
    expr = b64_json_expr({"channels": configured_slugs})
    sql = f"""
    WITH cfg AS (
      SELECT jsonb_array_elements_text(({expr})->'channels') AS channel
    ),
    r24 AS (
      SELECT
        channel,
        COALESCE(SUM(posts_new), 0) AS posts_lidos_24h,
        COALESCE(SUM(alerts_created), 0) AS alertas_gerados_24h
      FROM public.radar_telegram_runs
      WHERE ran_at >= now() - interval '24 hours'
      GROUP BY channel
    )
    SELECT COALESCE(json_agg(row_data ORDER BY row_data.channel), '[]'::json) FROM (
      SELECT
        c.channel,
        CASE
          WHEN COALESCE(s.degraded, false) THEN 'DEGRADADO'
          WHEN s.last_ok_at IS NULL AND s.last_failure_at IS NOT NULL THEN 'FALHA'
          WHEN s.last_ok_at IS NULL THEN 'PENDENTE'
          ELSE 'OK'
        END AS status,
        s.last_ok_at AS ultimo_ok,
        s.last_failure_at AS ultima_falha,
        COALESCE(s.consecutive_failures, 0) AS falhas_consecutivas,
        s.last_error AS ultimo_erro,
        COALESCE(s.last_post_id, 0) AS last_post_id,
        COALESCE(r24.posts_lidos_24h, 0) AS posts_lidos_24h,
        COALESCE(r24.alertas_gerados_24h, 0) AS alertas_gerados_24h
      FROM cfg c
      LEFT JOIN public.radar_telegram_state s ON s.channel = c.channel
      LEFT JOIN r24 ON r24.channel = c.channel
    ) row_data;
    """
    rows = json.loads(psql_exec(sql, json_mode=True) or "[]")
    if as_json:
        print(json.dumps(rows, ensure_ascii=False, indent=2))
        return 0

    print(f"{'CANAL':<22} {'STATUS':<10} {'ULTIMO_OK':<22} {'ULTIMA_FALHA':<22} {'FALHAS':>6} {'LIDOS_24H':>9} {'ALERTAS_24H':>11} {'ULTIMO_ERRO'}")
    print("-" * 130)
    for r in rows:
        u_ok = (r["ultimo_ok"] or "-")[:19].replace("T", " ")
        u_fl = (r["ultima_falha"] or "-")[:19].replace("T", " ")
        err = (r["ultimo_erro"] or "-")[:45]
        print(
            f"{r['channel']:<22} {r['status']:<10} {u_ok:<22} {u_fl:<22} "
            f"{r['falhas_consecutivas']:>6} {r['posts_lidos_24h']:>9} {r['alertas_gerados_24h']:>11} {err}"
        )
    return 0


def show_alerts(limit: int = 20, include_checked: bool = False) -> int:
    ensure_schema()
    where = "" if include_checked else "WHERE conferido = false"
    sql = f"""
    SELECT COALESCE(json_agg(t), '[]'::json) FROM (
      SELECT id, channel, post_id, url_post, sku, produto_post, preco_post,
             loja, cupom, preco_referencia_rei, diferenca_pct, motivo, criado_em, conferido
      FROM public.radar_telegram_alerts
      {where}
      ORDER BY criado_em DESC, id DESC
      LIMIT {int(limit)}
    ) t;
    """
    rows = json.loads(psql_exec(sql, json_mode=True) or "[]")
    print(json.dumps(rows, ensure_ascii=False, indent=2))
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(prog="radar", description="Radar Telegram (Rei do FPS)")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_run = sub.add_parser("run", help="Executa um ciclo de coleta stateless")
    p_run.add_argument("--json", action="store_true")

    p_status = sub.add_parser("status", help="Exibe status operacional por canal")
    p_status.add_argument("--json", action="store_true")

    p_alerts = sub.add_parser("alerts", help="Lista fila de alertas")
    p_alerts.add_argument("--limit", type=int, default=20)
    p_alerts.add_argument("--all", action="store_true")

    args = parser.parse_args()
    if args.cmd == "run":
        return run_cycle(as_json=args.json)
    if args.cmd == "status":
        return show_status(as_json=args.json)
    if args.cmd == "alerts":
        return show_alerts(limit=args.limit, include_checked=args.all)
    return 2


if __name__ == "__main__":
    sys.exit(main())
