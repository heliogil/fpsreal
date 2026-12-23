# Relatório — Spike 2 (Camada de Redes e Provedores)

**Data da medição:** 2026-12-22
**Decisão no portão:** **Fase 2 continua travada** (aguarda `LOMADEE_API_KEY` para medição ao vivo da Terabyte e decisão de fonte da Pichau).

---

## Ficha de Capacidade (D9) — Adaptador Lomadee (`lomadee_source.py`)

- **Problema:** a TerabyteShop bloqueia HTTP direto e headless padrão com `403 cloudflare_challenge_403`, impedindo coleta direta das páginas.
- **Técnica:** adaptador `LomadeeSourceAdapter` implementando `SourceAdapter` (`buscar`/`preco`/`disponibilidade`) sobre `GET https://api.lomadee.com.br/affiliate/products`, com autenticação via header `x-api-key` (`LOMADEE_API_KEY`), filtro por anunciante (`store_filter="terabyte"`), busca por termo ou EAN, e respeito ao limite documentado (`10 req/min`, `limit` 1..100).
- **Padrões:** isolamento atrás de `SourceAdapter`, fail-closed (`contrato_quebrado` ⇒ quarentena automática e 0 gravações), segredo exclusivamente em env var na VPS, e separação rígida entre **dado de preço** e **link de afiliado** (nunca sobrescreve o link direto `?p=` do programa PJ).
- **Métricas medidas (2026-12-22, pytest local):**
  - `tests/test_lomadee_source.py` + `tests/test_source_kit.py`: **11/11 passed em 0,12s**.
  - Cenário sem chave (`LOMADEE_API_KEY` ausente na VPS em 22/12/2026): `status=bloqueado`, `error_code=missing_api_key`, `requests_made=0`.
  - Cenário envelope quebrado: `status=contrato_quebrado`, `inserted=0`, `updated=0`, `is_runnable("lomadee")=False`.
  - Medição ao vivo da cobertura Terabyte/Pichau na Lomadee: **`nao_confirmado`** (aguarda `LOMADEE_API_KEY` na VPS).

---

## Matriz Medida — Método × Loja (2026-12-22)

| Loja | Método | Resultado medido | Bloqueios | Latência / Custo | Status |
| --- | --- | --- | --- | --- | --- |
| **KaBuM!** | Feed Awin (primário) | `HTTP 200`, `4.226` linhas em estoque, `6/20` (30%) no controle ML, frescor < 2,5h | `0` | `769,2 ms`/feed | **Ativo** |
| **KaBuM!** | JSON-LD `/produto/<id>` (secundário) | `11/11` (**100,0%**) sucesso; busca ranqueada `11/20` (55,0%), `0` erro variante | `0` | `328,6 ms`/SKU (`1,0` req) | **Ativo** |
| **TerabyteShop** | HTTP direto | `0/1` (`0%`) | `403 cloudflare_challenge_403` | `241,7 ms` | **Bloqueado** |
| **TerabyteShop** | Headless Playwright padrão (sem evasão) | `0/2` (`0%`) — parado após 2 bloqueios | `2/2` `403 cloudflare_challenge_403` | `1.781,7 ms`/req | **Bloqueado** |
| **TerabyteShop** | Telegram público + CSV curado | `200 OK` (1 oferta na página recente + 16 no CSV) | `0` | `689,2 ms`/pág | **Parcial (ativo)** |
| **TerabyteShop** | API Lomadee (`lomadee_source.py`) | Código + testes verdes (`11/11`); **ao vivo `nao_confirmado`** | N/D | Limite doc: `10 req/min` | **Aguarda chave** |
| **Pichau** | Sitemap XML (descoberta) | `200 OK`, `19.273` URLs (`956` GPU, `482` CPU) | `0` | 1 req (`4,2 MB`) | **Descoberta ativa** |
| **Pichau** | HTTP direto | `0/1` (`0%`) | `403 http_blocked_403` | `297,3 ms` | **Bloqueado** |
| **Pichau** | Headless Playwright padrão (sem evasão) | `0/2` (`0%`) — parado após 2 bloqueios | `2/2` `403 cloudflare_challenge_403` | `1.298,3 ms`/req | **Bloqueado** |
| **Pichau** | Provedor terceiro: **Scavio** (`scavio.dev`) | **Cotação:** Free `$0`/50 créd. (sem cartão); Hobby `$15/mês` por `3.000` créd.; `1` créd./chamada | N/D | `$0,005`/chamada (Hobby) | **Cotado (não contratado)** |

---

## Cotação de Provedores Terceiros — Pichau (Etapa 4, sem contratação)

1. **Scavio (`scavio.dev/pichau-api` / `api.scavio.dev` / `mcp.scavio.dev/mcp`):**
   - Endpoints: `POST /api/v1/pichau/search`, `/category`, `/brand`, `/deals` (dados de visitante público BR/BRL/PT-BR).
   - Campos: preço Pix, preço cartão, preço de tabela, descontos, parcelas, disponibilidade, avaliações, facetas, campanhas/cupons/open-box.
   - Preço: **Free `$0` / 50 créditos** (sem cartão, `dashboard.scavio.dev`); **Hobby `$15/mês` por `3.000` créditos** (`1` crédito/chamada; ~`$1/1.000` créditos em planos maiores).
   - Retorno de saldo esgotado: HTTP `402` com `billing_url`.
   - Status: **nenhuma conta criada e nenhum cartão cadastrado** — decisão do tier gratuito fica com o Hélio.
2. **Apify (`Pichau Scraper API: PC Hardware & Prices Brazil`):**
   - Formato: JSON/CSV/Excel com título, ID, preço normal, preço Pix, disponibilidade (`available`), parcelas e URL.
   - Billing por compute units/assinatura Apify (custo variável por execução, não cotado em volume exato).
