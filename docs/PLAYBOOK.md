# Playbook Operacional v1 — Rei do FPS (`reidofps.com.br`)

> **Empresa / Titularidade:** SOX Consultoria em Publicidade Ltda (`CNPJ 32.226.659/0001-57` · Nome Fantasia: `SOX Comunicacao`)  
> **Domínio:** `https://reidofps.com.br` · **Repositório:** `heliogil/fpsreal` (`D:\venture\ReiFps`)  
> **Produção (VPS):** `37.60.236.227` (`/opt/pc-builder-br`) · **Versão:** `v1.0` (`2026-12-16`)  
> **Regra de segurança:** zero senhas, tokens ou chaves literais neste documento — todos os segredos vivem exclusivamente em `/opt/pc-builder-br/.env` (`chmod 600`).

---

## 1. Tese, Posicionamento e Regras Inegociáveis

- **Proposta de valor:** responder em 1 número o que o comprador de PC gamer brasileiro realmente quer saber — **R$ por FPS**.
- **Promessa de verdade (Anti-Hype):** *"Estimamos FPS, nunca inventamos."* Todo FPS exibe método (`anchor_scale_estimate`), banda de confiança e fonte. Só preços vindos de feeds/APIs oficiais são exibidos como reais; antes disso, são explicitamente rotulados como amostra.
- **Zero Scraping:** apenas feeds e APIs oficiais de afiliados (Awin/KaBuM, Mercado Livre API, Amazon, Pichau, Terabyte).
- **Capital sem Presença:** funil 100% self-service (PLG) via `/wizard`, `/pecas`, `/vs`, `/upgrade` e `/enviar-clipe`, sem atendimento manual via Direct frio ou WhatsApp pessoal.
- **Kill Criteria (90 dias pós-dados reais):** `< 500` cliques qualificados em `/go/{id}` nos primeiros 90 dias com preços reais ao vivo → arquivar ou pivotar sem queimar caixa.

---

## 2. Arquitetura Técnica e Infraestrutura (VPS `37.60.236.227`)

### Stack
- **Web (`pcb_web` · `127.0.0.1:3100`):** Next.js 16 + TypeScript + Tailwind + Three.js (`Viewer3D`), container não-root (`USER nextjs`), `images: { unoptimized: true }`, CSP + `X-Frame-Options: DENY` + HSTS via Nginx.
- **API (`pcb_api` · `127.0.0.1:8100`):** FastAPI + Python 3.11 + SQLAlchemy 2.0 + Alembic + `slowapi` (`120/min`), container não-root (`USER appuser`), `/docs` e `/openapi.json` desabilitados em produção.
- **Banco (`pcb_db` · `127.0.0.1:5434`):** PostgreSQL 16 (`pcb_db` + `umami`).
- **Telemetria (`pcb_umami` · `127.0.0.1:3300`):** Umami self-hosted cookieless (acesso ao painel apenas via túnel SSH; script via proxy `/u/`).

### Padrão de Segurança (AppSec — 50 Pontos Validados)
- Autenticação administrativa em `/admin` via cookie `HttpOnly; Secure; SameSite=Strict` assinado com HMAC (`ADMIN_TOKEN`), zero segredo no DOM ou em query string.
- Endpoints internos (`/visuals/review`, `/specs/*`, `/admin/*`, `/clips/pending`) protegidos por header (`X-Review-Token` / `X-Admin-Token`) com comparação em tempo constante (`hmac.compare_digest`).
- Proteção anti-SSRF no `LLMVisionAdapter` (bloqueio de IPs privados/loopback e `follow_redirects=False`), validação de esquema `https://` em `/go/{offer_id}` e allowlist de domínios de vídeo + honeypot em `/clips/submit`.
- `/opt/pc-builder-br/.env` com `chmod 600` (fora do Git) e nenhuma chave editável em painel web.

---

## 3. Inventário de Integrações e Variáveis (`.env` na VPS)

| Bloco | Variáveis em `/opt/pc-builder-br/.env` | Status (16/12/2026) |
|---|---|---|
| **Core & Admin** | `DATABASE_URL`, `ADMIN_TOKEN`, `VISUALS_REVIEW_TOKEN`, `SPECS_REVIEW_TOKEN`, `CONTACT_EMAIL` | Ativos em produção (`contato@reidofps.com.br`) |
| **Awin / KaBuM! BR** | `AWIN_PUBLISHER_ID` (`3189248`), `AWIN_API_TOKEN`, `AWIN_FEED_URL` | API ativa; aguardando aprovação `Kabum BR` (`17729`) para colar `AWIN_FEED_URL` |
| **Mercado Livre** | `ML_APP_ID` (`6655026386203438`), `ML_CLIENT_SECRET`, `ML_AFFILIATE_TAG` (`GILHLIO`) | Afiliados ativo; aguardando certificação do App DevCenter |
| **Amazon Associados** | `AMAZON_ASSOCIATE_TAG` (`reidofps-20`) | Conta ativa + fiscal completo; PA-API 5.0 aguardará 3 vendas após tráfego |
| **Pichau & Terabyte** | *(a adicionar após aprovação)* | Candidaturas PJ enviadas (`SOX CONSULTORIA`) |
| **Brevo (E-mail)** | `BREVO_API_KEY` | Ativa na VPS; domínio `reidofps.com.br` autenticado (DKIM + DMARC + `mail.`) |
| **AdSense / Umami** | `UMAMI_WEBSITE_ID`, `ADSENSE_CLIENT`, `ADSENSE_SLOT_*` | Umami ativo; AdSense opcional pós-tração |

*(Higiene obrigatória pós-validação: rotacionar `AWIN_API_TOKEN` e `ML_CLIENT_SECRET` diretamente no `.env` da VPS após ativar os feeds.)*

---

## 4. Painel Operacional (`/admin`) e Rotinas Automatizadas

Acesso em `https://reidofps.com.br/admin` com 7 abas:
1. **Visão Geral & Funil:** cliques 7d/30d, cliques por loja, cobertura real do catálogo (`covered_real / total_products`) e alertas ativos.
2. **Ofertas:** lista catálogo × ofertas com botão **Pausar / Reativar** em 1 clique para barrar falsos positivos do `matcher.py`.
3. **Clipes:** fila de moderação (`Aprovar` / `Rejeitar`) dos vídeos enviados em `/enviar-clipe`.
4. **Radar P0 & Anomalias:** Top 5 GPUs por `FPS/R$1k` do banco (botão **Copiar hook**) + feed ao vivo dos 8 canais gringos priorizados (`P0` fura fila).
5. **Alertas:** demanda de alertas de queda (e-mails mascarados) + botão **Enviar e-mail teste Brevo**.
6. **Modelos & Conflitos:** acompanhamento de `product_visuals` e `spec_conflicts`.
7. **Saúde & Integrações:** apenas status booleano (`Configurado` / `Pendente`).

### Comandos da Esteira na VPS (`pcb_api`)
```bash
# Sincronizar preços e fotos (KaBuM Awin + Mercado Livre)
docker exec -w /app pcb_api python -m seed.sync_prices

# Disparar alertas de queda via Brevo (somente ofertas reais)
docker exec -w /app pcb_api python -m seed.dispatch_alerts

# Rodar radar dos 8 canais gringos via YouTube RSS (R$ 0)
docker exec -w /app pcb_api python -m seed.radar_pautas --days 7

# Exportar lote semanal JSON para sox-video-studio (Remotion 4)
docker exec -w /app pcb_api python -m seed.export_content_batch --days 7
```

---

## 5. Estratégia de Audiência, Conteúdo e Mídia (Custo R$ 0 na Largada)

### Canais Oficiais (Ordem de Prioridade)
1. **YouTube (`@reidofps`):** canal principal — **3 Shorts `9:16`/semana** (descoberta + clique de afiliado) + **1 vídeo longo `16:9`/semana** (busca eterna + bater 4.000h do YPP com RPM superior).
2. **TikTok (`@reidofps`):** espelho 1:1 dos Shorts `9:16`.
3. **Página do Facebook (`Rei do FPS` — Trilha A SOX):** espelho dos mesmos MP4 `9:16` em **Facebook Reels** + presença em grupos BR de PC gamer (zero `@instagram` novo, zero plantão em Messenger).
4. **Telegram (`t.me/reidofps`):** canal de alertas automáticos de queda de R$/FPS.

### Fontes de Pauta & Ativos de Mídia (Sem Comprar/Gravar Jogos)
- **Pautas:** Radar automático de 8 canais gringos (`Gamers Nexus`, `Hardware Unboxed`, `Zach's Tech Turf`, `PC Builder`, `Daniel Owen`, `JayzTwoCents`, `Linus Tech Tips`, `Optimum Tech`) onde **`P0` fura a fila** + banco permanente de 34 pautas BR (`docs/campanha-lancamento/banco-pautas-br.md`) + anomalias reais do banco.
- **Clipes & Visuais:** capturas do próprio `Viewer3D` (Hook `0–3s` *"Prova Primeiro"*) + B-Roll CC0 (Pexels/Pixabay/Mixkit) + Press Kits oficiais (NVIDIA/AMD/Intel) + clipes enviados por usuários em `/enviar-clipe` (com licença explícita e crédito `@arroba`).
- **Fábrica de Vídeo:** `D:\venture\sox-video-studio` (Remotion 4 + FFmpeg + legendas queimadas, safe zone `9:16` e `4:5` `104px`, custo marginal `R$ 0`).

### Política de Mídia Paga (Somente Pós-Dados Reais)
- **Trava:** `R$ 0` antes dos preços reais no ar; proibido comprar seguidores.
- **Escala pós-orgânico (somente em criativos vencedores):** `1º TikTok Ads` (menor CPM) → `2º YouTube Ads` (segmentado em vídeos/canais de review de hardware) → `3º Facebook Reels` (Trilha A SOX para cliques/remarketing).

---

## 6. Gestão de Armazenamento, Reciclagem e Retenção

- **Capacidade medida (16/12/2026):** `D:\` local com `305,8 GB` livres; VPS com `98 GB` livres (compartilhada — proibida como arquivo morto; disco `C:` proibido para arquivos de trabalho).
- **Peso estimado:** acervo base reutilizável (`D:\venture\ReiFps\media-bank\`) `~1,5–2,5 GB`; produção mensal `~230–350 MB/mês` (`~3,5 GB/ano`).
- **Ciclo de vida:**
  - `0 dias`: temporários de render (`_tmp/`) apagados imediatamente.
  - `14 dias`: fila publicada removida da VPS (mantendo só o JSON no banco).
  - `90 dias`: clipes da comunidade deletados do disco local (link/crédito ficam no Postgres); vídeos publicados mantêm só os **Top 20% campeões** para reciclagem de hook `0–3s` e deletam os 80% restantes (JSON preservado).
  - `180 dias`: poda semestral de B-roll obsoleto no `media-bank/`.

---

## 7. Protocolo de Deploy Seguro (Windows → VPS)

```powershell
# Local (D:\venture\ReiFps)
git status -s
git add <arquivos>
git commit -m "tipo(escopo): resumo claro"
git push origin main
```

```bash
# VPS (/opt/pc-builder-br via ssh -i ~/.ssh/id_vps root@37.60.236.227)
cd /opt/pc-builder-br
git pull --ff-only
docker compose build pcb_api pcb_web
docker compose up -d
docker ps --filter name=pcb_
curl -sf http://127.0.0.1:8100/health
```

---

## 8. Segurança da Vertical de Jogos (Suíte T1–T30 · OWASP ASVS 5.0 & API Top 10 2023)

> **Escopo:** Frentes 1, 2 e 3 (Catálogo Steam BR, Página de Jogo, Contas/Planos/Alertas) + sonda GG.deals + backfill local.  
> **Última execução:** `2026-12-25` (pós-commit `382da4c`, produção somente leitura com todas as flags desligadas).  
> **Placar consolidado T1–T30:** **22 PASS · 4 FAIL · 4 nao_confirmado**.  
> **Referências:** OWASP ASVS 5.0 (nível-alvo L2 em auth, sessão, autorização e OAuth) e OWASP API Security Top 10 2023.

### Princípios Inegociáveis
- Zero valores literais de chaves/tokens no Git, `.tmp/`, relatórios ou painel web; segredos só em `/opt/pc-builder-br/.env` (`chmod 600 root:root`).
- Dados de keyshop (`currentKeyshops` / `historicalKeyshops`) **nunca** são gravados no banco local nem em produção.
- `games_lows_local.db` e exports GG.deals vivem **apenas** no PC local (`.gitignore`: `.tmp/` e `*.db`). Produção permanece 100% `steam_own`.
- `ACCOUNTS_ENABLED`, `GAMES_VERTICAL_ENABLED` e `GAMES_INDEXING_ENABLED` permanecem **desligadas** (`404` público e `noindex`) até o portão de go-live passar.

### Cadência das Suítes
- **Onda A (`T1–T24`) — Todo go-live:** obrigatória antes de ligar `ACCOUNTS_ENABLED`, `GAMES_VERTICAL_ENABLED` ou `GAMES_INDEXING_ENABLED`.
- **Onda B (`T25–T30`) — Mensal / por release:** supply chain (`pip-audit`, `npm audit`, pinning de Actions), DAST baseline (OWASP ZAP em staging, nunca produção), superfície de infraestrutura VPS, retenção LGPD, tetos API4/API6 e fuzz API10.

### Estado da Suíte T1–T30 (25/12/2026)
- **T1–T18 (após correções `382da4c`):** **17 PASS · 0 FAIL · 1 `nao_confirmado`**
  - `T9` corrigido (`MagicLinkRateLimiter`: `5/min` por IP e `3/hora` por e-mail em hash SHA-256; resposta idêntica ao bloquear).
  - `T10` com validação de `state` implementada (`rf_oauth_state` + `hmac.compare_digest`); permanece `nao_confirmado` até Hélio configurar `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` no `.env` da VPS.
  - `T3` blindado (`.tmp/` e `*.db` no `.gitignore`); `T4` limpo (`.tmp/ggdeals_probe_report.json` removido).
- **T19–T30 (expansão OWASP):** **5 PASS · 4 FAIL · 3 `nao_confirmado`**
  - `PASS`: `T20` (mass assignment), `T21` (ciclo de vida da sessão), `T22` (headers/CSP/HSTS/TLS — cert válido por 76 dias), `T24` (erros/logs limpos; ressalva baixa: trilha de auditoria admin dedicada), `T27` (containers `pcb_*` só em `127.0.0.1` e SSH sem senha).
  - `FAIL` abertos (ordem de correção):
    1. **`T30` (`alta` · API10:2023):** `parse_steam_search_rows` aceita `href="javascript:alert(1)"` e `parse_steam_appdetails` aceita título de `50.025` chars com `<script>` sem truncar/sanitizar.
    2. **`T29` (`média` · API4/API6:2023):** sem teto por usuário para criar `upgrade_plans` e `user_builds` extras em `routers/accounts.py`.
    3. **`T28` (`média` · LGPD/ASVS):** sem rotina/cron de purga para `magic_link_tokens` e `user_sessions` vencidos.
    4. **`T23` (`média` · ASVS V10):** sem PKCE (`code_challenge`/`code_verifier`) em `GET /accounts/auth/google/start`.
  - `nao_confirmado`: `T19` (E2E BOLA/IDOR com contas A/B em Postgres de teste), `T25` (`npm audit` = 0 vulns; pendente `pip-audit` e pinning por SHA no CI), `T26` (OWASP ZAP em staging).

### Portão de Go-Live (Checklist)
- [ ] Corrigir `T30` (`games_kit/parsers.py`: validar esquema `https://` + truncar/sanitizar títulos).
- [ ] Corrigir `T29` (teto por usuário em `upgrade_plans` e `user_builds`), `T28` (cron de purga de tokens/sessões vencidos) e `T23` (PKCE no OAuth Google).
- [ ] Configurar `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` no `.env` da VPS (`chmod 600 root:root`).
- [ ] Reexecutar E2E (`T8`, `T9`, `T10`, `T11`, `T12`, `T19`) em ambiente de teste com migration `e7a2b9c4d10f` aplicada e `ACCOUNTS_ENABLED=true`.
- [ ] Rodar `pip-audit` (`T25`) e OWASP ZAP baseline contra staging (`T26`).
- [ ] Somente após 100% dos itens acima e aprovação do Hélio: ligar flags em produção e agendar `seed.match_upgrade_plans`.
