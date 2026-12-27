"""Testes unitarios e de contrato — Frente 1 (games_kit)."""
from __future__ import annotations

import datetime as dt
import json
import sqlite3
from pathlib import Path

import pytest

from games_kit import (
    GamesCatalogStore,
    IsThereAnyDealAdapter,
    classify_dlc,
    classify_edition,
    match_hardware_skus,
    parse_steam_appdetails,
    parse_steam_requirements_html,
    parse_steam_search_rows,
)
from games_kit.cli import main as games_cli_main
from source_kit import (
    AdapterContract,
    SourceOffer,
    SourceResponse,
    SourceStateStore,
    SourceStatus,
)


SAMPLE_SEARCH_HTML = """
<a href="https://store.steampowered.com/app/1245620/ELDEN_RING/?snr=1"
   data-ds-appid="1245620" class="search_result_row ds_collapse_flag">
  <span class="title">ELDEN RING</span>
  <div class="search_released">24/fev./2022</div>
  <span class="search_review_summary positive"
        data-tooltip-html="Muito positivas&lt;br&gt;92% das 512,340 análises de usuários deste jogo são positivas."></span>
  <div class="discount_block" data-price-final="17842" data-discount="35">
    <div class="discount_original_price">R$ 274,50</div>
    <div class="discount_final_price">R$ 178,42</div>
  </div>
</a>
<a href="https://store.steampowered.com/app/999999/FAKE_USD/"
   data-ds-appid="999999" class="search_result_row ds_collapse_flag">
  <span class="title">Fake USD Game</span>
  <div class="discount_block" data-price-final="5999" data-discount="0">
    <div class="discount_final_price">US$ 59.99</div>
  </div>
</a>
<a href="https://store.steampowered.com/app/730/CounterStrike_2/"
   data-ds-appid="730" class="search_result_row ds_collapse_flag">
  <span class="title">Counter-Strike 2</span>
  <div class="discount_block" data-price-final="0" data-discount="0">
    <div class="discount_final_price">Gratuito para jogar</div>
  </div>
</a>
"""


def test_parse_search_rows_enforces_brl_and_extracts_reviews():
    rows = parse_steam_search_rows(SAMPLE_SEARCH_HTML)
    appids = [r.appid for r in rows]
    assert 1245620 in appids
    assert 730 in appids
    assert 999999 not in appids  # USD row rejected

    elden = next(r for r in rows if r.appid == 1245620)
    assert elden.price_initial_brl == 274.50
    assert elden.price_final_brl == 178.42
    assert elden.discount_pct == 35
    assert elden.is_on_sale is True
    assert elden.release_date == "2022-02-24"
    assert elden.steam_positive_pct == 92.0
    assert elden.steam_total == 512340

    cs2 = next(r for r in rows if r.appid == 730)
    assert cs2.is_free is True
    assert cs2.price_final_brl == 0.0


def test_parsers_sanitize_hostile_urls_scripts_and_giant_titles():
    hostile_html = """
    <a href="javascript:alert(1)" data-ds-appid="111" class="search_result_row">
      <span class="title"><script>alert(1)</script>Evil Game</span>
      <div class="discount_block" data-price-final="1000" data-discount="0">
        <div class="discount_final_price">R$ 10,00</div>
      </div>
    </a>
    """
    rows = parse_steam_search_rows(hostile_html)
    assert len(rows) == 1
    assert rows[0].url == "https://store.steampowered.com/app/111/"
    assert "javascript:" not in rows[0].url.lower()
    assert "script" not in rows[0].name.lower()
    assert "alert(" not in rows[0].name.lower()
    assert rows[0].name == "Evil Game"

    giant_title = "A" * 50000 + "<script>alert(3)</script>"
    parsed = parse_steam_appdetails(
        999,
        {
            "999": {
                "success": True,
                "data": {
                    "name": giant_title,
                    "type": "game",
                    "metacritic": {"score": 80, "url": "javascript:alert(4)"},
                    "price_overview": {"currency": "BRL", "initial": 1000, "final": 500, "discount_percent": 50},
                },
            }
        },
    )
    assert parsed is not None
    assert len(parsed["name"]) <= 200
    assert "script" not in parsed["name"].lower()
    assert parsed["metacritic_url"] is None
    assert parse_steam_appdetails(999, {"999": "not-a-dict"}) is None


def test_parse_appdetails_rejects_non_brl_currency():
    payload = {
        "1245620": {
            "success": True,
            "data": {
                "name": "ELDEN RING",
                "type": "game",
                "is_free": False,
                "price_overview": {"currency": "USD", "initial": 5999, "final": 3999, "discount_percent": 33},
            },
        }
    }
    parsed = parse_steam_appdetails(1245620, payload)
    assert parsed is not None
    assert parsed.get("currency_violation") is True
    assert parsed.get("currency") == "USD"


def test_parse_appdetails_awards_always_empty_and_normalizes_editions():
    payload = {
        "1245620": {
            "success": True,
            "data": {
                "name": "ELDEN RING",
                "type": "game",
                "developers": ["FromSoftware, Inc."],
                "publishers": ["Bandai Namco Entertainment"],
                "release_date": {"date": "24/fev./2022"},
                "genres": [{"description": "Ação"}, {"description": "RPG"}],
                "price_overview": {"currency": "BRL", "initial": 27450, "final": 17842, "discount_percent": 35},
                "metacritic": {"score": 94, "url": "https://www.metacritic.com/game/pc/elden-ring"},
                "dlc": [2778580, 2778590],
                "package_groups": [
                    {
                        "subs": [
                            {
                                "packageid": 440408,
                                "percent_savings_text": "-35% ",
                                "option_text": "ELDEN RING - R$ 178,42",
                                "price_in_cents_with_discount": 17842,
                            },
                            {
                                "packageid": 1010505,
                                "percent_savings_text": " ",
                                "option_text": "ELDEN RING Deluxe Edition - R$ 349,90",
                                "price_in_cents_with_discount": 34990,
                            },
                        ]
                    }
                ],
                "pc_requirements": {
                    "recommended": (
                        "<strong>Recomendados:</strong><br><ul>"
                        "<li><strong>SO:</strong> Windows 10/11</li>"
                        "<li><strong>Processador:</strong> AMD Ryzen 5 5600 or Intel Core i5-13400F</li>"
                        "<li><strong>Memória:</strong> 16 GB de RAM</li>"
                        "<li><strong>Placa de vídeo:</strong> NVIDIA GeForce RTX 4060 8GB</li>"
                        "<li><strong>Armazenamento:</strong> 60 GB de espaço disponível</li>"
                        "</ul>"
                    )
                },
            },
        }
    }
    parsed = parse_steam_appdetails(1245620, payload)
    assert parsed is not None
    assert parsed["awards"] == []
    assert parsed["metacritic_score"] == 94
    assert len(parsed["editions"]) == 2
    assert parsed["editions"][1]["edition_type"] == "deluxe"
    assert parsed["dlc_appids"] == [2778580, 2778590]
    rec = parsed["requirements"]["recommended"]
    assert rec["ram_gb"] == 16.0
    assert rec["storage_gb"] == 60.0
    assert rec["matched_cpu_sku"] in ("cpu-r5-5600", "cpu-i5-13400f")
    assert rec["matched_gpu_sku"] == "gpu-rtx-4060"
    assert rec["match_confidence"] == 0.90


def test_gpu_matching_does_not_confuse_4060_with_4060_ti():
    _, gpu_sku, _ = match_hardware_skus(None, "NVIDIA GeForce RTX 4060 Ti")
    assert gpu_sku == "gpu-rtx-4060-ti"
    _, gpu_sku2, _ = match_hardware_skus(None, "NVIDIA GeForce RTX 4060")
    assert gpu_sku2 == "gpu-rtx-4060"


def test_dlc_classification_marks_hypothesis():
    c1, r1, h1 = classify_dlc("Shadow of the Erdtree Expansion")
    assert c1 == "essencial" and h1 is True and "expansion" in r1
    c2, r2, h2 = classify_dlc("Original Soundtrack & Artbook")
    assert c2 == "cosmetico" and h2 is True and "soundtrack" in r2
    c3, _, h3 = classify_dlc("Bonus Pack")
    assert c3 in ("cosmetico", "indefinido") and h3 is True


def test_classify_edition():
    assert classify_edition("Game of the Year Edition") == "goty"
    assert classify_edition("Deluxe Edition") == "deluxe"
    assert classify_edition("Ultimate Bundle") == "bundle"
    assert classify_edition("Standard") == "standard"


def test_contract_quarantine_reuses_source_kit(tmp_path: Path):
    state = SourceStateStore(tmp_path / "state.json")
    contract = AdapterContract(adapter_slug="steam", currency="BRL", min_price_brl=0.01)
    bad_offer = SourceOffer(
        adapter_slug="steam",
        title="Jogo USD",
        price_brl=19.99,
        currency="USD",
        in_stock=True,
        url="https://store.steampowered.com/app/123/",
        external_id="123",
    )
    resp = SourceResponse("steam", "preco", SourceStatus.OK, offers=[bad_offer], method="api_feed")
    report, ingest = state.ingest_response(resp, contract)
    assert report.ok is False
    assert ingest["inserted"] == 0
    assert ingest["rejected"] == 1
    assert state.is_runnable("steam") is False


def test_store_currency_guard_and_auto_hygiene_purge(tmp_path: Path):
    db = GamesCatalogStore(tmp_path / "games.sqlite3")
    try:
        db.upsert_game(appid=100, name="Active Game", in_universe_v1=True, universe_source="steam_specials")
        db.upsert_game(appid=200, name="Stale Game", in_universe_v1=True, universe_source="steam_topsellers")

        # App guard rejects non-BRL / non-br
        with pytest.raises(ValueError):
            db.record_price_snapshot(
                appid=100, region="us", currency="USD",
                price_initial_brl=50.0, price_final_brl=40.0,
            )

        # DB CHECK constraint also rejects non-BRL directly
        with pytest.raises(sqlite3.IntegrityError):
            db.conn.execute(
                """
                INSERT INTO game_price_snapshots (
                    appid, store_slug, region, currency,
                    price_initial_brl, price_final_brl, fetched_at
                ) VALUES (100, 'steam', 'us', 'USD', 50.0, 40.0, '2026-12-25T12:00:00+00:00')
                """
            )

        now = dt.datetime(2026, 12, 25, 18, 0, tzinfo=dt.timezone.utc)
        old_40d = now - dt.timedelta(days=40)
        old_100d = now - dt.timedelta(days=100)

        # Multiple snapshots today -> check min/median/close
        db.record_price_snapshot(appid=100, region="br", currency="BRL", price_initial_brl=100.0, price_final_brl=80.0, discount_pct=20, fetched_at=now - dt.timedelta(hours=3))
        db.record_price_snapshot(appid=100, region="br", currency="BRL", price_initial_brl=100.0, price_final_brl=50.0, discount_pct=50, fetched_at=now - dt.timedelta(hours=2))
        db.record_price_snapshot(appid=100, region="br", currency="BRL", price_initial_brl=100.0, price_final_brl=70.0, discount_pct=30, fetched_at=now - dt.timedelta(hours=1))

        # Old snapshot for active game (40d ago -> purged from snapshots, daily kept!)
        db.record_price_snapshot(appid=100, region="br", currency="BRL", price_initial_brl=100.0, price_final_brl=90.0, discount_pct=10, fetched_at=old_40d)
        # Re-update last_priced_at to latest
        db.record_price_snapshot(appid=100, region="br", currency="BRL", price_initial_brl=100.0, price_final_brl=70.0, discount_pct=30, fetched_at=now - dt.timedelta(minutes=30))

        # Stale game priced 100d ago -> deactivated, row preserved
        db.record_price_snapshot(appid=200, region="br", currency="BRL", price_initial_brl=60.0, price_final_brl=30.0, discount_pct=50, fetched_at=old_100d)

        daily = db.conn.execute(
            "SELECT min_price_brl, median_price_brl, close_price_brl FROM game_price_daily WHERE appid=100 AND price_date='2026-12-25'"
        ).fetchone()
        assert daily["min_price_brl"] == 50.0
        assert daily["median_price_brl"] == 70.0
        assert daily["close_price_brl"] == 70.0

        low = db.conn.execute("SELECT lowest_price_brl FROM game_price_history_lows WHERE appid=100").fetchone()
        assert low["lowest_price_brl"] == 50.0

        dry = db.purge(now=now, dry_run=True)
        assert dry["snapshots_expired"] == 2
        assert dry["games_stale_90d"] == 1

        applied = db.purge(now=now, dry_run=False)
        assert applied["snapshots_purged"] == 2
        assert applied["daily_aggregates_kept_permanent"] == 3
        assert applied["games_deactivated_90d"] == 1
        assert applied["games_active"] == 1
        assert applied["games_inactive_preserved"] == 1

        # Row 200 is preserved with is_active=0
        row200 = db.conn.execute("SELECT appid, is_active FROM games WHERE appid=200").fetchone()
        assert row200 is not None and row200["is_active"] == 0
    finally:
        db.close()


def test_itad_adapter_stops_cleanly_without_key(monkeypatch):
    monkeypatch.delenv("ITAD_API_KEY", raising=False)
    itad = IsThereAnyDealAdapter()
    assert itad.configured is False
    st = itad.status()
    assert st["status"] == "nao_confirmado"
    assert st["action_owner"] == "helio"


def test_itad_adapter_survives_missing_httpx(monkeypatch):
    import builtins

    real_import = builtins.__import__

    def _block_httpx(name, *args, **kwargs):
        if name == "httpx":
            raise ImportError("blocked for test")
        return real_import(name, *args, **kwargs)

    monkeypatch.setenv("ITAD_API_KEY", "dummy-not-real")
    monkeypatch.setattr(builtins, "__import__", _block_httpx)
    itad = IsThereAnyDealAdapter()
    res = itad.lookup_steam_game(1245620)
    assert res["status"] == "unavailable"
    assert "httpx" in res["reason"]


def test_cli_machine_ready_commands(tmp_path: Path, capsys):
    state = tmp_path / "g_state.json"
    db_path = tmp_path / "g.sqlite3"
    assert games_cli_main(["--state", str(state), "--db", str(db_path), "status"]) == 0
    status_out = json.loads(capsys.readouterr().out)
    assert "catalog" in status_out and "itad" in status_out

    assert games_cli_main(["--state", str(state), "--db", str(db_path), "health"]) == 0
    health_out = json.loads(capsys.readouterr().out)
    assert "adapters" in health_out and "itad" in health_out

    assert games_cli_main(["--state", str(state), "--db", str(db_path), "queue"]) == 0
    assert json.loads(capsys.readouterr().out)["queue"] == []

    assert games_cli_main(["--state", str(state), "--db", str(db_path), "purge", "--dry-run"]) == 0
    assert json.loads(capsys.readouterr().out)["purge"]["mode"] == "dry_run"

    assert games_cli_main(["--state", str(state), "--db", str(db_path), "gate-report"]) == 0
    gate = json.loads(capsys.readouterr().out)
    assert "universe_v1_games" in gate and "storage" in gate


def test_discover_reprices_stale_active_games_and_persists_state(tmp_path: Path, capsys, monkeypatch):
    """Regressao dos Alertas 1 e 2 (26/12/2026):
    1. Jogos ativos fora das listas de descoberta devem ser reprecificados (mais antigos primeiro).
    2. `discover` deve persistir `games_kit_state.json` via SourceStateStore.
    """
    state_path = tmp_path / "games_kit_state.json"
    db_path = tmp_path / "games.sqlite3"
    db = GamesCatalogStore(db_path)
    try:
        db.upsert_game(appid=999, name="Dropped Out Game", in_universe_v1=True, universe_source="steam_specials")
        db.record_price_snapshot(
            appid=999, region="br", currency="BRL",
            price_initial_brl=100.0, price_final_brl=80.0, discount_pct=20,
            fetched_at=dt.datetime(2026, 12, 26, 3, 0, tzinfo=dt.timezone.utc),
        )
    finally:
        db.close()

    reprice_calls: list[list[int]] = []

    class _FakeSteamAdapter:
        requests_count = 0
        errors_count = 0

        def discover_search_page(self, **kwargs):
            return [], 0, None

        def discover_most_played(self):
            return [], None

        def fetch_browse_items_batch(self, appids):
            reprice_calls.append(list(appids))
            self.requests_count += 1
            return (
                [{
                    "appid": 999,
                    "slug": "dropped-out-game",
                    "name": "Dropped Out Game",
                    "developers": [],
                    "publishers": [],
                    "release_date_text": None,
                    "release_date": None,
                    "app_type": "game",
                    "is_free": False,
                    "price": {
                        "region": "br",
                        "currency": "BRL",
                        "price_initial_brl": 100.0,
                        "price_final_brl": 75.0,
                        "discount_pct": 25,
                        "is_free": False,
                        "is_on_sale": True,
                    },
                    "editions": [],
                    "review": None,
                }],
                [],
                None,
            )

    monkeypatch.setattr("games_kit.cli.SteamSourceAdapter", _FakeSteamAdapter)
    rc = games_cli_main([
        "--state", str(state_path),
        "--db", str(db_path),
        "discover",
        "--specials-pages", "1",
        "--top-sellers-pages", "1",
        "--reprice-limit", "50",
    ])
    assert rc == 0
    out = json.loads(capsys.readouterr().out)
    assert out["ok"] is True
    assert out["reprice_candidates_total"] == 1
    assert out["reprice_updated"] == 1
    assert out["reprice_remaining_rotation"] == 0
    assert reprice_calls == [[999]]

    # Alerta 2: state JSON deve existir e registrar steam ok
    assert state_path.is_file()
    saved_state = json.loads(state_path.read_text(encoding="utf-8"))
    assert saved_state["adapters"]["steam"]["last_status"] == "ok"
    assert saved_state["adapters"]["steam"]["last_method"] == "discover_br"
    assert saved_state["adapters"]["steam"]["last_ok_at"] is not None
