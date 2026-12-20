"""Unit tests for TerabyteAdapter (Telegram public offers parser & affiliate URL)."""
from decimal import Decimal

from adapters.terabyte import parse_telegram_html

SAMPLE_CATALOG = [
    {"sku": "cpu-r7-7700", "name": "AMD Ryzen 7 7700", "category": "cpu"},
    {"sku": "gpu-rx-7600", "name": "Radeon RX 7600", "category": "gpu"},
]

SAMPLE_HTML = """
<div class="tgme_widget_message_wrap">
  <div class="tgme_widget_message" data-post="terabyteshopoficial/101">
    <div class="tgme_widget_message_photo_wrap" style="background-image:url('https://img.terabyteshop.com.br/r7-7700.jpg')"></div>
    <div class="tgme_widget_message_text js-message_text" dir="auto">
      <b>Processador AMD Ryzen 7 7700 3.8GHz AM5</b><br/>
      &#128176; R&#036;&nbsp;1.879,99<br/>
      <a href="https://www.terabyteshop.com.br/produto/40585/processador-amd-ryzen-7-7700?p=1798490">Link</a>
    </div>
  </div>
</div>
<div class="tgme_widget_message_wrap">
  <div class="tgme_widget_message" data-post="terabyteshopoficial/100">
    <div class="tgme_widget_message_text js-message_text" dir="auto">
      <b>PC Gamer Completo com Radeon RX 7600</b><br/>
      R&#036; 4.299,99<br/>
      <a href="https://www.terabyteshop.com.br/produto/99999/pc-gamer-rx-7600">Link</a>
    </div>
  </div>
</div>
"""


def test_parse_telegram_html_rewrites_affiliate_param_and_skips_combos():
    offers, min_id = parse_telegram_html(SAMPLE_HTML, "3679440", SAMPLE_CATALOG)
    assert min_id == 100
    assert len(offers) == 1

    offer = offers[0]
    assert offer.product_sku == "cpu-r7-7700"
    assert offer.merchant_slug == "terabyte"
    assert offer.price_brl == Decimal("1879.99")
    assert offer.external_id == "40585"
    assert offer.url == "https://www.terabyteshop.com.br/produto/40585/processador-amd-ryzen-7-7700"
    assert (
        offer.affiliate_url
        == "https://www.terabyteshop.com.br/produto/40585/processador-amd-ryzen-7-7700?p=3679440"
    )
    assert offer.image_url == "https://img.terabyteshop.com.br/r7-7700.jpg"
