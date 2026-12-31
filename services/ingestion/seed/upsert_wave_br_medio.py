"""Upsert idempotente da Onda Brasileiro Medio (sem tocar SKUs nao relacionados).

    python -m seed.upsert_wave_br_medio            # simulacao
    python -m seed.upsert_wave_br_medio --apply    # grava em uma transacao

- Cria/completa apenas os 18 GPUs (17 novos + gpu-arc-b580) e as 4 APUs.
- Verifica (sem sobrescrever) os 3 GPUs ja completos (rx-6600, rx-7600, rtx-4060).
- Garante variant padrao, performance_index (gaming_1080p) e fps_estimates
  com a mesma formula de gargalo (`estimate_fps`) do restante do catalogo.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from seed.catalog_data import CPUS, build_products
from seed.performance_data import (
    ANCHOR_GPU_SKU,
    BOTTLENECK_NOTE,
    GAME_CALIBRATION,
    GAMES,
    PERF_CONFIDENCE,
    PERF_SOURCE,
    PERF_SOURCE_DATE,
    PERF_SOURCE_URL,
    RES_CALIBRATION_NOTE,
    RES_SCALE,
    _cpu_factor_and_sources,
    estimate_fps,
)
from seed.run_seed import _connect

DATASET_PATH = Path(__file__).resolve().parent / "gpu_calibration_dataset.json"

WAVE_GPUS_UPSERT = (
    "gpu-rx-6700-xt",
    "gpu-rx-6650-xt",
    "gpu-rx-6600-xt",
    "gpu-rtx-3050-8gb",
    "gpu-rtx-3050-6gb",
    "gpu-gtx-1660-super",
    "gpu-arc-b580",
    "gpu-arc-b570",
    "gpu-arc-a770-16gb",
    "gpu-arc-a750",
    "gpu-arc-a580",
    "gpu-rx-5500-xt-8gb",
    "gpu-rx-580-2304sp",
    "gpu-rx-580-2048sp",
    "gpu-gtx-1650-super",
    "gpu-gtx-1060-6gb",
    "gpu-rx-570",
    "gpu-gtx-1650",
)
WAVE_GPUS_EXISTING_VERIFY = ("gpu-rx-6600", "gpu-rx-7600", "gpu-rtx-4060")
WAVE_APUS_UPSERT = ("cpu-r7-8700g", "cpu-r5-8600g", "cpu-r7-5700g", "cpu-r5-5600g")


def main() -> int:
    apply = "--apply" in sys.argv
    ds = json.loads(DATASET_PATH.read_text(encoding="utf-8"))
    by_sku = {p["sku"]: p for p in build_products()}
    cpu_tier = {row[0]: row[-1] for row in CPUS}

    con = _connect()
    con.autocommit = False
    try:
        cur = con.cursor()
        cur.execute("SELECT id, (specs->>'fps_1080p_agg')::float FROM products WHERE sku=%s", (ANCHOR_GPU_SKU,))
        anchor_row = cur.fetchone()
        if not anchor_row or not anchor_row[1]:
            raise RuntimeError(f"Ancora {ANCHOR_GPU_SKU} ausente no banco")
        anchor_id, anchor_agg = anchor_row[0], float(anchor_row[1])

        gpu_ids: dict[str, tuple[int, float]] = {}
        for sku in WAVE_GPUS_EXISTING_VERIFY:
            cur.execute("SELECT id, (specs->>'fps_1080p_agg')::float FROM products WHERE sku=%s", (sku,))
            row = cur.fetchone()
            print(f"[VERIFY] {sku}: {'OK agg=' + str(row[1]) if row and row[1] else 'MISSING'}")

        for sku in WAVE_GPUS_UPSERT:
            p = by_sku[sku]
            meta = ds["gpus"][sku]
            specs = dict(p["specs"])
            specs["fps_grade"] = meta["grade"]
            specs["fps_source_bench"] = meta["source_bench"]
            cur.execute("SELECT id FROM products WHERE sku=%s", (sku,))
            exists = cur.fetchone()
            cur.execute(
                """INSERT INTO products (sku, name, category, brand, specs, is_active, updated_at)
                   VALUES (%s, %s, 'gpu', %s, %s::jsonb, true, NOW())
                   ON CONFLICT (sku) DO UPDATE SET name=EXCLUDED.name, brand=EXCLUDED.brand,
                     specs=EXCLUDED.specs, is_active=true, updated_at=NOW()
                   RETURNING id""",
                (sku, p["name"], p["brand"], json.dumps(specs)),
            )
            pid = cur.fetchone()[0]
            gpu_ids[sku] = (pid, float(specs["fps_1080p_agg"]))
            vname = f"{p['name']} (padrão)"
            cur.execute(
                """INSERT INTO variants (product_id, variant_name, is_active)
                   SELECT %s, %s, true WHERE NOT EXISTS
                     (SELECT 1 FROM variants WHERE product_id=%s AND variant_name=%s)""",
                (pid, vname, pid, vname),
            )
            # performance_index gaming_1080p
            idx_val = round(float(specs["fps_1080p_agg"]) / anchor_agg * 100.0, 2)
            bench_url = ds["benches"][meta["source_bench"]]["url"]
            cur.execute(
                """INSERT INTO performance_index
                     (product_id, benchmark_type, index_value, anchor_product_id, source, source_url, source_date, confidence, notes)
                   VALUES (%s, 'gaming_1080p', %s, %s, %s, %s, %s, %s, %s)
                   ON CONFLICT (product_id, benchmark_type) DO UPDATE SET
                     index_value=EXCLUDED.index_value, source=EXCLUDED.source,
                     source_url=EXCLUDED.source_url, confidence=EXCLUDED.confidence,
                     notes=EXCLUDED.notes, updated_at=NOW()""",
                (
                    pid,
                    idx_val,
                    anchor_id,
                    f"{PERF_SOURCE} [wave=brasileiro_medio grade={meta['grade']}]",
                    bench_url,
                    PERF_SOURCE_DATE,
                    {"A": PERF_CONFIDENCE, "B": 0.78, "C": 0.60}.get(meta["grade"], 0.60),
                    meta.get("notes") or f"Calibrado via {meta['source_bench']} (grau {meta['grade']}).",
                ),
            )
            print(f"[GPU {'UPD' if exists else 'NEW'}] {sku:20s} agg={specs['fps_1080p_agg']:>2} grade={meta['grade']} idx={idx_val}")

        # APUs (igpu_fps_1080p_agg em campo proprio, distinto de GPU dedicada)
        for sku in WAVE_APUS_UPSERT:
            p = by_sku[sku]
            meta = ds["apus"][sku]
            specs = dict(p["specs"])
            specs["igpu_fps_grade"] = meta["grade"]
            specs["igpu_fps_source"] = meta["source"]
            cur.execute("SELECT id FROM products WHERE sku=%s", (sku,))
            exists = cur.fetchone()
            cur.execute(
                """INSERT INTO products (sku, name, category, brand, specs, is_active, updated_at)
                   VALUES (%s, %s, 'cpu', %s, %s::jsonb, true, NOW())
                   ON CONFLICT (sku) DO UPDATE SET name=EXCLUDED.name, brand=EXCLUDED.brand,
                     specs=EXCLUDED.specs, is_active=true, updated_at=NOW()
                   RETURNING id""",
                (sku, p["name"], p["brand"], json.dumps(specs)),
            )
            pid = cur.fetchone()[0]
            vname = f"{p['name']} (padrão)"
            cur.execute(
                """INSERT INTO variants (product_id, variant_name, is_active)
                   SELECT %s, %s, true WHERE NOT EXISTS
                     (SELECT 1 FROM variants WHERE product_id=%s AND variant_name=%s)""",
                (pid, vname, pid, vname),
            )
            print(f"[APU {'UPD' if exists else 'NEW'}] {sku:20s} igpu={specs['igpu_name']} igpu_agg={specs['igpu_fps_1080p_agg']} grade={meta['grade']}")

        # fps_estimates para as 18 GPUs novas/completadas x CPUs do catalogo com tier conhecido
        cur.execute("SELECT id, sku FROM products WHERE category='cpu' AND is_active")
        cpus_in_db = [(cid, csku) for cid, csku in cur.fetchall() if csku in cpu_tier]
        fps_upserts = 0
        for gsku, (gid, gagg) in gpu_ids.items():
            for game_slug, demand, cap in GAMES:
                cal_note, game_band_delta = GAME_CALIBRATION.get(
                    game_slug, ("per-game demand: heuristic prior pending real-data calibration", 0)
                )
                for cid, csku in cpus_in_db:
                    c_factor, c_sources, c_band_delta = _cpu_factor_and_sources(csku, cpu_tier[csku])
                    for res, (res_mult, base_band) in RES_SCALE.items():
                        band = base_band + game_band_delta + c_band_delta
                        fps = round(estimate_fps(gagg, anchor_agg, demand, c_factor, res_mult, cap), 1)
                        fps_low = round(fps * (1 - band / 100.0), 1)
                        res_note = RES_CALIBRATION_NOTE.get(res)
                        sources = [PERF_SOURCE_URL, BOTTLENECK_NOTE, cal_note] + c_sources + ([res_note] if res_note else [])
                        cur.execute(
                            """INSERT INTO fps_estimates
                                 (cpu_id, gpu_id, game_slug, resolution, preset, fps_estimate, fps_low_1pct,
                                  confidence_band_pct, method, sources, is_crowdsourced)
                               VALUES (%s, %s, %s, %s, 'high', %s, %s, %s, 'anchor_scale', %s::jsonb, false)
                               ON CONFLICT (cpu_id, gpu_id, game_slug, resolution, preset) DO UPDATE SET
                                 fps_estimate=EXCLUDED.fps_estimate, fps_low_1pct=EXCLUDED.fps_low_1pct,
                                 confidence_band_pct=EXCLUDED.confidence_band_pct, sources=EXCLUDED.sources,
                                 updated_at=NOW()""",
                            (cid, gid, game_slug, res, fps, fps_low, band, json.dumps(sources)),
                        )
                        fps_upserts += 1

        print(f"fps_estimates gravados/atualizados: {fps_upserts} ({len(gpu_ids)} GPUs x {len(cpus_in_db)} CPUs x {len(GAMES)} jogos x {len(RES_SCALE)} res)")
        if apply:
            con.commit()
            print("COMMIT OK")
        else:
            con.rollback()
            print("SIMULACAO — nada gravado (use --apply)")
        return 0
    except Exception:
        con.rollback()
        raise
    finally:
        con.close()


if __name__ == "__main__":
    raise SystemExit(main())
