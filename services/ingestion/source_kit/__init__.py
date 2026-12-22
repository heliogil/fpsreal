"""source_kit — Fundacao replicavel de adaptadores de fonte (Fase 0, ReiFps)."""
from .contract import (
    ContractReport,
    ContractViolation,
    SourceStateStore,
    offer_idempotency_key,
    validate_offer,
    validate_response,
)
from .jsonld import (
    ExtractedProduct,
    HtmlFallbackSelectors,
    detect_block_page,
    extract_jsonld_objects,
    extract_product_jsonld,
    parse_price_value,
)
from .protocol import SourceAdapter
from .types import (
    AdapterContract,
    AvailabilityResult,
    ExtractionMethod,
    SourceOffer,
    SourceResponse,
    SourceStatus,
)

__all__ = [
    "AdapterContract",
    "AvailabilityResult",
    "ContractReport",
    "ContractViolation",
    "ExtractedProduct",
    "ExtractionMethod",
    "HtmlFallbackSelectors",
    "SourceAdapter",
    "SourceOffer",
    "SourceResponse",
    "SourceStateStore",
    "SourceStatus",
    "detect_block_page",
    "extract_jsonld_objects",
    "extract_product_jsonld",
    "offer_idempotency_key",
    "parse_price_value",
    "validate_offer",
    "validate_response",
]
