"""Unit tests for the Games SQLite -> PostgreSQL sanitization gate & sync helpers."""
from __future__ import annotations

from games_kit.sync_postgres import (
    sanitize_https_url,
    sanitize_optional_text,
    sanitize_slug,
    sanitize_title,
)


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
