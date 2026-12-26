/**
 * Feature flag and shared types for Frente 3 (Contas, Build Salva, Planos e Alertas).
 * Disabled by default until Frentes 1 & 2 are approved.
 */
export function isAccountsEnabled(): boolean {
  const v = (
    process.env.ACCOUNTS_ENABLED ||
    process.env.NEXT_PUBLIC_ACCOUNTS_ENABLED ||
    ''
  )
    .trim()
    .toLowerCase()
  return v === '1' || v === 'true' || v === 'yes' || v === 'on'
}

export type AccountUser = {
  id: string
  email: string
  display_name: string | null
  has_google: boolean
  consent_personalization_at: string | null
  consent_alerts_at: string | null
  consent_version: string
  auth_providers: {
    google_configured: boolean
    email_configured: boolean
  }
}

export type AuthProviders = {
  google_configured: boolean
  email_configured: boolean
  password_login: boolean
  consent_version: string
}

export type CatalogPart = {
  id: number
  sku: string
  name: string
  category: string
  brand?: string | null
}

export type SavedBuild = {
  id: string
  name: string
  is_primary: boolean
  components: Record<string, number>
  resolved: Record<string, CatalogPart | null>
  updated_at: string | null
  compatibility?: {
    errors?: string[]
    warnings?: string[]
  }
}

export type UpgradePlan = {
  id: string
  product_id: number
  sku: string
  name: string
  category: string
  target_price_brl: number
  note: string | null
  is_active: boolean
  best_real_price_brl: number | null
  last_alerted_price_brl: number | null
  last_alerted_at: string | null
  created_at: string | null
}

export type UpgradeAlertItem = {
  id: number
  plan_id: string
  sku: string
  product_name: string
  source: 'catalog' | 'radar_telegram'
  offer_id: number | null
  affiliate_url: string | null
  merchant_name: string | null
  price_brl: number
  target_price_brl: number
  email_status: string
  read: boolean
  created_at: string | null
}

export type VerdictBand =
  | 'abaixo_do_minimo'
  | 'minimo'
  | 'recomendado'
  | 'sobra'
  | 'indefinido'

export type BuildVerdict = {
  build_id: string
  build_name: string
  game_slug: string
  resolution: string
  band: VerdictBand
  label: string
  gpu_band: VerdictBand | null
  cpu_band: VerdictBand | null
  fps_numeric: number | null
  fps_sources: string[]
  fps_note: string | null
}

export function fmtBRL(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}
