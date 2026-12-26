"""Relevance & Brazilian studio filter evaluated during games sync.

Thresholds and the curated Brazilian studios list live in versioned JSON config
files (overridable at runtime via ``GAMES_RELEVANCE_CONFIG`` and
``GAMES_BR_STUDIOS_CONFIG`` without a code deploy).
"""
from __future__ import annotations

import json
import os
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional

_KIT_DIR = Path(__file__).resolve().parent
DEFAULT_RELEVANCE_CONFIG_PATH = _KIT_DIR / "relevance_config.json"
DEFAULT_BR_STUDIOS_PATH = _KIT_DIR / "br_studios.json"


def _normalize_studio(name: str) -> str:
    nfkd = unicodedata.normalize("NFKD", name)
    ascii_only = "".join(ch for ch in nfkd if not unicodedata.combining(ch))
    return " ".join(ascii_only.lower().strip().split())


def load_relevance_config(path: str | Path | None = None) -> dict[str, Any]:
    cfg_path = Path(path or os.environ.get("GAMES_RELEVANCE_CONFIG") or DEFAULT_RELEVANCE_CONFIG_PATH)
    return json.loads(cfg_path.read_text(encoding="utf-8"))


def load_br_studios_config(path: str | Path | None = None) -> list[str]:
    cfg_path = Path(path or os.environ.get("GAMES_BR_STUDIOS_CONFIG") or DEFAULT_BR_STUDIOS_PATH)
    data = json.loads(cfg_path.read_text(encoding="utf-8"))
    return [str(s).strip() for s in data.get("curated_studios", []) if str(s).strip()]


@dataclass(frozen=True)
class RelevanceResult:
    is_relevant: bool
    relevance_reasons: list[str]
    is_br_studio: bool
    br_studio_match_source: Optional[str]
    passes_standard_filter: bool


def match_br_studio(
    developers: list[str],
    publishers: list[str],
    curated_studios: list[str],
) -> tuple[bool, Optional[str]]:
    """Match developer/publisher names against the curated Brazilian studio list."""
    curated_norm = [_normalize_studio(s) for s in curated_studios if s.strip()]
    candidates = [_normalize_studio(c) for c in (*developers, *publishers) if c and str(c).strip()]
    for cand in candidates:
        for studio in curated_norm:
            if not studio:
                continue
            if cand == studio or (len(studio) >= 5 and studio in cand):
                return True, "curated_list"
    return False, None


def evaluate_game_relevance(
    *,
    appid: int,
    reviews_total: Optional[int],
    metacritic_score: Optional[int],
    universe_sources: list[str],
    developers: list[str],
    publishers: list[str],
    config: dict[str, Any],
    curated_br_studios: list[str],
) -> RelevanceResult:
    """Evaluate standard and Brazilian-studio relevance rules for a single game."""
    th = config.get("thresholds", {})
    br_th = config.get("br_thresholds", {})
    overrides = config.get("overrides", {})

    rev = int(reviews_total or 0)
    mc = int(metacritic_score) if metacritic_score is not None else None
    disc_sources = {str(s).lower() for s in th.get("discovery_sources", ["steam_topsellers", "steam_mostplayed"])}
    game_sources = {str(s).lower() for s in (universe_sources or [])}
    in_discovery = bool(game_sources & disc_sources)

    is_br, br_source = match_br_studio(developers, publishers, curated_br_studios)

    # Standard filter reasons
    std_reasons: list[str] = []
    if rev >= int(th.get("reviews_min", 500)):
        std_reasons.append("reviews_ge_500")
    if mc is not None and mc >= int(th.get("metacritic_min", 75)):
        std_reasons.append("metacritic_ge_75")
    if in_discovery and rev >= int(th.get("discovery_reviews_min", 100)):
        std_reasons.append("discovery_and_reviews_ge_100")

    passes_standard = len(std_reasons) > 0

    # Brazilian studio softer filter reasons
    br_reasons: list[str] = []
    if is_br:
        if rev >= int(br_th.get("reviews_min", 50)):
            br_reasons.append("br_reviews_ge_50")
        if br_th.get("metacritic_any", True) and mc is not None:
            br_reasons.append("br_metacritic_present")
        if br_th.get("discovery_any", True) and in_discovery:
            br_reasons.append("br_discovery")

    reasons = list(std_reasons)
    for r in br_reasons:
        if r not in reasons:
            reasons.append(r)

    is_relevant = len(reasons) > 0

    # Declared overrides (with explicit reason in config)
    include_ids = {int(o["appid"]): str(o.get("reason", "")) for o in overrides.get("include", []) if "appid" in o}
    exclude_ids = {int(o["appid"]): str(o.get("reason", "")) for o in overrides.get("exclude", []) if "appid" in o}

    if appid in exclude_ids:
        is_relevant = False
        reasons = ["override_exclude"]
    elif appid in include_ids:
        is_relevant = True
        if "override_include" not in reasons:
            reasons.append("override_include")

    return RelevanceResult(
        is_relevant=is_relevant,
        relevance_reasons=reasons,
        is_br_studio=is_br,
        br_studio_match_source=br_source,
        passes_standard_filter=passes_standard,
    )


def summarize_relevance_funnel(evaluated: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute funnel breakdown by rule + borderline examples (5 promoted / 5 blocked)."""
    by_rule: dict[str, int] = {
        "reviews_ge_500": 0,
        "metacritic_ge_75": 0,
        "discovery_and_reviews_ge_100": 0,
        "br_reviews_ge_50": 0,
        "br_metacritic_present": 0,
        "br_discovery": 0,
        "override_include": 0,
        "override_exclude": 0,
    }
    relevant_total = 0
    br_identified = 0
    br_passed_soft = 0
    br_passed_standard = 0

    promoted_borderline: list[dict[str, Any]] = []
    blocked_borderline: list[dict[str, Any]] = []

    for row in evaluated:
        reasons = row["relevance_reasons"]
        for r in reasons:
            if r in by_rule:
                by_rule[r] += 1
        if row["is_relevant"]:
            relevant_total += 1
            promoted_borderline.append(row)
        else:
            blocked_borderline.append(row)
        if row["is_br_studio"]:
            br_identified += 1
            if row["is_relevant"]:
                br_passed_soft += 1
            if row["passes_standard_filter"]:
                br_passed_standard += 1

    # Borderline promoted: smallest review counts among promoted games
    promoted_borderline.sort(key=lambda x: (len(x["relevance_reasons"]), x["reviews_total"], x["metacritic_score"] or 0))
    # Borderline blocked: highest review counts / metacritic among blocked games
    blocked_borderline.sort(key=lambda x: (x["reviews_total"], x["metacritic_score"] or 0), reverse=True)

    def _brief(r: dict[str, Any]) -> dict[str, Any]:
        return {
            "appid": r["appid"],
            "slug": r["slug"],
            "title": r["title"],
            "reviews_total": r["reviews_total"],
            "metacritic_score": r["metacritic_score"],
            "is_br_studio": r["is_br_studio"],
            "reasons": r["relevance_reasons"],
        }

    return {
        "universe_evaluated": len(evaluated),
        "relevant_total": relevant_total,
        "non_relevant_total": len(evaluated) - relevant_total,
        "by_rule": by_rule,
        "br_studios": {
            "identified": br_identified,
            "passed_soft_filter": br_passed_soft,
            "would_pass_standard_filter": br_passed_standard,
        },
        "borderline_promoted_examples": [_brief(r) for r in promoted_borderline[:5]],
        "borderline_blocked_examples": [_brief(r) for r in blocked_borderline[:5]],
    }
