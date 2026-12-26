import { cached } from './server-cache'
import type { CuratedBuild, FpsEstimate, GameSlug, WizardInput } from './repositories/types'
import { priorityLabel } from './labels'
import { REFERENCE_RES, avgReferenceFps, costPerFps } from './metrics'

const API = process.env.PCB_API_INTERNAL || 'http://pcb_api:8100'

type WizComponent = { category: string; product_id: number; name: string; cheapest_price_brl: number }
type WizFig = {
  game_slug: string
  fps_estimate: number
  confidence_band_pct: number | null
  method: string
  sources: string[]
}
type WizCandidate = {
  cpu_id: number
  gpu_id: number
  total_price_brl: number
  total_tdp_w: number
  avg_fps: number
  fps_per_brl: number
  fps_figures: WizFig[]
  components: WizComponent[]
}
type WizResponse = { priority: string; resolution: string; candidates: WizCandidate[] }

function candidateToBuild(
  c: WizCandidate,
  idx: number,
  priority: string,
  resolution: string,
): CuratedBuild {
  const byCat: Record<string, WizComponent> = Object.fromEntries(
    c.components.map((x) => [x.category, x]),
  )
  const cpu = byCat['cpu']
  const gpu = byCat['gpu']
  const top = c.fps_figures[0]
  const now = new Date().toISOString()
  return {
    id: idx + 1,
    slug: '',
    tier: 'r5k',
    title: `${cpu?.name ?? 'CPU'} + ${gpu?.name ?? 'GPU'}`,
    subtitle: `Montado para ${priorityLabel(priority)} · ${resolution}`,
    description: '',
    components: {
      cpu_id: c.cpu_id,
      gpu_id: c.gpu_id,
      ram_id: byCat['ram']?.product_id ?? 0,
      motherboard_id: byCat['motherboard']?.product_id ?? 0,
      storage_id: byCat['storage']?.product_id ?? 0,
      psu_id: byCat['psu']?.product_id ?? 0,
      case_id: byCat['case']?.product_id ?? 0,
      cooler_id: byCat['cooler']?.product_id ?? 0,
    },
    total_price_brl: c.total_price_brl,
    // no wizard a média é sobre os jogos que a pessoa escolheu — é o número certo ali
    rs_per_fps: costPerFps(c.total_price_brl, c.avg_fps),
    avg_fps: c.avg_fps,
    fps_top_game: top ? Math.round(top.fps_estimate) : Math.round(c.avg_fps),
    top_game_slug: (top?.game_slug ?? 'cs2') as GameSlug,
    is_rei_absoluto: false,
    is_active: true,
    crowned_at: now,
    created_at: now,
    updated_at: now,
  }
}

export async function runLiveWizard(
  input: WizardInput & { locked_components?: Record<string, number> },
): Promise<CuratedBuild[] | null> {
  try {
    const data = await postJson<WizResponse>('/wizard/', {
      budget_brl: input.budget_brl,
      games: input.games,
      resolution: input.resolution,
      preset: 'high',
      priority: input.priority,
      ...(input.locked_components && Object.keys(input.locked_components).length > 0
        ? { locked_components: input.locked_components }
        : {}),
    })
    if (!data) return null
    return (data.candidates ?? []).map((c, i) =>
      candidateToBuild(c, i, data.priority ?? input.priority, data.resolution ?? input.resolution),
    )
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Curated builds (Tronos) + detail page data
// ---------------------------------------------------------------------------

type BuildOut = {
  id: number
  slug: string
  name: string
  budget_tier: string
  is_rei: boolean
  total_price_brl: number | null
  fps_per_brl: number | null
  seo_description: string | null
  is_active: boolean
  crowned_at: string | null
  components: Record<string, { id: number; name: string; category: string }>
}

// Leituras com cache em memória de 5 min (ver lib/server-cache.ts). O fetch
// em si continua no-store: a página renderiza a cada visita, os dados é que
// não vão à API todas as vezes.
async function getJson<T>(path: string): Promise<T | null> {
  return cached<T>(`GET ${path}`, async () => {
    try {
      const r = await fetch(`${API}${path}`, { cache: 'no-store' })
      if (!r.ok) return null
      return (await r.json()) as T
    } catch {
      return null
    }
  })
}

async function postJson<T>(path: string, body: unknown): Promise<T | null> {
  const payload = JSON.stringify(body)
  return cached<T>(`POST ${path} ${payload}`, async () => {
    try {
      const r = await fetch(`${API}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: payload,
        cache: 'no-store',
      })
      if (!r.ok) return null
      return (await r.json()) as T
    } catch {
      return null
    }
  })
}

function compId(b: BuildOut, cat: string): number {
  return b.components[cat]?.id ?? 0
}

async function buildOutToCurated(b: BuildOut): Promise<CuratedBuild> {
  const cpuId = compId(b, 'cpu')
  const gpuId = compId(b, 'gpu')
  const total = b.total_price_brl ?? 0
  const fpb = b.fps_per_brl ?? 0
  const rows = (await getJson<FpsEstimate[]>(`/fps/?cpu=${cpuId}&gpu=${gpuId}&res=${REFERENCE_RES}`)) ?? []
  const avg = avgReferenceFps(rows) || fpb * total
  const fpsTop = rows.find((r) => r.game_slug === 'cs2')?.fps ?? avg
  const now = new Date().toISOString()
  return {
    id: b.id,
    slug: b.slug,
    tier: b.budget_tier as CuratedBuild['tier'],
    title: b.name,
    subtitle: b.seo_description ?? '',
    description: b.seo_description ?? '',
    components: {
      cpu_id: cpuId,
      gpu_id: gpuId,
      ram_id: compId(b, 'ram'),
      motherboard_id: compId(b, 'motherboard'),
      storage_id: compId(b, 'storage'),
      psu_id: compId(b, 'psu'),
      case_id: compId(b, 'case'),
      cooler_id: compId(b, 'cooler'),
    },
    total_price_brl: total,
    rs_per_fps: costPerFps(total, avg),
    avg_fps: avg,
    fps_top_game: Math.round(fpsTop),
    top_game_slug: 'cs2' as GameSlug,
    is_rei_absoluto: b.slug === 'rei-absoluto',
    is_active: b.is_active,
    crowned_at: b.crowned_at ?? now,
    created_at: b.crowned_at ?? now,
    updated_at: now,
  }
}

export async function getLiveBuilds(): Promise<CuratedBuild[] | null> {
  const builds = await getJson<BuildOut[]>('/builds/')
  if (builds === null) return null
  return Promise.all(builds.map(buildOutToCurated))
}

export async function getLiveBuildBySlug(slug: string): Promise<CuratedBuild | null> {
  if (!slug) return null
  const build = await getJson<BuildOut>(`/builds/${encodeURIComponent(slug)}`)
  if (!build) return null
  return buildOutToCurated(build)
}

export type LiveProduct = {
  id: number
  sku: string
  name: string
  brand: string | null
  /** JSONB de specs do catálogo (tdp_w, length_mm, watts, ram_type, …) — usado p/ escolher a variante visual da peça. */
  specs?: Record<string, unknown>
}
export async function getLiveProduct(id: number): Promise<LiveProduct | null> {
  if (!id) return null
  return getJson<LiveProduct>(`/products/${id}`)
}

// Fix 3: accepts optional resolution param (default 1080p)
export async function getLiveFpsByBuild(
  cpuId: number,
  gpuId: number,
  res = '1080p',
): Promise<FpsEstimate[]> {
  const rows = await getJson<FpsEstimate[]>(`/fps/?cpu=${cpuId}&gpu=${gpuId}&res=${res}`)
  return rows ?? []
}

export type LiveOffer = { id: number; price_brl: number; url: string; merchant: { name: string } }
export async function getLiveBestOffer(productId: number): Promise<LiveOffer | null> {
  if (!productId) return null
  return getJson<LiveOffer>(`/offers/best?product=${productId}`)
}

export type CompatCheck = { a: string; b: string; label: string; status: string; message: string | null }
export type LiveCompat = {
  errors: string[]
  warnings: string[]
  // `source` ('ficha' | 'medido_noctua'): de onde vem o max_cooler_height
  // usado no cálculo — ver T-07/Sprint 4 e apps/web/.../interior/clearance.ts
  clearances: Record<string, { remaining_mm: number; is_tight: boolean; source?: string }>
  checks?: CompatCheck[]
  airflow: unknown[]
}
export async function checkLiveCompatibility(
  components: Record<string, number>,
): Promise<LiveCompat | null> {
  return postJson<LiveCompat>('/compatibility/check', { components })
}

// ---------------------------------------------------------------------------
// Case interior
// ---------------------------------------------------------------------------

export type InteriorZone = { zone: string; type: string; status: string }

/** Geometria paramétrica (mm, vista lateral) — volumetria + motor de vento composicional. */
export type GeoMount = {
  id: string
  kind: string
  accepts: string[]
  x: number; y: number; w: number; h: number
  orient: 'intake' | 'exhaust'
  stock: boolean
  occupied_by: 'stock_fan' | 'aio_radiator' | 'what_if_fan' | null
  cfm: number
  /** face em que o mount assenta (motor: case_mounts). Ausente em payload antigo ⇒ deduzir por x/y. */
  face?: 'front' | 'rear' | 'top' | 'bottom' | 'side'
  /** centro e extensão ao longo da largura (bandeja→vidro), mm */
  z?: number
  d?: number
  /** ventoinhas de fábrica neste mount */
  stock_fans?: number
  /** de onde vem o CFM da ventoinha de fábrica (ficha do fabricante ou classe) */
  cfm_source?: string
  /** quantas ventoinhas cabem neste mount (rad_bay aceita várias) */
  capacity?: number
  /** nº simulado neste mount (what-if empilhado) */
  fan_count?: number
}
export type GeoPlacement = {
  part: string
  x: number; y: number; w: number; h: number
  source: 'spec' | 'form_factor_default'
  fan_count?: number
  sticks?: number
  mount?: string
  /** ventoinha desenhada por SIMULAÇÃO (what-if), não de fábrica */
  simulated?: boolean
  /** baia horizontal (topo / cobertura da fonte): desenha N ventoinhas ao longo da largura */
  wide?: boolean
  face?: 'front' | 'rear' | 'top' | 'bottom' | 'side'
  orient?: 'intake' | 'exhaust'
  z?: number
  d?: number
}
export type GeoFlow = {
  from: { x: number; y: number; h: number; w?: number; side?: 'front' | 'rear' | 'top' | 'bottom' | 'side' }
  to: { x: number; y: number; w?: number; h?: number; side: 'rear' | 'top' }
  cfm: number
  intensity: number
  heat_at: number[]
  /** o que fisicamente obstrui este caminho (motor consciente de obstrução) */
  obstructions?: Array<{ part: string; factor: number }>
}
/** Campo de fluxo resolvido (potencial em grade grossa) — ESTIMATIVA, não CFD.
 *  `streamlines.pts` em mm, no mesmo referencial das placements. Ausente ⇒ o
 *  viewer cai nas béziers heurísticas de antes. */
export type GeoFlowField = {
  grid: { cols: number; rows: number; cell_mm: number; dx: number; dy: number }
  streamlines: Array<{ pts: number[][]; speed: number[] }>
  speed_max: number
  /** T normalizado 0..1 por célula; -1 marca célula sólida (peça) */
  thermal: { cols: number; rows: number; t: number[][]; t_max: number }
  method: string
}

export type InteriorGeometry = {
  unit: 'mm'
  note: string
  case: {
    depth_mm: number; height_mm: number; shroud_h_mm: number
    /** vão útil bandeja→tampa lateral. DERIVADO da altura máx. de cooler. */
    width_mm?: number
    width_is_derived?: boolean
  }
  mounts: GeoMount[]
  placements: GeoPlacement[]
  flows: GeoFlow[]
  flow_field?: GeoFlowField | null
}

/** Diagnóstico do gargalo — o motor diz O QUE segura o fluxo; a UI compõe a frase. */
export type InteriorDiagnosis = {
  code: 'ok' | 'no_intake' | 'no_exhaust' | 'exhaust_limited' | 'intake_limited' | 'airflow_low' | 'gpu_obstructed'
  worst_zone: string | null
  intake_cfm: number
  exhaust_cfm: number
  total_w: number
  /** mount livre do lado que falta — liga o diagnóstico ao what-if */
  suggest_mount: string | null
  suggest_orient: 'intake' | 'exhaust' | null
  /** ganho projetado no fluxo se a ventoinha sugerida for adicionada */
  suggest_delta?: number | null
  gpu_slots?: number | null
}

/** Descritor de APARÊNCIA aprovado pelo ingestor de modelos, por categoria.
 *  Só descreve aparência (a dimensão vem da geometria em mm). Ausente ⇒ o viewer
 *  cai na variante de tier. `source`: 'ficha' (derivado dos specs) | 'visao' (foto). */
export type InteriorVisual = {
  descriptor: Record<string, string | number | boolean>
  source: string
  confidence: number
}

/** Eco da simulação "e se eu puser uma ventoinha aqui?" (motor no backend). */
export type InteriorWhatIf = {
  fans: string[]
  counts?: Record<string, number>
  added_intake_cfm: number
  added_exhaust_cfm: number
  base_intake_cfm: number
  base_exhaust_cfm: number
}

export type LiveInterior = {
  method: string
  case: {
    name: string | null
    form_factor: string | null
    airflow_class: string | null
    max_gpu_length_mm: number | null
    max_cooler_height_mm: number | null
    max_cooler_height_measured_mm?: number | null
    cooler_height_source?: string
  }
  parts: {
    cpu: { name: string | null; tdp_w: number }
    gpu: { name: string | null; length_mm: number; tdp_w: number; slots?: number | null; thickness_mm?: number | null }
    cooler: { name: string | null; height_mm: number }
  }
  clearances: Record<string, { remaining_mm: number; is_tight: boolean; source?: string }>
  airflow: {
    score: number
    pressure_balance: string
    cfm: number
    intake_cfm?: number
    exhaust_cfm?: number
    fans?: { intake: number; exhaust: number }
    heat: { cpu_w: number; gpu_w: number; total_w: number }
    zones: InteriorZone[]
  }
  what_if?: InteriorWhatIf
  diagnosis?: InteriorDiagnosis
  /** descritores de aparência aprovados, por categoria ('gpu'|'cooler'|'psu'|'case_front'|…) */
  visuals?: Record<string, InteriorVisual>
  geometry: InteriorGeometry | null
}

export async function getLiveInterior(
  components: Record<string, number>,
  whatIfFans?: string[],
): Promise<LiveInterior | null> {
  return postJson<LiveInterior>('/interior/estimate', {
    components,
    ...(whatIfFans && whatIfFans.length ? { what_if_fans: whatIfFans } : {}),
  })
}

/** Gabinetes do catálogo — alimenta o seletor de comparação do viewer. */
export type LiveCaseOption = {
  id: number; name: string; airflow_class?: string | null
  max_gpu_length_mm?: number | null
  max_cooler_height_mm?: number | null
}
export async function getLiveCases(): Promise<LiveCaseOption[]> {
  const rows = await getJson<Array<{ id: number; name: string; specs?: Record<string, unknown> }>>(
    '/products/?category=case&limit=50',
  )
  return (rows ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    airflow_class: (p.specs?.airflow_class as string) ?? null,
    max_gpu_length_mm: (p.specs?.max_gpu_length_mm as number) ?? null,
    max_cooler_height_mm: (p.specs?.max_cooler_height_mm as number) ?? null,
  }))
}

// ---------------------------------------------------------------------------
// Revisão do ingestor de modelos (folha de contacto, gated por token)
// ---------------------------------------------------------------------------

export type VisualsReviewRow = {
  product_id: number
  sku: string
  name: string
  /** categoria canónica do descritor ('gpu'|'cooler'|'psu'|'case_front'|'ram'|'motherboard') */
  category: string
  /** categoria do catálogo ('case' etc.) */
  catalog_category: string
  descriptor: Record<string, string | number | boolean>
  source: string
  confidence: number
  reviewed: boolean
  specs: Record<string, unknown>
}
export type VisualsReview = {
  total: number; approved: number; pending: number; rows: VisualsReviewRow[]
}

export async function getVisualsReview(token: string): Promise<VisualsReview | null> {
  try {
    const r = await fetch(`${API}/visuals/review`, {
      headers: { 'x-review-token': token },
      cache: 'no-store',
    })
    if (!r.ok) return null
    return (await r.json()) as VisualsReview
  } catch {
    return null
  }
}
export async function postVisualsAction(
  token: string, action: 'approve' | 'revoke', skus: string[],
): Promise<{ action: string; affected: number } | null> {
  try {
    const r = await fetch(`${API}/visuals/review`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-review-token': token,
      },
      body: JSON.stringify({ action, skus }),
      cache: 'no-store',
    })
    if (!r.ok) return null
    return (await r.json()) as { action: string; affected: number }
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// GPU head-to-head comparison
// ---------------------------------------------------------------------------

export type VsGpuSpec = {
  id: number
  sku: string
  name: string
  brand: string
  tdp_w: number
  vram_gb: number
  length_mm: number
  fps_1080p_agg: number
  index_value: number
}

export type VsGameRow = {
  game_slug: string
  game_label: string
  fps_a: number
  fps_b: number
  delta_pct: number
  winner: 'a' | 'b' | 'tie'
}

export type VsData = {
  gpu_a: VsGpuSpec
  gpu_b: VsGpuSpec
  resolution: string
  reference_cpu_name: string
  reference_cpu_sku: string
  overall_winner: 'a' | 'b' | 'tie'
  avg_fps_a: number
  avg_fps_b: number
  avg_delta_pct: number
  rows: VsGameRow[]
}

export async function getLiveVs(
  skuA: string,
  skuB: string,
  res = '1080p',
): Promise<VsData | null> {
  return getJson<VsData>(`/vs/${skuA}/${skuB}?res=${res}`)
}
