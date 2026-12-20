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
    t = f" {norm(title)} "

    best: Optional[dict] = None
    best_score = 0
    for prod in catalog:
        sku = prod.get("sku", "")
        if sku == "cooler-stock-amd":
            continue
        cat = prod.get("category", "")
        # Avoid matching CPU+motherboard bundles to standalone motherboards/RAM.
        if cat != "cpu" and " processador " in t:
            continue
        if price_brl < _MIN_PRICE_BRL.get(cat, 50.0):
            continue
        tokens = _model_tokens(prod)
        if not tokens:
            continue
        if all(f" {tok} " in t for tok in tokens):
            score = sum(len(tok) for tok in tokens)
            if score > best_score:
                best_score = score
                best = prod
    return best
