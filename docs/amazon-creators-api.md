# Amazon Creators API — Desenho Futuro (NÃO ATIVADO)

> **Status em 22/12/2026:** **DESATIVADO.** Nenhuma chamada real à API é feita hoje.  
> **Motivo:** pelas Políticas do Programa de Associados da Amazon (atualizadas em 14/04/2026), exibir preço e disponibilidade exige que a conta esteja aceita **e** tenha **≥ 10 vendas qualificadas nos últimos 30 dias**.

## Modo atual (link-only)
- Merchant `amazon` cadastrado em `pcb_db.merchants` (`slug = 'amazon'`).
- Ofertas curadas via `services/ingestion/seed/amazon_curated.csv` + `seed/import_amazon_curated.py`.
- `offers.price_brl` é **estritamente interno** (regra 2b de posicionamento relativo).
- **Proibido vazar** `price_brl`, `in_stock`, imagem salva da Amazon ou avaliações em qualquer API pública, HTML, JSON-LD, sitemap ou metadado.
- Exibição pública: nome do produto + botão **`Ver preço na Amazon`** (`tag=reidofps-20`).

## Onde entrarão as credenciais quando atingir 10 vendas / 30 dias
- Somente em `/opt/pc-builder-br/.env` na VPS (`chmod 600`), **nunca** em Git, chat ou Obsidian:
  - `AMAZON_ASSOCIATE_TAG=reidofps-20`
  - `AMAZON_CREATORS_ACCESS_KEY=<definir na VPS>`
  - `AMAZON_CREATORS_SECRET_KEY=<definir na VPS>`
  - `AMAZON_CREATORS_ENABLED=true` (flag explícita; default `false`)

## Campos obrigatórios de timestamp e disclaimer quando ativar
- `price_source`: `'creators_api'`
- `price_fetched_at`: timestamp UTC da última consulta bem-sucedida (máx. 24h de cache)
- Disclaimer obrigatório junto ao preço exibido:
  *"Preço e disponibilidade exatos na data/hora indicada e sujeitos a alteração."*
