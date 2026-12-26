/**
 * Contrato da vertical de Jogos (Frente 2 de 3) com o Banco de Jogos (Frente 1)
 * e com a build salva do usuário autenticado (Frente 3).
 *
 * Nenhum campo é inventado: campos que dependem de coleta/curadoria ficam
 * opcionais ou `null` e a UI omite o bloco quando ausente.
 */

export type CrownedBuildSlug = 'rei-r3k' | 'rei-r5k' | 'rei-r8k' | 'rei-r12k'

export type GameFitVerdict = 'abaixo_do_minimo' | 'minimo' | 'recomendado' | 'sobra'

export type GameDataSourceMode = 'live' | 'fixture'

export interface GamePricePoint {
  /** YYYY-MM-DD (agregado diário permanente) */
  date: string
  price_brl: number
  source: 'steam_br' | 'itad' | 'authorized_store'
}

export interface GameReviews {
  steam_positive_pct: number | null
  steam_review_count: number | null
  steam_summary_label: string | null
  metacritic_score: number | null
  metacritic_url: string | null
  collected_at: string | null
}

export interface GameEdition {
  id: string
  name: string
  price_brl: number
  regular_price_brl: number | null
  includes: string[]
  is_recommended: boolean
  recommendation_note: string | null
}

export interface GameDlc {
  id: string
  name: string
  price_brl: number
  regular_price_brl: number | null
  classification: 'essencial' | 'cosmetico' | 'outro'
  summary: string | null
}

export interface GameAward {
  title: string
  year: number
  organization: string
  curated_by: string
  curated_at: string
}

export interface GameRequirementTier {
  ram_gb: number | null
  vram_gb: number | null
  storage_gb: number | null
  /** Índice normalizado 0..100 para comparação com as builds coroadas */
  cpu_tier_score: number | null
  gpu_tier_score: number | null
  raw_cpu: string | null
  raw_gpu: string | null
  raw_os: string | null
}

export interface GameBenchmarkEntry {
  build_slug: CrownedBuildSlug | string
  resolution: '1080p' | '1440p' | '4k'
  preset: string
  fps_avg: number
  source_name: string
  source_url: string | null
  collected_at: string
}

export interface GameStoreOffer {
  store_id: string
  store_name: string
  price_brl: number
  regular_price_brl: number | null
  url: string
  is_affiliate: boolean
  /** Governança: só lojas autorizadas e não-keyshop aparecem no Bloco 7 */
  authorized: boolean
  is_keyshop: boolean
  checked_at: string
}

export interface GameEditorialMeta {
  angle: string | null
  verdict: string | null
  updated_by: string | null
  updated_at: string | null
}

export interface GameRecord {
  slug: string
  steam_app_id: number
  title: string
  short_description: string
  cover_image_url: string | null
  genres: string[]
  release_date: string | null
  steam_store_url: string
  is_steam_affiliate: boolean

  current_price_brl: number
  regular_price_brl: number
  discount_pct: number
  all_time_low_brl: number
  all_time_low_date: string
  /** Referência histórica (mediana/média 90d ou anual) usada para "desconto real" */
  historical_ref_price_brl: number | null
  promo_ends_at: string | null

  daily_history: GamePricePoint[]
  reviews: GameReviews
  editions: GameEdition[]
  dlcs: GameDlc[]

  /** Bloco 5: só exibido quando preenchido por curadoria manual */
  awards: GameAward[]

  requirements: {
    minimum: GameRequirementTier | null
    recommended: GameRequirementTier | null
  }
  /** FPS numérico só quando houver benchmark com fonte no banco */
  benchmarks: GameBenchmarkEntry[]

  /** Bloco 7: só exibido se houver loja autorizada (nunca keyshop) */
  store_offers: GameStoreOffer[]

  /** Campos editoriais editáveis (nunca publicar template 100% cru) */
  editorial: GameEditorialMeta

  /** Filtro de relevância e estúdio BR calculados no sync (nunca no template) */
  is_relevant?: boolean
  relevance_reasons?: string[]
  is_br_studio?: boolean
  br_studio_match_source?: string | null

  updated_at: string
  source_mode?: GameDataSourceMode
}

export interface CrownedBuildSpecProfile {
  slug: CrownedBuildSlug
  label: string
  short_label: string
  budget_label: string
  cpu_name: string
  gpu_name: string
  ram_gb: number
  vram_gb: number
  storage_gb: number
  cpu_tier_score: number
  gpu_tier_score: number
  build_href: string
}

export interface UserSavedBuildProfile {
  id: string
  label: string
  cpu_name: string
  gpu_name: string
  ram_gb: number
  vram_gb: number
  storage_gb: number
  cpu_tier_score: number
  gpu_tier_score: number
}

export interface BuildFitResult {
  build_slug: string
  verdict: GameFitVerdict
  verdict_label: string
  reason: string
  bottleneck: 'cpu' | 'gpu' | 'ram' | 'vram' | 'storage' | null
  benchmark: GameBenchmarkEntry | null
}

export interface EditorialCutDefinition {
  slug: 'menor-historico-do-dia' | 'maiores-quedas-da-semana' | 'expiram-em-48h'
  title: string
  seo_title: string
  description: string
  editorial_angle: string | null
  editorial_verdict: string | null
  editorial_status: 'curado' | 'pendente_curadoria'
}

export interface PriceRangeDefinition {
  slug: 'ate-30' | 'ate-60' | 'ate-100' | 'ate-200'
  label: string
  max_brl: number
  editorial_angle: string | null
  editorial_verdict: string | null
  editorial_status: 'curado' | 'pendente_curadoria'
}
