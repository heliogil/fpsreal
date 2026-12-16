"""Dispatch Brevo e-mail alerts when a real offer hits a subscriber's target price.

Usage inside pcb_api (cron after seed.sync_prices):
    python -m seed.dispatch_alerts

Never fires on 'amostra' (demo) offers — only real merchants (kabum,
mercadolivre, etc.). Marks triggered alerts inactive so each user is emailed
once per target.
"""
from __future__ import annotations

import logging
import os
import sys

import httpx

from seed.run_seed import _connect

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
log = logging.getLogger("pcb.dispatch_alerts")


def _send_brevo(api_key: str, sender_email: str, to_email: str, subject: str, body: str) -> bool:
    try:
        r = httpx.post(
            "https://api.brevo.com/v3/smtp/email",
            headers={"api-key": api_key, "content-type": "application/json"},
            json={
                "sender": {"name": "Rei do FPS", "email": sender_email},
                "to": [{"email": to_email}],
                "subject": subject,
                "textContent": body,
            },
            timeout=10.0,
        )
        return r.status_code < 300
    except Exception as exc:
        log.warning("Brevo send failed: %s", exc)
        return False


def run() -> int:
    api_key = os.environ.get("BREVO_API_KEY", "").strip()
    sender = os.environ.get("CONTACT_EMAIL", "").strip()
    if not api_key or not sender:
        log.info("BREVO_API_KEY ou CONTACT_EMAIL ausentes; nada a disparar.")
        return 0

    conn = _connect()
    try:
        with conn, conn.cursor() as cur:
            cur.execute("SELECT to_regclass('public.price_alerts') IS NOT NULL")
            if not cur.fetchone()[0]:
                return 0

            cur.execute(
                """
                SELECT a.id, a.email, a.target_price_brl, p.name, o.id AS offer_id,
                       o.price_brl, m.name AS merchant_name
                FROM price_alerts a
                JOIN products p ON p.id = a.product_id
                JOIN variants v ON v.product_id = p.id
                JOIN offers o ON o.variant_id = v.id
                JOIN merchants m ON m.id = o.merchant_id
                WHERE a.is_active
                  AND o.is_available
                  AND m.slug <> 'amostra'
                  AND (a.target_price_brl IS NULL OR o.price_brl <= a.target_price_brl)
                ORDER BY o.price_brl ASC
                """
            )
            rows = cur.fetchall()
            sent_ids: set[int] = set()
            for aid, email, target, prod_name, offer_id, price, merchant in rows:
                if aid in sent_ids:
                    continue
                price_f = float(price)
                subject = f"[Rei do FPS] {prod_name} por R$ {price_f:,.2f} na {merchant}"
                body = (
                    f"Boa notícia!\n\n"
                    f"A peça que você acompanhou ({prod_name}) apareceu por R$ {price_f:,.2f} na {merchant}.\n"
                    f"Link direto: https://reidofps.com.br/go/{offer_id}\n\n"
                    f"— Rei do FPS (reidofps.com.br)"
                )
                if _send_brevo(api_key, sender, email, subject, body):
                    cur.execute("UPDATE price_alerts SET is_active = false WHERE id = %s", (aid,))
                    sent_ids.add(aid)

            log.info("Alertas disparados: %d", len(sent_ids))
        return 0
    finally:
        conn.close()


if __name__ == "__main__":
    sys.exit(run())
