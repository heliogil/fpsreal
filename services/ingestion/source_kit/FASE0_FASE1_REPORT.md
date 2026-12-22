# Relatório — Fase 0 (Fundações) & Fase 1 (Spike de Coleta/Matching)

**Data da medição:** 2026-12-22
**Decisão no portão da Fase 1:** **`REPROVADO_PARCIAL — PARAR NO PORTÃO`** (Fase 2 **não** iniciada).

---

## Ficha de Capacidade (D9) — Fase 0 (`source_kit`)

- **Problema:** o projeto não tinha interface única entre lojas, validação automática de contrato com quarentena nem CLI machine-ready para agentes.
- **Técnica:** `SourceAdapter` (`Protocol` com `buscar`/`preco`/`disponibilidade`), validador de contrato (`AdapterContract` + `validate_response`), circuit breaker com quarentena atômica (`SourceStateStore`), extrator JSON-LD genérico com fallback HTML declarativo (`extract_product_jsonld`), CLI JSON (`source_kit.cli`).
- **Padrões:** isolamento por adaptador, escrita atômica (`tempfile` + `os.replace`), idempotência por SHA-256 (`adapter_slug|ident|url`), zero segredos em estado/log, fail-closed (contrato quebrado ⇒ `quarantined=true` + 0 gravações).
- **Métricas medidas (2026-12-22, pytest local + sondas ao vivo):**
  - Suite `tests/test_source_kit.py`: **7/7 passed em 0,16s**.
  - Teste de contrato forçadamente quebrado: **4+ violações detectadas, `inserted=0`, `updated=0`, `rejected=1`, adaptador movido para quarentena, alerta `contrato_quebrado` emitido**.
  - Sonda real KaBuM! (`buscar("rtx 4060", limit=2)`): `status=ok`, `method=jsonld`, `http_status=200`, `elapsed_ms=1521.17`, `reqs=3`, `contract_ok=true`.
  - Sonda real TerabyteShop (HTTP direto): `status=bloqueado`, `http_status=403`, `error_code=cloudflare_challenge_403` (zero bypass).
  - Sonda real Pichau sitemap: `http_status=200`, `4.224.551 bytes`, `19.273 URLs` (`956` GPUs + `482` CPUs).
- **Resultado:** Aceite da Fase 0 **APROVADO**.

---

## Matriz Medida — Fase 1 (Spike de Coleta/Matching, 2026-12-22)

Fonte dos números: `D:\venture\ReiFps\.tmp\phase1_spike_report.json` (saída de `python -m source_kit.spike_phase1`).

| Loja | Método testado | Taxa de sucesso HTTP/extração | Taxa de match (controle) | Bloqueios observados | Custo por SKU | Frescor factível | Esforço eng. |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **KaBuM!** | (a) Feed Awin | `nao_confirmado` localmente (`AWIN_FEED_URL` ausente fora da VPS) | `nao_confirmado` (34 ofertas ativas em prod via `KabumAdapter`) | N/D | 1 download periódico | Horas (conforme refresh Awin) | Baixo (já existe) |
| **KaBuM!** | (b) JSON-LD (`/busca/<slug>` + `/produto/<id>`) | **18/20 (90,0%)** (`2` `nao_encontrado`) | **5/20 (25,0%)** no top-2 (nota abaixo) | **0** bloqueios (`0/20`) | **2,75 req/SKU** · **1.398,6 ms/SKU** | **Horas** (~7 min p/ 300 SKUs, estimativa derivada da latência medida) | Baixo |
| **Pichau** | Sitemap XML (descoberta) | **200 OK** (`19.273` URLs: `956` GPU, `482` CPU) | Matching no slug (300 SKUs): **72 casados**, **6 bloqueados por guarda de sufixo**, **222 `not_in_catalog`**, **0 erros de variante** | **0** no sitemap | 1 req (4,2 MB) | Diário/horas | Baixo |
| **Pichau** | (b) JSON-LD direto em `/<slug>` | **0/1 (0%)** | N/D | **1/1 (`403 http_blocked_403`)** — parado no 1º bloqueio | 1 req (297,3 ms) | **Inviável via HTTP direto** | Alto (exige API/feed ou headless aprovado) |
| **TerabyteShop** | (b) JSON-LD direto | **0/1 (0%)** | N/D | **1/1 (`403 cloudflare_challenge_403`)** — parado no 1º bloqueio | 1 req (241,7 ms) | **Inviável via HTTP direto** | Alto (exige API/feed oficial) |
| **TerabyteShop** | (a) Canal público Telegram (`t.me/s/terabyteshopoficial`) + CSV curado | **200 OK** (`1` oferta parseada na página recente; `16` no CSV curado) | N/D para os 300 SKUs | **0** bloqueios | 1 req (689,2 ms/página) | Parcial (só itens postados no canal) | Baixo (já existe) |

### Notas críticas e o que NÃO foi possível medir
1. **Por que o match de controle da KaBuM! deu 25,0% (5/20):**
   - `limit=2` na busca retornou apenas os 2 primeiros links, onde itens relacionados/patrocinados aparecem antes do modelo exato (ex.: query `GeForce RTX 4060 Ti 8GB` trouxe uma `RTX 5060` no top-2 — erro de **recuperação do SKU certo**, não de variante no título casado).
   - O catálogo canônico atual (`seed/catalog_data.py`) tem apenas **24 SKUs de GPU+CPU** (17 GPUs + 7 CPUs), enquanto o controle ML contém modelos ausentes do catálogo (`gpu-rtx-5050`, `gpu-rx-9050`, `gpu-rx-9070-gre`, `cpu-r5-5500`, `cpu-r7-5700x`, `cpu-r7-5700x3d`, `cpu-i5-12400f`, `cpu-i5-12600kf`, `cpu-i5-14400f`, `gpu-arc-b580`).
2. **O que NÃO foi medido nesta execução:**
   - **(d) Headless (Playwright):** não instalado no ambiente local.
   - **Feed Awin real da KaBuM!:** credencial (`AWIN_FEED_URL`) fica somente na VPS (não lida/exposta localmente).
   - **Provedor de dados terceiro:** levantamento comercial/preço externo não consultado nesta rodada (`nao_confirmado`).
   - **Amazon / Mercado Livre:** excluídos conforme restrições duras (Amazon link-only; ML 403 até aprovação do app).

---

## Recomendação de método por loja (para decisão antes da Fase 2)

- **KaBuM!:** **(a) Feed Awin** como fonte primária + **(b) JSON-LD** em `/produto/<id>` como enriquecimento/rechecagem (0 bloqueios medidos; melhorar ranqueamento de busca acima de `limit=2` e comparar com SKU alvo).
- **TerabyteShop:** **não** usar HTTP direto (403 Cloudflare). Manter **(a) Canal público Telegram + CSV curado** e solicitar **feed/API oficial** pelo acordo PJ já ativo.
- **Pichau:** usar **sitemap oficial (`media/sitemap.xml`)** para descoberta de catálogo; **não** forçar HTTP direto (403). Avaliar **acordo de feed/API** ou **Playwright** em ambiente isolado caso permitido pelos termos.
