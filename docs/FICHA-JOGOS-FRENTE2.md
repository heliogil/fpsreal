# Ficha de Capacidade — Vertical de Jogos (Frente 2 de 3)

**Status:** Implementado atrás de feature flag (desligada por padrão) + `noindex` duplo  
**Projeto:** `D:\venture\ReiFps` (`apps/web`)  
**Dependência:** Portão da Frente 1 (Banco de Jogos) aprovado pelo Hélio

## 1. Feature Flags e Portão de Publicação

| Variável de ambiente | Padrão | Efeito |
|---|---|---|
| `GAMES_VERTICAL_ENABLED` | desligada | Habilita renderização das rotas `/jogos/*` (preview). Desligada → `404`. |
| `GAMES_INDEXING_ENABLED` | desligada | Só remove `noindex, nofollow` e libera `/sitemap-jogos.xml` quando **ambas** as flags estiverem ligadas. |
| `GAMES_ALLOW_FIXTURES` | desligada | Fallback explícito para fixtures locais em preview enquanto `/games/` da Frente 1 não responder. |

## 2. Rotas Criadas

- `/jogos` — Hub da linha editorial
- `/jogos/[slug]` — Página de jogo (8 blocos na ordem contratada)
- `/jogos/ofertas/[corte]` — `menor-historico-do-dia`, `maiores-quedas-da-semana`, `expiram-em-48h`
- `/jogos/genero/[slug]` — Recortes por gênero
- `/jogos/preco/[faixa]` — `ate-30`, `ate-60`, `ate-100`, `ate-200`
- `/jogos/para-build/[slug]` — `rei-r3k`, `rei-r5k`, `rei-r8k`, `rei-r12k`
- `/sitemap-jogos.xml` — Sitemap dedicado de jogos (404 enquanto indexação desligada)

## 3. Blocos da Página de Jogo (`/jogos/[slug]`)

1. **Preço atual Steam BR + menor histórico + selo ATL** (`current <= all_time_low`).
2. **Gráfico de histórico diário** (SVG nativo, Design System v2, agregado diário).
3. **Avaliações cruzadas** (Steam % positivas × Metacritic quando houver, com data de coleta).
4. **Edições comparadas e Preço Verdadeiro** (base + DLCs essenciais; cosméticos excluídos).
5. **Premiações** — só renderiza quando preenchido por curadoria manual.
6. **Camada do Rei — "Roda no seu PC?"** — seletor rápido `rei-r3k`, `rei-r5k`, `rei-r8k`, `rei-r12k` (sem login) com ponto de extensão `userSavedBuild` para Frente 3. FPS numérico só aparece se houver benchmark com `source_name` no banco.
7. **Melhor preço entre lojas** — só renderiza se houver oferta `authorized: true` e `is_keyshop: false`.
8. **Selo "atualizado há X" + disclosure de afiliado** onde houver link monetizado.

## 4. Instrumentação Umami

Eventos padronizados em `apps/web/src/lib/games/metrics.ts`:
- `jogo-clique-loja` (atributos: `store`, `game`)
- `jogo-clique-build` (atributos: `build`, `game`)
- `jogo-salvar-alerta` (atributos: `game`, `target_brl`)
- `jogo-seletor-build` (atributos: `game`, `build`)
- `jogo-editorial-card` (atributos: `game`, `context`)

## 5. Contrato Esperado da API da Frente 1

- `GET /games/` → `GameRecord[]`
- `GET /games/:slug` → `GameRecord | null`
- `POST /alerts/game-price-drop` → `{ email, game_slug, target_price_brl? }` (Frente 1/3)

## 6. Itens `nao_confirmado` / Pendentes para Go-Live

- `nao_confirmado`: Schema e endpoints `/games/*` da Frente 1 ainda não publicados em `db/schema.sql` / `services/ingestion/routers/`.
- `nao_confirmado`: Feed de lojas autorizadas / cadastros de afiliado de jogos (pendente do Hélio).
- `nao_confirmado`: Benchmarks numéricos de FPS por jogo/build com fonte no banco.
- `nao_confirmado`: Curadoria editorial (`angle` / `verdict`) dos recortes e fichas antes de liberar indexação.
- `nao_confirmado`: Build salva do usuário autenticado (Frente 3).
- `nao_confirmado`: Endpoint `POST /alerts/game-price-drop` persistido no backend.
