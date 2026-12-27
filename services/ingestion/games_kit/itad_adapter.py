"""IsThereAnyDeal (ITAD) historical-low adapter — credential-gated.

Reads ``ITAD_API_KEY`` strictly from the environment (VPS ``.env`` only).
Never stores, logs, or accepts keys via CLI arguments. When the key is not
present, stops cleanly and reports ``pendencia_helio`` so the Steam-only
pipeline keeps accumulating own history without failing.
"""
from __future__ import annotations

import os
from typing import Any, Optional

ITAD_BASE = "https://api.isthereanydeal.com"
USER_AGENT = "ReiDoFPS-GamesKit/0.1 (+https://reidofps.com.br)"


class IsThereAnyDealAdapter:
    """Thin client for ITAD public API (historical lows in BR/BRL)."""

    adapter_slug = "isthereanydeal"

    def __init__(self, *, timeout_s: float = 15.0) -> None:
        self.timeout_s = timeout_s
        self._api_key: Optional[str] = (os.environ.get("ITAD_API_KEY") or "").strip() or None

    @property
    def configured(self) -> bool:
        return bool(self._api_key)

    def status(self) -> dict[str, Any]:
        if not self.configured:
            return {
                "adapter_slug": self.adapter_slug,
                "configured": False,
                "status": "nao_confirmado",
                "reason": "ITAD_API_KEY ausente no ambiente (.env da VPS).",
                "action_owner": "helio",
                "next_step": "Cadastrar app no IsThereAnyDeal e gravar ITAD_API_KEY no .env da VPS.",
            }
        return {
            "adapter_slug": self.adapter_slug,
            "configured": True,
            "status": "ready",
        }

    def lookup_steam_game(self, steam_appid: int) -> dict[str, Any]:
        if not self.configured:
            return self.status()
        try:
            import httpx
        except ImportError:
            return {
                "adapter_slug": self.adapter_slug,
                "configured": True,
                "status": "unavailable",
                "reason": "Dependencia opcional 'httpx' ausente no ambiente.",
            }
        try:
            r = httpx.get(
                f"{ITAD_BASE}/games/lookup/v1",
                params={"appid": steam_appid, "key": self._api_key},
                headers={"User-Agent": USER_AGENT},
                timeout=self.timeout_s,
            )
            if r.status_code != 200:
                return {"status": "error", "http_status": r.status_code}
            return {"status": "ok", "data": r.json()}
        except Exception as exc:  # noqa: BLE001
            return {"status": "error", "detail": f"{exc.__class__.__name__}: {str(exc)[:120]}"}
