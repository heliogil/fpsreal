# `games_kit` — Banco de Jogos do Rei do FPS (Frente 1)

Fundação de dados de jogos e preços em R$ (`cc=br` / `BRL`) para o Rei do FPS (`reidofps.com.br`).
Reaproveita integralmente `source_kit` (`SourceAdapter`, validador de contrato, circuit breaker com quarentena, alertas e fila idempotente).

## Arquitetura

- **`games_models.py`** + **`alembic/versions/e7a1c3f8b902_add_games_catalog.py`**: 9 tabelas PostgreSQL (`game_stores`, `games`, `game_editions`, `game_dlcs`, `game_price_snapshots`, `game_price_daily`, `game_price_history_lows`, `game_requirements`, `game_reviews`), com `store_slug` como dimensão (Steam ativa; Nuuvem, Fanatical, GMG e Humble prontas sem migração).
- **`games_kit/parsers.py`**: parsers determinísticos puros para `search/results`, `appdetails`, `IStoreBrowseService/GetItems/v1/`, requisitos PC (com match conservador contra `seed/catalog_data.py`), classificação de DLC marcada como hipótese (`dlc_class_is_hypothesis=true`) e `awards` sempre nascendo vazio (`[]`).
- **`games_kit/steam_adapter.py`**: `SteamSourceAdapter` com polling educado, backoff exponencial em 429/5xx, zero bypass e guarda estrita `cc=br` / `BRL`.
- **`games_kit/itad_adapter.py`**: cliente IsThereAnyDeal gated por `ITAD_API_KEY` (somente `.env` da VPS; para limpo e reporta pendência do Hélio quando ausente).
- **`games_kit/store.py`**: store SQLite espelhando o schema PostgreSQL (CHECK constraints `region='br'` e `currency='BRL'`), agregação diária permanente (`min`/`median`/`close`), cálculo de menor preço histórico, auto-higienização (`30d` snapshots / `90d` inativação preservando linha) e `gate_report()`.
- **`games_kit/cli.py`**: CLI machine-ready com saída JSON.

## CLI machine-ready

```bash
python -m games_kit.cli status
python -m games_kit.cli health
python -m games_kit.cli queue
python -m games_kit.cli pause --adapter steam --reason manutencao
python -m games_kit.cli resume --adapter steam
python -m games_kit.cli probe --adapter steam --ref 1245620
python -m games_kit.cli discover --specials-pages 5 --top-sellers-pages 5
python -m games_kit.cli enrich --limit 25
python -m games_kit.cli purge --dry-run
python -m games_kit.cli gate-report
```

## Deploy na VPS (fluxo vigente)

O CI (`.github/workflows/ci.yml`) aplica `db/schema.sql`, roda `alembic upgrade head` (aplicando `e7a1c3f8b902`) e executa a suíte de testes. O CD é puxado pela VPS via `pcb-deploy.timer`. Nenhum segredo vai no repositório; quando `ITAD_API_KEY` existir, deve ser gravada exclusivamente no `.env` da VPS (`chmod 600` / `640`).
