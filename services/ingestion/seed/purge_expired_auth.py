"""Purge expired magic-link tokens and dead user sessions (LGPD retention / T28).

Usage inside pcb_api (cron, e.g. daily after ACCOUNTS_ENABLED is turned on):
    python -m seed.purge_expired_auth

Safe no-op when Frente 3 tables are not yet migrated.
"""
from __future__ import annotations

import logging
import sys

from seed.run_seed import _connect

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
log = logging.getLogger("pcb.purge_expired_auth")


def purge_expired_auth_rows(cur) -> dict[str, int]:
    """Delete expired ``magic_link_tokens`` and ``user_sessions`` rows.

    Returns counts deleted per table. Checks table existence first so running
    before migration ``e7a2b9c4d10f`` is always safe.
    """
    deleted: dict[str, int] = {"magic_link_tokens": 0, "user_sessions": 0}
    for table in ("magic_link_tokens", "user_sessions"):
        cur.execute("SELECT to_regclass(%s) IS NOT NULL", (f"public.{table}",))
        row = cur.fetchone()
        if not row or not row[0]:
            continue
        cur.execute(f"DELETE FROM {table} WHERE expires_at < now()")
        deleted[table] = max(0, int(cur.rowcount or 0))
    return deleted


def run() -> int:
    conn = _connect()
    try:
        with conn, conn.cursor() as cur:
            deleted = purge_expired_auth_rows(cur)
        log.info(
            "Purge concluido: magic_link_tokens=%d user_sessions=%d",
            deleted["magic_link_tokens"],
            deleted["user_sessions"],
        )
        return 0
    finally:
        conn.close()


if __name__ == "__main__":
    sys.exit(run())
