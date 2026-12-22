"""Extrator JSON-LD generico de pagina de produto com fallback HTML declarativo.

Prioriza blocos ``<script type="application/ld+json">`` (schema.org ``Product`` /
``Offer`` / ``AggregateOffer``) porque mudam muito menos que o HTML visual.
Seletor HTML e usado apenas como reserva e deve ser declarado pelo adaptador.
"""
from __future__ import annotations

import html as html_lib
import json
import re
from dataclasses import dataclass
from typing import Any, Optional

try:
    from lxml import html as lxml_html
except Exception:  # pragma: no cover - fallback puro stdlib se lxml nao existir
    lxml_html = None

_JSONLD_SCRIPT_RE = re.compile(
    r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>',
    re.IGNORECASE | re.DOTALL,
)
_BRL_NUM_RE = re.compile(r"(\d{1,3}(?:\.\d{3})*,\d{2}|\d+\.\d{2}|\d+,\d{2}|\d+)")
_META_TAG_RE = re.compile(r"<meta\s+[^>]*>", re.IGNORECASE)
_ATTR_RE = re.compile(r'([a-zA-Z_:][\w:.-]*)\s*=\s*["\']([^"\']*)["\']')
_BLOCK_SIGNS = (
    "challenges.cloudflare.com",
    "cf-browser-verification",
    "attention required! | cloudflare",
    "just a moment...",
    "captcha",
    "access denied",
    "pardon our interruption",
)


@dataclass(frozen=True)
class HtmlFallbackSelectors:
    """Seletores XPath declarativos usados somente se JSON-LD nao entregar dados."""

    title_xpath: tuple[str, ...] = ("//h1//text()",)
    price_xpath: tuple[str, ...] = ()
    external_id_regex: Optional[str] = None
    out_of_stock_markers: tuple[str, ...] = (
        "produto indisponível",
        "produto indisponivel",
        "avise-me quando chegar",
        "esgotado",
        "fora de estoque",
        "sem estoque",
    )


@dataclass(frozen=True)
class ExtractedProduct:
    title: Optional[str]
    price_brl: Optional[float]
    currency: str
    in_stock: Optional[bool]
    url: Optional[str]
    external_id: Optional[str] = None
    mpn: Optional[str] = None
    gtin: Optional[str] = None
    brand: Optional[str] = None
    image_url: Optional[str] = None
    method: str = "jsonld"
    raw_type: Optional[str] = None


def detect_block_page(page_html: str, http_status: Optional[int] = None) -> Optional[str]:
    """Detecta pagina de bloqueio/desafio (WAF/Cloudflare/CAPTCHA) sem tentar contornar."""
    if http_status in (403, 429, 503):
        low = (page_html or "")[:4000].lower()
        if "challenges.cloudflare.com" in low or "just a moment" in low:
            return f"cloudflare_challenge_{http_status}"
        if "captcha" in low:
            return f"captcha_{http_status}"
        if http_status == 429:
            return "rate_limit_429"
        return f"http_blocked_{http_status}"
    low = (page_html or "")[:6000].lower()
    for sign in _BLOCK_SIGNS:
        if sign in low:
            if "cloudflare" in sign or "just a moment" in sign:
                return "cloudflare_challenge"
            if "captcha" in sign:
                return "captcha_detected"
            return "waf_block_detected"
    return None


def parse_price_value(raw: Any) -> Optional[float]:
    """Converte preco numerico ou string (BRL/en-US) para float positivo."""
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        val = float(raw)
        return val if val > 0 else None
    text = str(raw).replace("R$", "").replace("BRL", "").replace("\xa0", " ").strip()
    if not text:
        return None
    # Formato pt-BR com milhar e virgula decimal: 1.899,90
    if "," in text and "." in text:
        if text.rfind(",") > text.rfind("."):
            text = text.replace(".", "").replace(",", ".")
        else:
            text = text.replace(",", "")
    elif "," in text:
        text = text.replace(".", "").replace(",", ".")
    match = _BRL_NUM_RE.search(text)
    if not match:
        return None
    token = match.group(1)
    if "," in token and "." in token:
        token = token.replace(".", "").replace(",", ".")
    elif "," in token:
        token = token.replace(",", ".")
    try:
        val = float(token)
        return round(val, 2) if val > 0 else None
    except ValueError:
        return None


def _parse_availability(value: Any) -> Optional[bool]:
    if value is None:
        return None
    s = str(value).strip().lower()
    if not s:
        return None
    if any(k in s for k in ("instock", "in_stock", "limitedavailability", "onlineonly", "preorder")):
        return True
    if any(k in s for k in ("outofstock", "out_of_stock", "soldout", "discontinued", "backorder")):
        return False
    return None


def _iter_jsonld_nodes(obj: Any) -> list[dict[str, Any]]:
    nodes: list[dict[str, Any]] = []
    if isinstance(obj, dict):
        nodes.append(obj)
        graph = obj.get("@graph")
        if isinstance(graph, list):
            for item in graph:
                nodes.extend(_iter_jsonld_nodes(item))
        main = obj.get("mainEntity")
        if isinstance(main, (dict, list)):
            nodes.extend(_iter_jsonld_nodes(main))
    elif isinstance(obj, list):
        for item in obj:
            nodes.extend(_iter_jsonld_nodes(item))
    return nodes


def _is_type(node: dict[str, Any], target: str) -> bool:
    raw = node.get("@type")
    if isinstance(raw, str):
        return raw.lower() == target.lower()
    if isinstance(raw, list):
        return any(str(x).lower() == target.lower() for x in raw)
    return False


def _extract_image(node: dict[str, Any]) -> Optional[str]:
    img = node.get("image")
    if isinstance(img, str) and img.startswith(("http://", "https://")):
        return img
    if isinstance(img, list):
        for entry in img:
            if isinstance(entry, str) and entry.startswith(("http://", "https://")):
                return entry
            if isinstance(entry, dict):
                url = entry.get("url") or entry.get("contentUrl")
                if isinstance(url, str) and url.startswith(("http://", "https://")):
                    return url
    if isinstance(img, dict):
        url = img.get("url") or img.get("contentUrl")
        if isinstance(url, str) and url.startswith(("http://", "https://")):
            return url
    return None


def _extract_brand(node: dict[str, Any]) -> Optional[str]:
    brand = node.get("brand")
    if isinstance(brand, str):
        return brand.strip() or None
    if isinstance(brand, dict):
        name = brand.get("name")
        if isinstance(name, str):
            return name.strip() or None
    return None


def _pick_offer_fields(offers: Any) -> tuple[Optional[float], str, Optional[bool], Optional[str]]:
    candidates: list[dict[str, Any]] = []
    if isinstance(offers, dict):
        if _is_type(offers, "AggregateOffer") and isinstance(offers.get("offers"), list):
            candidates.extend(x for x in offers["offers"] if isinstance(x, dict))
        candidates.append(offers)
    elif isinstance(offers, list):
        candidates.extend(x for x in offers if isinstance(x, dict))

    best_price: Optional[float] = None
    best_currency = "BRL"
    best_avail: Optional[bool] = None
    best_url: Optional[str] = None

    for off in candidates:
        price = parse_price_value(off.get("price") or off.get("lowPrice") or off.get("highPrice"))
        currency = str(off.get("priceCurrency") or "BRL").upper().strip() or "BRL"
        avail = _parse_availability(off.get("availability"))
        url = off.get("url") if isinstance(off.get("url"), str) else None

        if price is None:
            if best_avail is None and avail is not None:
                best_avail = avail
            continue
        # Prefere oferta em estoque mais barata
        should_take = best_price is None
        if not should_take:
            if avail is True and best_avail is not True:
                should_take = True
            elif avail == best_avail and price < best_price:
                should_take = True
        if should_take:
            best_price = price
            best_currency = currency
            best_avail = avail
            best_url = url
    return best_price, best_currency, best_avail, best_url


def extract_jsonld_objects(page_html: str) -> list[dict[str, Any]]:
    """Extrai todos os objetos JSON-LD validos de um HTML."""
    parsed: list[dict[str, Any]] = []
    for match in _JSONLD_SCRIPT_RE.finditer(page_html or ""):
        raw = html_lib.unescape(match.group(1)).strip()
        if not raw:
            continue
        try:
            data = json.loads(raw)
        except json.JSONDecodeError:
            continue
        parsed.extend(_iter_jsonld_nodes(data))
    return parsed


def extract_meta_map(page_html: str) -> dict[str, str]:
    """Extrai meta tags OpenGraph/product como apoio leve."""
    meta: dict[str, str] = {}
    for tag in _META_TAG_RE.findall(page_html or ""):
        attrs = {k.lower(): html_lib.unescape(v) for k, v in _ATTR_RE.findall(tag)}
        key = attrs.get("property") or attrs.get("name")
        val = attrs.get("content")
        if key and val:
            meta[key.lower()] = val.strip()
    return meta


def extract_product_jsonld(
    page_html: str,
    page_url: Optional[str] = None,
    fallback: Optional[HtmlFallbackSelectors] = None,
) -> Optional[ExtractedProduct]:
    """Extrai dados de produto via JSON-LD primeiro; HTML declarativo so como reserva."""
    nodes = extract_jsonld_objects(page_html)
    for node in nodes:
        if not _is_type(node, "Product"):
            continue
        title = str(node.get("name") or "").strip() or None
        price, currency, in_stock, offer_url = _pick_offer_fields(node.get("offers"))
        sku = str(node.get("sku") or "").strip() or None
        mpn = str(node.get("mpn") or "").strip() or None
        gtin_raw = node.get("gtin13") or node.get("gtin12") or node.get("gtin14") or node.get("gtin")
        gtin = str(gtin_raw).strip() if gtin_raw else None
        ext_id = sku or mpn or gtin or None
        return ExtractedProduct(
            title=title,
            price_brl=price,
            currency=currency,
            in_stock=in_stock,
            url=offer_url or (str(node.get("url")).strip() if node.get("url") else page_url),
            external_id=ext_id,
            mpn=mpn,
            gtin=gtin,
            brand=_extract_brand(node),
            image_url=_extract_image(node),
            method="jsonld",
            raw_type="Product",
        )

    # Reserva HTML declarativa apenas quando JSON-LD nao tiver Product
    if fallback is None:
        return None

    meta = extract_meta_map(page_html)
    title: Optional[str] = None
    price: Optional[float] = None
    in_stock: Optional[bool] = None
    ext_id: Optional[str] = None

    if lxml_html is not None and page_html:
        try:
            doc = lxml_html.fromstring(page_html)
            for xp in fallback.title_xpath:
                vals = [v.strip() for v in doc.xpath(xp) if str(v).strip()]
                if vals:
                    title = " ".join(vals)
                    break
            for xp in fallback.price_xpath:
                vals = [str(v).strip() for v in doc.xpath(xp) if str(v).strip()]
                for val in vals:
                    parsed = parse_price_value(val)
                    if parsed is not None:
                        price = parsed
                        break
                if price is not None:
                    break
        except Exception:
            pass

    if not title:
        title = meta.get("og:title") or None
    if price is None:
        price = parse_price_value(meta.get("product:price:amount") or meta.get("og:price:amount"))
    if fallback.external_id_regex and page_url:
        m = re.search(fallback.external_id_regex, page_url)
        if m:
            ext_id = m.group(1) if m.groups() else m.group(0)

    low_html = (page_html or "").lower()
    if any(marker in low_html for marker in fallback.out_of_stock_markers):
        in_stock = False
    elif price is not None:
        in_stock = True

    if not title and price is None:
        return None

    return ExtractedProduct(
        title=title,
        price_brl=price,
        currency="BRL",
        in_stock=in_stock,
        url=page_url,
        external_id=ext_id,
        image_url=meta.get("og:image") or None,
        method="html_fallback",
        raw_type="html",
    )
