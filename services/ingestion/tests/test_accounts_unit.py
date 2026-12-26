"""Unit tests for Frente 3 (accounts, verdicts, anti-spam alerts, email headers)."""
from __future__ import annotations

from accounts_core import (
    MagicLinkRateLimiter,
    build_brevo_payload,
    compute_build_verdict,
    hash_token,
    is_accounts_enabled,
    should_alert,
    validate_oauth_state,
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


def test_magic_link_rate_limiter_ip_and_email_caps():
    limiter = MagicLinkRateLimiter(
        max_per_ip=5, ip_window_s=60, max_per_email=3, email_window_s=3600
    )
    t0 = 1000.0
    # Per-email cap: 3/hour
    assert limiter.allow("1.1.1.1", "alice@example.com", now=t0) is True
    assert limiter.allow("1.1.1.2", "ALICE@example.com", now=t0 + 10) is True
    assert limiter.allow("1.1.1.3", "alice@example.com", now=t0 + 20) is True
    assert limiter.allow("1.1.1.4", "alice@example.com", now=t0 + 30) is False
    # After 1 hour, email slot frees up
    assert limiter.allow("1.1.1.4", "alice@example.com", now=t0 + 3601) is True

    # Per-IP cap: 5/min across distinct emails
    for i in range(5):
        assert limiter.allow("9.9.9.9", f"u{i}@example.com", now=t0 + i) is True
    assert limiter.allow("9.9.9.9", "u5@example.com", now=t0 + 5) is False
    # After 60s, IP slot frees up
    assert limiter.allow("9.9.9.9", "u5@example.com", now=t0 + 61) is True

    # Raw e-mails are never retained in limiter keys
    assert "alice@example.com" not in limiter._by_email
    assert hash_token("alice@example.com") in limiter._by_email


def test_oauth_state_validation_constant_time():
    assert validate_oauth_state("abc.1", "abc.1") is True
    assert validate_oauth_state("abc.1", "abc.0") is False
    assert validate_oauth_state("abc.1", None) is False
    assert validate_oauth_state(None, "abc.1") is False
    assert validate_oauth_state("", "") is False
    assert validate_oauth_state("  ", "  ") is False


def _load_accounts_router(monkeypatch):
    import importlib.util
    import sys
    import types
    from pathlib import Path

    if "deps" not in sys.modules:
        fake_deps = types.ModuleType("deps")

        async def _fake_get_db():
            yield None

        fake_deps.get_db = _fake_get_db
        monkeypatch.setitem(sys.modules, "deps", fake_deps)
    if "models" not in sys.modules:
        fake_models = types.ModuleType("models")
        fake_models.CompatibilityRule = object
        fake_models.Product = object
        monkeypatch.setitem(sys.modules, "models", fake_models)
    if "sqlalchemy" not in sys.modules:
        fake_sa = types.ModuleType("sqlalchemy")
        fake_sa.select = lambda *a, **kw: None
        fake_sa.text = lambda s: s
        fake_sa_ext = types.ModuleType("sqlalchemy.ext")
        fake_sa_asyncio = types.ModuleType("sqlalchemy.ext.asyncio")
        fake_sa_asyncio.AsyncSession = object
        monkeypatch.setitem(sys.modules, "sqlalchemy", fake_sa)
        monkeypatch.setitem(sys.modules, "sqlalchemy.ext", fake_sa_ext)
        monkeypatch.setitem(sys.modules, "sqlalchemy.ext.asyncio", fake_sa_asyncio)

    router_path = Path(__file__).resolve().parent.parent / "routers" / "accounts.py"
    spec = importlib.util.spec_from_file_location("_test_accounts_router", router_path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    monkeypatch.setitem(sys.modules, "_test_accounts_router", mod)
    spec.loader.exec_module(mod)
    return mod


def test_magic_link_endpoint_rate_limit_preserves_identical_response(monkeypatch):
    import sys
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    monkeypatch.setenv("ACCOUNTS_ENABLED", "true")
    monkeypatch.setenv("BREVO_API_KEY", "test-key-not-real")
    monkeypatch.setenv("CONTACT_EMAIL", "contato@reidofps.com.br")

    import accounts_core
    acc_router = _load_accounts_router(monkeypatch)

    accounts_core.magic_link_limiter.reset()
    sent_calls: list[str] = []

    class _DummyDB:
        async def execute(self, *args, **kwargs):
            return None

        async def commit(self):
            return None

    async def _override_db():
        yield _DummyDB()

    monkeypatch.setattr(
        acc_router,
        "send_brevo_email",
        lambda **kwargs: (sent_calls.append(kwargs["to_email"]) or "sent"),
    )

    app = FastAPI()
    app.include_router(acc_router.router, prefix="/accounts")
    app.dependency_overrides[sys.modules["deps"].get_db] = _override_db
    client = TestClient(app)

    payload = {
        "email": "teste-rl@example.com",
        "consent_personalization": True,
        "consent_alerts": False,
    }
    responses = [
        client.post(
            "/accounts/auth/magic-link/request",
            json=payload,
            headers={"X-Forwarded-For": "203.0.113.10"},
        )
        for _ in range(5)
    ]
    assert all(r.status_code == 200 for r in responses)
    # Only the first 3 requests (email cap = 3/h) actually sent email
    assert len(sent_calls) == 3
    # Every response (allowed AND rate-limited) is identical (T9c preserved)
    first_body = responses[0].json()
    assert first_body["status"] == "sent"
    assert all(r.json() == first_body for r in responses)

    # IP cap (5/min) across distinct addresses from the same IP
    accounts_core.magic_link_limiter.reset()
    sent_calls.clear()
    ip_resps = [
        client.post(
            "/accounts/auth/magic-link/request",
            json={
                "email": f"ip{i}@example.com",
                "consent_personalization": True,
                "consent_alerts": False,
            },
            headers={"X-Forwarded-For": "203.0.113.99"},
        )
        for i in range(7)
    ]
    assert all(r.status_code == 200 for r in ip_resps)
    assert len(sent_calls) == 5
    assert all(r.json() == first_body for r in ip_resps)


def test_google_oauth_state_endpoint_rejects_missing_or_tampered_state(monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    monkeypatch.setenv("ACCOUNTS_ENABLED", "true")
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-client-id.apps.googleusercontent.com")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "test-secret-not-real")
    monkeypatch.setenv("ENV", "production")

    acc_router = _load_accounts_router(monkeypatch)

    app = FastAPI()
    app.include_router(acc_router.router, prefix="/accounts")
    client = TestClient(app)

    start_resp = client.get("/accounts/auth/google/start?consent_alerts=true")
    assert start_resp.status_code == 200
    start_body = start_resp.json()
    state = start_body["state"]
    assert start_body["code_challenge_method"] == "S256"
    assert "code_challenge=" in start_body["auth_url"]
    assert "code_challenge_method=S256" in start_body["auth_url"]
    set_cookie = start_resp.headers.get("set-cookie", "")
    assert "rf_oauth_state=" in set_cookie
    assert "rf_oauth_verifier=" in set_cookie
    assert "HttpOnly" in set_cookie
    assert "Secure" in set_cookie
    assert "SameSite=lax" in set_cookie

    fake_tok = "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.fake.signature"

    # Missing state in body -> 401
    client.cookies.set("rf_oauth_state", state)
    r_missing_body = client.post(
        "/accounts/auth/google/callback",
        json={"id_token": fake_tok, "consent_personalization": True},
    )
    assert r_missing_body.status_code == 401

    # Tampered state -> 401
    client.cookies.set("rf_oauth_state", state)
    r_tampered = client.post(
        "/accounts/auth/google/callback",
        json={"id_token": fake_tok, "state": "tampered.0", "consent_personalization": True},
    )
    assert r_tampered.status_code == 401

    # Missing cookie -> 401
    client.cookies.clear()
    r_missing_cookie = client.post(
        "/accounts/auth/google/callback",
        json={"id_token": fake_tok, "state": state, "consent_personalization": True},
    )
    assert r_missing_cookie.status_code == 401


def test_per_user_caps_on_plans_and_extra_builds(monkeypatch):
    import sys
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    monkeypatch.setenv("ACCOUNTS_ENABLED", "true")
    import accounts_core
    acc_router = _load_accounts_router(monkeypatch)

    class _CapDB:
        def __init__(self, count: int):
            self._count = count

        async def execute(self, *args, **kwargs):
            class _Res:
                def __init__(self, val):
                    self._val = val

                def scalar(self):
                    return self._val

            return _Res(self._count)

    async def _override_user():
        return {"id": "00000000-0000-0000-0000-000000000001"}

    async def _override_db_plans():
        yield _CapDB(accounts_core.MAX_UPGRADE_PLANS_PER_USER)

    app = FastAPI()
    app.include_router(acc_router.router, prefix="/accounts")
    app.dependency_overrides[acc_router._get_current_user] = _override_user
    app.dependency_overrides[sys.modules["deps"].get_db] = _override_db_plans
    client = TestClient(app)

    r_plan = client.post(
        "/accounts/plans",
        json={"sku": "gpu-rtx-5060", "target_price_brl": 2500.0},
    )
    assert r_plan.status_code == 422
    assert "Limite de" in r_plan.json()["detail"]

    async def _override_db_builds():
        yield _CapDB(accounts_core.MAX_EXTRA_BUILDS_PER_USER)

    app.dependency_overrides[sys.modules["deps"].get_db] = _override_db_builds
    r_build = client.post(
        "/accounts/builds",
        json={"name": "Build extra demais", "components": {}},
    )
    assert r_build.status_code == 422
    assert "Limite de" in r_build.json()["detail"]


def test_purge_expired_auth_rows(monkeypatch):
    import importlib.util
    import sys
    import types
    from pathlib import Path

    if "seed.run_seed" not in sys.modules:
        fake_seed_pkg = types.ModuleType("seed")
        fake_run_seed = types.ModuleType("seed.run_seed")
        fake_run_seed._connect = lambda: None
        monkeypatch.setitem(sys.modules, "seed", fake_seed_pkg)
        monkeypatch.setitem(sys.modules, "seed.run_seed", fake_run_seed)

    path = Path(__file__).resolve().parent.parent / "seed" / "purge_expired_auth.py"
    spec = importlib.util.spec_from_file_location("_test_purge_auth", path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    class _FakeCur:
        def __init__(self, existing: dict[str, int]):
            self.existing = existing
            self.executed: list[str] = []
            self.rowcount = 0
            self._last_table = None

        def execute(self, sql, params=None):
            self.executed.append(sql)
            if "to_regclass" in sql and params:
                tbl = params[0].split(".")[-1]
                self._last_table = tbl
            elif sql.startswith("DELETE FROM "):
                tbl = sql.split()[2]
                self.rowcount = self.existing.get(tbl, 0)

        def fetchone(self):
            return (self._last_table in self.existing,)

    cur = _FakeCur({"magic_link_tokens": 4, "user_sessions": 2})
    res = mod.purge_expired_auth_rows(cur)
    assert res == {"magic_link_tokens": 4, "user_sessions": 2}
    assert any("DELETE FROM magic_link_tokens WHERE expires_at < now()" in s for s in cur.executed)
    assert any("DELETE FROM user_sessions WHERE expires_at < now()" in s for s in cur.executed)

    # Safe no-op when tables do not exist yet
    empty_cur = _FakeCur({})
    assert mod.purge_expired_auth_rows(empty_cur) == {"magic_link_tokens": 0, "user_sessions": 0}
