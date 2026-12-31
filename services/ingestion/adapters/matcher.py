"""Canonical SKU matching helper for external affiliate feeds & APIs.

Prevents false matches (e.g. matching a notebook, cable, or empty box to a GPU)
by requiring normalized model tokens and rejecting known accessory/used keywords.
"""
from __future__ import annotations

import re
from typing import Iterable, Optional

_REJECT_WORDS = (
    "notebook", "laptop", "usado", "seminovo", "recondicionado",
    "caixa vazia", "suporte", "adaptador", "cabo ", "adesivo",
    "waterblock", "backplate avulso", "riser", "keycap", "pelicula",
    "alphacool", "placa traseira", "pc gamer", "computador gamer",
)

# Minimum plausible BRL price per category to filter out accessories/cables.
_MIN_PRICE_BRL: dict[str, float] = {
    "gpu": 700.0,
    "cpu": 350.0,
    "motherboard": 300.0,
    "ram": 100.0,
    "storage": 120.0,
    "psu": 180.0,
    "case": 180.0,
    "cooler": 70.0,
}

_STOPWORDS = {
    "nvidia", "geforce", "amd", "radeon", "intel", "core", "ryzen",
    "corsair", "kingston", "samsung", "wd", "lian", "li", "nzxt",
    "montech", "deepcool", "thermalright", "arctic", "asus", "msi",
    "gigabyte", "asrock", "galax", "xfx", "sapphire", "kingbank",
}


def norm(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9+]+", " ", (text or "").lower())).strip()


def is_rejected_title(title: str) -> bool:
    t = norm(title)
    return any(w in t for w in _REJECT_WORDS)


_VRAM_RE = re.compile(r"\b(\d{1,2})\s*gb\b", re.IGNORECASE)
_CAP_GB_TB_RE = re.compile(r"\b(\d{1,4})\s*(tb|gb)\b", re.IGNORECASE)
_WATT_RE = re.compile(r"\b(\d{3,4})\s*w\b", re.IGNORECASE)
_DDR_RE = re.compile(r"\bddr([345])\b", re.IGNORECASE)
_SPEED_RE = re.compile(
    r"\b(2400|2666|3000|3200|3600|4000|4800|5200|5600|6000|6200|6400|6800|7200)\s*(?:mhz|mts)?\b",
    re.IGNORECASE,
)
_RAD_RE = re.compile(r"\b(120|240|280|360|420)\s*mm\b", re.IGNORECASE)
_GPU_SUFFIXES = ("ti", "super", "xtx", "xt", "gre")
_AK400_EXCLUDED_SUBVARIANTS = ("zero dark plus", "ag400", "digital", "g2", "nyx", "pro", "se")


def _extract_capacity_gb(text: str) -> Optional[int]:
    m = _CAP_GB_TB_RE.search(text or "")
    if not m:
        return None
    val = int(m.group(1))
    return val * 1000 if m.group(2).lower() == "tb" else val


def _violates_variant_guard(norm_title: str, prod: dict) -> bool:
    """Reject candidate match when title explicitly contradicts a variant attribute."""
    t = f" {norm_title} "
    pname = f" {norm(prod.get('name', ''))} "
    cat = prod.get("category", "")
    specs = prod.get("specs") or {}
    sku = prod.get("sku", "")

    if cat == "gpu":
        cat_vram = specs.get("vram_gb")
        m_vram = _VRAM_RE.search(norm_title)
        if cat_vram and m_vram and int(cat_vram) != int(m_vram.group(1)):
            return True
        for suf in _GPU_SUFFIXES:
            if (f" {suf} " in t) != (f" {suf} " in pname):
                return True
        if sku == "gpu-rx-580-2304sp" and "2048" in t:
            return True
        if sku == "gpu-rx-580-2048sp" and "2304" in t:
            return True

    elif cat == "cpu":
        m = re.search(r"\b(\d{4,5}[a-z0-9]{0,3})\b", pname)
        if m:
            expected = m.group(1)
            base_num = re.match(r"(\d{4,5})", expected).group(1)
            found = re.findall(rf"\b({base_num}[a-z0-9]{{0,3}})\b", t)
            if found and expected not in found:
                return True

    elif cat == "motherboard":
        cat_ram = (specs.get("ram_type") or "").lower()
        m_ddr = _DDR_RE.search(norm_title)
        if cat_ram and m_ddr and cat_ram != f"ddr{m_ddr.group(1)}":
            return True
        m_chip = re.search(r"\b([abzh]\d{3}m?)\b", pname)
        if m_chip:
            chip_cat = m_chip.group(1)
            chip_base = chip_cat.rstrip("m")
            found_chips = re.findall(rf"\b({chip_base}m?)\b", t)
            if found_chips and chip_cat not in found_chips:
                return True

    elif cat == "ram":
        cat_type = (specs.get("type") or "").lower()
        m_ddr = _DDR_RE.search(norm_title)
        if cat_type and m_ddr and cat_type != f"ddr{m_ddr.group(1)}":
            return True
        cat_cap = specs.get("capacity_gb")
        m_cap = _VRAM_RE.search(norm_title)
        if cat_cap and m_cap and int(cat_cap) != int(m_cap.group(1)):
            return True
        cat_speed = specs.get("speed_mts")
        m_spd = _SPEED_RE.search(norm_title)
        if cat_speed and m_spd and int(cat_speed) != int(m_spd.group(1)):
            return True

    elif cat == "storage":
        cat_cap = specs.get("capacity_gb")
        t_cap = _extract_capacity_gb(norm_title)
        if cat_cap and t_cap and int(cat_cap) != int(t_cap):
            return True

    elif cat == "psu":
        cat_w = specs.get("watts")
        m_w = _WATT_RE.search(norm_title)
        if cat_w and m_w and int(cat_w) != int(m_w.group(1)):
            return True
        for base in ("rm650", "rm750", "rm850", "cx550", "cx650"):
            if f" {base} " in pname:
                if any(f" {base}{suf} " in t for suf in ("e", "x", "m")):
                    return True

    elif cat == "cooler":
        if sku == "cooler-ak400" and any(f" {bad} " in t for bad in _AK400_EXCLUDED_SUBVARIANTS):
            return True
        cat_type = specs.get("cooler_type", "")
        m_rad = _RAD_RE.search(norm_title)
        if m_rad:
            rad = int(m_rad.group(1))
            if "240" in cat_type and rad != 240:
                return True
            if "360" in cat_type and rad != 360:
                return True

    return False


def _model_tokens(product: dict) -> list[str]:
    name = norm(product.get("name", ""))
    tokens = [tok for tok in name.split() if len(tok) >= 2 and tok not in _STOPWORDS]
    return tokens


def match_product(
    title: str,
    price_brl: float,
    catalog: Iterable[dict],
) -> Optional[dict]:
    """Return the best matching canonical product for an external listing title."""
    if not title or is_rejected_title(title):
        return None
    norm_t = norm(title)
    t = f" {norm_t} "

    best: Optional[dict] = None
    best_score = 0
    for prod in catalog:
        sku = prod.get("sku", "")
        if sku == "cooler-stock-amd":
            continue
        cat = prod.get("category", "")
        # Avoid matching CPU+motherboard bundles or cross-category collisions
        # (e.g. "Radeon RX 7600 XT" falling through to "Ryzen 5 7600" because
        # "ryzen" is a stopword and "5" is filtered out by len < 2).
        if cat != "cpu" and " processador " in t:
            continue
        if cat == "cpu" and any(w in t for w in (" placa mae ", " placa m e ", " radeon ", " geforce ", " placa de video ", " placa video ", " rtx ", " gtx ", " rx ")):
            continue
        if cat == "gpu" and any(w in t for w in (" processador ", " ryzen ", " threadripper ", " core i3 ", " core i5 ", " core i7 ", " core i9 ")):
            continue
        if price_brl < _MIN_PRICE_BRL.get(cat, 50.0):
            continue
        tokens = _model_tokens(prod)
        if not tokens:
            continue
        if all(f" {tok} " in t for tok in tokens):
            if _violates_variant_guard(norm_t, prod):
                continue
            score = sum(len(tok) for tok in tokens)
            if score > best_score:
                best_score = score
                best = prod
    return best
