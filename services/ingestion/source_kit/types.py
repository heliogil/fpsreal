"""Tipos canonicos e codigos de estado do kit replicavel de adaptadores de fonte.

Replicavel entre projetos (D8): sem dependencia de modelos ORM do Rei do FPS.
Todas as estruturas serializam diretamente para JSON (``to_dict()``).
"""
from __future__ import annotations

import datetime as dt
from dataclasses import asdict, dataclass, field
from enum import Enum
from typing import Any, Optional


def utc_now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat()


class SourceStatus(str, Enum):
    """Codigos de estado explicitos exigidos pela interface unica."""

    OK = "ok"
    SEM_ESTOQUE = "sem_estoque"
    BLOQUEADO = "bloqueado"
    CONTRATO_QUEBRADO = "contrato_quebrado"
    NAO_ENCONTRADO = "nao_encontrado"


class ExtractionMethod(str, Enum):
    API_FEED = "api_feed"
    JSONLD = "jsonld"
    HTML_FALLBACK = "html_fallback"
    TELEGRAM_PUBLICO = "telegram_publico"
    CURATED_CSV = "curated_csv"
    HEADLESS = "headless"
    NONE = "none"


@dataclass(frozen=True)
class SourceOffer:
    """Oferta normalizada devolvida por qualquer adaptador de fonte."""

    adapter_slug: str
    title: str
    price_brl: float
    currency: str
    in_stock: bool
    url: str
    external_id: Optional[str] = None
    sku: Optional[str] = None
    mpn: Optional[str] = None
    gtin: Optional[str] = None
    brand: Optional[str] = None
    image_url: Optional[str] = None
    price_pix_brl: Optional[float] = None
    installments: Optional[str] = None
    method: str = ExtractionMethod.JSONLD.value
    fetched_at: str = field(default_factory=utc_now_iso)
    raw_source: Optional[str] = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class AvailabilityResult:
    """Resposta enxuta da operacao ``disponibilidade``."""

    adapter_slug: str
    ref: str
    in_stock: Optional[bool]
    status: SourceStatus
    checked_at: str = field(default_factory=utc_now_iso)
    detail: Optional[str] = None

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        data["status"] = self.status.value
        return data


@dataclass(frozen=True)
class SourceResponse:
    """Envelope padrao JSON de qualquer operacao de adaptador."""

    adapter_slug: str
    operation: str
    status: SourceStatus
    offers: list[SourceOffer] = field(default_factory=list)
    method: str = ExtractionMethod.NONE.value
    http_status: Optional[int] = None
    elapsed_ms: Optional[float] = None
    requests_made: int = 0
    error_code: Optional[str] = None
    detail: Optional[str] = None
    fetched_at: str = field(default_factory=utc_now_iso)
    idempotency_key: Optional[str] = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "adapter_slug": self.adapter_slug,
            "operation": self.operation,
            "status": self.status.value,
            "method": self.method,
            "http_status": self.http_status,
            "elapsed_ms": self.elapsed_ms,
            "requests_made": self.requests_made,
            "error_code": self.error_code,
            "detail": self.detail,
            "fetched_at": self.fetched_at,
            "idempotency_key": self.idempotency_key,
            "offers": [o.to_dict() for o in self.offers],
        }


@dataclass(frozen=True)
class AdapterContract:
    """Regras de validacao executadas a cada coleta do adaptador."""

    adapter_slug: str
    required_fields: tuple[str, ...] = ("adapter_slug", "title", "price_brl", "currency", "in_stock", "url")
    currency: str = "BRL"
    min_price_brl: float = 1.0
    max_price_brl: float = 250000.0
    require_identity: bool = True  # exige ao menos external_id, mpn, gtin ou sku
    allowed_url_prefixes: tuple[str, ...] = ("https://", "http://")
    allow_empty_offers_on_ok: bool = False
    schema_version: str = "1.0"

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)
