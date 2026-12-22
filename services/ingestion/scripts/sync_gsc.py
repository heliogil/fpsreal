"""Rotina diária de sincronização do Google Search Console → /app/data/gsc_summary.json.

Lê GSC_CREDENTIALS_FILE (JSON de Service Account root-only chmod 600) e
GSC_SITE_URL (ex.: sc-domain:reidofps.com.br), consulta a Search Console API
(cliques/impressões 7d e 28d + sitemaps indexados/submetidos) usando apenas
httpx + openssl (zero dependências extras) e grava o snapshot JSON esperado por
GET /admin/traffic.

Uso:
    python -m scripts.sync_gsc
"""
from __future__ import annotations

import base64
import datetime as dt
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.parse
from pathlib import Path

import httpx

TOKEN_URI = "https://oauth2.googleapis.com/token"
SCOPE = "https://www.googleapis.com/auth/webmasters.readonly"


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _sign_rs256(message: bytes, private_key_pem: str) -> bytes:
    with tempfile.NamedTemporaryFile("w", suffix=".pem", delete=False) as kf:
        kf.write(private_key_pem)
        key_path = kf.name
    try:
        os.chmod(key_path, 0o600)
        proc = subprocess.run(
            ["openssl", "dgst", "-sha256", "-sign", key_path],
            input=message,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=True,
        )
        return proc.stdout
    finally:
        try:
            os.unlink(key_path)
        except OSError:
            pass


def _get_access_token(creds: dict) -> str:
    now = int(time.time())
    header = _b64url(json.dumps({"alg": "RS256", "typ": "JWT"}).encode())
    payload = _b64url(
        json.dumps(
            {
                "iss": creds["client_email"],
                "scope": SCOPE,
                "aud": creds.get("token_uri") or TOKEN_URI,
                "iat": now,
                "exp": now + 3600,
            }
        ).encode()
    )
    signing_input = f"{header}.{payload}".encode("ascii")
    sig = _b64url(_sign_rs256(signing_input, creds["private_key"]))
    jwt_token = f"{header}.{payload}.{sig}"

    resp = httpx.post(
        creds.get("token_uri") or TOKEN_URI,
        data={
            "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
            "assertion": jwt_token,
        },
        timeout=20.0,
    )
    resp.raise_for_status()
    return resp.json()["access_token"]


def _query_totals(client: httpx.Client, site_url: str, days: int) -> tuple[int, int]:
    # GSC costuma ter lag de ~2 dias
    end = dt.date.today() - dt.timedelta(days=2)
    start = end - dt.timedelta(days=days - 1)
    enc = urllib.parse.quote(site_url, safe="")
    r = client.post(
        f"https://www.googleapis.com/webmasters/v3/sites/{enc}/searchAnalytics/query",
        json={
            "startDate": start.isoformat(),
            "endDate": end.isoformat(),
            "dataState": "all",
        },
        timeout=25.0,
    )
    r.raise_for_status()
    rows = r.json().get("rows") or []
    clicks = int(round(sum(float(x.get("clicks") or 0) for x in rows)))
    impressions = int(round(sum(float(x.get("impressions") or 0) for x in rows)))
    return clicks, impressions


def _query_sitemaps(client: httpx.Client, site_url: str) -> tuple[int | None, int | None]:
    enc = urllib.parse.quote(site_url, safe="")
    r = client.get(
        f"https://www.googleapis.com/webmasters/v3/sites/{enc}/sitemaps",
        timeout=20.0,
    )
    if r.status_code != 200:
        return None, None
    sitemaps = r.json().get("sitemap") or []
    submitted = 0
    indexed = 0
    seen_any = False
    for sm in sitemaps:
        for c in sm.get("contents") or []:
            seen_any = True
            submitted += int(c.get("submitted") or 0)
            indexed += int(c.get("indexed") or 0)
    return (indexed, submitted) if seen_any else (None, None)


def main() -> int:
    creds_path = os.environ.get("GSC_CREDENTIALS_FILE", "").strip()
    creds_raw = os.environ.get("GSC_SERVICE_ACCOUNT_JSON", "").strip()
    site_url = os.environ.get("GSC_SITE_URL", "sc-domain:reidofps.com.br").strip()
    snap_path = Path(os.environ.get("GSC_SNAPSHOT_PATH", "/app/data/gsc_summary.json"))

    if creds_path:
        p = Path(creds_path)
        if not p.is_file():
            print(f"ERRO: GSC_CREDENTIALS_FILE nao encontrado: {creds_path}", file=sys.stderr)
            return 2
        creds = json.loads(p.read_text(encoding="utf-8"))
    elif creds_raw:
        creds = json.loads(creds_raw)
    else:
        print("SKIP: nem GSC_CREDENTIALS_FILE nem GSC_SERVICE_ACCOUNT_JSON configurados.", file=sys.stderr)
        return 3

    token = _get_access_token(creds)
    headers = {"Authorization": f"Bearer {token}"}
    with httpx.Client(headers=headers) as client:
        c7, i7 = _query_totals(client, site_url, 7)
        c28, i28 = _query_totals(client, site_url, 28)
        indexed, discovered = _query_sitemaps(client, site_url)

    payload = {
        "site_url": site_url,
        "clicks_7d": c7,
        "impressions_7d": i7,
        "clicks_28d": c28,
        "impressions_28d": i28,
        "indexed_pages": indexed,
        "discovered_pages": discovered,
        "updated_at": dt.datetime.now(dt.timezone.utc).isoformat(),
    }
    snap_path.parent.mkdir(parents=True, exist_ok=True)
    snap_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"GSC_SYNC_OK site={site_url} 7d={c7}/{i7} 28d={c28}/{i28} indexed={indexed}/{discovered} -> {snap_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
