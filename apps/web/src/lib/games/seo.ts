import { SITE_URL } from './config'
import type { GameRecord } from './types'
import { formatBRL } from './metrics'

export function buildGameSeoTitle(game: Pick<GameRecord, 'title'>): string {
  return `${game.title} menor preço histórico — Rei do FPS`
}

export function buildGameSeoDescription(game: GameRecord): string {
  return `${game.title} na Steam BR por ${formatBRL(game.current_price_brl)}. Menor preço histórico: ${formatBRL(game.all_time_low_brl)}. Histórico diário, avaliações cruzadas, preço verdadeiro com DLCs essenciais e compatibilidade com as builds do Rei.`
}

/**
 * Dados estruturados Schema.org (`Product` / `Offer`) emitidos SOMENTE com
 * valores verdadeiros e confirmados no banco. Não inventa `aggregateRating`
 * nem `offers` sem preço válido em BRL.
 */
export function buildGameJsonLd(game: GameRecord): Record<string, unknown> {
  const url = `${SITE_URL}/jogos/${game.slug}`
  const hasValidOffer = Number.isFinite(game.current_price_brl) && game.current_price_brl > 0

  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: game.title,
    description: game.short_description,
    url,
    category: game.genres.join(', ') || 'Videogame',
  }

  if (game.cover_image_url) {
    jsonLd.image = game.cover_image_url
  }

  if (hasValidOffer) {
    jsonLd.offers = {
      '@type': 'Offer',
      url: game.steam_store_url || url,
      priceCurrency: 'BRL',
      price: game.current_price_brl.toFixed(2),
      availability: 'https://schema.org/InStock',
      ...(game.promo_ends_at ? { priceValidUntil: game.promo_ends_at.slice(0, 10) } : {}),
    }
  }

  return jsonLd
}

export function buildBreadcrumbJsonLd(items: Array<{ name: string; path: string }>): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: `${SITE_URL}${item.path}`,
    })),
  }
}
