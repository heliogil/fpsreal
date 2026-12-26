"""Rei do FPS Games Catalog ingestion kit (Frente 1).

Reuses ``source_kit`` (Protocol, contract validator, circuit breaker, alerts).
"""
from .itad_adapter import IsThereAnyDealAdapter
from .parsers import (
    classify_dlc,
    classify_edition,
    match_hardware_skus,
    parse_browse_item,
    parse_steam_appdetails,
    parse_steam_requirements_html,
    parse_steam_search_rows,
)
from .steam_adapter import SteamSourceAdapter
from .store import GamesCatalogStore

__all__ = [
    "GamesCatalogStore",
    "IsThereAnyDealAdapter",
    "SteamSourceAdapter",
    "classify_dlc",
    "classify_edition",
    "match_hardware_skus",
    "parse_browse_item",
    "parse_steam_appdetails",
    "parse_steam_requirements_html",
    "parse_steam_search_rows",
]
