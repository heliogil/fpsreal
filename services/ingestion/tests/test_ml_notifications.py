"""Contract tests for /ml/notifications (receive-only Mercado Livre webhook)."""
from __future__ import annotations

import os
import uuid

import httpx


def _connect_db():
    dsn = os.environ.get("DATABASE_URL")
    if not dsn:
        return None
    import psycopg2

    return psycopg2.connect(dsn)


def _delete_rows(ids: list[int]) -> None:
    if not ids:
        return
    conn = _connect_db()
    if conn is None:
        return
    conn.autocommit = True
    try:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM ml_notifications WHERE id = ANY(%s)", (ids,))
    finally:
        conn.close()


def _fetch_row(row_id: int) -> dict | None:
    conn = _connect_db()
    if conn is None:
        return None
    import psycopg2.extras

    try:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                "SELECT id, ml_id, topic, resource, user_id, application_id, "
                "attempts, sent_at, payload, raw_body, headers, received_at "
                "FROM ml_notifications WHERE id = %s",
                (row_id,),
            )
            row = cur.fetchone()
            return dict(row) if row else None
    finally:
        conn.close()


def test_ml_notifications_get_health(client: httpx.Client) -> None:
    resp = client.get("/ml/notifications")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["mode"] == "receive-only"


def test_ml_notifications_post_persists_and_allows_retries(client: httpx.Client) -> None:
    created_ids: list[int] = []
    ml_id = f"pytest-{uuid.uuid4().hex[:12]}"
    payload_v1 = {
        "_id": ml_id,
        "topic": "items",
        "resource": "/items/MLB1234567890",
        "user_id": 123456789,
        "application_id": 6655026386203438,
        "attempts": 1,
        "sent": "2026-12-26T22:00:00.000Z",
        "received": "2026-12-26T22:00:00.100Z",
    }
    payload_v2 = {**payload_v1, "attempts": 2}

    try:
        r1 = client.post(
            "/ml/notifications",
            json=payload_v1,
            headers={"X-Pytest-Probe": "1", "Authorization": "Bearer secret-should-redact"},
        )
        assert r1.status_code == 200
        b1 = r1.json()
        assert b1["ok"] is True
        assert isinstance(b1["id"], int)
        created_ids.append(b1["id"])

        r2 = client.post("/ml/notifications", json=payload_v2)
        assert r2.status_code == 200
        b2 = r2.json()
        assert b2["ok"] is True
        assert b2["id"] != b1["id"]
        created_ids.append(b2["id"])

        row1 = _fetch_row(b1["id"])
        row2 = _fetch_row(b2["id"])
        if row1 is not None and row2 is not None:
            assert row1["ml_id"] == ml_id
            assert row1["topic"] == "items"
            assert row1["resource"] == "/items/MLB1234567890"
            assert row1["application_id"] == 6655026386203438
            assert row1["attempts"] == 1
            assert row1["received_at"] is not None
            assert row1["headers"].get("x-pytest-probe") == "1"
            assert row1["headers"].get("authorization") == "[redacted]"
            assert row2["ml_id"] == ml_id
            assert row2["attempts"] == 2
    finally:
        _delete_rows(created_ids)


def test_ml_notifications_post_malformed_json_still_persists(client: httpx.Client) -> None:
    created_ids: list[int] = []
    raw = "not-json-body-{broken"
    try:
        resp = client.post(
            "/ml/notifications",
            content=raw,
            headers={"Content-Type": "text/plain"},
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["ok"] is True
        created_ids.append(body["id"])

        row = _fetch_row(body["id"])
        if row is not None:
            assert row["payload"] is None
            assert row["raw_body"] == raw
            assert row["topic"] is None
    finally:
        _delete_rows(created_ids)
