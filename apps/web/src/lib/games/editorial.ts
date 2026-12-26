import type {
  CrownedBuildSlug,
  EditorialCutDefinition,
  GameRecord,
  PriceRangeDefinition,
} from './types'
import {
  CROWNED_BUILD_MAP,
  computeBuildFit,
  computeRealHistoricalDiscountPct,
  isAllTimeLow,
} from './verdict'

export const EDITORIAL_CUTS: readonly EditorialCutDefinition[] = [
  {
    slug: 'menor-historico-do-dia',
    title: 'Menor preço histórico do dia',
    seo_title: 'Jogos no menor preço histórico hoje — Rei do FPS',
    description:
      'Jogos na Steam BR que hoje igualaram ou ficaram abaixo do menor preço já registrado no banco.',
    editorial_angle: null,
    editorial_verdict: null,
    editorial_status: 'pendente_curadoria',
  },
  {
    slug: 'maiores-quedas-da-semana',
    title: 'Maiores quedas da semana (contra o histórico)',
    seo_title: 'Maiores quedas reais de preço de jogos na semana — Rei do FPS',
    description:
      'Ranking ordenado pelo desconto real contra a referência histórica, e não contra o preço cheio de vitrine.',
    editorial_angle: null,
    editorial_verdict: null,
    editorial_status: 'pendente_curadoria',
  },
  {
    slug: 'expiram-em-48h',
    title: 'Promoções que expiram em até 48h',
    seo_title: 'Promoções de jogos que expiram em 48 horas — Rei do FPS',
    description: 'Ofertas com janela de encerramento nas próximas 48 horas na Steam BR.',
    editorial_angle: null,
    editorial_verdict: null,
    editorial_status: 'pendente_curadoria',
  },
] as const

export const PRICE_RANGES: readonly PriceRangeDefinition[] = [
  {
    slug: 'ate-30',
    label: 'Até R$ 30',
    max_brl: 30,
    editorial_angle: null,
    editorial_verdict: null,
    editorial_status: 'pendente_curadoria',
  },
  {
    slug: 'ate-60',
    label: 'Até R$ 60',
    max_brl: 60,
    editorial_angle: null,
    editorial_verdict: null,
    editorial_status: 'pendente_curadoria',
  },
  {
    slug: 'ate-100',
    label: 'Até R$ 100',
    max_brl: 100,
    editorial_angle: null,
    editorial_verdict: null,
    editorial_status: 'pendente_curadoria',
  },
  {
    slug: 'ate-200',
    label: 'Até R$ 200',
    max_brl: 200,
    editorial_angle: null,
    editorial_verdict: null,
    editorial_status: 'pendente_curadoria',
  },
] as const

export function getAllTimeLowToday(games: GameRecord[]): GameRecord[] {
  return games
    .filter((g) => isAllTimeLow(g.current_price_brl, g.all_time_low_brl))
    .sort((a, b) => a.current_price_brl - b.current_price_brl)
}

export function getBiggestDropsVsHistory(games: GameRecord[]): Array<GameRecord & { real_discount_pct: number }> {
  return games
    .map((g) => ({
      ...g,
      real_discount_pct: computeRealHistoricalDiscountPct(g.current_price_brl, g.historical_ref_price_brl),
    }))
    .filter((g) => g.real_discount_pct > 0)
    .sort((a, b) => b.real_discount_pct - a.real_discount_pct)
}

export function getExpiringWithin48h(games: GameRecord[], nowMs = Date.now()): GameRecord[] {
  const limitMs = nowMs + 48 * 3600 * 1000
  return games
    .filter((g) => {
      if (!g.promo_ends_at || g.discount_pct <= 0) return false
      const endMs = new Date(g.promo_ends_at).getTime()
      return Number.isFinite(endMs) && endMs > nowMs && endMs <= limitMs
    })
    .sort((a, b) => new Date(a.promo_ends_at!).getTime() - new Date(b.promo_ends_at!).getTime())
}

export function getGamesByGenre(games: GameRecord[], genreSlug: string): GameRecord[] {
  const needle = genreSlug.trim().toLowerCase()
  return games
    .filter((g) => g.genres.some((genre) => genre.toLowerCase() === needle))
    .sort((a, b) => a.current_price_brl - b.current_price_brl)
}

export function getGamesByPriceRange(games: GameRecord[], maxBrl: number): GameRecord[] {
  return games
    .filter((g) => g.current_price_brl > 0 && g.current_price_brl <= maxBrl)
    .sort((a, b) => a.current_price_brl - b.current_price_brl)
}

export function getPromoGamesForBuild(
  games: GameRecord[],
  buildSlug: CrownedBuildSlug,
): Array<{ game: GameRecord; fit_verdict: ReturnType<typeof computeBuildFit>['verdict']; fit_label: string }> {
  const profile = CROWNED_BUILD_MAP[buildSlug]
  return games
    .filter((g) => g.discount_pct > 0)
    .map((game) => {
      const fit = computeBuildFit(game, profile.slug, profile)
      return { game, fit_verdict: fit.verdict, fit_label: fit.verdict_label }
    })
    .filter((row) => row.fit_verdict !== 'abaixo_do_minimo')
    .sort((a, b) => {
      const rank = { sobra: 0, recomendado: 1, minimo: 2, abaixo_do_minimo: 3 }
      return rank[a.fit_verdict] - rank[b.fit_verdict] || a.game.current_price_brl - b.game.current_price_brl
    })
}

export function collectGenres(games: GameRecord[]): string[] {
  const set = new Set<string>()
  for (const g of games) {
    for (const genre of g.genres) {
      if (genre.trim()) set.add(genre.trim().toLowerCase())
    }
  }
  return Array.from(set).sort()
}

export function isEditorialReady(meta: { angle: string | null; verdict: string | null }): boolean {
  return Boolean(meta.angle?.trim() || meta.verdict?.trim())
}

export interface PromoRecommendationScore {
  score: number
  tier: 'recomendada' | 'vale_a_pena' | 'comum'
  label: string | null
  reasons: string[]
}

/**
 * Pontuação transparente e determinística para recomendação de promoções
 * usando desconto + critérios próprios (avaliação Steam, volume de análises,
 * Metacritic quando disponível, piso histórico na base e faixa de preço).
 * Não inventa dados: campos ausentes simplesmente somam 0.
 */
export function scoreGamePromo(game: GameRecord): PromoRecommendationScore {
  let score = 0
  const reasons: string[] = []

  if (game.discount_pct >= 75) {
    score += 35
    reasons.push(`-${game.discount_pct}%`)
  } else if (game.discount_pct >= 50) {
    score += 25
    reasons.push(`-${game.discount_pct}%`)
  } else if (game.discount_pct >= 30) {
    score += 15
    reasons.push(`-${game.discount_pct}%`)
  } else if (game.discount_pct > 0) {
    score += 5
    reasons.push(`-${game.discount_pct}%`)
  }

  const pct = game.reviews.steam_positive_pct
  if (pct !== null) {
    if (pct >= 90) {
      score += 35
      reasons.push(`Steam ${pct}%+`)
    } else if (pct >= 80) {
      score += 25
      reasons.push(`Steam ${pct}%+`)
    } else if (pct >= 70) {
      score += 15
      reasons.push(`Steam ${pct}%+`)
    }
  }

  const count = game.reviews.steam_review_count
  if (count !== null) {
    if (count >= 10000) score += 10
    else if (count >= 1000) score += 5
  }

  const mc = game.reviews.metacritic_score
  if (mc !== null) {
    if (mc >= 85) {
      score += 15
      reasons.push(`MC ${mc}`)
    } else if (mc >= 75) {
      score += 10
      reasons.push(`MC ${mc}`)
    }
  }

  if (isAllTimeLow(game.current_price_brl, game.all_time_low_brl)) {
    score += 15
    reasons.push('menor na base')
  }

  if (game.is_br_studio) {
    score += 5
    reasons.push('estúdio BR')
  }

  if (game.current_price_brl > 0 && game.current_price_brl <= 30) {
    score += 5
  }

  if (game.discount_pct <= 0) {
    return { score: 0, tier: 'comum', label: null, reasons }
  }
  if (score >= 75) {
    return { score, tier: 'recomendada', label: 'Recomendada', reasons }
  }
  if (score >= 55) {
    return { score, tier: 'vale_a_pena', label: 'Vale a pena', reasons }
  }
  return { score, tier: 'comum', label: null, reasons }
}

export function getRecommendedPromos(
  games: GameRecord[],
): Array<GameRecord & { promo_score: PromoRecommendationScore }> {
  return games
    .filter((g) => g.discount_pct > 0 && g.current_price_brl > 0)
    .map((g) => ({ ...g, promo_score: scoreGamePromo(g) }))
    .filter((g) => g.promo_score.tier !== 'comum')
    .sort((a, b) => b.promo_score.score - a.promo_score.score || b.discount_pct - a.discount_pct || a.current_price_brl - b.current_price_brl)
}
