"""Interface unica (Protocol) para adaptadores de fonte/loja."""
from __future__ import annotations

from typing import Protocol, runtime_checkable

from .types import AdapterContract, AvailabilityResult, SourceResponse


@runtime_checkable
class SourceAdapter(Protocol):
    """Contrato isolado atras do qual o restante do sistema enxerga uma loja.

    Operacoes obrigatorias:
    - ``buscar(query, limit)``: retorna candidatos em ``SourceResponse``
    - ``preco(ref)``: retorna preco/oferta atual para URL ou identificador
    - ``disponibilidade(ref)``: retorna estado de estoque
    """

    adapter_slug: str
    contract: AdapterContract

    def buscar(self, query: str, limit: int = 10) -> SourceResponse:
        ...

    def preco(self, ref: str) -> SourceResponse:
        ...

    def disponibilidade(self, ref: str) -> AvailabilityResult:
        ...
