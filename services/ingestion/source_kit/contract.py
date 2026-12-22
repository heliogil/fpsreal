"""Validador de contrato por adaptador, circuit breaker e store de estado atomico.

Garante as duas travas da Fase 0:
1. Qualquer violacao de contrato move o adaptador para quarentena (fora de
   producao), emite alerta estruturado e NENHUM dado invalido e gravado.
2. Operacoes de escrita sao idempotentes (chave ``adapter_slug|external_id|url``).
"""
from __future__ import annotations

import hashlib
import json
import os
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional

from .types import (
    AdapterContract,
    SourceOffer,
    SourceResponse,
    SourceStatus,
    utc_now_iso,
)


@dataclass
class ContractViolation:
    field: str
    rule: str
    message: str

    def to_dict(self) -> dict[str, str]:
        return {"field": self.field, "rule": self.rule, "message": self.message}


@dataclass
class ContractReport:
    ok: bool
    adapter_slug: str
    violations: list[ContractViolation] = field(default_factory=list)
    checked_offers: int = 0
    checked_at: str = field(default_factory=utc_now_iso)

    def to_dict(self) -> dict[str, Any]:
        return {
            "ok": self.ok,
            "adapter_slug": self.adapter_slug,
            "checked_offers": self.checked_offers,
            "checked_at": self.checked_at,
            "violations": [v.to_dict() for v in self.violations],
        }


def validate_offer(offer: SourceOffer, contract: AdapterContract) -> list[ContractViolation]:
    """Valida uma unica oferta contra o contrato do adaptador."""
    violations: list[ContractViolation] = []
    data = offer.to_dict()

    for req in contract.required_fields:
        val = data.get(req)
        if val is None or (isinstance(val, str) and not val.strip()):
            violations.append(
                ContractViolation(req, "required", f"Campo obrigatorio ausente/vazio: {req}")
            )

    if offer.adapter_slug != contract.adapter_slug:
        violations.append(
            ContractViolation(
                "adapter_slug",
                "identity",
                f"Slug divergente: esperado {contract.adapter_slug!r}, recebido {offer.adapter_slug!r}",
            )
        )

    if not isinstance(offer.price_brl, (int, float)) or isinstance(offer.price_brl, bool):
        violations.append(ContractViolation("price_brl", "type", "price_brl deve ser numerico"))
    elif offer.price_brl <= 0:
        violations.append(
            ContractViolation("price_brl", "range", f"price_brl deve ser > 0, recebido {offer.price_brl}")
        )
    elif offer.price_brl < contract.min_price_brl or offer.price_brl > contract.max_price_brl:
        violations.append(
            ContractViolation(
                "price_brl",
                "range",
                f"price_brl fora da faixa [{contract.min_price_brl}, {contract.max_price_brl}]: {offer.price_brl}",
            )
        )

    if str(offer.currency or "").upper() != contract.currency.upper():
        violations.append(
            ContractViolation(
                "currency",
                "enum",
                f"Moeda invalida: esperado {contract.currency}, recebido {offer.currency!r}",
            )
        )

    if not isinstance(offer.in_stock, bool):
        violations.append(ContractViolation("in_stock", "type", "in_stock deve ser bool"))

    if not offer.url.startswith(contract.allowed_url_prefixes):
        violations.append(
            ContractViolation("url", "format", f"URL invalida para contrato: {offer.url!r}")
        )

    if contract.require_identity:
        if not any([offer.external_id, offer.mpn, offer.gtin, offer.sku]):
            violations.append(
                ContractViolation(
                    "identity",
                    "required_any",
                    "Produto sem identidade (exige external_id, mpn, gtin ou sku)",
                )
            )

    return violations


def validate_response(response: SourceResponse, contract: AdapterContract) -> ContractReport:
    """Valida o envelope completo retornado por um adaptador."""
    violations: list[ContractViolation] = []

    if response.status == SourceStatus.CONTRATO_QUEBRADO:
        violations.append(
            ContractViolation(
                "status",
                "adapter_reported",
                response.detail or "Adaptador reportou contrato_quebrado",
            )
        )
        return ContractReport(False, contract.adapter_slug, violations, len(response.offers))

    # Estados nao-ok sem ofertas sao validos como resposta operacional (ex.: bloqueado/nao_encontrado)
    if response.status in (SourceStatus.BLOQUEADO, SourceStatus.NAO_ENCONTRADO):
        return ContractReport(True, contract.adapter_slug, [], len(response.offers))

    if response.status == SourceStatus.OK and not response.offers and not contract.allow_empty_offers_on_ok:
        violations.append(
            ContractViolation("offers", "non_empty", "Resposta status=ok sem nenhuma oferta")
        )

    for idx, offer in enumerate(response.offers):
        for v in validate_offer(offer, contract):
            violations.append(
                ContractViolation(f"offers[{idx}].{v.field}", v.rule, v.message)
            )

    return ContractReport(
        ok=len(violations) == 0,
        adapter_slug=contract.adapter_slug,
        violations=violations,
        checked_offers=len(response.offers),
    )


def offer_idempotency_key(offer: SourceOffer) -> str:
    """Chave estavel de deduplicacao para gravacao idempotente."""
    ident = offer.external_id or offer.mpn or offer.gtin or offer.sku or offer.url
    raw = f"{offer.adapter_slug}|{ident}|{offer.url}".encode("utf-8")
    return hashlib.sha256(raw).hexdigest()[:24]


class SourceStateStore:
    """Persistencia atomica JSON para estado de adaptadores, alertas, fila e ofertas validas.

    Nunca armazena segredos. Escreve usando arquivo temporario + ``os.replace``.
    """

    def __init__(self, state_path: Path | str) -> None:
        self.path = Path(state_path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._data: dict[str, Any] = self._load()

    def _empty(self) -> dict[str, Any]:
        return {
            "schema_version": "1.0",
            "updated_at": utc_now_iso(),
            "adapters": {},
            "offers": {},
            "alerts": [],
            "queue": [],
        }

    def _load(self) -> dict[str, Any]:
        if not self.path.exists():
            return self._empty()
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            if isinstance(data, dict) and "adapters" in data:
                return data
        except Exception:
            pass
        return self._empty()

    def save(self) -> None:
        self._data["updated_at"] = utc_now_iso()
        fd, tmp_name = tempfile.mkstemp(dir=str(self.path.parent), suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(self._data, fh, ensure_ascii=False, indent=2)
            os.replace(tmp_name, self.path)
        finally:
            if os.path.exists(tmp_name):
                try:
                    os.remove(tmp_name)
                except OSError:
                    pass

    def _ensure_adapter(self, slug: str) -> dict[str, Any]:
        adapters = self._data.setdefault("adapters", {})
        if slug not in adapters:
            adapters[slug] = {
                "slug": slug,
                "enabled": True,
                "paused": False,
                "quarantined": False,
                "quarantine_reason": None,
                "last_status": None,
                "last_method": None,
                "last_check_at": None,
                "last_ok_at": None,
                "consecutive_failures": 0,
            }
        return adapters[slug]

    def pause(self, slug: str, reason: str = "manual") -> dict[str, Any]:
        st = self._ensure_adapter(slug)
        st["paused"] = True
        st["enabled"] = False
        st["pause_reason"] = reason
        st["last_check_at"] = utc_now_iso()
        self.save()
        return dict(st)

    def resume(self, slug: str) -> dict[str, Any]:
        st = self._ensure_adapter(slug)
        st["paused"] = False
        st["quarantined"] = False
        st["quarantine_reason"] = None
        st["pause_reason"] = None
        st["enabled"] = True
        st["consecutive_failures"] = 0
        st["last_check_at"] = utc_now_iso()
        self.save()
        return dict(st)

    def is_runnable(self, slug: str) -> bool:
        st = self._ensure_adapter(slug)
        return bool(st["enabled"] and not st["paused"] and not st["quarantined"])

    def emit_alert(self, slug: str, kind: str, detail: str, payload: Optional[dict[str, Any]] = None) -> dict[str, Any]:
        alert = {
            "at": utc_now_iso(),
            "adapter_slug": slug,
            "kind": kind,
            "detail": detail,
            "payload": payload or {},
        }
        alerts = self._data.setdefault("alerts", [])
        alerts.append(alert)
        # Limita historico de alertas para evitar crescimento indefinido
        if len(alerts) > 200:
            self._data["alerts"] = alerts[-200:]
        return alert

    def enqueue_reprocess(self, slug: str, sku: str, url: Optional[str] = None) -> dict[str, Any]:
        queue = self._data.setdefault("queue", [])
        # Idempotente: evita duplicar SKU pendente no mesmo adaptador
        for item in queue:
            if item.get("adapter_slug") == slug and item.get("sku") == sku and item.get("state") == "pending":
                return item
        entry = {
            "adapter_slug": slug,
            "sku": sku,
            "url": url,
            "state": "pending",
            "enqueued_at": utc_now_iso(),
        }
        queue.append(entry)
        self.save()
        return entry

    def ingest_response(
        self,
        response: SourceResponse,
        contract: AdapterContract,
    ) -> tuple[ContractReport, dict[str, Any]]:
        """Valida e grava ofertas de forma idempotente; se quebrar, quarentena e ZERO gravacao."""
        report = validate_response(response, contract)
        st = self._ensure_adapter(contract.adapter_slug)
        st["last_check_at"] = utc_now_iso()
        st["last_method"] = response.method

        if not report.ok:
            st["enabled"] = False
            st["quarantined"] = True
            st["quarantine_reason"] = report.violations[0].message if report.violations else "contrato_quebrado"
            st["last_status"] = SourceStatus.CONTRATO_QUEBRADO.value
            st["consecutive_failures"] = int(st.get("consecutive_failures") or 0) + 1
            alert = self.emit_alert(
                contract.adapter_slug,
                "contrato_quebrado",
                f"Adaptador {contract.adapter_slug} colocado em quarentena; 0 registros gravados.",
                {"violations": [v.to_dict() for v in report.violations]},
            )
            self.save()
            return report, {"inserted": 0, "updated": 0, "rejected": len(response.offers), "alert": alert}

        st["last_status"] = response.status.value
        if response.status == SourceStatus.OK:
            st["last_ok_at"] = utc_now_iso()
            st["consecutive_failures"] = 0
        elif response.status == SourceStatus.BLOQUEADO:
            st["consecutive_failures"] = int(st.get("consecutive_failures") or 0) + 1
            self.emit_alert(
                contract.adapter_slug,
                "bloqueado",
                response.detail or f"Adaptador {contract.adapter_slug} bloqueado.",
                {"http_status": response.http_status, "error_code": response.error_code},
            )

        inserted = 0
        updated = 0
        offers_map = self._data.setdefault("offers", {})
        if response.status in (SourceStatus.OK, SourceStatus.SEM_ESTOQUE):
            for offer in response.offers:
                key = offer_idempotency_key(offer)
                if key in offers_map:
                    updated += 1
                else:
                    inserted += 1
                offers_map[key] = offer.to_dict()

        self.save()
        return report, {"inserted": inserted, "updated": updated, "rejected": 0}

    def status_snapshot(self) -> dict[str, Any]:
        adapters = self._data.get("adapters", {})
        offers = self._data.get("offers", {})
        queue = self._data.get("queue", [])
        alerts = self._data.get("alerts", [])
        return {
            "schema_version": self._data.get("schema_version", "1.0"),
            "updated_at": self._data.get("updated_at"),
            "counts": {
                "adapters_total": len(adapters),
                "adapters_active": sum(1 for a in adapters.values() if a.get("enabled") and not a.get("quarantined")),
                "adapters_quarantined": sum(1 for a in adapters.values() if a.get("quarantined")),
                "adapters_paused": sum(1 for a in adapters.values() if a.get("paused")),
                "offers_valid": len(offers),
                "queue_pending": sum(1 for q in queue if q.get("state") == "pending"),
                "alerts_total": len(alerts),
            },
            "adapters": adapters,
            "recent_alerts": alerts[-10:],
        }

    def purge_summary(self, dry_run: bool = True) -> dict[str, Any]:
        """Resumo de auto-higienizacao (D4). Purga real entra na Fase 2."""
        offers = self._data.get("offers", {})
        in_stock = sum(1 for o in offers.values() if o.get("in_stock"))
        out_of_stock = len(offers) - in_stock
        return {
            "mode": "dry_run" if dry_run else "noop_phase0",
            "ativas": in_stock,
            "sem_estoque": out_of_stock,
            "expiradas": 0,
            "purgadas": 0,
            "total_ofertas": len(offers),
            "note": "Politica completa de purga (30d sem estoque / 90d SKU / agregado diario) ativada na Fase 2.",
        }
