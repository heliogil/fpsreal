"""Pure business logic for user accounts, build verdicts, anti-spam alerts and email.

Kept free of FastAPI/SQLAlchemy imports so unit tests can run deterministically
without a live database connection.
"""
from __future__ import annotations

import hashlib
import logging
import os
import secrets
from typing import Any, Optional

import httpx

log = logging.getLogger("pcb.accounts")

SESSION_COOKIE_NAME = "rf_session"
CONSENT_VERSION = "2026-12"
_TRUE_VALUES = {"1", "true", "yes", "on"}

VERDICT_LABELS = {
    "abaixo_do_minimo": "Abaixo do mínimo",
    "minimo": "Mínimo",
    "recomendado": "Recomendado",
    "sobra": "Sobra",
    "indefinido": "Dados insuficientes",
}

ALLOWED_BUILD_SLOTS = (
    "cpu_id",
    "gpu_id",
    "motherboard_id",
    "ram_id",
    "storage_id",
    "psu_id",
    "case_id",
    "cooler_id",
)


def is_accounts_enabled() -> bool:
    """Feature flag gate — Frente 3 stays off until Frentes 1 & 2 are approved."""
    return os.environ.get("ACCOUNTS_ENABLED", "").strip().lower() in _TRUE_VALUES


def is_google_auth_configured() -> bool:
    return bool(
        os.environ.get("GOOGLE_CLIENT_ID", "").strip()
        and os.environ.get("GOOGLE_CLIENT_SECRET", "").strip()
    )


def is_email_provider_configured() -> bool:
    """Reuse the existing Brevo transactional e-mail integration."""
    return bool(
        os.environ.get("BREVO_API_KEY", "").strip()
        and os.environ.get("CONTACT_EMAIL", "").strip()
    )


def public_base_url() -> str:
    return os.environ.get("PUBLIC_BASE_URL", "https://reidofps.com.br").rstrip("/")


def generate_token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def should_alert(
    price_brl: Optional[float],
    target_price_brl: float,
    last_alerted_price_brl: Optional[float],
) -> bool:
    """Anti-spam rule: at most 1 alert per plan per price drop.

    Triggers when price <= target AND either never alerted before OR the new
    price is strictly lower than the last alerted price.
    """
    if price_brl is None or price_brl <= 0 or target_price_brl <= 0:
        return False
    if price_brl > target_price_brl:
        return False
    if last_alerted_price_brl is None:
        return True
    return price_brl < last_alerted_price_brl


def compute_build_verdict(
    *,
    gpu_index: Optional[float],
    cpu_index: Optional[float],
    min_gpu_index: Optional[float],
    rec_gpu_index: Optional[float],
    min_cpu_index: Optional[float] = None,
    rec_cpu_index: Optional[float] = None,
    benchmark_fps: Optional[float] = None,
    benchmark_sources: Optional[list[Any]] = None,
) -> dict[str, Any]:
    """Classify a user's build into the exact 4 bands shared with Frente 2.

    Bands:
      - ``abaixo_do_minimo``
      - ``minimo``
      - ``recomendado``
      - ``sobra`` (GPU >= 1.35× recomendado and CPU >= recomendado when present)

    Rule: numeric FPS is returned ONLY when a benchmark row with a non-empty
    source list exists in the database.
    """
    def _classify_pair(val: Optional[float], mn: Optional[float], rec: Optional[float]) -> Optional[str]:
        if val is None or mn is None:
            return None
        if val < mn:
            return "abaixo_do_minimo"
        if rec is None:
            return "minimo"
        if val < rec:
            return "minimo"
        if val >= rec * 1.35:
            return "sobra"
        return "recomendado"

    order = ["abaixo_do_minimo", "minimo", "recomendado", "sobra"]
    gpu_band = _classify_pair(gpu_index, min_gpu_index, rec_gpu_index)
    cpu_band = _classify_pair(cpu_index, min_cpu_index, rec_cpu_index)

    candidates = [b for b in (gpu_band, cpu_band) if b is not None]
    if not candidates:
        band = "indefinido"
    else:
        band = min(candidates, key=lambda b: order.index(b))

    has_source = bool(
        benchmark_fps is not None
        and benchmark_sources
        and any(str(s).strip() for s in benchmark_sources)
    )
    return {
        "band": band,
        "label": VERDICT_LABELS[band],
        "gpu_band": gpu_band,
        "cpu_band": cpu_band,
        "fps_numeric": round(float(benchmark_fps), 1) if has_source else None,
        "fps_sources": [str(s) for s in benchmark_sources] if has_source else [],
        "fps_note": None if has_source else "sem benchmark de fonte no banco",
    }


def build_brevo_payload(
    *,
    sender_email: str,
    to_email: str,
    subject: str,
    text_body: str,
    unsubscribe_url: Optional[str] = None,
) -> dict[str, Any]:
    """Build Brevo HTTP payload including 1-click List-Unsubscribe header."""
    payload: dict[str, Any] = {
        "sender": {"name": "Rei do FPS", "email": sender_email},
        "to": [{"email": to_email}],
        "subject": subject,
        "textContent": text_body,
    }
    if unsubscribe_url:
        payload["headers"] = {
            "List-Unsubscribe": f"<{unsubscribe_url}>",
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        }
    return payload


def send_brevo_email(
    *,
    to_email: str,
    subject: str,
    text_body: str,
    unsubscribe_url: Optional[str] = None,
) -> str:
    """Send transactional email via existing Brevo integration.

    Returns one of: ``'sent'``, ``'skipped_no_provider'``, ``'failed'``.
    """
    api_key = os.environ.get("BREVO_API_KEY", "").strip()
    sender = os.environ.get("CONTACT_EMAIL", "").strip()
    if not api_key or not sender:
        return "skipped_no_provider"

    payload = build_brevo_payload(
        sender_email=sender,
        to_email=to_email,
        subject=subject,
        text_body=text_body,
        unsubscribe_url=unsubscribe_url,
    )
    try:
        r = httpx.post(
            "https://api.brevo.com/v3/smtp/email",
            headers={"api-key": api_key, "content-type": "application/json"},
            json=payload,
            timeout=10.0,
        )
        if r.status_code < 300:
            return "sent"
        log.warning("Brevo returned HTTP %s", r.status_code)
        return "failed"
    except Exception as exc:
        log.warning("Brevo send failed: %s", exc)
        return "failed"
