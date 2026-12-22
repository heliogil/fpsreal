"""CLI machine-ready do source_kit para gerenciamento por agentes (Fase 0).

Uso:
    python -m source_kit.cli status
    python -m source_kit.cli health
    python -m source_kit.cli queue
    python -m source_kit.cli pause --adapter kabum --reason manutencao
    python -m source_kit.cli resume --adapter kabum
    python -m source_kit.cli reprocess --adapter kabum --sku gpu-rtx-4060 --url https://...
    python -m source_kit.cli purge --dry-run
    python -m source_kit.cli probe --adapter kabum --url https://...
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path
from typing import Any

from .adapters import KabumSourceAdapter, PichauSourceAdapter, TerabyteSourceAdapter
from .contract import SourceStateStore

DEFAULT_STATE = Path(
    os.environ.get(
        "SOURCE_KIT_STATE",
        str(Path(__file__).resolve().parent.parent.parent.parent / ".tmp" / "source_kit_state.json"),
    )
)


def _registry() -> dict[str, Any]:
    return {
        "kabum": KabumSourceAdapter(),
        "pichau": PichauSourceAdapter(),
        "terabyte": TerabyteSourceAdapter(),
    }


def _emit(payload: dict[str, Any], exit_code: int = 0) -> int:
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return exit_code


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="source_kit", description="CLI machine-ready de adaptadores de fonte")
    parser.add_argument("--state", default=str(DEFAULT_STATE), help="Arquivo JSON de estado")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("status", help="Resumo geral de adaptadores, ofertas validas, fila e alertas")
    sub.add_parser("health", help="Saude detalhada por adaptador")
    sub.add_parser("queue", help="Lista fila de reprocessamento")

    p_pause = sub.add_parser("pause", help="Pausa um adaptador")
    p_pause.add_argument("--adapter", required=True)
    p_pause.add_argument("--reason", default="manual")

    p_resume = sub.add_parser("resume", help="Retoma um adaptador (sai de pausa/quarentena)")
    p_resume.add_argument("--adapter", required=True)

    p_reproc = sub.add_parser("reprocess", help="Enfileira SKU para reprocessamento (idempotente)")
    p_reproc.add_argument("--adapter", required=True)
    p_reproc.add_argument("--sku", required=True)
    p_reproc.add_argument("--url", default=None)

    p_purge = sub.add_parser("purge", help="Dispara resumo/rotina de auto-higienizacao (D4)")
    p_purge.add_argument("--dry-run", action="store_true", default=True)

    p_probe = sub.add_parser("probe", help="Executa preco() + validacao de contrato em uma URL real")
    p_probe.add_argument("--adapter", required=True, choices=["kabum", "pichau", "terabyte"])
    p_probe.add_argument("--url", required=True)

    args = parser.parse_args(argv)
    store = SourceStateStore(args.state)

    if args.cmd == "status":
        return _emit(store.status_snapshot())
    if args.cmd == "health":
        snap = store.status_snapshot()
        return _emit({"updated_at": snap["updated_at"], "adapters": snap["adapters"]})
    if args.cmd == "queue":
        return _emit({"queue": store._data.get("queue", [])})
    if args.cmd == "pause":
        return _emit({"ok": True, "adapter": store.pause(args.adapter, args.reason)})
    if args.cmd == "resume":
        return _emit({"ok": True, "adapter": store.resume(args.adapter)})
    if args.cmd == "reprocess":
        entry = store.enqueue_reprocess(args.adapter, args.sku, args.url)
        return _emit({"ok": True, "enqueued": entry})
    if args.cmd == "purge":
        return _emit({"ok": True, "purge": store.purge_summary(dry_run=args.dry_run)})
    if args.cmd == "probe":
        adapter = _registry()[args.adapter]
        if not store.is_runnable(args.adapter):
            return _emit(
                {"ok": False, "error": "adapter_not_runnable", "adapter": store.status_snapshot()["adapters"].get(args.adapter)},
                exit_code=2,
            )
        resp = adapter.preco(args.url)
        report, result = store.ingest_response(resp, adapter.contract)
        return _emit(
            {
                "response": resp.to_dict(),
                "contract": report.to_dict(),
                "ingest": result,
            },
            exit_code=0 if report.ok else 1,
        )
    return _emit({"ok": False, "error": "unknown_command"}, exit_code=1)


if __name__ == "__main__":
    sys.exit(main())
