"""Regras puras de agregacao para indicativo de preco de usado (OLX + ML usado).

Regras (decisao do Helio em 30/12/2026):
- Fontes mantidas SEPARADAS (``olx`` e ``ml_usado``).
- Somente anuncios com preco explicito > 0 e sem duplicata (por ``list_id`` ou URL).
- Anuncio com mais de 45 dias no ar fica FORA da conta.
- Outliers removidos por IQR (Q1 - 1.5*IQR .. Q3 + 1.5*IQR) antes da mediana.
- Publica somente com N >= 10 anuncios validos apos filtros.
- Exibe mediana, faixa p25-p75, N e data da coleta.
- Frescor: indicativo com mais de 14 dias sem recoleta some da exibicao.
- Nunca e oferta, nunca tem botao de compra, nunca entra em ranking de lojas nem coroa.
"""
from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Iterable, Optional

MIN_SAMPLE_N = 10
MAX_AD_AGE_DAYS = 45
MAX_FRESHNESS_DAYS = 14


def is_used_indicative_enabled() -> bool:
    """Feature flag desligada por padrao; liga apos aprovacao da etapa."""
    return os.environ.get("FEATURE_USED_INDICATIVE", "false").strip().lower() in (
        "1",
        "true",
        "yes",
        "on",
    )


def _quantile(sorted_vals: list[float], q: float) -> float:
    """Quantil por interpolacao linear (equivalente a numpy percentile/method='linear')."""
    if not sorted_vals:
        return 0.0
    if len(sorted_vals) == 1:
        return float(sorted_vals[0])
    pos = (len(sorted_vals) - 1) * q
    lo = int(pos)
    hi = min(lo + 1, len(sorted_vals) - 1)
    frac = pos - lo
    return sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * frac


def compute_used_indicative(
    ads: Iterable[dict],
    now_ts: Optional[float] = None,
    min_n: int = MIN_SAMPLE_N,
    max_age_days: int = MAX_AD_AGE_DAYS,
) -> dict:
    """Filtra anuncios de usado e calcula mediana + p25-p75 com corte IQR."""
    ref_ts = float(now_ts if now_ts is not None else datetime.now(timezone.utc).timestamp())
    max_age_sec = max_age_days * 86400

    seen_ids: set[str] = set()
    prices: list[float] = []
    n_raw = 0
    n_stale = 0
    n_dup = 0
    n_no_price = 0

    for ad in ads:
        n_raw += 1
        key = str(ad.get("list_id") or ad.get("url") or "").strip()
        if key:
            if key in seen_ids:
                n_dup += 1
                continue
            seen_ids.add(key)

        price = ad.get("price_brl")
        if price is None:
            price = ad.get("preco_atual")
        try:
            pval = float(price)
        except (TypeError, ValueError):
            n_no_price += 1
            continue
        if pval <= 0:
            n_no_price += 1
            continue

        listed_at = ad.get("listed_at")
        if listed_at is not None:
            try:
                ts = float(listed_at)
                if (ref_ts - ts) > max_age_sec:
                    n_stale += 1
                    continue
            except (TypeError, ValueError):
                pass

        prices.append(pval)

    if len(prices) < 4:
        return {
            "n_raw": n_raw,
            "n_valid": len(prices),
            "n_dup_removed": n_dup,
            "n_no_price_removed": n_no_price,
            "n_stale_45d_removed": n_stale,
            "n_outliers_removed": 0,
            "median_brl": None,
            "p25_brl": None,
            "p75_brl": None,
            "is_published": False,
            "status": "insufficient_sample",
        }

    prices.sort()
    q1 = _quantile(prices, 0.25)
    q3 = _quantile(prices, 0.75)
    iqr = q3 - q1
    lo = q1 - 1.5 * iqr
    hi = q3 + 1.5 * iqr
    kept = [p for p in prices if lo <= p <= hi]
    n_outliers = len(prices) - len(kept)

    if len(kept) < min_n:
        return {
            "n_raw": n_raw,
            "n_valid": len(kept),
            "n_dup_removed": n_dup,
            "n_no_price_removed": n_no_price,
            "n_stale_45d_removed": n_stale,
            "n_outliers_removed": n_outliers,
            "median_brl": None,
            "p25_brl": None,
            "p75_brl": None,
            "is_published": False,
            "status": "insufficient_sample",
        }

    kept.sort()
    return {
        "n_raw": n_raw,
        "n_valid": len(kept),
        "n_dup_removed": n_dup,
        "n_no_price_removed": n_no_price,
        "n_stale_45d_removed": n_stale,
        "n_outliers_removed": n_outliers,
        "median_brl": round(_quantile(kept, 0.50), 2),
        "p25_brl": round(_quantile(kept, 0.25), 2),
        "p75_brl": round(_quantile(kept, 0.75), 2),
        "is_published": True,
        "status": "ok",
    }


def is_fresh(collected_at: datetime, now: Optional[datetime] = None, max_days: int = MAX_FRESHNESS_DAYS) -> bool:
    ref = now if now is not None else datetime.now(timezone.utc)
    ts = collected_at if collected_at.tzinfo else collected_at.replace(tzinfo=timezone.utc)
    return (ref - ts).total_seconds() <= max_days * 86400


def format_indicative_label(source: str, n_valid: int, collected_at: datetime) -> str:
    src_name = "OLX" if source == "olx" else "Mercado Livre usado"
    date_str = collected_at.strftime("%d/%m/%Y")
    return f"usado — indicativo {src_name}, mediana de {n_valid} anúncios em {date_str}"
