"""Match active upgrade_plans against real catalog offers AND Radar Telegram alerts.

Usage inside pcb_api (cron after seed.sync_prices):
    python -m seed.match_upgrade_plans

Guarantees:
- Never fires on 'amostra' (demo) offers.
- Anti-spam: at most 1 alert per plan per price drop (new price must be <= target
  AND strictly lower than last_alerted_price_brl).
- Always writes the alert to ``upgrade_plan_alerts`` so the user's "minhas peças"
  panel works even when no transactional e-mail provider is configured.
- Sends e-mail via existing Brevo integration ONLY when the user has separate
  alert consent (``consent_alerts_at IS NOT NULL``) and Brevo env vars are set.
  Every e-mail includes a 1-click unsubscribe URL + List-Unsubscribe header.
"""
from __future__ import annotations

import logging
import sys
from dataclasses import dataclass
from typing import Optional

from accounts_core import (
    is_accounts_enabled,
    is_email_provider_configured,
    public_base_url,
    send_brevo_email,
    should_alert,
)
from seed.run_seed import _connect

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
log = logging.getLogger("pcb.match_upgrade_plans")


@dataclass
class CandidateMatch:
    source: str  # 'catalog' | 'radar_telegram'
    source_ref: str
    price_brl: float
    offer_id: Optional[int]
    offer_url: Optional[str]
    merchant_name: str


def pick_best_candidate(candidates: list[CandidateMatch]) -> Optional[CandidateMatch]:
    valid = [c for c in candidates if c.price_brl > 0]
    if not valid:
        return None
    return min(valid, key=lambda c: c.price_brl)


def _fetch_catalog_best_by_product(cur) -> dict[int, CandidateMatch]:
    cur.execute(
        """
        SELECT v.product_id, o.id AS offer_id, o.price_brl, m.name AS merchant_name
        FROM variants v
        JOIN offers o ON o.variant_id = v.id
        JOIN merchants m ON m.id = o.merchant_id
        WHERE o.is_available
          AND o.price_brl > 0
          AND m.slug <> 'amostra'
        ORDER BY v.product_id, o.price_brl ASC
        """
    )
    out: dict[int, CandidateMatch] = {}
    for pid, offer_id, price, merchant in cur.fetchall():
        if pid not in out:
            out[pid] = CandidateMatch(
                source="catalog",
                source_ref=f"offer:{offer_id}",
                price_brl=float(price),
                offer_id=int(offer_id),
                offer_url=f"{public_base_url()}/go/{offer_id}",
                merchant_name=str(merchant or "Loja parceira"),
            )
    return out


def _fetch_radar_best_by_sku(cur) -> dict[str, CandidateMatch]:
    cur.execute("SELECT to_regclass('public.radar_telegram_alerts') IS NOT NULL")
    if not cur.fetchone()[0]:
        return {}
    cur.execute(
        """
        SELECT id, sku, preco_post, url_post, loja
        FROM radar_telegram_alerts
        WHERE preco_post IS NOT NULL
          AND preco_post > 0
          AND criado_em >= now() - interval '7 days'
        ORDER BY sku, preco_post ASC
        """
    )
    out: dict[str, CandidateMatch] = {}
    for rid, sku, price, url_post, loja in cur.fetchall():
        if sku not in out:
            out[sku] = CandidateMatch(
                source="radar_telegram",
                source_ref=f"radar:{rid}",
                price_brl=float(price),
                offer_id=None,
                offer_url=str(url_post or ""),
                merchant_name=str(loja or "Radar Telegram"),
            )
    return out


def run() -> int:
    if not is_accounts_enabled():
        log.info("ACCOUNTS_ENABLED está desligado; matcher não executado.")
        return 0

    conn = _connect()
    try:
        with conn, conn.cursor() as cur:
            cur.execute("SELECT to_regclass('public.upgrade_plans') IS NOT NULL")
            if not cur.fetchone()[0]:
                log.info("Tabela upgrade_plans ainda não existe; nada a fazer.")
                return 0

            catalog_map = _fetch_catalog_best_by_product(cur)
            radar_map = _fetch_radar_best_by_sku(cur)
            email_ready = is_email_provider_configured()

            cur.execute(
                """
                SELECT pl.id, pl.user_id, pl.product_id, p.sku, p.name,
                       pl.target_price_brl, pl.last_alerted_price_brl,
                       u.email, u.consent_alerts_at, u.unsubscribe_token
                FROM upgrade_plans pl
                JOIN products p ON p.id = pl.product_id
                JOIN user_accounts u ON u.id = pl.user_id
                WHERE pl.is_active
                """
            )
            plans = cur.fetchall()
            created = 0
            emailed = 0

            for (
                plan_id,
                user_id,
                product_id,
                sku,
                prod_name,
                target_price,
                last_alerted,
                email,
                consent_alerts_at,
                unsub_token,
            ) in plans:
                candidates: list[CandidateMatch] = []
                if product_id in catalog_map:
                    candidates.append(catalog_map[product_id])
                if sku in radar_map:
                    candidates.append(radar_map[sku])

                best = pick_best_candidate(candidates)
                if best is None:
                    continue

                target_f = float(target_price)
                last_f = float(last_alerted) if last_alerted is not None else None
                if not should_alert(best.price_brl, target_f, last_f):
                    continue

                if consent_alerts_at is None:
                    email_status = "skipped_no_consent"
                elif not email_ready:
                    email_status = "skipped_no_provider"
                else:
                    unsub_url = f"{public_base_url()}/api/accounts/unsubscribe/{unsub_token}"
                    subject = (
                        f"[Rei do FPS] {prod_name} baixou para "
                        f"R$ {best.price_brl:,.2f} ({best.merchant_name})"
                    )
                    body = (
                        f"Sua peça-alvo atingiu o preço que você definiu!\n\n"
                        f"Peça: {prod_name}\n"
                        f"Preço encontrado: R$ {best.price_brl:,.2f} (seu alvo: R$ {target_f:,.2f})\n"
                        f"Origem: {best.merchant_name}\n"
                        f"Link: {best.offer_url}\n\n"
                        f"Ver todos os seus alertas: {public_base_url()}/minhas-pecas\n\n"
                        f"Cancelar alertas por e-mail em 1 clique:\n{unsub_url}\n\n"
                        f"— Rei do FPS"
                    )
                    email_status = send_brevo_email(
                        to_email=email,
                        subject=subject,
                        text_body=body,
                        unsubscribe_url=unsub_url,
                    )
                    if email_status == "sent":
                        emailed += 1

                cur.execute(
                    """
                    INSERT INTO upgrade_plan_alerts
                      (plan_id, user_id, source, source_ref, offer_id, offer_url,
                       merchant_name, price_brl, email_status, emailed_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s,
                            CASE WHEN %s = 'sent' THEN now() ELSE NULL END)
                    """,
                    (
                        plan_id,
                        user_id,
                        best.source,
                        best.source_ref,
                        best.offer_id,
                        best.offer_url,
                        best.merchant_name,
                        best.price_brl,
                        email_status,
                        email_status,
                    ),
                )
                cur.execute(
                    """
                    UPDATE upgrade_plans
                    SET last_alerted_price_brl = %s,
                        last_alerted_at = now(),
                        updated_at = now()
                    WHERE id = %s
                    """,
                    (best.price_brl, plan_id),
                )
                created += 1

            log.info(
                "Planos verificados: %d | novos alertas: %d | e-mails enviados: %d | email_ready=%s",
                len(plans),
                created,
                emailed,
                email_ready,
            )
        return 0
    finally:
        conn.close()


if __name__ == "__main__":
    sys.exit(run())
