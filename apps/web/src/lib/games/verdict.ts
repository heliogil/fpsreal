import type {
  BuildFitResult,
  CrownedBuildSlug,
  CrownedBuildSpecProfile,
  GameBenchmarkEntry,
  GameDlc,
  GameFitVerdict,
  GameRecord,
  GameRequirementTier,
  GameStoreOffer,
  UserSavedBuildProfile,
} from './types'

/**
 * Perfis das 4 builds coroadas para cálculo de aderência requisitos × componentes.
 * Os slugs do seletor seguem o contrato da Frente 2 (`rei-r3k`, `rei-r5k`,
 * `rei-r8k`, `rei-r12k`) e apontam para as páginas canônicas de build do site.
 *
 * Scores de CPU/GPU são índices relativos (0–100) calibrados para triagem de
 * requisitos (abaixo do mínimo / mínimo / recomendado / sobra) — NÃO substituem
 * benchmark com fonte.
 */
export const CROWNED_BUILD_PROFILES: readonly CrownedBuildSpecProfile[] = [
  {
    slug: 'rei-r3k',
    label: 'Rei até R$ 4,5k (rei-r3k)',
    short_label: 'rei-r3k',
    budget_label: 'até R$ 4,5k',
    cpu_name: 'Ryzen 5 5500 / equivalente',
    gpu_name: 'RX 6600 / RTX 3060 classe',
    ram_gb: 16,
    vram_gb: 8,
    storage_gb: 500,
    cpu_tier_score: 52,
    gpu_tier_score: 48,
    build_href: '/build/rei-r3k',
  },
  {
    slug: 'rei-r5k',
    label: 'Rei até R$ 7k (rei-r5k)',
    short_label: 'rei-r5k',
    budget_label: 'até R$ 7k',
    cpu_name: 'Ryzen 5 5600 / i5-12400F classe',
    gpu_name: 'RTX 4060 / RX 7600 XT classe',
    ram_gb: 16,
    vram_gb: 8,
    storage_gb: 1000,
    cpu_tier_score: 64,
    gpu_tier_score: 64,
    build_href: '/build/rei-r5k',
  },
  {
    slug: 'rei-r8k',
    label: 'Rei até R$ 11k (rei-r8k)',
    short_label: 'rei-r8k',
    budget_label: 'até R$ 11k',
    cpu_name: 'Ryzen 5 7600 / 7700 classe',
    gpu_name: 'RTX 4070 Super / RX 7800 XT classe',
    ram_gb: 32,
    vram_gb: 12,
    storage_gb: 1000,
    cpu_tier_score: 80,
    gpu_tier_score: 82,
    build_href: '/build/rei-r8k',
  },
  {
    slug: 'rei-r12k',
    label: 'Rei R$ 11k+ (rei-r12k)',
    short_label: 'rei-r12k',
    budget_label: 'R$ 11k+',
    cpu_name: 'Ryzen 7 7800X3D / 9800X3D classe',
    gpu_name: 'RTX 4080 / 5070 Ti+ classe',
    ram_gb: 32,
    vram_gb: 16,
    storage_gb: 2000,
    cpu_tier_score: 96,
    gpu_tier_score: 96,
    build_href: '/build/rei-r12k',
  },
] as const

export const CROWNED_BUILD_MAP: Record<CrownedBuildSlug, CrownedBuildSpecProfile> = {
  'rei-r3k': CROWNED_BUILD_PROFILES[0],
  'rei-r5k': CROWNED_BUILD_PROFILES[1],
  'rei-r8k': CROWNED_BUILD_PROFILES[2],
  'rei-r12k': CROWNED_BUILD_PROFILES[3],
}

export const VERDICT_LABEL: Record<GameFitVerdict, string> = {
  abaixo_do_minimo: 'Abaixo do mínimo',
  minimo: 'Roda no mínimo',
  recomendado: 'Roda no recomendado',
  sobra: 'Roda com sobra',
}

type SpecSubject = Pick<
  CrownedBuildSpecProfile | UserSavedBuildProfile,
  'ram_gb' | 'vram_gb' | 'storage_gb' | 'cpu_tier_score' | 'gpu_tier_score'
>

function compareTier(
  spec: SpecSubject,
  req: GameRequirementTier,
): { meets: boolean; headroom: number; bottleneck: BuildFitResult['bottleneck']; detail: string } {
  const checks: Array<{ key: NonNullable<BuildFitResult['bottleneck']>; have: number; need: number; ratio: number; label: string }> = []
  if (req.gpu_tier_score !== null && req.gpu_tier_score > 0) {
    checks.push({ key: 'gpu', have: spec.gpu_tier_score, need: req.gpu_tier_score, ratio: spec.gpu_tier_score / req.gpu_tier_score, label: 'GPU' })
  }
  if (req.cpu_tier_score !== null && req.cpu_tier_score > 0) {
    checks.push({ key: 'cpu', have: spec.cpu_tier_score, need: req.cpu_tier_score, ratio: spec.cpu_tier_score / req.cpu_tier_score, label: 'CPU' })
  }
  if (req.ram_gb !== null && req.ram_gb > 0) {
    checks.push({ key: 'ram', have: spec.ram_gb, need: req.ram_gb, ratio: spec.ram_gb / req.ram_gb, label: 'RAM' })
  }
  if (req.vram_gb !== null && req.vram_gb > 0) {
    checks.push({ key: 'vram', have: spec.vram_gb, need: req.vram_gb, ratio: spec.vram_gb / req.vram_gb, label: 'VRAM' })
  }
  if (req.storage_gb !== null && req.storage_gb > 0) {
    checks.push({ key: 'storage', have: spec.storage_gb, need: req.storage_gb, ratio: spec.storage_gb / req.storage_gb, label: 'armazenamento' })
  }

  if (checks.length === 0) {
    return { meets: false, headroom: 0, bottleneck: null, detail: 'Requisitos ainda não confirmados no banco.' }
  }

  checks.sort((a, b) => a.ratio - b.ratio)
  const worst = checks[0]
  return {
    meets: worst.ratio >= 1,
    headroom: worst.ratio,
    bottleneck: worst.key,
    detail: worst.ratio >= 1 ? `${worst.label} acima do requisito` : `${worst.label} abaixo do exigido`,
  }
}

export function findVerifiedBenchmark(
  benchmarks: GameBenchmarkEntry[],
  buildSlug: string,
): GameBenchmarkEntry | null {
  return (
    benchmarks.find(
      (b) => b.build_slug === buildSlug && Number.isFinite(b.fps_avg) && b.fps_avg > 0 && Boolean(b.source_name?.trim()),
    ) ?? null
  )
}

export function computeBuildFit(
  game: Pick<GameRecord, 'requirements' | 'benchmarks'>,
  buildSlug: string,
  spec: SpecSubject,
): BuildFitResult {
  const minReq = game.requirements.minimum
  const recReq = game.requirements.recommended
  const benchmark = findVerifiedBenchmark(game.benchmarks, buildSlug)

  if (!minReq && !recReq) {
    return {
      build_slug: buildSlug,
      verdict: 'abaixo_do_minimo',
      verdict_label: VERDICT_LABEL.abaixo_do_minimo,
      reason: 'Requisitos técnicos não confirmados no banco; não é possível afirmar compatibilidade.',
      bottleneck: null,
      benchmark,
    }
  }

  if (recReq) {
    const recCheck = compareTier(spec, recReq)
    if (recCheck.meets) {
      const verdict: GameFitVerdict = recCheck.headroom >= 1.25 ? 'sobra' : 'recomendado'
      return {
        build_slug: buildSlug,
        verdict,
        verdict_label: VERDICT_LABEL[verdict],
        reason:
          verdict === 'sobra'
            ? 'Todos os componentes ficam com folga acima do recomendado.'
            : 'Atende aos requisitos recomendados para a faixa.',
        bottleneck: recCheck.bottleneck,
        benchmark,
      }
    }
  }

  if (minReq) {
    const minCheck = compareTier(spec, minReq)
    if (minCheck.meets) {
      const recDetail = recReq ? compareTier(spec, recReq).detail : null
      return {
        build_slug: buildSlug,
        verdict: 'minimo',
        verdict_label: VERDICT_LABEL.minimo,
        reason: recDetail ? `Atende ao mínimo (${recDetail} para recomendado).` : 'Atende aos requisitos mínimos.',
        bottleneck: recReq ? compareTier(spec, recReq).bottleneck : minCheck.bottleneck,
        benchmark,
      }
    }
    return {
      build_slug: buildSlug,
      verdict: 'abaixo_do_minimo',
      verdict_label: VERDICT_LABEL.abaixo_do_minimo,
      reason: `Abaixo do mínimo exigido (${minCheck.detail}).`,
      bottleneck: minCheck.bottleneck,
      benchmark,
    }
  }

  return {
    build_slug: buildSlug,
    verdict: 'minimo',
    verdict_label: VERDICT_LABEL.minimo,
    reason: 'Requisitos mínimos não confirmados; abaixo do recomendado.',
    bottleneck: recReq ? compareTier(spec, recReq).bottleneck : null,
    benchmark,
  }
}

/** Selo "menor preço de todos os tempos" quando promo atual <= menor histórico. */
export function isAllTimeLow(currentPriceBrl: number, allTimeLowBrl: number): boolean {
  if (!(currentPriceBrl > 0) || !(allTimeLowBrl > 0)) return false
  return currentPriceBrl <= allTimeLowBrl + 0.005
}

/** Preço verdadeiro: jogo base + DLCs essenciais (cosméticos nunca entram). */
export function computeTruePrice(basePriceBrl: number, dlcs: GameDlc[]): {
  true_price_brl: number
  essential_dlcs_total_brl: number
  essential_count: number
  cosmetic_count: number
} {
  const essential = dlcs.filter((d) => d.classification === 'essencial')
  const cosmetic = dlcs.filter((d) => d.classification === 'cosmetico')
  const essentialTotal = essential.reduce((acc, d) => acc + Math.max(0, d.price_brl), 0)
  return {
    true_price_brl: Number((Math.max(0, basePriceBrl) + essentialTotal).toFixed(2)),
    essential_dlcs_total_brl: Number(essentialTotal.toFixed(2)),
    essential_count: essential.length,
    cosmetic_count: cosmetic.length,
  }
}

/**
 * Desconto real contra a referência histórica (nunca contra o preço cheio).
 * Retorna 0 se não houver referência histórica confirmada ou se o preço atual não for menor.
 */
export function computeRealHistoricalDiscountPct(
  currentPriceBrl: number,
  historicalRefPriceBrl: number | null,
): number {
  if (!historicalRefPriceBrl || historicalRefPriceBrl <= 0 || currentPriceBrl <= 0) return 0
  if (currentPriceBrl >= historicalRefPriceBrl) return 0
  return Math.round(((historicalRefPriceBrl - currentPriceBrl) / historicalRefPriceBrl) * 100)
}

/**
 * Bloco 7: somente lojas autorizadas e explicitamente marcadas como não-keyshop.
 * Nunca exibe preço de keyshop ou fonte não autorizada.
 */
export function filterAuthorizedOffers(offers: GameStoreOffer[]): GameStoreOffer[] {
  return offers
    .filter((o) => o.authorized === true && o.is_keyshop === false && o.price_brl > 0 && Boolean(o.url))
    .sort((a, b) => a.price_brl - b.price_brl)
}
