"""Unit tests for Frente 3 (accounts, verdicts, anti-spam alerts, email headers)."""
from __future__ import annotations

from accounts_core import (
    build_brevo_payload,
    compute_build_verdict,
    hash_token,
    is_accounts_enabled,
    should_alert,
)


def test_feature_flag_defaults_off(monkeypatch):
    monkeypatch.delenv("ACCOUNTS_ENABLED", raising=False)
    assert is_accounts_enabled() is False

    monkeypatch.setenv("ACCOUNTS_ENABLED", "false")
    assert is_accounts_enabled() is False

    monkeypatch.setenv("ACCOUNTS_ENABLED", "true")
    assert is_accounts_enabled() is True


def test_should_alert_anti_spam():
    # First time price <= target -> alert
    assert should_alert(1999.0, 2000.0, None) is True
    assert should_alert(2000.0, 2000.0, None) is True
    # Above target -> no alert
    assert should_alert(2001.0, 2000.0, None) is False
    # Same or higher price than last alert -> suppressed (anti-spam)
    assert should_alert(1950.0, 2000.0, 1950.0) is False
    assert should_alert(1980.0, 2000.0, 1950.0) is False
    # Strictly lower price drop below last alerted -> re-alert
    assert should_alert(1899.0, 2000.0, 1950.0) is True
    # Invalid prices -> never alert
    assert should_alert(0.0, 2000.0, None) is False
    assert should_alert(None, 2000.0, None) is False


def test_verdict_bands_and_sourced_fps_rule():
    # Abaixo do minimo
    v1 = compute_build_verdict(
        gpu_index=80,
        cpu_index=100,
        min_gpu_index=100,
        rec_gpu_index=150,
        benchmark_fps=45.2,
        benchmark_sources=[],  # no source -> numeric FPS must be suppressed
    )
    assert v1["band"] == "abaixo_do_minimo"
    assert v1["fps_numeric"] is None
    assert v1["fps_note"] == "sem benchmark de fonte no banco"

    # Minimo
    v2 = compute_build_verdict(
        gpu_index=120,
        cpu_index=120,
        min_gpu_index=100,
        rec_gpu_index=150,
        min_cpu_index=90,
        rec_cpu_index=110,
    )
    assert v2["band"] == "minimo"

    # Recomendado (CPU limits even if GPU is sobra)
    v3 = compute_build_verdict(
        gpu_index=250,
        cpu_index=115,
        min_gpu_index=100,
        rec_gpu_index=150,
        min_cpu_index=90,
        rec_cpu_index=110,
        benchmark_fps=144.4,
        benchmark_sources=["Tom's Hardware 2026"],
    )
    assert v3["band"] == "recomendado"
    assert v3["fps_numeric"] == 144.4
    assert v3["fps_sources"] == ["Tom's Hardware 2026"]

    # Sobra
    v4 = compute_build_verdict(
        gpu_index=220,
        cpu_index=160,
        min_gpu_index=100,
        rec_gpu_index=150,
        min_cpu_index=90,
        rec_cpu_index=110,
    )
    assert v4["band"] == "sobra"


def test_hash_token_is_deterministic_sha256():
    h1 = hash_token("abc123")
    h2 = hash_token("abc123")
    assert h1 == h2
    assert len(h1) == 64
    assert h1 != "abc123"


def test_brevo_payload_includes_one_click_unsubscribe():
    payload = build_brevo_payload(
        sender_email="contato@reidofps.com.br",
        to_email="user@example.com",
        subject="Alerta de preço",
        text_body="Corpo",
        unsubscribe_url="https://reidofps.com.br/api/accounts/unsubscribe/tok123",
    )
    assert payload["headers"]["List-Unsubscribe"] == (
        "<https://reidofps.com.br/api/accounts/unsubscribe/tok123>"
    )
    assert payload["headers"]["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
