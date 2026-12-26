"""Pure deterministic parsers and normalizers for Steam BR game data.

No network or database I/O here — every function is unit-testable in isolation.
"""
from __future__ import annotations

import datetime as dt
import html as html_lib
import re
import sys
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional

# Allow conservative matching against the canonical hardware catalog SKUs.
_INGESTION_ROOT = Path(__file__).resolve().parent.parent
if str(_INGESTION_ROOT) not in sys.path:
    sys.path.insert(0, str(_INGESTION_ROOT))

try:
    from seed.catalog_data import CPUS as CATALOG_CPUS
    from seed.catalog_data import GPUS as CATALOG_GPUS
except Exception:  # pragma: no cover - fallback when copied standalone
    CATALOG_CPUS = []
    CATALOG_GPUS = []


_ROW_RE = re.compile(
    r'<a\s[^>]*class="[^"]*search_result_row[^"]*"[^>]*>(.*?)</a\s*>',
    re.DOTALL | re.IGNORECASE,
)
_ATTR_RE = re.compile(r'([a-zA-Z0-9_-]+)="([^"]*)"')
_TITLE_RE = re.compile(r'<span\s+class="title">(.*?)</span>', re.DOTALL | re.IGNORECASE)
_RELEASED_RE = re.compile(r'<div\s+class="search_released[^"]*">(.*?)</div>', re.DOTALL | re.IGNORECASE)
_DISCOUNT_RE = re.compile(r'data-discount="(\d+)"', re.IGNORECASE)
_PRICE_FINAL_RE = re.compile(r'data-price-final="(\d+)"', re.IGNORECASE)
_ORIG_PRICE_RE = re.compile(r'<div\s+class="discount_original_price"[^>]*>(.*?)</div>', re.DOTALL | re.IGNORECASE)
_FINAL_PRICE_RE = re.compile(r'<div\s+class="discount_final_price"[^>]*>(.*?)</div>', re.DOTALL | re.IGNORECASE)
_REVIEW_TOOLTIP_RE = re.compile(r'data-tooltip-html="([^"]+)"', re.IGNORECASE)
_REVIEW_PCT_RE = re.compile(r'(\d{1,3})\s*%')
_REVIEW_TOTAL_RE = re.compile(r'das?\s+([\d\.,]+)\s+an[aá]lise|of\s+the\s+([\d\.,]+)\s+user\s+review', re.IGNORECASE)
_SCRIPT_STYLE_RE = re.compile(
    r'<(script|style)\b[^>]*>.*?</\1\s*>',
    re.DOTALL | re.IGNORECASE,
)
_TAG_RE = re.compile(r'<[^>]+>')
MAX_TITLE_LEN = 200
_BRL_NUM_RE = re.compile(r'R\$\s*([\d\.]+,\d{2})')
_BR_MONTHS = {
    "jan": 1, "fev": 2, "mar": 3, "abr": 4, "mai": 5, "jun": 6,
    "jul": 7, "ago": 8, "set": 9, "out": 10, "nov": 11, "dez": 12,
    "feb": 2, "apr": 4, "may": 5, "aug": 8, "sep": 9, "oct": 10, "dec": 12,
}
_BR_DATE_RE = re.compile(r'(\d{1,2})\s*/\s*([a-zA-Z]{3})\.?\s*/\s*(\d{4})')


def slugify(text: str, max_len: int = 180) -> str:
    norm = unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode("ascii")
    norm = re.sub(r"[^a-zA-Z0-9]+", "-", norm.lower()).strip("-")
    return (norm or "game")[:max_len]


def strip_html(raw: str) -> str:
    if not raw:
        return ""
    text = _SCRIPT_STYLE_RE.sub(" ", raw)
    text = re.sub(r'<br\s*/?>', '\n', text, flags=re.IGNORECASE)
    text = re.sub(r'</li>', '\n', text, flags=re.IGNORECASE)
    text = _TAG_RE.sub(" ", text)
    text = html_lib.unescape(text)
    lines = [re.sub(r'\s+', ' ', ln).strip() for ln in text.splitlines()]
    return "\n".join(ln for ln in lines if ln)


def sanitize_title(raw: Any, max_len: int = MAX_TITLE_LEN) -> str:
    """Remove script/style blocks and HTML tags, normalize whitespace, truncate."""
    if raw is None:
        return ""
    cleaned = strip_html(str(raw))
    cleaned = re.sub(r'\s+', ' ', cleaned).strip()
    return cleaned[:max_len]


def safe_https_url(raw: Any, *, fallback: Optional[str] = None) -> Optional[str]:
    """Allow only absolute ``https://`` URLs (rejects ``javascript:``, ``data:``, etc.)."""
    if not raw:
        return fallback
    u = html_lib.unescape(str(raw)).strip()
    if u.lower().startswith("https://") and len(u) <= 2048 and not any(ch in u for ch in ("\r", "\n", "\x00")):
        return u
    return fallback


def parse_brl_price_text(text: str) -> Optional[float]:
    if not text:
        return None
    clean = html_lib.unescape(_TAG_RE.sub(" ", text)).strip()
    if any(tok in clean.lower() for tok in ("gratuito", "free to play", "free")):
        return 0.0
    m = _BRL_NUM_RE.search(clean)
    if not m:
        return None
    raw = m.group(1).replace(".", "").replace(",", ".")
    try:
        val = float(raw)
        return round(val, 2) if val >= 0 else None
    except ValueError:
        return None


def parse_br_release_date(text: Optional[str]) -> Optional[str]:
    if not text:
        return None
    m = _BR_DATE_RE.search(text.lower())
    if not m:
        return None
    day, mon_txt, year = int(m.group(1)), m.group(2), int(m.group(3))
    month = _BR_MONTHS.get(mon_txt)
    if not month:
        return None
    try:
        return dt.date(year, month, day).isoformat()
    except ValueError:
        return None


def parse_steam_review_tooltip(tooltip_html: str) -> dict[str, Any]:
    """Parses Steam BR search tooltip HTML into review summary fields."""
    if not tooltip_html:
        return {}
    plain = html_lib.unescape(tooltip_html)
    parts = [strip_html(p) for p in re.split(r'<br\s*/?>', plain, flags=re.IGNORECASE) if strip_html(p)]
    desc = parts[0][:80] if parts else None
    pct = None
    total = None
    if len(parts) >= 2:
        mp = _REVIEW_PCT_RE.search(parts[1])
        if mp:
            pct = float(mp.group(1))
        mt = _REVIEW_TOTAL_RE.search(parts[1])
        if mt:
            raw_total = (mt.group(1) or mt.group(2) or "").replace(".", "").replace(",", "")
            if raw_total.isdigit():
                total = int(raw_total)
    return {
        "steam_review_desc": desc,
        "steam_positive_pct": pct,
        "steam_total": total,
    }


@dataclass(frozen=True)
class SearchRowItem:
    appid: int
    name: str
    slug: str
    url: str
    currency: str
    region: str
    price_initial_brl: Optional[float]
    price_final_brl: Optional[float]
    discount_pct: int
    is_free: bool
    is_on_sale: bool
    is_bundle: bool = False
    release_date_text: Optional[str] = None
    release_date: Optional[str] = None
    steam_review_desc: Optional[str] = None
    steam_positive_pct: Optional[float] = None
    steam_total: Optional[int] = None


def parse_steam_search_rows(results_html: str, *, region: str = "br", currency: str = "BRL") -> list[SearchRowItem]:
    """Parses ``results_html`` from ``store.steampowered.com/search/results/``."""
    if not results_html:
        return []
    out: list[SearchRowItem] = []
    # Match opening <a ...> tag together with inner HTML
    anchor_re = re.compile(
        r'<a\s+([^>]*class="[^"]*search_result_row[^"]*"[^>]*)>(.*?)</a\s*>',
        re.DOTALL | re.IGNORECASE,
    )
    for m in anchor_re.finditer(results_html):
        attrs_raw, body = m.group(1), m.group(2)
        attrs = dict(_ATTR_RE.findall(attrs_raw))
        appid_raw = (attrs.get("data-ds-appid") or "").strip()
        bundle_raw = (attrs.get("data-ds-bundleid") or "").strip()
        if not appid_raw:
            continue
        # Some rows list multiple appids comma-separated (bundles/packages).
        first_id = appid_raw.split(",")[0].strip()
        if not first_id.isdigit():
            continue
        appid = int(first_id)
        is_bundle = bool(bundle_raw) or ("," in appid_raw)

        mt = _TITLE_RE.search(body)
        name = sanitize_title(mt.group(1)) if mt else ""
        if not name:
            continue

        raw_href = html_lib.unescape(attrs.get("href") or f"https://store.steampowered.com/app/{appid}/").split("?")[0]
        href = safe_https_url(raw_href, fallback=f"https://store.steampowered.com/app/{appid}/")
        assert href is not None
        mr = _RELEASED_RE.search(body)
        released_text = strip_html(mr.group(1)) if mr else None

        md = _DISCOUNT_RE.search(body)
        discount_pct = int(md.group(1)) if md else 0

        mpf = _PRICE_FINAL_RE.search(body)
        final_price: Optional[float] = None
        orig_price: Optional[float] = None
        is_free = False

        mo = _ORIG_PRICE_RE.search(body)
        if mo:
            orig_price = parse_brl_price_text(mo.group(1))
        mfp = _FINAL_PRICE_RE.search(body)
        if mfp:
            final_price = parse_brl_price_text(mfp.group(1))

        # Guard: if non-BRL currency symbol appears in visible price block without R$, skip price
        if final_price is None and mpf:
            cents = int(mpf.group(1))
            if cents == 0:
                if re.search(r'\b(gratuito|free)\b', body, re.IGNORECASE):
                    final_price = 0.0
                    orig_price = 0.0
                    is_free = True
            elif "R$" in body or (region == "br" and currency == "BRL" and not re.search(r'[$€£¥]\s*\d', body.replace("R$", ""))):
                final_price = round(cents / 100.0, 2)

        # Reject rows explicitly priced in another currency
        body_no_brl = body.replace("R$", "")
        if re.search(r'(?:USD|EUR|GBP|ARS|CLP|PEN|COP|US\$)\s*\d', body_no_brl, re.IGNORECASE):
            continue

        if final_price == 0.0:
            is_free = True
            if orig_price is None:
                orig_price = 0.0
        elif final_price is not None and orig_price is None:
            orig_price = final_price

        rev: dict[str, Any] = {}
        mrt = _REVIEW_TOOLTIP_RE.search(body)
        if mrt:
            rev = parse_steam_review_tooltip(mrt.group(1))

        out.append(
            SearchRowItem(
                appid=appid,
                name=name,
                slug=slugify(name),
                url=href,
                currency=currency,
                region=region,
                price_initial_brl=orig_price,
                price_final_brl=final_price,
                discount_pct=max(0, min(100, discount_pct)),
                is_free=is_free,
                is_on_sale=discount_pct > 0,
                is_bundle=is_bundle,
                release_date_text=released_text,
                release_date=parse_br_release_date(released_text),
                steam_review_desc=rev.get("steam_review_desc"),
                steam_positive_pct=rev.get("steam_positive_pct"),
                steam_total=rev.get("steam_total"),
            )
        )
    return out


_ESSENCIAL_KEYWORDS = (
    "expansion", "expansao", "expansão", "story", "campaign", "campanha",
    "season pass", "passe de temporada", "chapter", "capitulo", "capítulo",
    "episode", "episodio", "episódio", "mission", "missao", "missão",
    "shadow of the erdtree", "phantom liberty", "blood and wine",
    "hearts of stone", "new area", "dlc pack", "bundle", "character",
    "fighter", "hero", "map pack", "civilization", "faction", "mode",
)
_COSMETICO_KEYWORDS = (
    "skin", "soundtrack", "ost", "artbook", "art book", "wallpaper",
    "cosmetic", "cosmetico", "cosmético", "costume", "outfit", "traje",
    "pack de roupa", "emblem", "banner", "avatar", "theme", "tema",
    "digital bonus", "supporter pack", "bonus", "pre-order", "preorder",
    "music", "musica", "música", "voice", "paint", "camo", "sticker",
)


def classify_dlc(name: str, description: str = "") -> tuple[str, str, bool]:
    """Classifies a DLC as ``essencial`` / ``cosmetico`` / ``indefinido``.

    Always returns ``is_hypothesis=True`` so consumers never mistake the
    metadata heuristic for verified editorial fact.
    """
    hay = f"{name or ''} {description or ''}".lower()
    for kw in _COSMETICO_KEYWORDS:
        if kw in hay:
            return ("cosmetico", f"keyword_cosmetico:{kw}", True)
    for kw in _ESSENCIAL_KEYWORDS:
        if kw in hay:
            return ("essencial", f"keyword_essencial:{kw}", True)
    return ("indefinido", "sem_regra_aplicavel", True)


def classify_edition(name: str, *, is_bundle: bool = False) -> str:
    low = (name or "").lower()
    if is_bundle or "bundle" in low or "pacote" in low or "collection" in low or "trilogy" in low:
        return "bundle"
    if "goty" in low or "game of the year" in low or "edição do ano" in low:
        return "goty"
    if "ultimate" in low or "definitive" in low or "complete" in low or "completa" in low:
        return "ultimate"
    if "deluxe" in low or "gold" in low or "premium" in low or "digital" in low:
        return "deluxe"
    if "edition" in low or "edição" in low or "edicao" in low:
        return "edition"
    return "standard"


_RAM_RE = re.compile(r'(\d+(?:[.,]\d+)?)\s*(GB|MB)\s*(?:de\s*)?RAM', re.IGNORECASE)
_STORAGE_RE = re.compile(r'(\d+(?:[.,]\d+)?)\s*(GB|TB|MB)\s*(?:de\s*)?(?:espaço|espaco|space|armazenamento|dispon[ií]vel|available)?', re.IGNORECASE)


def _to_gb(value_str: str, unit: str) -> Optional[float]:
    try:
        val = float(value_str.replace(",", "."))
    except ValueError:
        return None
    u = unit.upper()
    if u == "TB":
        return round(val * 1024.0, 1)
    if u == "MB":
        return round(val / 1024.0, 1)
    return round(val, 1)


def _build_sku_patterns() -> tuple[list[tuple[str, re.Pattern[str]]], list[tuple[str, re.Pattern[str]]]]:
    gpu_pats: list[tuple[str, re.Pattern[str]]] = []
    cpu_pats: list[tuple[str, re.Pattern[str]]] = []

    for row in CATALOG_GPUS:
        sku, name = row[0], row[1]
        # Strip leading brand prefix & VRAM suffix for flexible matching
        core = re.sub(r'^(GeForce|Radeon)\s+', '', name, flags=re.IGNORECASE)
        core_no_vram = re.sub(r'\s+\d+\s*GB$', '', core, flags=re.IGNORECASE).strip()
        # Require word boundaries and avoid matching "RTX 4060" inside "RTX 4060 Ti"
        pat = re.compile(r'\b' + re.escape(core_no_vram) + r'(?!\s*(?:ti|super|xt|xtx|gre))\b', re.IGNORECASE)
        gpu_pats.append((sku, pat))

    for row in CATALOG_CPUS:
        sku, name = row[0], row[1]
        core = re.sub(r'^(AMD|Intel)\s+', '', name, flags=re.IGNORECASE).strip()
        pat = re.compile(r'\b' + re.escape(core) + r'\b', re.IGNORECASE)
        cpu_pats.append((sku, pat))

    # Match longer/more specific names first (e.g., "RTX 4060 Ti" before "RTX 4060")
    gpu_pats.sort(key=lambda pair: len(pair[1].pattern), reverse=True)
    cpu_pats.sort(key=lambda pair: len(pair[1].pattern), reverse=True)
    return gpu_pats, cpu_pats


_GPU_PATTERNS, _CPU_PATTERNS = _build_sku_patterns()


def match_hardware_skus(cpu_text: Optional[str], gpu_text: Optional[str]) -> tuple[Optional[str], Optional[str], Optional[float]]:
    """Conservatively links requirement strings to Rei do FPS catalog SKUs."""
    matched_cpu: Optional[str] = None
    matched_gpu: Optional[str] = None

    if cpu_text:
        norm_cpu = re.sub(r'\s+', ' ', cpu_text)
        for sku, pat in _CPU_PATTERNS:
            if pat.search(norm_cpu):
                matched_cpu = sku
                break

    if gpu_text:
        norm_gpu = re.sub(r'\s+', ' ', gpu_text)
        for sku, pat in _GPU_PATTERNS:
            if pat.search(norm_gpu):
                matched_gpu = sku
                break

    if matched_cpu and matched_gpu:
        conf = 0.90
    elif matched_cpu or matched_gpu:
        conf = 0.70
    else:
        conf = None
    return matched_cpu, matched_gpu, conf


def parse_steam_requirements_html(raw_html: str) -> dict[str, Any]:
    """Extracts OS, CPU, GPU, RAM (GB), storage (GB), and SKU matches."""
    if not raw_html:
        return {}
    plain = strip_html(raw_html)
    os_text = cpu_text = gpu_text = None
    ram_gb = storage_gb = None

    for line in plain.splitlines():
        low = line.lower()
        if ":" in line:
            label, val = line.split(":", 1)
            label_low = label.lower().strip()
            val = val.strip()
            if label_low in ("so", "os", "sistema operacional", "operating system"):
                os_text = val
            elif label_low in ("processador", "processor", "cpu"):
                cpu_text = val
            elif label_low in ("placa de vídeo", "placa de video", "graphics", "vídeo", "video", "gpu"):
                gpu_text = val
            elif label_low in ("memória", "memoria", "memory", "ram"):
                mr = _RAM_RE.search(line)
                if mr:
                    ram_gb = _to_gb(mr.group(1), mr.group(2))
                else:
                    m2 = re.search(r'(\d+(?:[.,]\d+)?)\s*(GB|MB)', val, re.IGNORECASE)
                    if m2:
                        ram_gb = _to_gb(m2.group(1), m2.group(2))
            elif label_low in ("armazenamento", "storage", "disco rígido", "hard drive"):
                ms = _STORAGE_RE.search(val)
                if ms:
                    storage_gb = _to_gb(ms.group(1), ms.group(2))
        elif ram_gb is None and "ram" in low:
            mr = _RAM_RE.search(line)
            if mr:
                ram_gb = _to_gb(mr.group(1), mr.group(2))

    matched_cpu_sku, matched_gpu_sku, conf = match_hardware_skus(cpu_text, gpu_text)
    return {
        "raw_html": raw_html,
        "raw_text": plain,
        "os_text": os_text,
        "cpu_text": cpu_text,
        "gpu_text": gpu_text,
        "ram_gb": ram_gb,
        "storage_gb": storage_gb,
        "matched_cpu_sku": matched_cpu_sku,
        "matched_gpu_sku": matched_gpu_sku,
        "match_confidence": conf,
    }


def parse_steam_appdetails(appid: int, payload: dict[str, Any]) -> Optional[dict[str, Any]]:
    """Normalizes a Steam ``appdetails`` JSON response.

    Enforces ``currency == 'BRL'`` when a paid ``price_overview`` is present;
    returns ``currency_violation=True`` flag in payload so callers reject non-BRL.
    """
    entry = payload.get(str(appid)) if isinstance(payload, dict) else None
    if not isinstance(entry, dict) or not entry.get("success"):
        return None
    data = entry.get("data") or {}
    if not isinstance(data, dict):
        return None

    name = sanitize_title(data.get("name"))
    if not name:
        return None

    raw_type = (data.get("type") or "game").lower()
    allowed_types = {"game", "dlc", "edition", "bundle", "mod", "demo"}
    app_type = raw_type if raw_type in allowed_types else "other"

    is_free = bool(data.get("is_free", False))
    po = data.get("price_overview")
    price: Optional[dict[str, Any]] = None
    if isinstance(po, dict):
        cur = str(po.get("currency") or "").upper()
        if cur != "BRL":
            return {
                "appid": appid,
                "currency_violation": True,
                "currency": cur,
                "name": name,
            }
        initial_cents = int(po.get("initial") or 0)
        final_cents = int(po.get("final") or 0)
        discount_pct = int(po.get("discount_percent") or 0)
        price = {
            "region": "br",
            "currency": "BRL",
            "price_initial_brl": round(initial_cents / 100.0, 2),
            "price_final_brl": round(final_cents / 100.0, 2),
            "discount_pct": max(0, min(100, discount_pct)),
            "is_free": final_cents == 0,
            "is_on_sale": discount_pct > 0,
        }
    elif is_free:
        price = {
            "region": "br",
            "currency": "BRL",
            "price_initial_brl": 0.0,
            "price_final_brl": 0.0,
            "discount_pct": 0,
            "is_free": True,
            "is_on_sale": False,
        }

    # Editions / packages
    editions: list[dict[str, Any]] = []
    for pg in data.get("package_groups") or []:
        if not isinstance(pg, dict):
            continue
        for sub in pg.get("subs") or []:
            if not isinstance(sub, dict):
                continue
            pkg_id = sub.get("packageid")
            opt_text = strip_html(str(sub.get("option_text") or ""))
            ed_name = opt_text.split(" - ")[0].strip() if " - " in opt_text else (opt_text or name)
            price_cents = sub.get("price_in_cents_with_discount")
            pct_txt = str(sub.get("percent_savings_text") or "")
            md = re.search(r'(\d+)\s*%', pct_txt)
            editions.append({
                "package_id": int(pkg_id) if str(pkg_id).isdigit() else None,
                "bundle_id": None,
                "edition_type": classify_edition(ed_name),
                "name": ed_name[:300],
                "included_appids": [appid],
                "included_packageids": [int(pkg_id)] if str(pkg_id).isdigit() else [],
                "price_brl": round(int(price_cents) / 100.0, 2) if isinstance(price_cents, int) else None,
                "discount_pct": int(md.group(1)) if md else 0,
            })

    # DLC references (details enriched separately if needed)
    dlcs = []
    for dlc_id in data.get("dlc") or []:
        if isinstance(dlc_id, int) or (isinstance(dlc_id, str) and dlc_id.isdigit()):
            dlcs.append(int(dlc_id))

    # Requirements
    pc_req = data.get("pc_requirements")
    requirements: dict[str, dict[str, Any]] = {}
    if isinstance(pc_req, dict):
        if pc_req.get("minimum"):
            requirements["minimum"] = parse_steam_requirements_html(pc_req["minimum"])
        if pc_req.get("recommended"):
            requirements["recommended"] = parse_steam_requirements_html(pc_req["recommended"])

    # Metacritic
    mc = data.get("metacritic")
    metacritic_score = mc.get("score") if isinstance(mc, dict) else None
    metacritic_url = safe_https_url(mc.get("url")) if isinstance(mc, dict) else None

    rel = data.get("release_date") if isinstance(data.get("release_date"), dict) else {}
    rel_text = rel.get("date")
    genres = [g.get("description") for g in (data.get("genres") or []) if isinstance(g, dict) and g.get("description")]

    return {
        "appid": appid,
        "slug": slugify(name),
        "name": name,
        "app_type": app_type,
        "developers": [str(x) for x in (data.get("developers") or [])],
        "publishers": [str(x) for x in (data.get("publishers") or [])],
        "release_date_text": rel_text,
        "release_date": parse_br_release_date(rel_text),
        "genres": genres,
        "is_free": is_free,
        "awards": [],  # Contract: ALWAYS born empty (manual curation only).
        "price": price,
        "editions": editions,
        "dlc_appids": dlcs,
        "requirements": requirements,
        "metacritic_score": int(metacritic_score) if isinstance(metacritic_score, int) else None,
        "metacritic_url": metacritic_url,
    }


def parse_browse_item(item: dict[str, Any]) -> Optional[dict[str, Any]]:
    """Normalizes one item from ``IStoreBrowseService/GetItems/v1/``."""
    if not isinstance(item, dict) or item.get("success") != 1:
        return None
    appid = item.get("appid") or item.get("id")
    if not isinstance(appid, int):
        return None
    name = sanitize_title(item.get("name"))
    if not name:
        return None

    bpo = item.get("best_purchase_option") if isinstance(item.get("best_purchase_option"), dict) else None
    is_free = bool(item.get("is_free", False))
    price: Optional[dict[str, Any]] = None
    if bpo:
        fmt_final = str(bpo.get("formatted_final_price") or "")
        fmt_orig = str(bpo.get("formatted_original_price") or "")
        # Strict currency check when formatted string is present
        if fmt_final and ("R$" not in fmt_final) and ("gratuito" not in fmt_final.lower()) and ("free" not in fmt_final.lower()):
            return {
                "appid": appid,
                "currency_violation": True,
                "currency": fmt_final[:20],
                "name": name,
            }
        try:
            final_cents = int(bpo.get("final_price_in_cents") or 0)
            orig_cents = int(bpo.get("original_price_in_cents") or final_cents)
        except (ValueError, TypeError):
            final_cents = orig_cents = 0
        discount_pct = int(bpo.get("discount_pct") or 0)
        price = {
            "region": "br",
            "currency": "BRL",
            "price_initial_brl": round(orig_cents / 100.0, 2),
            "price_final_brl": round(final_cents / 100.0, 2),
            "discount_pct": max(0, min(100, discount_pct)),
            "is_free": final_cents == 0,
            "is_on_sale": discount_pct > 0,
        }
    elif is_free:
        price = {
            "region": "br",
            "currency": "BRL",
            "price_initial_brl": 0.0,
            "price_final_brl": 0.0,
            "discount_pct": 0,
            "is_free": True,
            "is_on_sale": False,
        }

    # Editions from included_packages
    editions: list[dict[str, Any]] = []
    inc = item.get("included_items") if isinstance(item.get("included_items"), dict) else {}
    for pkg in inc.get("included_packages") or []:
        if not isinstance(pkg, dict):
            continue
        pbpo = pkg.get("best_purchase_option") if isinstance(pkg.get("best_purchase_option"), dict) else {}
        pkg_id = pkg.get("id") or pbpo.get("packageid")
        ed_name = (pkg.get("name") or pbpo.get("purchase_option_name") or name).strip()
        try:
            p_cents = int(pbpo["final_price_in_cents"]) if "final_price_in_cents" in pbpo else None
        except (ValueError, TypeError):
            p_cents = None
        editions.append({
            "package_id": int(pkg_id) if isinstance(pkg_id, int) else None,
            "bundle_id": None,
            "edition_type": classify_edition(ed_name),
            "name": ed_name[:300],
            "included_appids": [int(x) for x in (pkg.get("included_appids") or [appid]) if isinstance(x, int)],
            "included_packageids": [int(pkg_id)] if isinstance(pkg_id, int) else [],
            "price_brl": round(p_cents / 100.0, 2) if p_cents is not None else None,
            "discount_pct": int(pbpo.get("discount_pct") or 0),
        })

    # Review summary
    reviews_obj = item.get("reviews") if isinstance(item.get("reviews"), dict) else {}
    sf = reviews_obj.get("summary_filtered") if isinstance(reviews_obj.get("summary_filtered"), dict) else {}
    review: Optional[dict[str, Any]] = None
    if sf.get("review_count") is not None:
        review = {
            "steam_total": int(sf.get("review_count") or 0),
            "steam_positive_pct": float(sf.get("percent_positive")) if sf.get("percent_positive") is not None else None,
            "steam_review_desc": str(sf.get("review_score_label") or "")[:80] or None,
            "source_endpoint": "IStoreBrowseService/GetItems/v1",
        }

    # Release date
    rel = item.get("release") if isinstance(item.get("release"), dict) else {}
    rel_ts = rel.get("steam_release_date")
    rel_date = None
    if isinstance(rel_ts, int) and rel_ts > 0:
        try:
            rel_date = dt.datetime.fromtimestamp(rel_ts, tz=dt.timezone.utc).date().isoformat()
        except (OSError, ValueError):
            rel_date = None

    type_map = {0: "game", 1: "demo", 2: "mod", 4: "dlc"}
    app_type = type_map.get(item.get("type"), "game")

    basic = item.get("basic_info") if isinstance(item.get("basic_info"), dict) else {}
    devs = [d.get("name") for d in (basic.get("developers") or []) if isinstance(d, dict) and d.get("name")]
    pubs = [p.get("name") for p in (basic.get("publishers") or []) if isinstance(p, dict) and p.get("name")]

    return {
        "appid": appid,
        "slug": slugify(item.get("store_url_slug") or name),
        "name": name,
        "app_type": app_type,
        "developers": devs,
        "publishers": pubs,
        "release_date_text": rel.get("custom_release_date_message") or rel_date,
        "release_date": rel_date,
        "genres": [],
        "is_free": is_free,
        "awards": [],
        "price": price,
        "editions": editions,
        "review": review,
    }
