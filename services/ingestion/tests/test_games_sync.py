"""Unit tests for the Games SQLite -> PostgreSQL sanitization gate & sync helpers."""
from __future__ import annotations

from games_kit.relevance import (
    evaluate_game_relevance,
    load_br_studios_config,
    load_relevance_config,
    summarize_relevance_funnel,
)
from games_kit.sync_postgres import (
    sanitize_https_url,
    sanitize_optional_text,
    sanitize_slug,
    sanitize_title,
)


def test_relevance_standard_and_br_soft_rules():
    cfg = load_relevance_config()
    br_studios = load_br_studios_config()

    # Standard pass via reviews >= 500
    r1 = evaluate_game_relevance(
        appid=1, reviews_total=520, metacritic_score=None, universe_sources=["steam_specials"],
        developers=["Indie Co"], publishers=["Indie Co"], config=cfg, curated_br_studios=br_studios,
    )
    assert r1.is_relevant is True
    assert "reviews_ge_500" in r1.relevance_reasons
    assert r1.is_br_studio is False

    # Standard pass via metacritic >= 75
    r2 = evaluate_game_relevance(
        appid=2, reviews_total=10, metacritic_score=78, universe_sources=["steam_specials"],
        developers=["Indie Co"], publishers=["Indie Co"], config=cfg, curated_br_studios=br_studios,
    )
    assert r2.is_relevant is True
    assert "metacritic_ge_75" in r2.relevance_reasons

    # Standard pass via discovery + reviews >= 100
    r3 = evaluate_game_relevance(
        appid=3, reviews_total=120, metacritic_score=None, universe_sources=["steam_topsellers"],
        developers=["Indie Co"], publishers=["Indie Co"], config=cfg, curated_br_studios=br_studios,
    )
    assert r3.is_relevant is True
    assert "discovery_and_reviews_ge_100" in r3.relevance_reasons

    # Standard blocked (discovery but reviews < 100)
    r4 = evaluate_game_relevance(
        appid=4, reviews_total=60, metacritic_score=None, universe_sources=["steam_topsellers"],
        developers=["Indie Co"], publishers=["Indie Co"], config=cfg, curated_br_studios=br_studios,
    )
    assert r4.is_relevant is False
    assert r4.relevance_reasons == []

    # Brazilian studio promoted by softer rule (reviews >= 50, would fail standard)
    r5 = evaluate_game_relevance(
        appid=5, reviews_total=60, metacritic_score=None, universe_sources=["steam_specials"],
        developers=["Pocket Trap"], publishers=["Pocket Trap"], config=cfg, curated_br_studios=br_studios,
    )
    assert r5.is_br_studio is True
    assert r5.br_studio_match_source == "curated_list"
    assert r5.is_relevant is True
    assert r5.passes_standard_filter is False
    assert "br_reviews_ge_50" in r5.relevance_reasons

    # Funnel summary aggregates counts
    funnel = summarize_relevance_funnel([
        {"appid": 1, "slug": "g1", "title": "G1", "reviews_total": 520, "metacritic_score": None,
         "is_relevant": r1.is_relevant, "relevance_reasons": r1.relevance_reasons,
         "is_br_studio": r1.is_br_studio, "passes_standard_filter": r1.passes_standard_filter},
        {"appid": 4, "slug": "g4", "title": "G4", "reviews_total": 60, "metacritic_score": None,
         "is_relevant": r4.is_relevant, "relevance_reasons": r4.relevance_reasons,
         "is_br_studio": r4.is_br_studio, "passes_standard_filter": r4.passes_standard_filter},
        {"appid": 5, "slug": "g5", "title": "G5", "reviews_total": 60, "metacritic_score": None,
         "is_relevant": r5.is_relevant, "relevance_reasons": r5.relevance_reasons,
         "is_br_studio": r5.is_br_studio, "passes_standard_filter": r5.passes_standard_filter},
    ])
    assert funnel["relevant_total"] == 2
    assert funnel["br_studios"]["identified"] == 1
    assert funnel["br_studios"]["passed_soft_filter"] == 1
    assert funnel["br_studios"]["would_pass_standard_filter"] == 0


def test_sanitize_title_blocks_html_and_scripts():
    assert sanitize_title("<script>alert(1)</script>") == (None, "title_markup_or_script")
    assert sanitize_title("Elden Ring <img src=x onerror=alert(1)>") == (None, "title_markup_or_script")
    assert sanitize_title("javascript:alert(1)") == (None, "title_markup_or_script")
    assert sanitize_title("   ") == (None, "empty_title")


def test_sanitize_title_truncates_safely():
    long_name = "A" * 350
    clean, err = sanitize_title(long_name, max_len=300)
    assert err is None
    assert clean is not None
    assert len(clean) == 300
    assert clean.endswith("…")


def test_sanitize_https_url_allows_only_strict_https():
    url, err = sanitize_https_url("https://www.metacritic.com/game/elden-ring/")
    assert err is None
    assert url == "https://www.metacritic.com/game/elden-ring/"

    assert sanitize_https_url("http://www.metacritic.com/game/elden-ring/")[1] == "url_not_https"
    assert sanitize_https_url("javascript:alert(1)")[1] == "url_not_https"
    assert sanitize_https_url("data:text/html,<script>1</script>")[1] == "url_not_https"
    assert sanitize_https_url("https://evil.com/x y")[1] == "url_not_https"
    assert sanitize_https_url(None) == (None, None)


def test_sanitize_optional_text_blocks_script_even_when_html_allowed():
    assert sanitize_optional_text("<strong>OS:</strong> Windows 10", allow_html=True)[1] is None
    assert sanitize_optional_text("<script>steal()</script>", allow_html=True)[1] == "text_script_payload"
    assert sanitize_optional_text("<b>Bold</b>", allow_html=False)[1] == "text_html_markup"


def test_sanitize_slug_normalizes_and_bounds():
    assert sanitize_slug("Counter-Strike 2!!", 730) == "counter-strike-2"
    assert sanitize_slug("@@@", 730) == "app-730"
    assert len(sanitize_slug("x" * 250, 730, max_len=200)) == 200
