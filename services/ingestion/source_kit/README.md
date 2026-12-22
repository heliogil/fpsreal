# `source_kit` — Kit Replicável de Adaptadores de Fonte (D8)

Módulo desacoplado (zero dependência de ORM/banco do Rei do FPS) para coleta, validação de contrato, quarentena automática e operação por agentes (Fase 0 do Programa Híbrido do Rei do FPS).

- **Dono:** SOX Venture Studio / ReiFps (`services/ingestion/source_kit`)
- **Versão de contrato:** `1.0`
- **Dependências:** stdlib Python 3.12 (`httpx` apenas nos adaptadores de rede; `lxml` opcional para fallback XPath)
- **Segredos:** nenhum segredo armazenado, aceito em linha de comando ou gravado em estado/log.

## Interface única (`SourceAdapter`)

Operações em JSON estruturado com códigos de estado explícitos (`ok`, `sem_estoque`, `bloqueado`, `contrato_quebrado`, `nao_encontrado`):

- `buscar(query: str, limit: int = 10) -> SourceResponse`
- `preco(ref: str) -> SourceResponse`
- `disponibilidade(ref: str) -> AvailabilityResult`

## Como outro projeto importa

```python
from source_kit import (
    AdapterContract,
    SourceOffer,
    SourceResponse,
    SourceStateStore,
    SourceStatus,
    extract_product_jsonld,
    validate_response,
)
```

Copie a pasta `source_kit/` (sem depender de `models.py` ou `database.py`) ou adicione `services/ingestion` ao `PYTHONPATH`.

## Contrato e quarentena automática

A cada coleta, `SourceStateStore.ingest_response(response, contract)` valida:
1. Campos obrigatórios presentes e não vazios (`adapter_slug`, `title`, `price_brl`, `currency`, `in_stock`, `url`).
2. Tipos e faixas plausíveis (`price_brl > 0`, moeda `BRL`, URL `http(s)://`).
3. Identidade do produto (`external_id`, `mpn`, `gtin` ou `sku`).

Se o contrato quebrar:
- Adaptador é movido automaticamente para `quarantined: true` / `enabled: false`.
- Alerta estruturado `contrato_quebrado` é emitido no estado.
- **Zero** ofertas inválidas são gravadas (`inserted: 0, updated: 0, rejected: N`).

## CLI machine-ready

```bash
python -m source_kit.cli status
python -m source_kit.cli health
python -m source_kit.cli queue
python -m source_kit.cli pause --adapter kabum --reason manutencao
python -m source_kit.cli resume --adapter kabum
python -m source_kit.cli reprocess --adapter kabum --sku gpu-rtx-4060 --url https://...
python -m source_kit.cli purge --dry-run
python -m source_kit.cli probe --adapter kabum --url https://...
```
