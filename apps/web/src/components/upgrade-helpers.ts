export type CheapestOffer = {
  merchant_id: number
  price_brl: number
  url: string
  affiliate_url: string | null
  is_available: boolean
}

export type UpgradeProduct = {
  id: number
  sku: string
  name: string
  category: string
  brand: string | null
  specs: Record<string, unknown>
  cheapest_offer?: CheapestOffer | null
}

export type FpsByGpu = Record<number, Record<string, number>>
export type TabKey = 'gpu' | 'cpu' | 'storage' | 'ram'
export type Res = '1080p' | '1440p' | '4k'

export const RESOLUTIONS: Res[] = ['1080p', '1440p', '4k']

export const GAMES: ReadonlyArray<readonly [string, string]> = [
  ['valorant', 'Valorant'],
  ['cs2', 'CS2'],
  ['fortnite', 'Fortnite'],
  ['gta-v', 'GTA V'],
  ['cyberpunk-2077', 'Cyberpunk'],
  ['rdr2', 'RDR2'],
]

export const TABS: ReadonlyArray<{ key: TabKey; label: string; hint: string }> = [
  { key: 'gpu', label: 'Placa de vídeo', hint: 'FPS + % real' },
  { key: 'cpu', label: 'Processador', hint: 'FPS + % real' },
  { key: 'storage', label: 'Drive / SSD', hint: 'Capacidade & classe' },
  { key: 'ram', label: 'Memória RAM', hint: 'Capacidade & banda' },
]

// Faixas típicas de leitura sequencial por classe de interface (referência pública,
// nunca apresentada como medição individual do modelo).
export const REF_DRIVES: ReadonlyArray<{ id: string; label: string; interfaceLabel: string; capacityGb: number; seqReadRef: number }> = [
  { id: 'ref-hdd', label: 'HD mecânico (SATA 7200 RPM — ref.)', interfaceLabel: 'SATA HDD', capacityGb: 1000, seqReadRef: 150 },
  { id: 'ref-sata-ssd', label: 'SSD SATA 2.5" 500GB (ref.)', interfaceLabel: 'SATA III SSD', capacityGb: 500, seqReadRef: 550 },
  { id: 'ref-pcie3', label: 'SSD NVMe PCIe 3.0 500GB (ref.)', interfaceLabel: 'PCIe 3.0 NVMe', capacityGb: 500, seqReadRef: 3000 },
]

export const REF_RAMS: ReadonlyArray<{ id: string; label: string; type: string; capacityGb: number; speedMts: number; channels: number }> = [
  { id: 'ref-ram-8-s', label: '8GB DDR4-2666 (1x8 single — ref.)', type: 'DDR4', capacityGb: 8, speedMts: 2666, channels: 1 },
  { id: 'ref-ram-16-s', label: '16GB DDR4-3200 (1x16 single — ref.)', type: 'DDR4', capacityGb: 16, speedMts: 3200, channels: 1 },
  { id: 'ref-ram-16-d', label: '16GB DDR4-3200 (2x8 dual — ref.)', type: 'DDR4', capacityGb: 16, speedMts: 3200, channels: 2 },
]

export function geomean(values: number[]): number | null {
  const pos = values.filter((v) => Number.isFinite(v) && v > 0)
  if (pos.length === 0) return null
  const sum = pos.reduce((acc, v) => acc + Math.log(v), 0)
  return Math.exp(sum / pos.length)
}

export function fmtBrl(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—'
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
}

export function fmtPct(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '—'
  const rounded = Math.round(pct)
  return `${rounded > 0 ? '+' : ''}${rounded}%`
}

export function pctColor(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return 'var(--dim)'
  if (pct >= 10) return 'var(--fresh)'
  if (pct > 0) return 'var(--accent-2)'
  if (pct === 0) return 'var(--dim)'
  return 'var(--danger)'
}

export function specNum(p: UpgradeProduct, key: string): number {
  const v = Number(p.specs?.[key])
  return Number.isFinite(v) ? v : 0
}

export function specStr(p: UpgradeProduct, key: string): string {
  const v = p.specs?.[key]
  return v === undefined || v === null || String(v).trim() === '' ? '—' : String(v)
}

export function inferSeqReadRef(iface: string): number {
  const s = iface.toLowerCase()
  if (s.includes('pcie 5')) return 12000
  if (s.includes('pcie 4')) return 5500
  if (s.includes('pcie 3') || s.includes('nvme')) return 3000
  if (s.includes('sata') && s.includes('ssd')) return 550
  if (s.includes('hdd') || s.includes('hd')) return 150
  return 550
}

export function parseChannels(layout: string): number {
  const m = layout.match(/^(\d+)\s*x/i)
  if (!m) return 1
  return Math.max(1, Number(m[1]))
}

export function normName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '')
}

export function matchProductByName(items: UpgradeProduct[], name: string): UpgradeProduct | null {
  const t = normName(name)
  if (!t) return null
  const hits = items.filter((p) => {
    const pn = normName(p.name)
    return pn.includes(t) || t.includes(pn)
  })
  hits.sort((a, b) => a.name.length - b.name.length)
  return hits[0] ?? null
}

export function isDemoOffer(o: CheapestOffer | null | undefined): boolean {
  if (!o) return false
  const u = (o.url || '').toLowerCase()
  return !u || u.includes('amostra') || u.includes('example.com')
}

export function offerHref(p: UpgradeProduct): string | null {
  const o = p.cheapest_offer
  if (!o || !o.is_available || isDemoOffer(o)) return null
  return o.affiliate_url || o.url || null
}

export function directStoreHref(p: UpgradeProduct): string | null {
  const o = p.cheapest_offer
  if (!o || !o.is_available || !o.url) return null
  if (o.affiliate_url && o.affiliate_url.toLowerCase().includes('awin1.com')) {
    return o.url
  }
  return null
}
