# Relatório de Portão — Frente 1 (Banco de Jogos do Rei do FPS)

**Data da medição:** 2026-12-26T01:46:43Z (2026-12-25 22:46 BRT)
**Status no portão:** **`PARADO NO PORTÃO — AGUARDANDO APROVAÇÃO (Frentes 2 e 3 não iniciadas)`**

---

## Ficha de Capacidade — Frente 1 (`games_kit`)

- **Problema:** o Rei do FPS não possuía banco próprio de jogos com preço em R$ (`cc=br` / `BRL`), histórico diário, edições/DLCs, avaliações e requisitos normalizados ligáveis ao catálogo de hardware.
- **Técnica:** módulo `games_kit` reusando `source_kit` (`SourceAdapter`, `AdapterContract`, `SourceStateStore` com quarentena fail-closed), schema PostgreSQL via Alembic (`e7a1c3f8b902`) + store SQLite espelhado para execução local/portão, descoberta paginada Steam BR (`search/results` + `ISteamChartsService/GetMostPlayedGames` + `IStoreBrowseService/GetItems/v1`), enriquecimento via `appdetails?cc=br&l=brazilian`, guarda dupla de região/moeda (aplicação + CHECK SQL) e rotina de auto-higienização (`30d` snapshots / `90d` inativação preservando registro).
- **Padrões:** `store_slug` como dimensão (Steam ativa; Nuuvem/Fanatical/GMG/Humble dormentes sem migração), `awards` nascendo vazio (`[]`, curadoria manual), `dlc_class_is_hypothesis=true`, match conservador contra SKUs de `seed/catalog_data.py`, polling educado com backoff exponencial, zero scraping do SteamDB, zero bypass de proteções e segredos apenas via `.env` da VPS.
- **Métricas medidas (ao vivo em 2026-12-25/26, Steam BR):**
  - **Testes automatizados (`test_games_kit.py` + `test_source_kit.py`):** **17/17 passed em 0,30s**.
  - **Probe de contrato (`steam`, `appid=1245620` ELDEN RING):** `status=ok`, `contract.ok=true`, `price_brl=178.42`, `currency=BRL`, `inserted=1`, `rejected=0`, `465,74 ms`.
  - **Universo v1 coletado (recorte educado):** **585 jogos únicos** (top 500 promoções + top 500 mais vendidos + top 100 mais jogados, deduplicados). Total reportado pela Steam BR durante a Winter Sale: `68.320` em promoção e `6.881` mais vendidos.
  - **Jogos com preço fresco (< 6h):** **581 / 585 (99,32%)**.
  - **Frescor mediano:** **0,63 minutos**.
  - **Menor preço histórico calculado (`steam_own`):** **581 jogos** (série própria iniciada nesta coleta).
  - **Amostra enriquecida (`appdetails`, 25 jogos):** `49` edições/pacotes, `91` DLCs (hipótese revisável), `37` linhas de requisitos (`0` matches de GPU/CPU por serem títulos clássicos/antigos cujos GPUs/CPUs mínimos não estão no catálogo moderno do Rei), `22` com Metacritic, `578` linhas de avaliação Steam no total.
  - **Erros por fonte:** `steam: 0` (em `38` requisições: 1 probe + 12 discover + 25 enrich); `isthereanydeal: nao_confirmado` (sem `ITAD_API_KEY`).
  - **Armazenamento atual:** `0,71 MB` (`741.376 bytes`).
  - **Armazenamento projetado em 12 meses:** **`45,41 MB`** (hipótese: 4 coletas/dia, snapshots brutos purgados em 30d = `70.200` linhas estacionárias; agregado diário permanente = `213.525` linhas/ano).
- **Resultado:** fundação técnica validada e métricas do portão medidas com dados reais da Steam BR; **aguardando aprovação do Hélio** e decisão sobre `ITAD_API_KEY` antes de avançar para Frentes 2 e 3.

---

## Achados Técnicos Relevantes (medidos ao vivo)

1. **`appreviews/{appid}` retornou HTTP `302 -> /`:** substituído pela extração direta de resumo de avaliações no HTML de `search/results` (`%` positivas + total + rótulo) e em `IStoreBrowseService/GetItems/v1` (`reviews.summary_filtered`).
2. **`ISteamApps/GetAppList/v2/` retornou HTTP `404`:** a descoberta v1 usa `search/results` (`specials=1`, `filter=topsellers`), `featuredcategories` e `ISteamChartsService/GetMostPlayedGames/v1/`.
3. **Winter Sale (2026-12-25):** `specials=1` retornou `68.320` itens totais na Steam BR. O comando `discover` manteve recorte educado (top 500 promoções + top 500 mais vendidos + top 100 mais jogados) em apenas `12` requisições HTTP e `0` erros.
4. **Pendência externa (Hélio):** **`ITAD_API_KEY` (IsThereAnyDeal)** não está presente no ambiente. Perna parada conforme instrução; histórico próprio (`steam_own`) já está sendo acumulado.
5. **Purge dry-run:** os `4` jogos apontados em `games_stale_90d` na primeira coleta são itens descobertos sem preço listado (`last_priced_at IS NULL`), e não jogos parados há 90 dias.
6. **Não confirmado / não executado nesta sessão:**
   - Execução da migration `e7a1c3f8b902` em PostgreSQL real/CI (Python local não possui `sqlalchemy`/`alembic` instalados; a migration e os models foram escritos no padrão exato do repo para rodar no CI/VPS).
   - Commit, push e deploy via `pcb-deploy.timer` (aguardando revisão/aprovação do Hélio no portão).
