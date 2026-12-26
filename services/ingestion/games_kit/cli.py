"""CLI machine-ready do banco de jogos do Rei do FPS (Frente 1).

Segue o padrao de ``source_kit.cli``: saida JSON estruturada, reutiliza
``SourceStateStore`` para circuit breaker, quarentena, alertas e fila.

Uso:
    python -m games_kit.cli status
    python -m games_kit.cli health
    python -m games_kit.cli queue
    python -m games_kit.cli probe --adapter steam --ref 1245620
    python -m games_kit.cli discover --specials-pages 10 --top-sellers-pages 5
    python -m games_kit.cli enrich --limit 60
    python -m games_kit.cli purge --dry-run
    python -m games_kit.cli gate-report
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path
from typing import Any

from source_kit.contract import SourceStateStore
from source_kit.types import utc_now_iso

try:
    from .backfill_lows import (
        fetch_all_ggdeals_batches,
        load_ggdeals_key,
        purge_source,
        run_backfill_from_raw,
    )
except ImportError:
    fetch_all_ggdeals_batches = None  # type: ignore[assignment]
    load_ggdeals_key = None  # type: ignore[assignment]
    purge_source = None  # type: ignore[assignment]
    run_backfill_from_raw = None  # type: ignore[assignment]
from .itad_adapter import IsThereAnyDealAdapter
from .steam_adapter import SteamSourceAdapter
from .store import GamesCatalogStore
from .sync_postgres import sync_sqlite_to_postgres

_REPO_ROOT = Path(__file__).resolve().parent.parent.parent.parent
DEFAULT_STATE = Path(os.environ.get("GAMES_KIT_STATE", str(_REPO_ROOT / ".tmp" / "games_kit_state.json")))
DEFAULT_DB = Path(os.environ.get("GAMES_KIT_DB", str(_REPO_ROOT / ".tmp" / "games_catalog.sqlite3")))
DEFAULT_LOWS_DB = Path(os.environ.get("GAMES_LOWS_LOCAL_DB", str(_REPO_ROOT / ".tmp" / "games_lows_local.db")))


def _emit(payload: dict[str, Any], exit_code: int = 0) -> int:
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return exit_code


def _record_adapter_run(
    state: SourceStateStore,
    slug: str,
    *,
    ok: bool,
    method: str,
    error_detail: str | None = None,
) -> None:
    st = state._ensure_adapter(slug)
    now_iso = utc_now_iso()
    st["last_check_at"] = now_iso
    st["last_method"] = method
    if ok:
        st["last_status"] = "ok"
        st["last_ok_at"] = now_iso
        st["consecutive_failures"] = 0
    else:
        st["last_status"] = "degraded"
        st["consecutive_failures"] = int(st.get("consecutive_failures") or 0) + 1
        state.emit_alert(slug, "coleta_com_erros", error_detail or f"Erros em {method}")
    state.save()


def _ingest_browse_batch(
    adapter: SteamSourceAdapter,
    db: GamesCatalogStore,
    appids: list[int],
    *,
    batch_size: int,
    universe_source: str | None,
    errors: list[str],
    err_prefix: str,
) -> tuple[int, int, set[int]]:
    updated = 0
    violations = 0
    seen: set[int] = set()
    for i in range(0, len(appids), max(1, batch_size)):
        batch = appids[i : i + max(1, batch_size)]
        items, viols, berr = adapter.fetch_browse_items_batch(batch)
        if berr:
            errors.append(f"{err_prefix}_{i}:{berr}")
            continue
        violations += len(viols)
        for item in items:
            db.upsert_game(
                appid=item["appid"],
                name=item["name"],
                slug=item["slug"],
                developers=item["developers"],
                publishers=item["publishers"],
                release_date_text=item["release_date_text"],
                release_date=item["release_date"],
                app_type=item["app_type"],
                is_free=item["is_free"],
                in_universe_v1=True,
                universe_source=universe_source,
            )
            if item["price"]:
                p = item["price"]
                db.record_price_snapshot(
                    appid=item["appid"],
                    store_slug="steam",
                    region=p["region"],
                    currency=p["currency"],
                    price_initial_brl=p["price_initial_brl"],
                    price_final_brl=p["price_final_brl"],
                    discount_pct=p["discount_pct"],
                    is_free=p["is_free"],
                    is_on_sale=p["is_on_sale"],
                    source_method="istore_browse_br",
                )
            if item["editions"]:
                db.replace_editions(item["appid"], "steam", item["editions"])
            if item["review"]:
                db.upsert_review(item["appid"], **item["review"])
            seen.add(item["appid"])
            updated += 1
    return updated, violations, seen


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="games_kit", description="CLI machine-ready do banco de jogos do Rei do FPS")
    parser.add_argument("--state", default=str(DEFAULT_STATE), help="Arquivo JSON de estado do source_kit")
    parser.add_argument("--db", default=str(DEFAULT_DB), help="Arquivo SQLite local do catalogo de jogos")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("status", help="Resumo de adaptadores, alertas e catalogo de jogos")
    sub.add_parser("health", help="Saude detalhada por fonte (Steam + ITAD)")
    sub.add_parser("queue", help="Lista fila de reprocessamento")

    p_pause = sub.add_parser("pause", help="Pausa um adaptador")
    p_pause.add_argument("--adapter", required=True)
    p_pause.add_argument("--reason", default="manual")

    p_resume = sub.add_parser("resume", help="Retoma um adaptador")
    p_resume.add_argument("--adapter", required=True)

    p_probe = sub.add_parser("probe", help="Executa preco() + validacao de contrato")
    p_probe.add_argument("--adapter", default="steam", choices=["steam", "isthereanydeal"])
    p_probe.add_argument("--ref", required=True, help="Steam appid ou URL")

    p_disc = sub.add_parser("discover", help="Descobre universo v1 na Steam BR (promocoes + top sellers + mais jogados)")
    p_disc.add_argument("--specials-pages", type=int, default=5, help="Paginas de 100 jogos em promocao")
    p_disc.add_argument("--top-sellers-pages", type=int, default=5, help="Paginas de 100 mais vendidos")
    p_disc.add_argument("--batch-size", type=int, default=50, help="Tamanho do lote IStoreBrowseService")
    p_disc.add_argument("--reprice-limit", type=int, default=500, help="Limite por ciclo para reprecificar ativos fora das listas")

    p_enrich = sub.add_parser("enrich", help="Enriquece jogos com appdetails (requisitos, edicoes, DLCs, Metacritic)")
    p_enrich.add_argument("--limit", type=int, default=50)

    p_purge = sub.add_parser("purge", help="Executa rotina de auto-higienizacao (30d snapshots / 90d inativos)")
    p_purge.add_argument("--dry-run", action="store_true", default=False)

    p_gate = sub.add_parser("gate-report", help="Relatorio medido do portao da Frente 1")
    p_gate.add_argument("--fresh-hours", type=float, default=6.0)

    p_bf = sub.add_parser("backfill-lows", help="Backfill local e interno de historicalRetail via GG.deals")
    p_bf.add_argument("--lows-db", default=str(DEFAULT_LOWS_DB), help="SQLite local isolado (games_lows_local.db)")
    p_bf.add_argument("--raw-json", default=None, help="Opcional: JSON pre-coletado na VPS (evita trafegar chave)")
    p_bf.add_argument("--env", default=None, help="Opcional: caminho do .env com GGDEALS_API_KEY")
    p_bf.add_argument("--batch-size", type=int, default=50)
    p_bf.add_argument("--limit", type=int, default=0)
    p_bf.add_argument("--dry-run", action="store_true", default=False)
    p_bf.add_argument("--force", action="store_true", default=False)

    p_ps = sub.add_parser("purge-source", help="Botao de reversao: apaga banco local e exports de uma fonte")
    p_ps.add_argument("source", choices=["ggdeals"])
    p_ps.add_argument("--lows-db", default=str(DEFAULT_LOWS_DB))
    p_ps.add_argument("--export", action="append", default=[], help="Arquivo export extra para remover")

    p_sync = sub.add_parser("sync-postgres", help="Sincroniza SQLite da coleta para PostgreSQL (idempotente + sanitizado)")
    p_sync.add_argument("--dsn", default=os.environ.get("DATABASE_URL", ""), help="PostgreSQL DSN (default DATABASE_URL)")
    p_sync.add_argument("--dry-run", action="store_true", default=False)

    args = parser.parse_args(argv)
    state = SourceStateStore(args.state)
    itad = IsThereAnyDealAdapter()

    if args.cmd == "status":
        snap = state.status_snapshot()
        db = GamesCatalogStore(args.db)
        try:
            gate = db.gate_report()
        finally:
            db.close()
        snap["itad"] = itad.status()
        snap["catalog"] = {
            "universe_v1_games": gate["universe_v1_games"],
            "games_with_price": gate["games_with_price"],
            "pct_fresh_lt_6h": gate["pct_fresh_lt_6h"],
            "games_with_history_low": gate["games_with_history_low"],
        }
        return _emit(snap)

    if args.cmd == "health":
        snap = state.status_snapshot()
        return _emit({
            "updated_at": snap["updated_at"],
            "adapters": snap["adapters"],
            "itad": itad.status(),
        })

    if args.cmd == "queue":
        return _emit({"queue": state._data.get("queue", [])})

    if args.cmd == "pause":
        return _emit({"ok": True, "adapter": state.pause(args.adapter, args.reason)})

    if args.cmd == "resume":
        return _emit({"ok": True, "adapter": state.resume(args.adapter)})

    if args.cmd == "probe":
        if args.adapter == "isthereanydeal":
            return _emit({"itad": itad.status()}, exit_code=0 if itad.configured else 2)
        adapter = SteamSourceAdapter()
        if not state.is_runnable("steam"):
            return _emit({"ok": False, "error": "adapter_not_runnable"}, exit_code=2)
        resp = adapter.preco(args.ref)
        report, ingest = state.ingest_response(resp, adapter.contract)
        return _emit(
            {"response": resp.to_dict(), "contract": report.to_dict(), "ingest": ingest},
            exit_code=0 if report.ok else 1,
        )

    if args.cmd == "discover":
        if not state.is_runnable("steam"):
            return _emit({"ok": False, "error": "steam_not_runnable"}, exit_code=2)
        adapter = SteamSourceAdapter()
        db = GamesCatalogStore(args.db)
        errors: list[str] = []
        specials_total_reported = None
        top_sellers_total_reported = None
        discovered_ids: set[int] = set()
        priced_from_search = 0
        try:
            for page in range(max(0, args.specials_pages)):
                rows, total, err = adapter.discover_search_page(specials=True, start=page * 100, count=100)
                if err:
                    errors.append(f"specials_p{page}:{err}")
                    break
                if total is not None:
                    specials_total_reported = total
                if not rows:
                    break
                for row in rows:
                    db.upsert_game(
                        appid=row.appid,
                        name=row.name,
                        slug=row.slug,
                        release_date_text=row.release_date_text,
                        release_date=row.release_date,
                        is_free=row.is_free,
                        in_universe_v1=True,
                        universe_source="steam_specials",
                    )
                    if row.price_final_brl is not None:
                        db.record_price_snapshot(
                            appid=row.appid,
                            store_slug="steam",
                            region=row.region,
                            currency=row.currency,
                            price_initial_brl=row.price_initial_brl if row.price_initial_brl is not None else row.price_final_brl,
                            price_final_brl=row.price_final_brl,
                            discount_pct=row.discount_pct,
                            is_free=row.is_free,
                            is_on_sale=row.is_on_sale,
                            source_method="search_results_br",
                        )
                        priced_from_search += 1
                    if row.steam_positive_pct is not None or row.steam_total is not None:
                        db.upsert_review(
                            row.appid,
                            steam_positive_pct=row.steam_positive_pct,
                            steam_total=row.steam_total,
                            steam_review_desc=row.steam_review_desc,
                            source_endpoint="search_results_br",
                        )
                    discovered_ids.add(row.appid)

            for page in range(max(0, args.top_sellers_pages)):
                rows, total, err = adapter.discover_search_page(filter_name="topsellers", start=page * 100, count=100)
                if err:
                    errors.append(f"topsellers_p{page}:{err}")
                    break
                if total is not None:
                    top_sellers_total_reported = total
                if not rows:
                    break
                for row in rows:
                    db.upsert_game(
                        appid=row.appid,
                        name=row.name,
                        slug=row.slug,
                        release_date_text=row.release_date_text,
                        release_date=row.release_date,
                        is_free=row.is_free,
                        in_universe_v1=True,
                        universe_source="steam_topsellers",
                    )
                    if row.price_final_brl is not None:
                        db.record_price_snapshot(
                            appid=row.appid,
                            store_slug="steam",
                            region=row.region,
                            currency=row.currency,
                            price_initial_brl=row.price_initial_brl if row.price_initial_brl is not None else row.price_final_brl,
                            price_final_brl=row.price_final_brl,
                            discount_pct=row.discount_pct,
                            is_free=row.is_free,
                            is_on_sale=row.is_on_sale,
                            source_method="search_results_br",
                        )
                        priced_from_search += 1
                    if row.steam_positive_pct is not None or row.steam_total is not None:
                        db.upsert_review(
                            row.appid,
                            steam_positive_pct=row.steam_positive_pct,
                            steam_total=row.steam_total,
                            steam_review_desc=row.steam_review_desc,
                            source_endpoint="search_results_br",
                        )
                    discovered_ids.add(row.appid)

            most_played, err = adapter.discover_most_played()
            if err:
                errors.append(f"most_played:{err}")
            missing_mp = [aid for aid in most_played if aid not in discovered_ids]
            browse_updated, violations, mp_seen = _ingest_browse_batch(
                adapter, db, missing_mp,
                batch_size=args.batch_size,
                universe_source="steam_mostplayed",
                errors=errors,
                err_prefix="browse_batch",
            )
            discovered_ids.update(mp_seen)

            # Reprecifica todo o universo ativo que ficou fora das listas de descoberta neste ciclo
            # (mais antigos primeiro — evita buraco silencioso se crescer acima de --reprice-limit).
            reprice_candidates: list[int] = []
            reprice_updated = 0
            if args.reprice_limit > 0:
                stale_rows = db.conn.execute(
                    """
                    SELECT appid FROM games
                    WHERE in_universe_v1 = 1 AND is_active = 1
                    ORDER BY COALESCE(last_priced_at, '') ASC
                    """
                ).fetchall()
                reprice_candidates = [
                    int(r["appid"]) for r in stale_rows if int(r["appid"]) not in discovered_ids
                ]
                reprice_slice = reprice_candidates[: args.reprice_limit]
                r_upd, r_viol, r_seen = _ingest_browse_batch(
                    adapter, db, reprice_slice,
                    batch_size=args.batch_size,
                    universe_source=None,
                    errors=errors,
                    err_prefix="reprice_batch",
                )
                reprice_updated = r_upd
                violations += r_viol
                discovered_ids.update(r_seen)

            _record_adapter_run(
                state,
                "steam",
                ok=len(errors) == 0,
                method="discover_br",
                error_detail="; ".join(errors[:3]) if errors else None,
            )

            return _emit({
                "ok": len(errors) == 0,
                "specials_total_reported_by_steam": specials_total_reported,
                "top_sellers_total_reported_by_steam": top_sellers_total_reported,
                "most_played_count": len(most_played),
                "unique_appids_ingested": len(discovered_ids),
                "priced_from_search": priced_from_search,
                "browse_batch_updated": browse_updated,
                "reprice_candidates_total": len(reprice_candidates),
                "reprice_updated": reprice_updated,
                "reprice_remaining_rotation": max(0, len(reprice_candidates) - reprice_updated),
                "currency_violations_rejected": violations,
                "requests_made": adapter.requests_count,
                "errors": errors,
                "itad": itad.status(),
            })
        finally:
            db.close()

    if args.cmd == "enrich":
        if not state.is_runnable("steam"):
            return _emit({"ok": False, "error": "steam_not_runnable"}, exit_code=2)
        adapter = SteamSourceAdapter()
        db = GamesCatalogStore(args.db)
        enriched = 0
        errors = 0
        currency_violations = 0
        try:
            rows = db.conn.execute(
                """
                SELECT appid FROM games
                WHERE in_universe_v1 = 1 AND is_active = 1 AND last_enriched_at IS NULL
                ORDER BY appid ASC
                LIMIT ?
                """,
                (max(1, args.limit),),
            ).fetchall()
            for r in rows:
                appid = int(r["appid"])
                parsed, err, _, _ = adapter.fetch_appdetails(appid)
                if err == "currency_violation":
                    currency_violations += 1
                    continue
                if err or not parsed:
                    errors += 1
                    continue
                db.upsert_game(
                    appid=appid,
                    name=parsed["name"],
                    slug=parsed["slug"],
                    developers=parsed["developers"],
                    publishers=parsed["publishers"],
                    release_date_text=parsed["release_date_text"],
                    release_date=parsed["release_date"],
                    genres=parsed["genres"],
                    app_type=parsed["app_type"],
                    is_free=parsed["is_free"],
                    in_universe_v1=True,
                    enriched=True,
                )
                if parsed["price"]:
                    p = parsed["price"]
                    db.record_price_snapshot(
                        appid=appid,
                        store_slug="steam",
                        region=p["region"],
                        currency=p["currency"],
                        price_initial_brl=p["price_initial_brl"],
                        price_final_brl=p["price_final_brl"],
                        discount_pct=p["discount_pct"],
                        is_free=p["is_free"],
                        is_on_sale=p["is_on_sale"],
                        source_method="appdetails_br",
                    )
                if parsed["editions"]:
                    db.replace_editions(appid, "steam", parsed["editions"])
                for dlc_id in parsed["dlc_appids"]:
                    db.upsert_dlc(parent_appid=appid, dlc_appid=dlc_id)
                for tier, req in parsed["requirements"].items():
                    db.upsert_requirement(appid, tier, req)
                if parsed["metacritic_score"] is not None:
                    db.upsert_review(
                        appid,
                        metacritic_score=parsed["metacritic_score"],
                        metacritic_url=parsed["metacritic_url"],
                        source_endpoint="appdetails_br",
                    )
                enriched += 1
            _record_adapter_run(
                state,
                "steam",
                ok=errors == 0,
                method="enrich_appdetails_br",
                error_detail=f"{errors} erros em appdetails" if errors else None,
            )
            return _emit({
                "ok": errors == 0,
                "attempted": len(rows),
                "enriched": enriched,
                "errors": errors,
                "currency_violations_rejected": currency_violations,
                "requests_made": adapter.requests_count,
            })
        finally:
            db.close()

    if args.cmd == "purge":
        db = GamesCatalogStore(args.db)
        try:
            report = db.purge(dry_run=args.dry_run)
        finally:
            db.close()
        return _emit({"ok": True, "purge": report})

    if args.cmd == "gate-report":
        db = GamesCatalogStore(args.db)
        try:
            report = db.gate_report(fresh_hours=args.fresh_hours)
        finally:
            db.close()
        report["itad"] = itad.status()
        return _emit(report)

    if args.cmd == "backfill-lows":
        db = GamesCatalogStore(args.db)
        try:
            rows = db.conn.execute(
                """
                SELECT g.appid, g.name, g.is_free, s.price_final_brl
                FROM games g
                LEFT JOIN (
                    SELECT appid, MAX(id) AS max_id FROM game_price_snapshots
                    WHERE currency='BRL' AND region='br'
                    GROUP BY appid
                ) latest ON latest.appid = g.appid
                LEFT JOIN game_price_snapshots s ON s.id = latest.max_id
                WHERE g.in_universe_v1 = 1 AND g.is_active = 1
                ORDER BY g.appid ASC
                """
            ).fetchall()
            universe_items = [dict(r) for r in rows]
        finally:
            db.close()
        if args.limit and args.limit > 0:
            universe_items = universe_items[: args.limit]

        http_errors: dict[str, int] = {}
        requests_made = 0
        fetch_duration_s = 0.0
        if args.raw_json:
            loaded = json.loads(Path(args.raw_json).read_text(encoding="utf-8-sig"))
            raw_by_appid = loaded.get("raw_by_appid", loaded) if isinstance(loaded, dict) else {}
            http_errors = loaded.get("http_errors", {}) if isinstance(loaded, dict) else {}
            requests_made = int(loaded.get("requests_made", 0)) if isinstance(loaded, dict) else 0
            fetch_duration_s = float(loaded.get("fetch_duration_s", 0.0)) if isinstance(loaded, dict) else 0.0
        else:
            key = load_ggdeals_key(args.env)
            if not key:
                return _emit({"ok": False, "error": "GGDEALS_API_KEY_missing"}, exit_code=2)
            fetched = fetch_all_ggdeals_batches(
                [int(x["appid"]) for x in universe_items],
                key,
                batch_size=args.batch_size,
            )
            raw_by_appid = fetched["raw_by_appid"]
            http_errors = fetched["http_errors"]
            requests_made = fetched["requests_made"]
            fetch_duration_s = fetched["fetch_duration_s"]

        report = run_backfill_from_raw(
            universe_items=universe_items,
            raw_by_appid=raw_by_appid,
            lows_db_path=args.lows_db,
            dry_run=args.dry_run,
            force=args.force,
        )
        report["requests_made"] = requests_made
        report["http_errors"] = http_errors
        report["fetch_duration_s"] = fetch_duration_s
        return _emit(report)

    if args.cmd == "purge-source":
        if purge_source is None:
            return _emit({"ok": False, "error": "backfill_lows_not_available"}, exit_code=2)
        result = purge_source(args.source, lows_db_path=args.lows_db, extra_exports=args.export)
        return _emit(result, exit_code=0 if result["ok"] else 1)

    if args.cmd == "sync-postgres":
        if not args.dsn:
            return _emit({"ok": False, "error": "DATABASE_URL_missing"}, exit_code=2)
        report = sync_sqlite_to_postgres(args.db, args.dsn, dry_run=args.dry_run)
        return _emit(report)

    return _emit({"ok": False, "error": "unknown_command"}, exit_code=1)


if __name__ == "__main__":
    sys.exit(main())
