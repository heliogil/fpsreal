"""FastAPI app — Rei do FPS Ingestion API.

Mounts routers and configures CORS. The router modules are imported lazily
inside the function to avoid circular imports during testing.
"""
from __future__ import annotations

import logging
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware
from slowapi.util import get_remote_address

log = logging.getLogger("pcb.ingestion")
logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"))

limiter = Limiter(
    key_func=get_remote_address,
    default_limits=["120/minute"],
    storage_uri=os.environ.get("RATE_LIMIT_STORAGE_URI", "memory://"),
)


def create_app() -> FastAPI:
    """Application factory.

    Returning a factory keeps things testable and makes the lifespan /
    middleware order explicit.
    """
    is_dev = os.environ.get("ENV", "production").lower() in ("dev", "development", "local")
    app = FastAPI(
        title="Rei do FPS — Ingestion API",
        version="0.1.0",
        docs_url="/docs" if is_dev else None,
        redoc_url="/redoc" if is_dev else None,
        openapi_url="/openapi.json" if is_dev else None,
        description=(
            "Internal API for ingestion, ranking, and wizard queries. "
            "All FPS figures are anchor+scale estimates; the API never "
            "claims they were measured on hardware."
        ),
    )
    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
    app.add_middleware(SlowAPIMiddleware)

    # CORS. In production the web app calls the API same-origin through nginx
    # (/api/), so cross-origin requests only happen in local dev or from tools.
    # Accounts (Frente 3) use HttpOnly session/OAuth cookies, so we enable
    # allow_credentials=True strictly with an explicit (wildcard-free) origin
    # allowlist. Extra origins can be added via CORS_ALLOW_ORIGINS (comma-separated).
    default_origins = [
        "http://localhost:3100",
        "https://reidofps.com.br",
        "https://www.reidofps.com.br",
    ]
    allow_origins_env = os.environ.get("CORS_ALLOW_ORIGINS", "")
    allow_origins = [
        o.strip() for o in allow_origins_env.split(",") if o.strip() and o.strip() != "*"
    ] or default_origins

    app.add_middleware(
        CORSMiddleware,
        allow_origins=allow_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    # Routers — imported here so module-level errors surface as ImportError
    # during app construction rather than at first request.
    from routers import (
        accounts, admin, alerts, builds, clips, compatibility, fps, games, go, health, interior, melhor,
        ml_notifications, offers, products, specs, track, upgrade, used_prices, visuals, vs, wizard,
    )

    app.include_router(health.router)
    app.include_router(products.router, prefix="/products", tags=["products"])
    app.include_router(builds.router, prefix="/builds", tags=["builds"])
    app.include_router(wizard.router, prefix="/wizard", tags=["wizard"])
    app.include_router(melhor.router, prefix="/melhor", tags=["melhor"])
    app.include_router(fps.router, prefix="/fps", tags=["fps"])
    app.include_router(games.router, prefix="/games", tags=["games"])
    app.include_router(offers.router, prefix="/offers", tags=["offers"])
    app.include_router(compatibility.router, prefix="/compatibility", tags=["compatibility"])
    app.include_router(interior.router, prefix="/interior", tags=["interior"])
    app.include_router(upgrade.router, prefix="/upgrade", tags=["upgrade"])
    app.include_router(used_prices.router, prefix="/used-prices", tags=["used-prices"])
    app.include_router(track.router, prefix="/track", tags=["tracking"])
    app.include_router(go.router, prefix="/go", tags=["redirect"])
    app.include_router(vs.router, prefix="/vs", tags=["vs"])
    app.include_router(visuals.router, prefix="/visuals", tags=["visuals"])
    app.include_router(specs.router, prefix="/specs", tags=["specs"])
    app.include_router(alerts.router, prefix="/alerts", tags=["alerts"])
    app.include_router(accounts.router, prefix="/accounts", tags=["accounts"])
    app.include_router(clips.router, prefix="/clips", tags=["clips"])
    app.include_router(ml_notifications.router, prefix="/ml/notifications", tags=["ml-notifications"])
    app.include_router(admin.router, prefix="/admin", tags=["admin"])

    @app.get("/", tags=["meta"])
    async def root() -> dict:
        payload = {
            "service": "Rei do FPS — Ingestion API",
            "version": "0.1.0",
        }
        if is_dev:
            payload["docs"] = "/docs"
        return payload

    return app


app = create_app()
