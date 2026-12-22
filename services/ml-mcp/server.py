#!/usr/bin/env python3
"""Servidor MCP do Rei do FPS para o Mercado Livre (API oficial apenas).

Regras invioláveis:
- Zero scraping fora da API oficial (`https://api.mercadolibre.com`).
- Nenhuma tool promete gerar link de afiliado `meli.la` (ML Afiliados não tem API).
- Credenciais ficam apenas em `/etc/pcb/ml-mcp.env` (chmod 600), nunca em log ou Git.
- `ml_sync_ofertas_curadas` altera SOMENTE `preco_vista` (e registra disponibilidade),
  preservando `link_afiliado` byte a byte e salvando backup antes de escrever.
"""
from __future__ import annotations

import csv
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import sys
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable, Optional

ML_API_BASE = "https://api.mercadolibre.com"
ML_APP_ID = os.environ.get("ML_APP_ID", "6655026386203438")
DEFAULT_CSV = Path(
    os.environ.get(
        "ML_CURATED_CSV",
        "/opt/pc-builder-br/services/ingestion/seed/ml_curated.csv",
    )
)
LOG_FILE = Path(os.environ.get("ML_MCP_LOG", "/var/log/pcb-ml-mcp/sync.jsonl"))
BACKUP_DIR = Path(os.environ.get("ML_MCP_BACKUP_DIR", "/var/backups/pcb-ml-mcp"))
MLB_RE = re.compile(r"^MLB\d{6,14}$", re.IGNORECASE)
BIND_HOST = os.environ.get("ML_MCP_HOST", "127.0.0.1")
BIND_PORT = int(os.environ.get("ML_MCP_PORT", "8190"))


def _access_token() -> str:
    return os.environ.get("ML_ACCESS_TOKEN", "").strip()


def _oauth_configured() -> bool:
    return bool(_access_token())


def _api_get(path: str, params: Optional[dict[str, Any]] = None) -> tuple[int, dict[str, Any]]:
    url = f"{ML_API_BASE}{path}"
    if params:
        url = f"{url}?{urllib.parse.urlencode(params)}"
    headers = {"Accept": "application/json", "User-Agent": f"ReiDoFPS-MCP/1.0 (app:{ML_APP_ID})"}
    tok = _access_token()
    if tok:
        headers["Authorization"] = f"Bearer {tok}"
    req = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return resp.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="replace") if exc.fp else ""
        try:
            body = json.loads(raw)
        except Exception:
            body = {"raw": raw[:300]}
        return exc.code, body
    except Exception as exc:  # noqa: BLE001
        return 0, {"error": exc.__class__.__name__, "detail": str(exc)[:200]}


def _blocked_response(http_status: int, body: dict[str, Any]) -> dict[str, Any]:
    return {
        "ok": False,
        "http_status": http_status,
        "blocked_reason": "oauth_required_app_6655026386203438"
        if http_status in (401, 403)
        else "ml_api_error",
        "app_id": ML_APP_ID,
        "oauth_configured": _oauth_configured(),
        "detail": body.get("message") or body.get("code") or body.get("error") or "Erro na API oficial do ML",
    }


def ml_buscar_item(termo: str, limit: int = 10) -> dict[str, Any]:
    """Busca candidatos no catálogo oficial do Mercado Livre."""
    q = (termo or "").strip()
    if not q:
        return {"ok": False, "error": "termo obrigatório"}
    lim = max(1, min(20, int(limit or 10)))
    status, data = _api_get("/sites/MLB/search", {"q": q, "limit": lim})
    if status != 200:
        return _blocked_response(status, data)
    items = []
    for r in data.get("results") or []:
        seller = r.get("seller") or {}
        rep = (seller.get("seller_reputation") or {}).get("level_id")
        items.append(
            {
                "mlb_id": r.get("id"),
                "title": r.get("title"),
                "price_brl": r.get("price"),
                "condition": r.get("condition"),
                "seller_reputation": rep,
                "available_quantity": r.get("available_quantity"),
                "permalink": r.get("permalink"),
            }
        )
    return {"ok": True, "termo": q, "count": len(items), "results": items}


def ml_preco_item(mlb_id: str) -> dict[str, Any]:
    """Consulta preço e disponibilidade atuais de um MLB id na API oficial."""
    mid = (mlb_id or "").strip().upper()
    if not MLB_RE.match(mid):
        return {"ok": False, "error": f"mlb_id inválido: {mlb_id}"}
    status, data = _api_get(f"/items/{mid}")
    if status != 200:
        return _blocked_response(status, data)
    return {
        "ok": True,
        "mlb_id": data.get("id") or mid,
        "title": data.get("title"),
        "price_brl": data.get("price"),
        "currency_id": data.get("currency_id"),
        "status": data.get("status"),
        "available": data.get("status") == "active" and int(data.get("available_quantity") or 0) > 0,
        "available_quantity": data.get("available_quantity"),
        "condition": data.get("condition"),
        "permalink": data.get("permalink"),
        "fetched_at": dt.datetime.now(dt.timezone.utc).isoformat(),
    }


def _links_sha256(rows: list[dict[str, str]]) -> str:
    joined = "\n".join(f"{r.get('sku','')}|{r.get('link_afiliado','')}" for r in rows)
    return hashlib.sha256(joined.encode("utf-8")).hexdigest()


def ml_sync_ofertas_curadas(
    csv_path: Optional[str] = None,
    dry_run: bool = False,
    price_fetcher: Optional[Callable[[str], dict[str, Any]]] = None,
) -> dict[str, Any]:
    """Lê a tabela curada do ML, atualiza APENAS preco_vista (e log de disponibilidade)
    quando houver mlb_id, preservando `link_afiliado` byte a byte."""
    path = Path(csv_path) if csv_path else DEFAULT_CSV
    if not path.is_file():
        return {"ok": False, "error": f"CSV não encontrado: {path}"}

    with path.open("r", encoding="utf-8-sig", newline="") as fh:
        reader = csv.DictReader(fh)
        fieldnames = list(reader.fieldnames or [])
        rows = list(reader)

    links_before = _links_sha256(rows)
    fetcher = price_fetcher or ml_preco_item

    updated = 0
    unavailable = 0
    skipped_no_mlb = 0
    blocked_oauth = 0
    changes: list[dict[str, Any]] = []

    for row in rows:
        sku = (row.get("sku") or "").strip()
        mlb_id = (row.get("mlb_id") or "").strip().upper()
        if not mlb_id:
            skipped_no_mlb += 1
            continue
        res = fetcher(mlb_id)
        if not res.get("ok"):
            if res.get("blocked_reason") == "oauth_required_app_6655026386203438":
                blocked_oauth += 1
            continue
        if not res.get("available"):
            unavailable += 1
            changes.append({"sku": sku, "mlb_id": mlb_id, "event": "unavailable"})
            continue
        new_price = f"{float(res['price_brl']):.2f}"
        old_price = (row.get("preco_vista") or "").strip()
        if new_price != old_price:
            row["preco_vista"] = new_price
            updated += 1
            changes.append({"sku": sku, "mlb_id": mlb_id, "old_price": old_price, "new_price": new_price})

    links_after = _links_sha256(rows)
    assert links_before == links_after, "Violação crítica: link_afiliado alterado durante sync!"

    backup_path = None
    if not dry_run and updated > 0:
        BACKUP_DIR.mkdir(parents=True, exist_ok=True)
        ts = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d-%H%M%S")
        backup_path = str(BACKUP_DIR / f"{path.stem}.{ts}.csv.bak")
        shutil.copy2(path, backup_path)
        tmp = path.with_suffix(".csv.tmp")
        with tmp.open("w", encoding="utf-8", newline="") as fh:
            writer = csv.DictWriter(fh, fieldnames=fieldnames)
            writer.writeheader()
            writer.writerows(rows)
        os.replace(tmp, path)

    report = {
        "ok": True,
        "timestamp": dt.datetime.now(dt.timezone.utc).isoformat(),
        "csv_path": str(path),
        "dry_run": dry_run,
        "total_rows": len(rows),
        "updated": updated,
        "unavailable": unavailable,
        "skipped_no_mlb_id": skipped_no_mlb,
        "blocked_oauth": blocked_oauth,
        "links_sha256_before": links_before,
        "links_sha256_after": links_after,
        "links_preserved_byte_for_byte": links_before == links_after,
        "backup_path": backup_path,
        "changes": changes,
    }
    try:
        LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
        with LOG_FILE.open("a", encoding="utf-8") as lf:
            lf.write(json.dumps(report, ensure_ascii=False) + "\n")
    except OSError:
        pass
    return report


TOOLS = [
    {
        "name": "ml_buscar_item",
        "description": "Busca candidatos no catálogo oficial do Mercado Livre (MLB id, título, preço, condição, reputação).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "termo": {"type": "string"},
                "limit": {"type": "integer", "minimum": 1, "maximum": 20, "default": 10},
            },
            "required": ["termo"],
        },
    },
    {
        "name": "ml_preco_item",
        "description": "Consulta preço e disponibilidade atuais de um item MLB na API oficial do Mercado Livre.",
        "inputSchema": {
            "type": "object",
            "properties": {"mlb_id": {"type": "string"}},
            "required": ["mlb_id"],
        },
    },
    {
        "name": "ml_sync_ofertas_curadas",
        "description": "Sincroniza APENAS preco_vista e disponibilidade do ml_curated.csv, preservando link_afiliado byte a byte.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "csv_path": {"type": "string"},
                "dry_run": {"type": "boolean", "default": False},
            },
        },
    },
]


def handle_rpc(msg: dict[str, Any]) -> dict[str, Any]:
    req_id = msg.get("id")
    method = msg.get("method")
    params = msg.get("params") or {}

    if method == "initialize":
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "protocolVersion": "2024-11-05",
                "serverInfo": {"name": "rei-do-fps-ml-mcp", "version": "1.0.0"},
                "capabilities": {"tools": {}},
            },
        }
    if method == "tools/list":
        return {"jsonrpc": "2.0", "id": req_id, "result": {"tools": TOOLS}}
    if method == "tools/call":
        name = params.get("name")
        args = params.get("arguments") or {}
        if name == "ml_buscar_item":
            out = ml_buscar_item(args.get("termo", ""), args.get("limit", 10))
        elif name == "ml_preco_item":
            out = ml_preco_item(args.get("mlb_id", ""))
        elif name == "ml_sync_ofertas_curadas":
            out = ml_sync_ofertas_curadas(args.get("csv_path"), bool(args.get("dry_run", False)))
        else:
            return {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": f"Tool desconhecida: {name}"}}
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {"content": [{"type": "text", "text": json.dumps(out, ensure_ascii=False)}]},
        }
    return {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": f"Método desconhecido: {method}"}}


class MCPHandler(BaseHTTPRequestHandler):
    def _send_json(self, code: int, payload: dict[str, Any]) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:  # noqa: N802
        if self.path == "/health":
            csv_rows = 0
            if DEFAULT_CSV.is_file():
                with DEFAULT_CSV.open("r", encoding="utf-8-sig", newline="") as fh:
                    csv_rows = sum(1 for _ in csv.DictReader(fh))
            self._send_json(
                200,
                {
                    "status": "ok",
                    "service": "rei-do-fps-ml-mcp",
                    "app_id": ML_APP_ID,
                    "oauth_configured": _oauth_configured(),
                    "csv_path": str(DEFAULT_CSV),
                    "csv_rows": csv_rows,
                    "tools": [t["name"] for t in TOOLS],
                },
            )
            return
        self._send_json(404, {"error": "not found"})

    def do_POST(self) -> None:  # noqa: N802
        if self.path != "/mcp":
            self._send_json(404, {"error": "not found"})
            return
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            msg = json.loads(raw.decode("utf-8"))
        except Exception:
            self._send_json(400, {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Invalid JSON"}})
            return
        self._send_json(200, handle_rpc(msg))

    def log_message(self, fmt: str, *args: Any) -> None:  # noqa: A003
        # Evita logar qualquer header ou eventual segredo
        sys.stderr.write(f"[ml-mcp] {fmt % args}\n")


def main() -> int:
    if len(sys.argv) > 1 and sys.argv[1] == "--sync":
        dry = "--dry-run" in sys.argv
        print(json.dumps(ml_sync_ofertas_curadas(dry_run=dry), ensure_ascii=False, indent=2))
        return 0
    server = ThreadingHTTPServer((BIND_HOST, BIND_PORT), MCPHandler)
    print(f"[ml-mcp] Listening on http://{BIND_HOST}:{BIND_PORT} (app_id={ML_APP_ID}, oauth={_oauth_configured()})")
    server.serve_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
