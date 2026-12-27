export type BuilderOffer = {
  merchant_id: number
  price_brl: number
  url: string
  affiliate_url: string | null
  is_available: boolean
}

export type BuilderProduct = {
  id: number
  sku: string
  name: string
  category: string
  brand: string | null
  specs: Record<string, unknown>
  cheapest_offer?: BuilderOffer | null
}

export type SlotKey = 'cpu' | 'gpu' | 'motherboard' | 'ram' | 'storage' | 'psu' | 'case' | 'cooler'
export type Res = '1080p' | '1440p' | '4k'
export type FpsByGpu = Record<number, Record<string, number>>

export type CompatCheck = { label: string; status: string; message?: string }
export type CompatResult = { errors: string[]; warnings: string[]; checks: CompatCheck[] }

export const SLOTS: ReadonlyArray<{ key: SlotKey; label: string; hint: string }> = [
  { key: 'cpu', label: 'Processador', hint: 'AMD / Intel' },
  { key: 'gpu', label: 'Placa de vídeo', hint: 'NVIDIA / AMD' },
  { key: 'motherboard', label: 'Placa-mãe', hint: 'Socket & RAM' },
  { key: 'ram', label: 'Memória RAM', hint: 'Capacidade & canal' },
  { key: 'storage', label: 'Armazenamento', hint: 'SSD NVMe' },
  { key: 'psu', label: 'Fonte', hint: 'Folga de potência' },
  { key: 'case', label: 'Gabinete', hint: 'Fluxo de ar & folga' },
  { key: 'cooler', label: 'Cooler', hint: 'Ar ou AIO' },
]

export const RESOLUTIONS: Res[] = ['1080p', '1440p', '4k']
export const REF_GAMES = ['valorant', 'cs2', 'fortnite', 'gta-v']

export function geomean(vals: number[]): number | null {
  const pos = vals.filter((v) => Number.isFinite(v) && v > 0)
  if (!pos.length) return null
  return Math.exp(pos.reduce((a, b) => a + Math.log(b), 0) / pos.length)
}

export function fmtBrl(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n) || n <= 0) return '—'
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
}

export function specStr(p: BuilderProduct | null | undefined, k: string): string {
  const v = p?.specs?.[k]
  return v === undefined || v === null ? '' : String(v).trim()
}

export function specNum(p: BuilderProduct | null | undefined, k: string): number {
  const v = Number(p?.specs?.[k])
  return Number.isFinite(v) && v > 0 ? v : 0
}

export function storeLabel(o: BuilderOffer | null | undefined): string {
  if (!o) return ''
  const u = (o.url || '').toLowerCase()
  if (u.includes('kabum')) return 'KaBuM!'
  if (u.includes('terabyte')) return 'Terabyte'
  if (u.includes('mercadolivre') || u.includes('mercadolibre') || u.includes('meli')) return 'Mercado Livre'
  if (u.includes('pichau')) return 'Pichau'
  if (u.includes('amazon')) return 'Amazon'
  return 'loja'
}

export function isDemoOffer(o: BuilderOffer | null | undefined): boolean {
  if (!o) return false
  const u = (o.url || '').toLowerCase()
  return !u || u.includes('amostra') || u.includes('example.com')
}

export function formatStoreList(stores: string[]): string {
  if (stores.length === 0) return ''
  if (stores.length === 1) return stores[0]
  return `${stores.slice(0, -1).join(', ')} e ${stores[stores.length - 1]}`
}

export function isAwinLink(o: BuilderOffer | null | undefined): boolean {
  return Boolean(o?.affiliate_url && o.affiliate_url.toLowerCase().includes('awin1.com'))
}

function normalizeGpuToken(s: string): string {
  return s
    .toLowerCase()
    .replace(/\b(nvidia|amd|intel|geforce|radeon)\b/g, '')
    .replace(/[^a-z0-9]/g, '')
}

export function matchCatalogGpu(gpus: BuilderProduct[], detectedName: string): BuilderProduct | null {
  const target = normalizeGpuToken(detectedName)
  if (!target) return null
  const hits = gpus
    .filter((g) => {
      const gn = normalizeGpuToken(g.name)
      return gn.includes(target) || target.includes(gn)
    })
    .sort((a, b) => a.name.length - b.name.length)
  return hits[0] ?? null
}

export function guessGpuBrand(detectedName: string): 'AMD' | 'NVIDIA' | 'Intel' | 'all' {
  const low = detectedName.toLowerCase()
  if (low.includes('rx') || low.includes('radeon')) return 'AMD'
  if (low.includes('rtx') || low.includes('gtx') || low.includes('geforce')) return 'NVIDIA'
  if (low.includes('arc')) return 'Intel'
  return 'all'
}
