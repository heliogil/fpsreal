"""Radar de Pautas Gringas via YouTube RSS oficial (custo R$ 0, zero API key).

Uso dentro de pcb_api:
    python -m seed.radar_pautas            # últimos 14 dias -> stdout
    python -m seed.radar_pautas --days 7   # janela customizada
    python -m seed.radar_pautas --out /tmp/fila-radar.md

Classifica automaticamente os vídeos recentes dos maiores canais gringos de
hardware em P0 (FURAR FILA), P1 (ESTA SEMANA) e P2 (EVERGREEN), colocando P0
no topo da fila de produção.
"""
from __future__ import annotations

import argparse
import datetime as dt
import logging
import re
import sys
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from typing import Optional

import httpx

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
log = logging.getLogger("pcb.radar_pautas")

CHANNELS: list[tuple[str, str, str]] = [
    ("Gamers Nexus", "UChIs72whgZI9w6d6FhwGGHA", "térmica, gabinetes, alertas/falhas"),
    ("Hardware Unboxed", "UCI8iQa1hv7oV_Z8D35vVuSg", "custo/frame, GPUs, CPUs, VRAM"),
    ("Zach's Tech Turf", "UCBS1NUWY7oC6FFHaXQy4zAA", "builds orçamento, combos, Shorts"),
    ("PC Builder", "UC0uAeNHLLuAovOTHI-aOZiQ", "otimização de build, gargalo"),
    ("Daniel Owen", "UC_ozUuauyPf1CgXztIWTOGA", "duelos GPU vs, upgrades"),
    ("JayzTwoCents", "UCkWQ0gDrqOCarmUKmppD7GQ", "montagem, folga física, fontes"),
    ("Linus Tech Tips", "UCXuqSBlHAE6Xw-yeJA0Tunw", "lançamentos macro e mitos"),
    ("Optimum Tech", "UCRYOj4DmyxhBVrdvbsUwmAA", "gabinetes compactos, airflow"),
]

_P0_RE = re.compile(
    r"\b(rtx\s*50\d\d|rx\s*90\d\d|ryzen\s*9\d\d\d|launch|review|warning|recall|"
    r"melt|burning|scam|price\s*drop|msrp|driver|do\s+not\s+buy|don'?t\s+buy|stop\s+buying)\b",
    re.I,
)
_P1_RE = re.compile(
    r"\b(vs\.?|benchmark|vram|bottleneck|budget|best\s+gpu|best\s+cpu|build|"
    r"upgrade|airflow|case|cooler|psu|fps|1080p|1440p|4k)\b",
    re.I,
)

_ATOM_NS = {"atom": "http://www.w3.org/2005/Atom"}


@dataclass(frozen=True)
class RadarItem:
    priority: str  # P0 | P1 | P2
    channel: str
    focus: str
    published: dt.datetime
    title: str
    url: str


def classify_priority(title: str) -> str:
    if _P0_RE.search(title):
        return "P0"
    if _P1_RE.search(title):
        return "P1"
    return "P2"


def _fetch_channel(
    client: httpx.Client, name: str, cid: str, focus: str, cutoff: dt.datetime
) -> list[RadarItem]:
    url = f"https://www.youtube.com/feeds/videos.xml?channel_id={cid}"
    try:
        r = client.get(url, timeout=12.0)
        r.raise_for_status()
        root = ET.fromstring(r.text)
    except Exception as exc:
        log.warning("Radar: falha lendo %s (%s): %s", name, cid, exc)
        return []

    items: list[RadarItem] = []
    for entry in root.findall("atom:entry", _ATOM_NS):
        title_el = entry.find("atom:title", _ATOM_NS)
        pub_el = entry.find("atom:published", _ATOM_NS)
        link_el = entry.find("atom:link", _ATOM_NS)
        if title_el is None or pub_el is None or link_el is None:
            continue
        title = (title_el.text or "").strip()
        href = link_el.attrib.get("href", "")
        try:
            pub = dt.datetime.fromisoformat((pub_el.text or "").replace("Z", "+00:00"))
        except ValueError:
            continue
        if pub < cutoff:
            continue
        items.append(
            RadarItem(
                priority=classify_priority(title),
                channel=name,
                focus=focus,
                published=pub,
                title=title,
                url=href,
            )
        )
    return items


def build_markdown(items: list[RadarItem], days: int) -> str:
    now_str = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    order = {"P0": 0, "P1": 1, "P2": 2}
    ranked = sorted(items, key=lambda x: (order[x.priority], -x.published.timestamp()))

    lines = [
        f"# Fila do Radar Gringo (últimos {days} dias)",
        f"_Gerado em {now_str} · P0 fura a fila do estoque evergreen._",
        "",
    ]
    for tier, label in (
        ("P0", "🚨 P0 — FURAR FILA (lançamentos, alertas, quedas de preço)"),
        ("P1", "⚡ P1 — ESTA SEMANA (comparativos /vs, VRAM, gargalo, builds)"),
        ("P2", "📚 P2 — ESTOQUE / REFERÊNCIA"),
    ):
        sub = [x for x in ranked if x.priority == tier]
        lines.append(f"## {label} ({len(sub)})")
        if not sub:
            lines.append("_Nenhum item nesta janela._")
        for it in sub:
            d = it.published.strftime("%d/%m")
            lines.append(
                f"- **[{d}] {it.channel}** ({it.focus}): [{it.title}]({it.url})"
            )
        lines.append("")
    return "\n".join(lines)


def main(argv: Optional[list[str]] = None) -> int:
    ap = argparse.ArgumentParser(description="Radar de pautas gringas via YouTube RSS")
    ap.add_argument("--days", type=int, default=14, help="Janela em dias (padrão: 14)")
    ap.add_argument("--out", default="", help="Arquivo Markdown de saída (opcional)")
    args = ap.parse_args(argv)

    cutoff = dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=args.days)
    all_items: list[RadarItem] = []
    with httpx.Client(headers={"User-Agent": "ReiDoFPS-Radar/1.0"}) as client:
        for name, cid, focus in CHANNELS:
            all_items.extend(_fetch_channel(client, name, cid, focus, cutoff))

    md = build_markdown(all_items, args.days)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(md)
        log.info("Fila gravada em %s (%d itens).", args.out, len(all_items))
    else:
        print(md)
    return 0


if __name__ == "__main__":
    sys.exit(main())
