"""Testes de aceite do servidor MCP Mercado Livre (sem scraping)."""
from __future__ import annotations

import csv
import tempfile
from pathlib import Path

import server as ml_mcp


def test_ml_sync_preserves_affiliate_links_byte_for_byte():
    with tempfile.TemporaryDirectory() as td:
        csv_file = Path(td) / "ml_curated.csv"
        original_rows = [
            ("CPU", "cpu-r5-5600", "MLB11111111", "AMD Ryzen 5 5600", "887.32", "verde", "https://meli.la/1zVdUpm"),
            ("GPU", "gpu-rtx-4060", "MLB22222222", "GeForce RTX 4060", "3199.36", "verde", "https://meli.la/2h4aU7X"),
            ("PSU", "psu-mag-bn65a", "MLB33333333", "MSI MAG A650BN", "322.21", "verde", "https://meli.la/2XpyJbv"),
        ]
        with csv_file.open("w", encoding="utf-8", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(["categoria", "sku", "mlb_id", "produto", "preco_vista", "vendedor_reputacao", "link_afiliado"])
            w.writerows(original_rows)

        fake_api = {
            "MLB11111111": {"ok": True, "available": True, "price_brl": 849.90},
            "MLB22222222": {"ok": True, "available": False, "price_brl": 3199.36},
            "MLB33333333": {"ok": True, "available": True, "price_brl": 322.21},
        }
        old_backup = ml_mcp.BACKUP_DIR
        old_log = ml_mcp.LOG_FILE
        ml_mcp.BACKUP_DIR = Path(td) / "backups"
        ml_mcp.LOG_FILE = Path(td) / "sync.jsonl"
        try:
            res = ml_mcp.ml_sync_ofertas_curadas(
                csv_path=str(csv_file),
                dry_run=False,
                price_fetcher=lambda mid: fake_api[mid],
            )
        finally:
            ml_mcp.BACKUP_DIR = old_backup
            ml_mcp.LOG_FILE = old_log

        assert res["ok"] is True
        assert res["updated"] == 1
        assert res["unavailable"] == 1
        assert res["links_preserved_byte_for_byte"] is True
        assert res["links_sha256_before"] == res["links_sha256_after"]
        assert res["backup_path"] and Path(res["backup_path"]).is_file()

        with csv_file.open("r", encoding="utf-8", newline="") as fh:
            after = list(csv.DictReader(fh))
        assert after[0]["preco_vista"] == "849.90"
        assert after[0]["link_afiliado"] == "https://meli.la/1zVdUpm"
        assert after[1]["link_afiliado"] == "https://meli.la/2h4aU7X"
        assert after[2]["link_afiliado"] == "https://meli.la/2XpyJbv"
        print("OK test_ml_sync_preserves_affiliate_links_byte_for_byte")


if __name__ == "__main__":
    test_ml_sync_preserves_affiliate_links_byte_for_byte()
