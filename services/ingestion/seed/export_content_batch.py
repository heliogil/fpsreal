"""Export weekly content batch JSON for sox-video-studio (Remotion 4).

Usage inside pcb_api:
    python -m seed.export_content_batch --out /tmp/lote-semana.json

Combines:
- P0 urgent items from the 8 foreign hardware YouTube RSS channels
- Top R$/FPS GPUs from the live database
- Approved community clips ready for credit
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from typing import Optional

import httpx

from seed.radar_pautas import CHANNELS, _fetch_channel
from seed.run_seed import _connect


def build_batch(days: int = 7) -> dict:
    cutoff = dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=days)
    radar_items = []
    with httpx.Client(headers={"User-Agent": "ReiDoFPS-Batch/1.0"}) as client:
        for name, cid, focus in CHANNELS:
            radar_items.extend(_fetch_channel(client, name, cid, focus, cutoff))

    p0 = [
        {
            "type": "radar_p0",
            "priority": "P0",
            "channel": it.channel,
            "title": it.title,
            "url": it.url,
            "published": it.published.isoformat(),
            "cta_url": "https://reidofps.com.br/wizard?utm_source=youtube&utm_medium=shorts",
        }
        for it in radar_items
        if it.priority == "P0"
    ][:5]

    anomalies = []
    clips = []
    conn = _connect()
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                WITH ref_cpu AS (SELECT id FROM products WHERE sku = 'cpu-r7-9800x3d' LIMIT 1),
                best_price AS (
                  SELECT v.product_id, MIN(o.price_brl) AS price_brl, MIN(m.slug) AS merchant
                  FROM offers o JOIN variants v ON v.id = o.variant_id
                  JOIN merchants m ON m.id = o.merchant_id
                  WHERE o.is_available AND o.price_brl > 0 GROUP BY v.product_id
                )
                SELECT p.sku, p.name, bp.price_brl, bp.merchant, ROUND(AVG(f.fps_estimate)::numeric, 1)
                FROM products p
                JOIN best_price bp ON bp.product_id = p.id
                JOIN fps_estimates f ON f.gpu_id = p.id
                JOIN ref_cpu rc ON f.cpu_id = rc.id
                WHERE p.category = 'gpu' AND f.resolution = '1080p' AND f.preset = 'high'
                GROUP BY p.sku, p.name, bp.price_brl, bp.merchant
                ORDER BY (AVG(f.fps_estimate) / bp.price_brl) DESC LIMIT 5
                """
            )
            for sku, name, price, merchant, avg_fps in cur.fetchall():
                pf, ff = float(price), float(avg_fps)
                anomalies.append({
                    "type": "fps_per_brl",
                    "sku": sku,
                    "name": name,
                    "price_brl": pf,
                    "merchant": merchant,
                    "avg_fps_1080p": ff,
                    "fps_per_1k": round((ff / pf) * 1000.0, 1) if pf > 0 else 0.0,
                    "hook_0_3s": f"{name}: {ff:.0f} FPS por R$ {pf:,.0f} — vale a pena?",
                    "cta_url": "https://reidofps.com.br/pecas?utm_source=youtube&utm_medium=shorts",
                })

            cur.execute("SELECT to_regclass('public.community_clips') IS NOT NULL")
            if cur.fetchone()[0]:
                cur.execute(
                    "SELECT id, video_url, game_slug, cpu_name, gpu_name, resolution, avg_fps, handle "
                    "FROM community_clips WHERE status = 'approved' ORDER BY created_at DESC LIMIT 10"
                )
                for cid, url, game, cpu, gpu, res, fps, handle in cur.fetchall():
                    clips.append({
                        "id": cid, "video_url": url, "game_slug": game,
                        "cpu_name": cpu, "gpu_name": gpu, "resolution": res,
                        "avg_fps": fps, "credit_handle": handle,
                    })
    finally:
        conn.close()

    return {
        "generated_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "safe_zone_9x16": {"x_max": 780, "y_bottom_safe": 840},
        "safe_zone_4x5_px": 104,
        "p0_fura_fila": p0,
        "top_anomalies": anomalies,
        "approved_community_clips": clips,
    }


def main(argv: Optional[list[str]] = None) -> int:
    ap = argparse.ArgumentParser(description="Exporta lote JSON semanal para sox-video-studio")
    ap.add_argument("--days", type=int, default=7)
    ap.add_argument("--out", default="")
    args = ap.parse_args(argv)
    payload = json.dumps(build_batch(args.days), ensure_ascii=False, indent=2)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(payload)
    else:
        print(payload)
    return 0


if __name__ == "__main__":
    sys.exit(main())
