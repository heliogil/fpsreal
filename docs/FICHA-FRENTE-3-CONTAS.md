# Ficha de Capacidade — Frente 3: Contas, Build Salva, Planos de Upgrade e Alertas

**Projeto:** Rei do FPS (`D:\venture\ReiFps`)  
**Status:** Implementado atrás de feature flag (`ACCOUNTS_ENABLED=false`)  
**Dependências de go-live:** Aprovação das Frentes 1 (Banco de Jogos) e 2 (Página de Jogo) pelo Hélio.

## 1. Escopo Entregue
- **Cadastro mínimo sem senha:**
  - Login social Google (OAuth2/OIDC via `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, validação server-side via `oauth2.googleapis.com/tokeninfo`).
  - Link mágico por e-mail via integração Brevo já existente no repositório (`BREVO_API_KEY` + `CONTACT_EMAIL`).
  - Nenhuma senha própria coletada ou armazenada.
  - Sessões com token aleatório opaco em cookie `HttpOnly`/`Secure`/`SameSite=Lax`; apenas hash SHA-256 salvo em `user_sessions`.
- **LGPD:**
  - Consentimento explícito de personalização (obrigatório) separado do consentimento de alertas de preço (opcional).
  - Exclusão de conta (`DELETE /accounts/me`) com `ON DELETE CASCADE` em `user_sessions`, `user_builds`, `upgrade_plans` e `upgrade_plan_alerts`.
  - Descadastro de alertas por e-mail em 1 clique (`GET/POST /accounts/unsubscribe/{token}`) e cabeçalho `List-Unsubscribe` em todo e-mail.
- **Build salva do usuário:**
  - Uma build principal garantida por índice parcial único (`uq_user_builds_one_primary`); builds extras suportadas no mesmo modelo (`is_primary=false`).
  - Validação reutiliza `compat_core.evaluate()` e regras ativas de `compatibility_rules` (mesmo motor de `/montar` e `/compatibility/check`).
  - Endpoint `POST /accounts/builds/verdict` + componente `BuildVerdictCard.tsx` prontos para a página de jogo da Frente 2, com as 4 faixas (`abaixo_do_minimo`, `minimo`, `recomendado`, `sobra`) e **FPS numérico somente quando existe linha em `fps_estimates` com `sources` preenchido**.
- **Planos de upgrade e alertas ("minhas peças"):**
  - CRUD de planos em `/accounts/plans` e painel `/minhas-pecas` (criação por SKU + preço-alvo).
  - Matcher contínuo (`python -m seed.match_upgrade_plans`) cruza planos ativos com:
    1. Ofertas reais do catálogo (`offers` com `m.slug <> 'amostra'`).
    2. Alertas do Radar Telegram (`radar_telegram_alerts`, verificado via `to_regclass`).
  - Anti-spam determinístico (`should_alert`): alerta apenas quando `preço <= alvo` e (`sem alerta prévio` ou `preço < último preço alertado`).
  - Painel funciona integralmente mesmo sem provedor de e-mail (`email_status = 'skipped_no_provider'`).
- **Contadores agregados e anônimos para o Rei:**
  - `GET /admin/community-stats` (protegido por `X-Admin-Token`): distribuição de GPUs/CPUs das builds salvas e peças mais desejadas nos planos. Nenhum dado individual ou e-mail exposto.

## 2. Arquivos Criados / Alterados
- Migration: `services/ingestion/alembic/versions/e7a2b9c4d10f_add_user_accounts_builds_plans.py`
- Núcleo puro: `services/ingestion/accounts_core.py`
- Router: `services/ingestion/routers/accounts.py`
- Matcher: `services/ingestion/seed/match_upgrade_plans.py`
- Wiring: `services/ingestion/main.py`, `services/ingestion/routers/admin.py`
- Testes: `services/ingestion/tests/test_accounts_unit.py`
- Web (flag-gated): `apps/web/src/lib/accounts.ts`, `apps/web/src/components/BuildVerdictCard.tsx`, `apps/web/src/components/ContaClient.tsx`, `apps/web/src/components/MinhasPecasClient.tsx`, `apps/web/src/components/VerifyMagicLinkClient.tsx`, `apps/web/src/app/conta/page.tsx`, `apps/web/src/app/conta/verificar/page.tsx`, `apps/web/src/app/minhas-pecas/page.tsx`
- Config: `.env.example`, `compose.yaml`

## 3. Como Ativar (após portão das Frentes 1 e 2)
1. Aplicar migration: `docker exec pcb_api alembic upgrade head`
2. Configurar no `.env` da VPS (nunca em commit/painel):
   - `ACCOUNTS_ENABLED=true`
   - `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`
   - `BREVO_API_KEY` e `CONTACT_EMAIL` (se ainda não estiverem ativos)
3. Agendar cron após `seed.sync_prices`:
   - `python -m seed.match_upgrade_plans`
4. Adicionar links no menu principal para `/conta` e `/minhas-pecas` quando `ACCOUNTS_ENABLED=true`.
