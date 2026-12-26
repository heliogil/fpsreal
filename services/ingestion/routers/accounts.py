"""User accounts, saved builds, upgrade plans and alerts router (Frente 3).

Everything in this router is gated behind ``ACCOUNTS_ENABLED=true`` (default:
false). While disabled, every endpoint returns 404 so zero public surface area
is exposed until Frentes 1 & 2 are approved.

Authentication:
- Primary: Google OAuth2 / OIDC (no own password stored).
- Alternative: E-mail magic link via existing Brevo integration.
- Sessions: opaque random token in HttpOnly cookie; only SHA-256 hash in DB.

LGPD:
- Separate explicit consent for account/personalization vs. price alerts.
- Account deletion (``DELETE /accounts/me``) cascades to builds, plans,
  sessions and alerts.
- 1-click unsubscribe endpoint works without login via per-user token.
"""
from __future__ import annotations

import datetime as dt
import os
import re
import urllib.parse
from typing import Dict, Optional
from uuid import UUID

import httpx
from fastapi import APIRouter, Cookie, Depends, Header, HTTPException, Request, Response
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from accounts_core import (
    ALLOWED_BUILD_SLOTS,
    CONSENT_VERSION,
    MAX_EXTRA_BUILDS_PER_USER,
    MAX_UPGRADE_PLANS_PER_USER,
    OAUTH_STATE_COOKIE_NAME,
    OAUTH_STATE_MAX_AGE_S,
    OAUTH_VERIFIER_COOKIE_NAME,
    SESSION_COOKIE_NAME,
    compute_build_verdict,
    generate_pkce_pair,
    generate_token,
    hash_token,
    is_accounts_enabled,
    is_email_provider_configured,
    is_google_auth_configured,
    magic_link_limiter,
    public_base_url,
    send_brevo_email,
    validate_oauth_state,
)
from compat_core import Part, evaluate
from deps import get_db
from models import CompatibilityRule, Product

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_SESSION_DAYS = 30
_MAGIC_LINK_MINUTES = 20


def _require_feature_enabled() -> None:
    if not is_accounts_enabled():
        raise HTTPException(status_code=404, detail="not found")


router = APIRouter(
    tags=["accounts"],
    dependencies=[Depends(_require_feature_enabled)],
)


_MAGIC_LINK_GENERIC_RESPONSE = {
    "status": "sent",
    "sent": True,
    "message": "Link de acesso enviado para o seu e-mail.",
}


def _client_ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for", "").strip()
    if xff:
        return xff.split(",")[0].strip() or "unknown"
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def _is_prod() -> bool:
    return os.environ.get("ENV", "production").lower() not in (
        "dev",
        "development",
        "local",
    )


def _set_session_cookie(response: Response, raw_token: str) -> None:
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=raw_token,
        httponly=True,
        secure=_is_prod(),
        samesite="lax",
        max_age=_SESSION_DAYS * 86400,
        path="/",
    )


def _set_oauth_state_cookie(response: Response, state: str, code_verifier: str) -> None:
    response.set_cookie(
        key=OAUTH_STATE_COOKIE_NAME,
        value=state,
        httponly=True,
        secure=_is_prod(),
        samesite="lax",
        max_age=OAUTH_STATE_MAX_AGE_S,
        path="/",
    )
    response.set_cookie(
        key=OAUTH_VERIFIER_COOKIE_NAME,
        value=code_verifier,
        httponly=True,
        secure=_is_prod(),
        samesite="lax",
        max_age=OAUTH_STATE_MAX_AGE_S,
        path="/",
    )


def _clear_oauth_state_cookie(response: Response) -> None:
    response.delete_cookie(key=OAUTH_STATE_COOKIE_NAME, path="/")
    response.delete_cookie(key=OAUTH_VERIFIER_COOKIE_NAME, path="/")


def _clear_session_cookie(response: Response) -> None:
    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")


def _extract_token(
    cookie_token: Optional[str], authorization: Optional[str]
) -> Optional[str]:
    if cookie_token:
        return cookie_token.strip()
    if authorization and authorization.lower().startswith("bearer "):
        return authorization[7:].strip()
    return None


async def _get_current_user(
    db: AsyncSession = Depends(get_db),
    rf_session: Optional[str] = Cookie(default=None, alias=SESSION_COOKIE_NAME),
    authorization: Optional[str] = Header(default=None),
) -> dict:
    raw = _extract_token(rf_session, authorization)
    if not raw:
        raise HTTPException(status_code=401, detail="Autenticação necessária")
    thash = hash_token(raw)
    row = (
        await db.execute(
            text(
                "SELECT u.id, u.email, u.google_sub, u.display_name, "
                "u.consent_personalization_at, u.consent_alerts_at, "
                "u.consent_version, u.unsubscribe_token, u.created_at "
                "FROM user_sessions s "
                "JOIN user_accounts u ON u.id = s.user_id "
                "WHERE s.token_hash = :th AND s.expires_at > now()"
            ),
            {"th": thash},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=401, detail="Sessão inválida ou expirada")
    return dict(row)


async def _create_session(db: AsyncSession, user_id: UUID) -> str:
    raw = generate_token(32)
    thash = hash_token(raw)
    expires = dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=_SESSION_DAYS)
    await db.execute(
        text(
            "INSERT INTO user_sessions (user_id, token_hash, expires_at) "
            "VALUES (:uid, :th, :exp)"
        ),
        {"uid": user_id, "th": thash, "exp": expires},
    )
    return raw


def _serialize_user(u: dict) -> dict:
    return {
        "id": str(u["id"]),
        "email": u["email"],
        "display_name": u["display_name"],
        "has_google": bool(u["google_sub"]),
        "consent_personalization_at": (
            u["consent_personalization_at"].isoformat()
            if u["consent_personalization_at"]
            else None
        ),
        "consent_alerts_at": (
            u["consent_alerts_at"].isoformat() if u["consent_alerts_at"] else None
        ),
        "consent_version": u["consent_version"],
        "auth_providers": {
            "google_configured": is_google_auth_configured(),
            "email_configured": is_email_provider_configured(),
        },
    }


def _clean_email(value: str) -> str:
    cleaned = value.strip().lower()
    if not _EMAIL_RE.match(cleaned):
        raise ValueError("E-mail inválido")
    return cleaned


# ---------------------------------------------------------------------------
# Auth: status + Google OAuth2/OIDC + Magic Link
# ---------------------------------------------------------------------------


@router.get("/auth/providers")
async def auth_providers() -> dict:
    return {
        "google_configured": is_google_auth_configured(),
        "email_configured": is_email_provider_configured(),
        "password_login": False,
        "consent_version": CONSENT_VERSION,
    }


@router.get("/auth/google/start")
async def google_start(
    response: Response,
    consent_alerts: bool = False,
) -> dict:
    if not is_google_auth_configured():
        raise HTTPException(
            status_code=503,
            detail="Login Google ainda não configurado neste ambiente.",
        )
    client_id = os.environ["GOOGLE_CLIENT_ID"].strip()
    redirect_uri = f"{public_base_url()}/conta?provider=google"
    state = f"{generate_token(16)}.{'1' if consent_alerts else '0'}"
    code_verifier, code_challenge = generate_pkce_pair()
    _set_oauth_state_cookie(response, state, code_verifier)
    params = urllib.parse.urlencode(
        {
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": "openid email profile",
            "state": state,
            "code_challenge": code_challenge,
            "code_challenge_method": "S256",
            "prompt": "select_account",
        }
    )
    return {
        "auth_url": f"https://accounts.google.com/o/oauth2/v2/auth?{params}",
        "state": state,
        "code_challenge_method": "S256",
    }


class GoogleCallbackIn(BaseModel):
    id_token: str = Field(..., min_length=20)
    state: Optional[str] = Field(default=None, max_length=256)
    consent_personalization: bool = False
    consent_alerts: bool = False


@router.post("/auth/google/callback")
async def google_callback(
    body: GoogleCallbackIn,
    response: Response,
    rf_oauth_state: Optional[str] = Cookie(
        default=None, alias=OAUTH_STATE_COOKIE_NAME
    ),
    db: AsyncSession = Depends(get_db),
) -> dict:
    if not is_google_auth_configured():
        raise HTTPException(
            status_code=503,
            detail="Login Google ainda não configurado neste ambiente.",
        )
    _clear_oauth_state_cookie(response)
    if not validate_oauth_state(rf_oauth_state, body.state):
        raise HTTPException(
            status_code=401,
            detail="State OAuth inválido ou ausente.",
        )
    client_id = os.environ["GOOGLE_CLIENT_ID"].strip()
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            r = await client.get(
                "https://oauth2.googleapis.com/tokeninfo",
                params={"id_token": body.id_token},
            )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Falha ao validar Google: {exc}")

    if r.status_code != 200:
        raise HTTPException(status_code=401, detail="Token Google inválido")
    info = r.json()
    if info.get("aud") != client_id:
        raise HTTPException(status_code=401, detail="Audiência Google inválida")
    if str(info.get("email_verified", "")).lower() not in ("true", "1"):
        raise HTTPException(status_code=401, detail="E-mail Google não verificado")

    email = _clean_email(str(info.get("email", "")))
    google_sub = str(info.get("sub", "")).strip()
    display_name = str(info.get("name", "")).strip()[:120] or None

    existing = (
        await db.execute(
            text(
                "SELECT id, consent_alerts_at FROM user_accounts "
                "WHERE google_sub = :sub OR email = :email LIMIT 1"
            ),
            {"sub": google_sub, "email": email},
        )
    ).mappings().first()

    if existing is None:
        if not body.consent_personalization:
            raise HTTPException(
                status_code=422,
                detail="Consentimento de personalização é obrigatório para criar a conta.",
            )
        unsub = generate_token(24)
        user_id = (
            await db.execute(
                text(
                    "INSERT INTO user_accounts "
                    "(email, google_sub, display_name, consent_personalization_at, "
                    "consent_alerts_at, consent_version, unsubscribe_token) "
                    "VALUES (:email, :sub, :name, now(), "
                    "CASE WHEN :ca THEN now() ELSE NULL END, :cv, :unsub) "
                    "RETURNING id"
                ),
                {
                    "email": email,
                    "sub": google_sub,
                    "name": display_name,
                    "ca": body.consent_alerts,
                    "cv": CONSENT_VERSION,
                    "unsub": unsub,
                },
            )
        ).scalar_one()
    else:
        user_id = existing["id"]
        await db.execute(
            text(
                "UPDATE user_accounts SET google_sub = :sub, "
                "display_name = COALESCE(:name, display_name), "
                "updated_at = now() WHERE id = :uid"
            ),
            {"sub": google_sub, "name": display_name, "uid": user_id},
        )

    raw_session = await _create_session(db, user_id)
    user_row = (
        await db.execute(
            text(
                "SELECT id, email, google_sub, display_name, "
                "consent_personalization_at, consent_alerts_at, "
                "consent_version, unsubscribe_token, created_at "
                "FROM user_accounts WHERE id = :uid"
            ),
            {"uid": user_id},
        )
    ).mappings().one()
    await db.commit()

    _set_session_cookie(response, raw_session)
    return {"user": _serialize_user(dict(user_row))}


class MagicLinkRequestIn(BaseModel):
    email: str = Field(..., min_length=5, max_length=254)
    consent_personalization: bool = False
    consent_alerts: bool = False

    @field_validator("email")
    @classmethod
    def _validate_email(cls, v: str) -> str:
        return _clean_email(v)


@router.post("/auth/magic-link/request")
async def magic_link_request(
    body: MagicLinkRequestIn,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict:
    if not body.consent_personalization:
        raise HTTPException(
            status_code=422,
            detail="Aceite o consentimento de personalização para receber o link de acesso.",
        )

    if not is_email_provider_configured():
        return {
            "status": "email_not_configured",
            "sent": False,
            "message": (
                "Provedor de e-mail transacional não configurado neste ambiente. "
                "Use o login com Google ou aguarde a ativação do e-mail."
            ),
        }

    # Dedicated rate limit (5/min per IP, 3/hour per e-mail). On block, return
    # the EXACT same payload as a normal send to preserve anti-enumeration (T9c).
    if not magic_link_limiter.allow(_client_ip(request), body.email):
        return dict(_MAGIC_LINK_GENERIC_RESPONSE)

    raw_token = generate_token(32)
    thash = hash_token(raw_token)
    expires = dt.datetime.now(dt.timezone.utc) + dt.timedelta(
        minutes=_MAGIC_LINK_MINUTES
    )
    await db.execute(
        text(
            "INSERT INTO magic_link_tokens "
            "(email, token_hash, consent_personalization, consent_alerts, expires_at) "
            "VALUES (:email, :th, :cp, :ca, :exp)"
        ),
        {
            "email": body.email,
            "th": thash,
            "cp": body.consent_personalization,
            "ca": body.consent_alerts,
            "exp": expires,
        },
    )
    await db.commit()

    verify_url = f"{public_base_url()}/conta/verificar?token={raw_token}"
    status = send_brevo_email(
        to_email=body.email,
        subject="[Rei do FPS] Seu link de acesso",
        text_body=(
            f"Clique no link abaixo para entrar na sua conta do Rei do FPS "
            f"(válido por {_MAGIC_LINK_MINUTES} minutos, uso único):\n\n"
            f"{verify_url}\n\n"
            f"Se você não pediu este acesso, ignore este e-mail.\n\n"
            f"— Rei do FPS"
        ),
    )
    if status != "sent":
        return {
            "status": status,
            "sent": False,
            "message": "Não foi possível enviar o e-mail agora. Tente novamente mais tarde.",
        }
    return dict(_MAGIC_LINK_GENERIC_RESPONSE)


class MagicLinkVerifyIn(BaseModel):
    token: str = Field(..., min_length=16, max_length=256)


@router.post("/auth/magic-link/verify")
async def magic_link_verify(
    body: MagicLinkVerifyIn,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> dict:
    thash = hash_token(body.token.strip())
    tok = (
        await db.execute(
            text(
                "SELECT id, email, consent_personalization, consent_alerts, "
                "expires_at, consumed_at "
                "FROM magic_link_tokens WHERE token_hash = :th FOR UPDATE"
            ),
            {"th": thash},
        )
    ).mappings().first()

    if not tok or tok["consumed_at"] is not None:
        raise HTTPException(status_code=401, detail="Link inválido ou já utilizado")
    if tok["expires_at"] < dt.datetime.now(dt.timezone.utc):
        raise HTTPException(status_code=401, detail="Link expirado")

    await db.execute(
        text("UPDATE magic_link_tokens SET consumed_at = now() WHERE id = :id"),
        {"id": tok["id"]},
    )

    existing = (
        await db.execute(
            text("SELECT id FROM user_accounts WHERE email = :email"),
            {"email": tok["email"]},
        )
    ).first()
    if existing is None:
        unsub = generate_token(24)
        user_id = (
            await db.execute(
                text(
                    "INSERT INTO user_accounts "
                    "(email, consent_personalization_at, consent_alerts_at, "
                    "consent_version, unsubscribe_token) "
                    "VALUES (:email, now(), "
                    "CASE WHEN :ca THEN now() ELSE NULL END, :cv, :unsub) "
                    "RETURNING id"
                ),
                {
                    "email": tok["email"],
                    "ca": bool(tok["consent_alerts"]),
                    "cv": CONSENT_VERSION,
                    "unsub": unsub,
                },
            )
        ).scalar_one()
    else:
        user_id = existing[0]

    raw_session = await _create_session(db, user_id)
    user_row = (
        await db.execute(
            text(
                "SELECT id, email, google_sub, display_name, "
                "consent_personalization_at, consent_alerts_at, "
                "consent_version, unsubscribe_token, created_at "
                "FROM user_accounts WHERE id = :uid"
            ),
            {"uid": user_id},
        )
    ).mappings().one()
    await db.commit()

    _set_session_cookie(response, raw_session)
    return {"user": _serialize_user(dict(user_row))}


# ---------------------------------------------------------------------------
# Account profile, LGPD consents, logout, deletion, 1-click unsubscribe
# ---------------------------------------------------------------------------


@router.get("/me")
async def get_me(user: dict = Depends(_get_current_user)) -> dict:
    return _serialize_user(user)


class ConsentUpdateIn(BaseModel):
    consent_alerts: bool


@router.patch("/me/consents")
async def update_consents(
    body: ConsentUpdateIn,
    user: dict = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    row = (
        await db.execute(
            text(
                "UPDATE user_accounts SET "
                "consent_alerts_at = CASE WHEN :ca THEN COALESCE(consent_alerts_at, now()) ELSE NULL END, "
                "updated_at = now() "
                "WHERE id = :uid "
                "RETURNING id, email, google_sub, display_name, "
                "consent_personalization_at, consent_alerts_at, "
                "consent_version, unsubscribe_token, created_at"
            ),
            {"ca": body.consent_alerts, "uid": user["id"]},
        )
    ).mappings().one()
    await db.commit()
    return _serialize_user(dict(row))


@router.post("/logout")
async def logout(
    response: Response,
    db: AsyncSession = Depends(get_db),
    rf_session: Optional[str] = Cookie(default=None, alias=SESSION_COOKIE_NAME),
    authorization: Optional[str] = Header(default=None),
) -> dict:
    raw = _extract_token(rf_session, authorization)
    if raw:
        await db.execute(
            text("DELETE FROM user_sessions WHERE token_hash = :th"),
            {"th": hash_token(raw)},
        )
        await db.commit()
    _clear_session_cookie(response)
    return {"ok": True}


@router.delete("/me")
async def delete_account(
    response: Response,
    user: dict = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """LGPD erasure: cascades to sessions, builds, upgrade plans and alerts."""
    await db.execute(
        text("DELETE FROM user_accounts WHERE id = :uid"),
        {"uid": user["id"]},
    )
    await db.commit()
    _clear_session_cookie(response)
    return {"deleted": True}


@router.get("/unsubscribe/{token}", response_class=HTMLResponse)
async def unsubscribe_get(
    token: str,
    db: AsyncSession = Depends(get_db),
) -> HTMLResponse:
    res = await db.execute(
        text(
            "UPDATE user_accounts SET consent_alerts_at = NULL, updated_at = now() "
            "WHERE unsubscribe_token = :tok"
        ),
        {"tok": token.strip()},
    )
    await db.commit()
    if res.rowcount == 0:
        return HTMLResponse(
            "<html><body style='font-family:sans-serif;padding:40px'>"
            "<h1>Link de descadastro inválido</h1>"
            "<p>Este link não foi encontrado ou a conta foi excluída.</p>"
            "</body></html>",
            status_code=404,
        )
    return HTMLResponse(
        "<html><body style='font-family:sans-serif;padding:40px'>"
        "<h1>Alertas por e-mail desativados</h1>"
        "<p>Você não receberá mais e-mails de queda de preço do Rei do FPS. "
        "Sua conta e build salva continuam intactas.</p>"
        f"<p><a href='{public_base_url()}/minhas-pecas'>Voltar para Minhas Peças</a></p>"
        "</body></html>"
    )


@router.post("/unsubscribe/{token}")
async def unsubscribe_post(
    token: str,
    db: AsyncSession = Depends(get_db),
) -> dict:
    res = await db.execute(
        text(
            "UPDATE user_accounts SET consent_alerts_at = NULL, updated_at = now() "
            "WHERE unsubscribe_token = :tok"
        ),
        {"tok": token.strip()},
    )
    await db.commit()
    if res.rowcount == 0:
        raise HTTPException(status_code=404, detail="Token inválido")
    return {"unsubscribed": True}


# ---------------------------------------------------------------------------
# Saved Builds (reuses compat_core.evaluate & products catalog)
# ---------------------------------------------------------------------------


class BuildSaveIn(BaseModel):
    name: str = Field("Minha Build Principal", min_length=1, max_length=120)
    components: Dict[str, Optional[int]] = Field(default_factory=dict, max_length=16)


async def _validate_build_components(
    db: AsyncSession, raw_components: Dict[str, Optional[int]]
) -> tuple[dict[str, int], dict]:
    cleaned: dict[str, int] = {}
    for k, v in raw_components.items():
        if v is None:
            continue
        key = k if k.endswith("_id") else f"{k}_id"
        if key not in ALLOWED_BUILD_SLOTS:
            raise HTTPException(status_code=422, detail=f"Slot inválido: {k}")
        if v <= 0:
            continue
        cleaned[key] = int(v)

    by_cat: dict[str, Part] = {}
    if cleaned:
        pids = list(set(cleaned.values()))
        prods = (
            await db.execute(
                select(Product).where(Product.id.in_(pids), Product.is_active.is_(True))
            )
        ).scalars().all()
        prod_map = {p.id: p for p in prods}
        missing = [pid for pid in pids if pid not in prod_map]
        if missing:
            raise HTTPException(
                status_code=422,
                detail=f"Componentes não encontrados no catálogo: {missing}",
            )
        for slot_key, pid in cleaned.items():
            p = prod_map[pid]
            cat = slot_key[:-3]
            by_cat[cat] = Part(name=p.name, specs=p.specs or {})

    rules = (
        await db.execute(
            select(CompatibilityRule).where(CompatibilityRule.is_active.is_(True))
        )
    ).scalars().all()
    compat = evaluate(by_cat, rules)
    return cleaned, compat


async def _hydrate_build(db: AsyncSession, row: dict) -> dict:
    comps = row["components"] or {}
    pids = [int(v) for v in comps.values() if v]
    prod_map: dict[int, dict] = {}
    if pids:
        prods = (
            await db.execute(
                text(
                    "SELECT id, sku, name, category, brand FROM products "
                    "WHERE id = ANY(:pids)"
                ),
                {"pids": pids},
            )
        ).mappings().all()
        prod_map = {int(p["id"]): dict(p) for p in prods}

    return {
        "id": str(row["id"]),
        "name": row["name"],
        "is_primary": bool(row["is_primary"]),
        "components": comps,
        "resolved": {k: prod_map.get(int(v)) for k, v in comps.items() if v},
        "updated_at": row["updated_at"].isoformat() if row["updated_at"] else None,
    }


@router.get("/builds")
async def list_user_builds(
    user: dict = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        await db.execute(
            text(
                "SELECT id, name, is_primary, components, updated_at "
                "FROM user_builds WHERE user_id = :uid "
                "ORDER BY is_primary DESC, updated_at DESC"
            ),
            {"uid": user["id"]},
        )
    ).mappings().all()
    return [await _hydrate_build(db, dict(r)) for r in rows]


@router.put("/builds/primary")
async def upsert_primary_build(
    body: BuildSaveIn,
    user: dict = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    import json

    cleaned, compat = await _validate_build_components(db, body.components)
    existing = (
        await db.execute(
            text(
                "SELECT id FROM user_builds "
                "WHERE user_id = :uid AND is_primary = true LIMIT 1"
            ),
            {"uid": user["id"]},
        )
    ).first()
    if existing:
        row = (
            await db.execute(
                text(
                    "UPDATE user_builds SET name = :name, components = :comps::jsonb, "
                    "updated_at = now() WHERE id = :bid "
                    "RETURNING id, name, is_primary, components, updated_at"
                ),
                {
                    "name": body.name.strip(),
                    "comps": json.dumps(cleaned),
                    "bid": existing[0],
                },
            )
        ).mappings().one()
    else:
        row = (
            await db.execute(
                text(
                    "INSERT INTO user_builds (user_id, name, is_primary, components) "
                    "VALUES (:uid, :name, true, :comps::jsonb) "
                    "RETURNING id, name, is_primary, components, updated_at"
                ),
                {
                    "uid": user["id"],
                    "name": body.name.strip(),
                    "comps": json.dumps(cleaned),
                },
            )
        ).mappings().one()
    await db.commit()
    hydrated = await _hydrate_build(db, dict(row))
    hydrated["compatibility"] = compat
    return hydrated


@router.post("/builds")
async def create_extra_build(
    body: BuildSaveIn,
    user: dict = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    import json

    current_extra = int(
        (
            await db.execute(
                text(
                    "SELECT COUNT(*) FROM user_builds "
                    "WHERE user_id = :uid AND is_primary = false"
                ),
                {"uid": user["id"]},
            )
        ).scalar()
        or 0
    )
    if current_extra >= MAX_EXTRA_BUILDS_PER_USER:
        raise HTTPException(
            status_code=422,
            detail=f"Limite de {MAX_EXTRA_BUILDS_PER_USER} builds extras atingido.",
        )

    cleaned, compat = await _validate_build_components(db, body.components)
    row = (
        await db.execute(
            text(
                "INSERT INTO user_builds (user_id, name, is_primary, components) "
                "VALUES (:uid, :name, false, :comps::jsonb) "
                "RETURNING id, name, is_primary, components, updated_at"
            ),
            {
                "uid": user["id"],
                "name": body.name.strip(),
                "comps": json.dumps(cleaned),
            },
        )
    ).mappings().one()
    await db.commit()
    hydrated = await _hydrate_build(db, dict(row))
    hydrated["compatibility"] = compat
    return hydrated


@router.delete("/builds/{build_id}")
async def delete_user_build(
    build_id: UUID,
    user: dict = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    res = await db.execute(
        text("DELETE FROM user_builds WHERE id = :bid AND user_id = :uid"),
        {"bid": build_id, "uid": user["id"]},
    )
    await db.commit()
    if res.rowcount == 0:
        raise HTTPException(status_code=404, detail="Build não encontrada")
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Game Verdict for Frente 2 ("Roda no seu PC?")
# ---------------------------------------------------------------------------


class VerdictIn(BaseModel):
    game_slug: str = Field(..., min_length=1, max_length=120)
    resolution: str = Field("1080p", pattern="^(1080p|1440p|4k)$")
    min_gpu_index: Optional[float] = Field(None, ge=0)
    rec_gpu_index: Optional[float] = Field(None, ge=0)
    min_cpu_index: Optional[float] = Field(None, ge=0)
    rec_cpu_index: Optional[float] = Field(None, ge=0)


@router.post("/builds/verdict")
async def build_game_verdict(
    body: VerdictIn,
    user: dict = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    build = (
        await db.execute(
            text(
                "SELECT id, name, components FROM user_builds "
                "WHERE user_id = :uid AND is_primary = true LIMIT 1"
            ),
            {"uid": user["id"]},
        )
    ).mappings().first()
    if not build or not (build["components"] or {}):
        raise HTTPException(
            status_code=404, detail="Nenhuma build principal salva ainda."
        )
    comps = build["components"]
    cpu_id = comps.get("cpu_id")
    gpu_id = comps.get("gpu_id")
    btype = f"gaming_{body.resolution}"

    async def _perf_index(pid: Optional[int]) -> Optional[float]:
        if not pid:
            return None
        val = (
            await db.execute(
                text(
                    "SELECT index_value FROM performance_index "
                    "WHERE product_id = :pid AND benchmark_type = :bt LIMIT 1"
                ),
                {"pid": int(pid), "bt": btype},
            )
        ).scalar_one_or_none()
        return float(val) if val is not None else None

    gpu_idx = await _perf_index(gpu_id)
    cpu_idx = await _perf_index(cpu_id)

    bench_fps = None
    bench_sources: list[str] = []
    if cpu_id and gpu_id:
        frow = (
            await db.execute(
                text(
                    "SELECT fps_estimate, sources FROM fps_estimates "
                    "WHERE cpu_id = :cid AND gpu_id = :gid "
                    "AND game_slug = :gs AND resolution = :res "
                    "AND preset = 'high' LIMIT 1"
                ),
                {
                    "cid": int(cpu_id),
                    "gid": int(gpu_id),
                    "gs": body.game_slug.strip().lower(),
                    "res": body.resolution,
                },
            )
        ).mappings().first()
        if frow and frow["sources"]:
            bench_fps = float(frow["fps_estimate"])
            bench_sources = [str(s) for s in (frow["sources"] or []) if str(s).strip()]

    verdict = compute_build_verdict(
        gpu_index=gpu_idx,
        cpu_index=cpu_idx,
        min_gpu_index=body.min_gpu_index,
        rec_gpu_index=body.rec_gpu_index,
        min_cpu_index=body.min_cpu_index,
        rec_cpu_index=body.rec_cpu_index,
        benchmark_fps=bench_fps,
        benchmark_sources=bench_sources,
    )
    return {
        "build_id": str(build["id"]),
        "build_name": build["name"],
        "game_slug": body.game_slug,
        "resolution": body.resolution,
        **verdict,
    }


# ---------------------------------------------------------------------------
# Upgrade Plans & Alerts ("minhas peças")
# ---------------------------------------------------------------------------


class PlanCreateIn(BaseModel):
    sku: Optional[str] = Field(None, min_length=1, max_length=100)
    product_id: Optional[int] = Field(None, gt=0)
    target_price_brl: float = Field(..., gt=0, le=500000)
    note: Optional[str] = Field(None, max_length=240)


class PlanUpdateIn(BaseModel):
    target_price_brl: Optional[float] = Field(None, gt=0, le=500000)
    note: Optional[str] = Field(None, max_length=240)
    is_active: Optional[bool] = None


@router.get("/plans")
async def list_plans(
    user: dict = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        await db.execute(
            text(
                "SELECT pl.id, pl.product_id, p.sku, p.name, p.category, "
                "pl.target_price_brl, pl.note, pl.is_active, "
                "pl.last_alerted_price_brl, pl.last_alerted_at, pl.created_at, "
                "("
                "  SELECT MIN(o.price_brl) FROM variants v "
                "  JOIN offers o ON o.variant_id = v.id "
                "  JOIN merchants m ON m.id = o.merchant_id "
                "  WHERE v.product_id = pl.product_id "
                "    AND o.is_available AND m.slug <> 'amostra'"
                ") AS best_real_price_brl "
                "FROM upgrade_plans pl "
                "JOIN products p ON p.id = pl.product_id "
                "WHERE pl.user_id = :uid "
                "ORDER BY pl.is_active DESC, pl.created_at DESC"
            ),
            {"uid": user["id"]},
        )
    ).mappings().all()
    return [
        {
            "id": str(r["id"]),
            "product_id": r["product_id"],
            "sku": r["sku"],
            "name": r["name"],
            "category": r["category"],
            "target_price_brl": float(r["target_price_brl"]),
            "note": r["note"],
            "is_active": bool(r["is_active"]),
            "best_real_price_brl": (
                float(r["best_real_price_brl"])
                if r["best_real_price_brl"] is not None
                else None
            ),
            "last_alerted_price_brl": (
                float(r["last_alerted_price_brl"])
                if r["last_alerted_price_brl"] is not None
                else None
            ),
            "last_alerted_at": (
                r["last_alerted_at"].isoformat() if r["last_alerted_at"] else None
            ),
            "created_at": r["created_at"].isoformat() if r["created_at"] else None,
        }
        for r in rows
    ]


@router.post("/plans")
async def create_plan(
    body: PlanCreateIn,
    user: dict = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    if not body.sku and not body.product_id:
        raise HTTPException(
            status_code=422, detail="Informe sku ou product_id da peça-alvo."
        )
    current_plans = int(
        (
            await db.execute(
                text("SELECT COUNT(*) FROM upgrade_plans WHERE user_id = :uid"),
                {"uid": user["id"]},
            )
        ).scalar()
        or 0
    )
    if current_plans >= MAX_UPGRADE_PLANS_PER_USER:
        raise HTTPException(
            status_code=422,
            detail=f"Limite de {MAX_UPGRADE_PLANS_PER_USER} planos de upgrade atingido.",
        )
    if body.sku:
        prod = (
            await db.execute(
                text(
                    "SELECT id, sku, name, category FROM products "
                    "WHERE sku = :sku AND is_active LIMIT 1"
                ),
                {"sku": body.sku.strip()},
            )
        ).mappings().first()
    else:
        prod = (
            await db.execute(
                text(
                    "SELECT id, sku, name, category FROM products "
                    "WHERE id = :pid AND is_active LIMIT 1"
                ),
                {"pid": body.product_id},
            )
        ).mappings().first()
    if not prod:
        raise HTTPException(status_code=404, detail="Peça não encontrada no catálogo.")

    row = (
        await db.execute(
            text(
                "INSERT INTO upgrade_plans "
                "(user_id, product_id, target_price_brl, note) "
                "VALUES (:uid, :pid, :tp, :note) "
                "RETURNING id, target_price_brl, note, is_active, created_at"
            ),
            {
                "uid": user["id"],
                "pid": prod["id"],
                "tp": body.target_price_brl,
                "note": body.note.strip() if body.note else None,
            },
        )
    ).mappings().one()
    await db.commit()
    return {
        "id": str(row["id"]),
        "product_id": prod["id"],
        "sku": prod["sku"],
        "name": prod["name"],
        "category": prod["category"],
        "target_price_brl": float(row["target_price_brl"]),
        "note": row["note"],
        "is_active": bool(row["is_active"]),
        "created_at": row["created_at"].isoformat() if row["created_at"] else None,
    }


@router.patch("/plans/{plan_id}")
async def update_plan(
    plan_id: UUID,
    body: PlanUpdateIn,
    user: dict = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    sets: list[str] = ["updated_at = now()"]
    params: dict = {"pid": plan_id, "uid": user["id"]}
    if body.target_price_brl is not None:
        sets.append("target_price_brl = :tp")
        params["tp"] = body.target_price_brl
    if body.note is not None:
        sets.append("note = :note")
        params["note"] = body.note.strip() or None
    if body.is_active is not None:
        sets.append("is_active = :act")
        params["act"] = body.is_active
    row = (
        await db.execute(
            text(
                f"UPDATE upgrade_plans SET {', '.join(sets)} "
                "WHERE id = :pid AND user_id = :uid "
                "RETURNING id, target_price_brl, note, is_active, last_alerted_price_brl"
            ),
            params,
        )
    ).mappings().first()
    await db.commit()
    if not row:
        raise HTTPException(status_code=404, detail="Plano não encontrado.")
    return {
        "id": str(row["id"]),
        "target_price_brl": float(row["target_price_brl"]),
        "note": row["note"],
        "is_active": bool(row["is_active"]),
        "last_alerted_price_brl": (
            float(row["last_alerted_price_brl"])
            if row["last_alerted_price_brl"] is not None
            else None
        ),
    }


@router.delete("/plans/{plan_id}")
async def delete_plan(
    plan_id: UUID,
    user: dict = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    res = await db.execute(
        text("DELETE FROM upgrade_plans WHERE id = :pid AND user_id = :uid"),
        {"pid": plan_id, "uid": user["id"]},
    )
    await db.commit()
    if res.rowcount == 0:
        raise HTTPException(status_code=404, detail="Plano não encontrado.")
    return {"deleted": True}


@router.get("/alerts")
async def list_my_alerts(
    user: dict = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    rows = (
        await db.execute(
            text(
                "SELECT a.id, a.plan_id, a.source, a.offer_id, a.offer_url, "
                "a.merchant_name, a.price_brl, a.email_status, a.read_at, a.created_at, "
                "p.sku, p.name AS product_name, pl.target_price_brl "
                "FROM upgrade_plan_alerts a "
                "JOIN upgrade_plans pl ON pl.id = a.plan_id "
                "JOIN products p ON p.id = pl.product_id "
                "WHERE a.user_id = :uid "
                "ORDER BY a.created_at DESC LIMIT 100"
            ),
            {"uid": user["id"]},
        )
    ).mappings().all()
    items = [
        {
            "id": r["id"],
            "plan_id": str(r["plan_id"]),
            "sku": r["sku"],
            "product_name": r["product_name"],
            "source": r["source"],
            "offer_id": r["offer_id"],
            "affiliate_url": (
                f"/go/{r['offer_id']}" if r["offer_id"] else r["offer_url"]
            ),
            "merchant_name": r["merchant_name"],
            "price_brl": float(r["price_brl"]),
            "target_price_brl": float(r["target_price_brl"]),
            "email_status": r["email_status"],
            "read": r["read_at"] is not None,
            "created_at": r["created_at"].isoformat() if r["created_at"] else None,
        }
        for r in rows
    ]
    return {
        "email_provider_configured": is_email_provider_configured(),
        "unread_count": sum(1 for it in items if not it["read"]),
        "items": items,
    }


@router.post("/alerts/{alert_id}/read")
async def mark_alert_read(
    alert_id: int,
    user: dict = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    res = await db.execute(
        text(
            "UPDATE upgrade_plan_alerts SET read_at = COALESCE(read_at, now()) "
            "WHERE id = :aid AND user_id = :uid"
        ),
        {"aid": alert_id, "uid": user["id"]},
    )
    await db.commit()
    if res.rowcount == 0:
        raise HTTPException(status_code=404, detail="Alerta não encontrado.")
    return {"ok": True}
