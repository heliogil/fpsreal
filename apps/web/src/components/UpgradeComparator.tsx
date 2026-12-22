'use client'

import { useEffect, useMemo, useState } from 'react'
import { detectGpu, loadMeuPc, saveMeuPc } from '@/lib/gpu-detect'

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

type FpsByGpu = Record<number, Record<string, number>>
type TabKey = 'gpu' | 'cpu' | 'storage' | 'ram'
type Res = '1080p' | '1440p' | '4k'

const RESOLUTIONS: Res[] = ['1080p', '1440p', '4k']

const GAMES: ReadonlyArray<readonly [string, string]> = [
  ['valorant', 'Valorant'],
  ['cs2', 'CS2'],
  ['fortnite', 'Fortnite'],
  ['gta-v', 'GTA V'],
  ['cyberpunk-2077', 'Cyberpunk'],
  ['elden-ring', 'Elden Ring'],
]

const TABS: ReadonlyArray<{ key: TabKey; label: string; hint: string }> = [
  { key: 'gpu', label: 'Placa de vídeo', hint: 'FPS + % real' },
  { key: 'cpu', label: 'Processador', hint: 'FPS + % real' },
  { key: 'storage', label: 'Drive / SSD', hint: 'Capacidade & classe' },
  { key: 'ram', label: 'Memória RAM', hint: 'Capacidade & banda' },
]

// Faixas típicas de leitura sequencial por classe de interface (referência pública,
// nunca apresentada como medição individual do modelo).
const REF_DRIVES: ReadonlyArray<{ id: string; label: string; interfaceLabel: string; capacityGb: number; seqReadRef: number }> = [
  { id: 'ref-hdd', label: 'HD mecânico (SATA 7200 RPM — ref.)', interfaceLabel: 'SATA HDD', capacityGb: 1000, seqReadRef: 150 },
  { id: 'ref-sata-ssd', label: 'SSD SATA 2.5" 500GB (ref.)', interfaceLabel: 'SATA III SSD', capacityGb: 500, seqReadRef: 550 },
  { id: 'ref-pcie3', label: 'SSD NVMe PCIe 3.0 500GB (ref.)', interfaceLabel: 'PCIe 3.0 NVMe', capacityGb: 500, seqReadRef: 3000 },
]

const REF_RAMS: ReadonlyArray<{ id: string; label: string; type: string; capacityGb: number; speedMts: number; channels: number }> = [
  { id: 'ref-ram-8-s', label: '8GB DDR4-2666 (1x8 single — ref.)', type: 'DDR4', capacityGb: 8, speedMts: 2666, channels: 1 },
  { id: 'ref-ram-16-s', label: '16GB DDR4-3200 (1x16 single — ref.)', type: 'DDR4', capacityGb: 16, speedMts: 3200, channels: 1 },
  { id: 'ref-ram-16-d', label: '16GB DDR4-3200 (2x8 dual — ref.)', type: 'DDR4', capacityGb: 16, speedMts: 3200, channels: 2 },
]

function geomean(values: number[]): number | null {
  const pos = values.filter((v) => Number.isFinite(v) && v > 0)
  if (pos.length === 0) return null
  const sum = pos.reduce((acc, v) => acc + Math.log(v), 0)
  return Math.exp(sum / pos.length)
}

function fmtBrl(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—'
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
}

function fmtPct(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '—'
  const rounded = Math.round(pct)
  return `${rounded > 0 ? '+' : ''}${rounded}%`
}

function pctColor(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return 'var(--dim)'
  if (pct >= 10) return 'var(--fresh)'
  if (pct > 0) return 'var(--accent-2)'
  if (pct === 0) return 'var(--dim)'
  return 'var(--danger)'
}

function specNum(p: UpgradeProduct, key: string): number {
  const v = Number(p.specs?.[key])
  return Number.isFinite(v) ? v : 0
}

function specStr(p: UpgradeProduct, key: string): string {
  const v = p.specs?.[key]
  return v === undefined || v === null || String(v).trim() === '' ? '—' : String(v)
}

function inferSeqReadRef(iface: string): number {
  const s = iface.toLowerCase()
  if (s.includes('pcie 5')) return 12000
  if (s.includes('pcie 4')) return 5500
  if (s.includes('pcie 3') || s.includes('nvme')) return 3000
  if (s.includes('sata') && s.includes('ssd')) return 550
  if (s.includes('hdd') || s.includes('hd')) return 150
  return 550
}

function parseChannels(layout: string): number {
  const m = layout.match(/^(\d+)\s*x/i)
  if (!m) return 1
  return Math.max(1, Number(m[1]))
}

function normName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function matchProductByName(items: UpgradeProduct[], name: string): UpgradeProduct | null {
  const t = normName(name)
  if (!t) return null
  const hits = items.filter((p) => {
    const pn = normName(p.name)
    return pn.includes(t) || t.includes(pn)
  })
  hits.sort((a, b) => a.name.length - b.name.length)
  return hits[0] ?? null
}

function isDemoOffer(o: CheapestOffer | null | undefined): boolean {
  if (!o) return false
  const u = (o.url || '').toLowerCase()
  return !u || u.includes('amostra') || u.includes('example.com')
}

function offerHref(p: UpgradeProduct): string | null {
  const o = p.cheapest_offer
  if (!o || !o.is_available || isDemoOffer(o)) return null
  return o.affiliate_url || o.url || null
}

function directStoreHref(p: UpgradeProduct): string | null {
  const o = p.cheapest_offer
  if (!o || !o.is_available || !o.url) return null
  if (o.affiliate_url && o.affiliate_url.toLowerCase().includes('awin1.com')) {
    return o.url
  }
  return null
}

export default function UpgradeComparator({
  gpus,
  cpus,
  storages,
  rams,
  initialCpuId,
  initialGpuId,
  initialRes,
  initialTab,
  initialGpuQuery,
  initialCpuQuery,
  initialFpsByCpu,
}: {
  gpus: UpgradeProduct[]
  cpus: UpgradeProduct[]
  storages: UpgradeProduct[]
  rams: UpgradeProduct[]
  initialCpuId: number | null
  initialGpuId: number | null
  initialRes: Res
  initialTab: TabKey
  initialGpuQuery?: string
  initialCpuQuery?: string
  initialFpsByCpu: Record<number, FpsByGpu>
}) {
  const [tab, setTab] = useState<TabKey>(initialTab)
  const [res, setRes] = useState<Res>(initialRes)
  const [baseCpuId, setBaseCpuId] = useState<number | null>(initialCpuId)
  const [baseGpuId, setBaseGpuId] = useState<number | null>(initialGpuId)
  const [baseDriveKey, setBaseDriveKey] = useState<string>('ref-hdd')
  const [baseRamKey, setBaseRamKey] = useState<string>('ref-ram-8-s')
  const [onlyUpgrades, setOnlyUpgrades] = useState(true)
  const [brandFilter, setBrandFilter] = useState<string>('all')
  const [maxBudget, setMaxBudget] = useState<number>(0)
  const [fpsCache, setFpsCache] = useState<Record<string, FpsByGpu>>(() => {
    const out: Record<string, FpsByGpu> = {}
    for (const [cid, data] of Object.entries(initialFpsByCpu)) {
      out[`${cid}:${initialRes}`] = data
    }
    return out
  })
  const [loading, setLoading] = useState(false)
  const [detectNote, setDetectNote] = useState<string | null>(null)
  const [expandedId, setExpandedId] = useState<number | null>(null)

  const apiBase = process.env.NEXT_PUBLIC_API_BASE || '/api'

  // Restaura PC salvo ou ?gpu=.../?cpu=... vindo de /pecas ou /build/[slug]
  useEffect(() => {
    let matchedQuery = false
    if (initialGpuQuery) {
      const m = matchProductByName(gpus, initialGpuQuery)
      if (m) {
        setBaseGpuId(m.id)
        matchedQuery = true
      }
    }
    if (initialCpuQuery) {
      const mc = matchProductByName(cpus, initialCpuQuery)
      if (mc) {
        setBaseCpuId(mc.id)
        matchedQuery = true
      }
    }
    if (matchedQuery) return
    const saved = loadMeuPc()
    if (saved?.gpu) {
      const mg = matchProductByName(gpus, saved.gpu)
      if (mg) setBaseGpuId(mg.id)
    }
    if (saved?.cpu) {
      const mc = matchProductByName(cpus, saved.cpu)
      if (mc) setBaseCpuId(mc.id)
    }
  }, [initialGpuQuery, initialCpuQuery, gpus, cpus])

  async function ensureCpuFps(cpuIds: number[], targetRes: Res) {
    const missing = cpuIds.filter((cid) => !fpsCache[`${cid}:${targetRes}`])
    if (missing.length === 0) return
    setLoading(true)
    try {
      const entries = await Promise.all(
        missing.map(async (cid) => {
          const r = await fetch(`${apiBase}/fps/by-cpu?cpu=${cid}&res=${targetRes}`)
          if (!r.ok) return null
          const bulk = (await r.json()) as Record<string, Record<string, number>>
          const mapped: FpsByGpu = {}
          for (const [gid, games] of Object.entries(bulk)) mapped[Number(gid)] = games
          return [`${cid}:${targetRes}`, mapped] as const
        }),
      )
      setFpsCache((prev) => {
        const next = { ...prev }
        for (const e of entries) {
          if (e) next[e[0]] = e[1]
        }
        return next
      })
    } finally {
      setLoading(false)
    }
  }

  // Garante FPS carregado ao trocar resolução, CPU base ou abrir aba CPU
  useEffect(() => {
    if (tab === 'gpu' && baseCpuId) {
      ensureCpuFps([baseCpuId], res)
    } else if (tab === 'cpu' && cpus.length > 0) {
      ensureCpuFps(cpus.map((c) => c.id), res)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, res, baseCpuId])

  function handleDetectGpu() {
    const d = detectGpu()
    if (!d.model) {
      setDetectNote('Não foi possível detectar sua GPU automaticamente neste navegador. Selecione na lista.')
      return
    }
    const m = matchProductByName(gpus, d.model)
    if (m) {
      setBaseGpuId(m.id)
      const cpuName = cpus.find((c) => c.id === baseCpuId)?.name
      saveMeuPc(m.name, cpuName)
      setDetectNote(`Detectada: ${m.name}`)
    } else {
      setDetectNote(`Detectamos "${d.model}", que ainda não está no catálogo — escolha a equivalente mais próxima.`)
    }
  }

  const baseCpu = cpus.find((c) => c.id === baseCpuId) ?? null
  const baseGpu = gpus.find((g) => g.id === baseGpuId) ?? null

  const gpuBrands = useMemo(() => {
    const s = new Set<string>()
    for (const g of gpus) if (g.brand) s.add(g.brand)
    return Array.from(s).sort()
  }, [gpus])

  const cpuBrands = useMemo(() => {
    const s = new Set<string>()
    for (const c of cpus) if (c.brand) s.add(c.brand)
    return Array.from(s).sort()
  }, [cpus])

  const activeBrands = tab === 'gpu' ? gpuBrands : tab === 'cpu' ? cpuBrands : []

  // Comparativo GPU (segura CPU base, varia GPU)
  const gpuRows = useMemo(() => {
    if (!baseCpuId || !baseGpuId) return { baseAvg: null as number | null, baseGames: {} as Record<string, number>, rows: [] }
    const map = fpsCache[`${baseCpuId}:${res}`]
    if (!map) return { baseAvg: null, baseGames: {}, rows: [] }
    const baseGames = map[baseGpuId] ?? {}
    const sharedGames = GAMES.map(([slug]) => slug).filter((s) => Number(baseGames[s]) > 0)
    const baseAvg = geomean(sharedGames.map((s) => baseGames[s]))

    const rows = gpus
      .filter((g) => g.id !== baseGpuId)
      .map((g) => {
        const gGames = map[g.id] ?? {}
        const avg = sharedGames.length > 0 && sharedGames.every((s) => Number(gGames[s]) > 0)
          ? geomean(sharedGames.map((s) => gGames[s]))
          : geomean(GAMES.map(([s]) => gGames[s]).filter((v) => v > 0))
        const deltaFps = baseAvg !== null && avg !== null ? avg - baseAvg : null
        const deltaPct = baseAvg && avg !== null ? ((avg / baseAvg) - 1) * 100 : null
        const price = g.cheapest_offer?.is_available ? g.cheapest_offer.price_brl : null
        const costPerGain = price !== null && deltaFps !== null && deltaFps > 0.5 ? price / deltaFps : null
        const perGame = GAMES.map(([slug, label]) => {
          const cur = baseGames[slug]
          const alt = gGames[slug]
          const pct = cur > 0 && alt > 0 ? ((alt / cur) - 1) * 100 : null
          return { slug, label, cur: cur > 0 ? cur : null, alt: alt > 0 ? alt : null, pct }
        })
        return { product: g, avg, deltaFps, deltaPct, price, costPerGain, perGame }
      })
      .filter((r) => {
        if (brandFilter !== 'all' && r.product.brand !== brandFilter) return false
        if (onlyUpgrades && (r.deltaPct === null || r.deltaPct <= 0)) return false
        if (maxBudget > 0 && (r.price === null || r.price > maxBudget)) return false
        return true
      })
      .sort((a, b) => (b.deltaPct ?? -999) - (a.deltaPct ?? -999))

    return { baseAvg, baseGames, rows }
  }, [baseCpuId, baseGpuId, fpsCache, res, gpus, onlyUpgrades, brandFilter, maxBudget])

  // Comparativo CPU (segura GPU base, varia CPU)
  const cpuRows = useMemo(() => {
    if (!baseCpuId || !baseGpuId) return { baseAvg: null as number | null, rows: [] }
    const baseMap = fpsCache[`${baseCpuId}:${res}`]
    const baseGames = baseMap?.[baseGpuId] ?? {}
    const sharedGames = GAMES.map(([slug]) => slug).filter((s) => Number(baseGames[s]) > 0)
    const baseAvg = geomean(sharedGames.map((s) => baseGames[s]))
    const baseSocket = baseCpu ? specStr(baseCpu, 'socket') : '—'

    const rows = cpus
      .filter((c) => c.id !== baseCpuId)
      .map((c) => {
        const cMap = fpsCache[`${c.id}:${res}`]
        const cGames = cMap?.[baseGpuId] ?? {}
        const avg = sharedGames.length > 0 && sharedGames.every((s) => Number(cGames[s]) > 0)
          ? geomean(sharedGames.map((s) => cGames[s]))
          : geomean(GAMES.map(([s]) => cGames[s]).filter((v) => v > 0))
        const deltaFps = baseAvg !== null && avg !== null ? avg - baseAvg : null
        const deltaPct = baseAvg && avg !== null ? ((avg / baseAvg) - 1) * 100 : null
        const price = c.cheapest_offer?.is_available ? c.cheapest_offer.price_brl : null
        const costPerGain = price !== null && deltaFps !== null && deltaFps > 0.5 ? price / deltaFps : null
        const socket = specStr(c, 'socket')
        const socketChanges = baseSocket !== '—' && socket !== '—' && baseSocket !== socket
        const perGame = GAMES.map(([slug, label]) => {
          const cur = baseGames[slug]
          const alt = cGames[slug]
          const pct = cur > 0 && alt > 0 ? ((alt / cur) - 1) * 100 : null
          return { slug, label, cur: cur > 0 ? cur : null, alt: alt > 0 ? alt : null, pct }
        })
        return { product: c, avg, deltaFps, deltaPct, price, costPerGain, socket, socketChanges, perGame }
      })
      .filter((r) => {
        if (brandFilter !== 'all' && r.product.brand !== brandFilter) return false
        if (onlyUpgrades && (r.deltaPct === null || r.deltaPct <= 0)) return false
        if (maxBudget > 0 && (r.price === null || r.price > maxBudget)) return false
        return true
      })
      .sort((a, b) => (b.deltaPct ?? -999) - (a.deltaPct ?? -999))

    return { baseAvg, rows }
  }, [baseCpuId, baseGpuId, baseCpu, fpsCache, res, cpus, onlyUpgrades, brandFilter, maxBudget])

  // Comparativo Drive / SSD
  const driveBase = useMemo(() => {
    const ref = REF_DRIVES.find((d) => d.id === baseDriveKey)
    if (ref) return ref
    const p = storages.find((s) => String(s.id) === baseDriveKey)
    if (!p) return REF_DRIVES[0]
    const iface = specStr(p, 'interface')
    return {
      id: String(p.id),
      label: p.name,
      interfaceLabel: iface,
      capacityGb: specNum(p, 'capacity_gb') || 1000,
      seqReadRef: inferSeqReadRef(iface),
    }
  }, [baseDriveKey, storages])

  const driveRows = useMemo(() => {
    return storages
      .filter((s) => String(s.id) !== driveBase.id)
      .map((s) => {
        const cap = specNum(s, 'capacity_gb')
        const iface = specStr(s, 'interface')
        const seqRef = inferSeqReadRef(iface)
        const capPct = driveBase.capacityGb > 0 && cap > 0 ? ((cap / driveBase.capacityGb) - 1) * 100 : null
        const seqFactor = driveBase.seqReadRef > 0 ? seqRef / driveBase.seqReadRef : null
        const seqPct = seqFactor !== null ? (seqFactor - 1) * 100 : null
        const price = s.cheapest_offer?.is_available ? s.cheapest_offer.price_brl : null
        const pricePerTb = price !== null && cap > 0 ? (price / (cap / 1000)) : null
        return { product: s, cap, iface, seqRef, seqFactor, seqPct, capPct, price, pricePerTb }
      })
      .filter((r) => {
        if (maxBudget > 0 && (r.price === null || r.price > maxBudget)) return false
        return true
      })
      .sort((a, b) => (a.pricePerTb ?? 999999) - (b.pricePerTb ?? 999999))
  }, [storages, driveBase, maxBudget])

  // Comparativo RAM
  const ramBase = useMemo(() => {
    const ref = REF_RAMS.find((r) => r.id === baseRamKey)
    if (ref) return ref
    const p = rams.find((r) => String(r.id) === baseRamKey)
    if (!p) return REF_RAMS[0]
    return {
      id: String(p.id),
      label: p.name,
      type: specStr(p, 'type'),
      capacityGb: specNum(p, 'capacity_gb') || 8,
      speedMts: specNum(p, 'speed_mts') || 3200,
      channels: parseChannels(specStr(p, 'layout')),
    }
  }, [baseRamKey, rams])

  const ramRows = useMemo(() => {
    return rams
      .filter((r) => String(r.id) !== ramBase.id)
      .map((r) => {
        const cap = specNum(r, 'capacity_gb')
        const speed = specNum(r, 'speed_mts')
        const type = specStr(r, 'type')
        const layout = specStr(r, 'layout')
        const channels = parseChannels(layout)
        const capPct = ramBase.capacityGb > 0 && cap > 0 ? ((cap / ramBase.capacityGb) - 1) * 100 : null
        const speedPct = ramBase.speedMts > 0 && speed > 0 ? ((speed / ramBase.speedMts) - 1) * 100 : null
        const price = r.cheapest_offer?.is_available ? r.cheapest_offer.price_brl : null
        const pricePerGb = price !== null && cap > 0 ? price / cap : null
        const platformChanges = ramBase.type !== '—' && type !== '—' && ramBase.type !== type
        const channelUpgrade = channels > ramBase.channels
        return { product: r, cap, speed, type, layout, channels, capPct, speedPct, price, pricePerGb, platformChanges, channelUpgrade }
      })
      .filter((r) => {
        if (onlyUpgrades && (r.capPct ?? -1) < 0 && (r.speedPct ?? -1) <= 0) return false
        if (maxBudget > 0 && (r.price === null || r.price > maxBudget)) return false
        return true
      })
      .sort((a, b) => (b.capPct ?? -999) - (a.capPct ?? -999) || (a.pricePerGb ?? 999999) - (b.pricePerGb ?? 999999))
  }, [rams, ramBase, onlyUpgrades, maxBudget])

  const selectStyle: React.CSSProperties = {
    background: 'var(--bg-elevated)',
    color: 'var(--text)',
    border: '1px solid var(--line)',
    borderRadius: 8,
    padding: '9px 12px',
    width: '100%',
    fontSize: 13.5,
  }

  return (
    <div>
      {/* Abas de categoria */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-6" role="tablist" aria-label="Categoria de upgrade">
        {TABS.map((t) => {
          const active = tab === t.key
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setTab(t.key)
                setBrandFilter('all')
                setExpandedId(null)
              }}
              className="text-left rounded-xl p-3.5 transition-all"
              style={{
                background: active ? 'var(--accent-soft)' : 'var(--card)',
                border: `1px solid ${active ? 'var(--accent)' : 'var(--line)'}`,
                cursor: 'pointer',
              }}
            >
              <div style={{ fontWeight: 600, fontSize: 14.5, color: active ? 'var(--accent-2)' : 'var(--strong)' }}>
                {t.label}
              </div>
              <div className="mono" style={{ fontSize: 11.5, color: 'var(--dim)', marginTop: 2 }}>
                {t.hint}
              </div>
            </button>
          )
        })}
      </div>

      {/* Painel do Sistema Base */}
      <section className="card mb-6" style={{ borderColor: 'var(--accent-dim)' }}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <div className="mono text-xs uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
              Sistema base (seu PC atual)
            </div>
            <div className="text-sm" style={{ color: 'var(--dim)' }}>
              Tudo abaixo é calculado como ganho relativo (%) em cima destas peças.
            </div>
          </div>
          {(tab === 'gpu' || tab === 'cpu') && (
            <button
              type="button"
              onClick={handleDetectGpu}
              className="btn text-xs px-3 py-1.5 rounded-lg"
              style={{ background: 'var(--panel2)', border: '1px solid var(--line)', color: 'var(--text)' }}
            >
              Detectar minha GPU
            </button>
          )}
        </div>

        {detectNote && (
          <div className="text-xs mb-3 px-3 py-2 rounded-lg" style={{ background: 'var(--panel2)', color: 'var(--accent-2)' }}>
            {detectNote}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          {(tab === 'gpu' || tab === 'cpu') && (
            <>
              <div>
                <label htmlFor="base-gpu" className="text-xs block mb-1" style={{ color: 'var(--dim)' }}>
                  Placa de vídeo atual
                </label>
                <select
                  id="base-gpu"
                  value={baseGpuId ?? ''}
                  onChange={(e) => {
                    const id = Number(e.target.value) || null
                    setBaseGpuId(id)
                    const g = gpus.find((x) => x.id === id)
                    if (g) saveMeuPc(g.name, baseCpu?.name)
                  }}
                  style={selectStyle}
                >
                  {gpus.map((g) => (
                    <option key={g.id} value={g.id}>{g.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="base-cpu" className="text-xs block mb-1" style={{ color: 'var(--dim)' }}>
                  Processador atual
                </label>
                <select
                  id="base-cpu"
                  value={baseCpuId ?? ''}
                  onChange={(e) => {
                    const id = Number(e.target.value) || null
                    setBaseCpuId(id)
                    const c = cpus.find((x) => x.id === id)
                    if (baseGpu) saveMeuPc(baseGpu.name, c?.name)
                  }}
                  style={selectStyle}
                >
                  {cpus.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <div className="text-xs mb-1" style={{ color: 'var(--dim)' }}>Resolução</div>
                <div className="flex rounded-lg overflow-hidden" style={{ border: '1px solid var(--line)' }}>
                  {RESOLUTIONS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRes(r)}
                      className="mono flex-1 py-2 text-xs uppercase"
                      style={{
                        background: res === r ? 'var(--accent)' : 'var(--bg-elevated)',
                        color: res === r ? 'var(--accent-ink)' : 'var(--dim)',
                        cursor: 'pointer',
                      }}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {tab === 'storage' && (
            <div className="md:col-span-3">
              <label htmlFor="base-drive" className="text-xs block mb-1" style={{ color: 'var(--dim)' }}>
                Drive / armazenamento atual
              </label>
              <select
                id="base-drive"
                value={baseDriveKey}
                onChange={(e) => setBaseDriveKey(e.target.value)}
                style={selectStyle}
              >
                <optgroup label="Referências comuns (quem está saindo de HD / SATA)">
                  {REF_DRIVES.map((d) => (
                    <option key={d.id} value={d.id}>{d.label}</option>
                  ))}
                </optgroup>
                <optgroup label="SSDs do catálogo">
                  {storages.map((s) => (
                    <option key={s.id} value={String(s.id)}>{s.name}</option>
                  ))}
                </optgroup>
              </select>
            </div>
          )}

          {tab === 'ram' && (
            <div className="md:col-span-3">
              <label htmlFor="base-ram" className="text-xs block mb-1" style={{ color: 'var(--dim)' }}>
                Memória RAM atual
              </label>
              <select
                id="base-ram"
                value={baseRamKey}
                onChange={(e) => setBaseRamKey(e.target.value)}
                style={selectStyle}
              >
                <optgroup label="Referências comuns">
                  {REF_RAMS.map((r) => (
                    <option key={r.id} value={r.id}>{r.label}</option>
                  ))}
                </optgroup>
                <optgroup label="Kits do catálogo">
                  {rams.map((r) => (
                    <option key={r.id} value={String(r.id)}>{r.name}</option>
                  ))}
                </optgroup>
              </select>
            </div>
          )}

          <div>
            <label htmlFor="max-budget" className="text-xs block mb-1" style={{ color: 'var(--dim)' }}>
              Teto de preço (opcional)
            </label>
            <select
              id="max-budget"
              value={maxBudget}
              onChange={(e) => setMaxBudget(Number(e.target.value))}
              style={selectStyle}
            >
              <option value={0}>Sem limite</option>
              <option value={500}>até R$ 500</option>
              <option value={1000}>até R$ 1.000</option>
              <option value={2000}>até R$ 2.000</option>
              <option value={3500}>até R$ 3.500</option>
              <option value={5000}>até R$ 5.000</option>
              <option value={8000}>até R$ 8.000</option>
              <option value={15000}>até R$ 15.000</option>
            </select>
          </div>
        </div>

        {(tab === 'gpu' || tab === 'cpu' || tab === 'ram') && (
          <div className="flex flex-wrap items-center justify-between gap-3 mt-4 pt-3" style={{ borderTop: '1px solid var(--line2)' }}>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--dim)' }}>
                <input
                  type="checkbox"
                  checked={onlyUpgrades}
                  onChange={(e) => setOnlyUpgrades(e.target.checked)}
                  style={{ accentColor: 'var(--accent)' }}
                />
                Mostrar apenas opções acima da peça atual
              </label>
              {activeBrands.length > 1 && (
                <div className="flex items-center gap-1" role="group" aria-label="Filtrar por marca">
                  {['all', ...activeBrands].map((b) => {
                    const active = brandFilter === b
                    return (
                      <button
                        key={b}
                        type="button"
                        onClick={() => setBrandFilter(b)}
                        className="mono text-xs px-2.5 py-1 rounded-full"
                        style={{
                          cursor: 'pointer',
                          background: active ? 'var(--accent)' : 'var(--panel2)',
                          color: active ? 'var(--accent-ink)' : 'var(--dim)',
                          border: `1px solid ${active ? 'var(--accent)' : 'var(--line)'}`,
                        }}
                      >
                        {b === 'all' ? 'Todas' : b}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
            {(tab === 'gpu' || tab === 'cpu') && (
              <div className="mono text-xs" style={{ color: 'var(--dim)' }}>
                Base estimada ({res.toUpperCase()}):{' '}
                <strong style={{ color: 'var(--accent-2)' }}>
                  {(tab === 'gpu' ? gpuRows.baseAvg : cpuRows.baseAvg) !== null
                    ? `${Math.round((tab === 'gpu' ? gpuRows.baseAvg : cpuRows.baseAvg) as number)} FPS méd.`
                    : '—'}
                </strong>
                {loading && <span className="ml-2">atualizando…</span>}
              </div>
            )}
          </div>
        )}
      </section>

      {/* ABA: GPU */}
      {tab === 'gpu' && (
        <section style={{ opacity: loading ? 0.65 : 1, transition: 'opacity .15s' }}>
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
            <h2 className="text-xl" style={{ color: 'var(--strong)' }}>
              Trocar placa de vídeo <span className="text-sm font-normal" style={{ color: 'var(--dim)' }}>mantendo {baseCpu?.name}</span>
            </h2>
            <span className="text-xs" style={{ color: 'var(--dim2)' }}>estimativa média geométrica · clique na linha para ver por jogo</span>
          </div>

          <div className="flex flex-col gap-2.5">
            {gpuRows.rows.map((r) => {
              const barPct = Math.max(4, Math.min(100, Math.abs(r.deltaPct ?? 0)))
              const href = offerHref(r.product)
              const open = expandedId === r.product.id
              return (
                <div key={r.product.id} className="card" style={{ padding: '14px 16px' }}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setExpandedId(open ? null : r.product.id)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpandedId(open ? null : r.product.id) } }}
                    className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center cursor-pointer"
                  >
                    <div className="md:col-span-4 min-w-0">
                      <div style={{ fontWeight: 600, color: 'var(--strong)' }}>{r.product.name}</div>
                      <div className="mono text-xs" style={{ color: 'var(--dim)' }}>
                        {specStr(r.product, 'vram_gb')}GB VRAM · {specStr(r.product, 'tdp_w')}W · {specStr(r.product, 'length_mm')}mm
                      </div>
                    </div>

                    <div className="md:col-span-3">
                      <div className="flex items-baseline gap-2">
                        <span className="mono text-lg font-semibold" style={{ color: pctColor(r.deltaPct) }}>
                          {fmtPct(r.deltaPct)}
                        </span>
                        <span className="mono text-xs" style={{ color: 'var(--dim)' }}>
                          {r.deltaFps !== null ? `${r.deltaFps > 0 ? '+' : ''}${Math.round(r.deltaFps)} FPS` : '—'}
                        </span>
                      </div>
                      <div style={{ height: 5, background: 'var(--track)', borderRadius: 99, marginTop: 4, overflow: 'hidden' }}>
                        <div style={{ width: `${barPct}%`, height: '100%', background: pctColor(r.deltaPct), borderRadius: 99 }} />
                      </div>
                    </div>

                    <div className="md:col-span-2 mono">
                      <div style={{ color: 'var(--strong)', fontSize: 15 }}>
                        {r.avg !== null ? `${Math.round(r.avg)} FPS` : '—'}
                      </div>
                      <div className="text-xs" style={{ color: 'var(--dim2)' }}>média {res.toUpperCase()}</div>
                    </div>

                    <div className="md:col-span-3 flex items-center justify-between md:justify-end gap-4">
                      <div className="text-left md:text-right mono">
                        <div style={{ color: 'var(--text-mono)', fontSize: 14 }}>{fmtBrl(r.price)}</div>
                        <div className="text-xs" style={{ color: 'var(--dim2)' }}>
                          {r.costPerGain !== null ? `${fmtBrl(r.costPerGain)} / +1 FPS` : 'sem preço/ganho'}
                        </div>
                      </div>
                      {href && (
                        <div className="flex flex-col items-end gap-1" onClick={(e) => e.stopPropagation()}>
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer nofollow sponsored"
                            className="btn text-xs font-bold whitespace-nowrap px-3.5 py-2 rounded-lg"
                            style={{ background: 'var(--accent)', color: 'var(--accent-ink)', textDecoration: 'none' }}
                          >
                            Comprar →
                          </a>
                          {directStoreHref(r.product) && (
                            <a
                              href={directStoreHref(r.product) as string}
                              target="_blank"
                              rel="noopener noreferrer nofollow"
                              className="text-[10px]"
                              style={{ color: 'var(--dim2)', textDecoration: 'underline' }}
                            >
                              direto (adblock)
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {open && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 mt-3 pt-3" style={{ borderTop: '1px solid var(--line2)' }}>
                      {r.perGame.map((g) => (
                        <div key={g.slug} className="rounded-lg p-2" style={{ background: 'var(--panel2)' }}>
                          <div className="text-xs" style={{ color: 'var(--dim)' }}>{g.label}</div>
                          <div className="mono text-sm font-semibold" style={{ color: 'var(--strong)' }}>
                            {g.alt !== null ? Math.round(g.alt) : '—'} <span className="text-xs font-normal" style={{ color: 'var(--dim2)' }}>fps · {res.toUpperCase()}</span>
                          </div>
                          <div className="mono text-xs" style={{ color: pctColor(g.pct) }}>{fmtPct(g.pct)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}

            {gpuRows.rows.length === 0 && (
              <div className="card text-center text-sm" style={{ color: 'var(--dim)' }}>
                Nenhuma GPU encontrada com esses filtros. Desmarque &ldquo;apenas opções acima&rdquo; ou aumente o teto de preço.
              </div>
            )}
          </div>
        </section>
      )}

      {/* ABA: CPU */}
      {tab === 'cpu' && (
        <section style={{ opacity: loading ? 0.65 : 1, transition: 'opacity .15s' }}>
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
            <h2 className="text-xl" style={{ color: 'var(--strong)' }}>
              Trocar processador <span className="text-sm font-normal" style={{ color: 'var(--dim)' }}>mantendo {baseGpu?.name}</span>
            </h2>
            <span className="text-xs" style={{ color: 'var(--dim2)' }}>em 1440p/4K o ganho de CPU costuma cair porque o gargalo vai para a GPU</span>
          </div>

          <div className="flex flex-col gap-2.5">
            {cpuRows.rows.map((r) => {
              const barPct = Math.max(4, Math.min(100, Math.abs(r.deltaPct ?? 0)))
              const href = offerHref(r.product)
              const open = expandedId === r.product.id
              return (
                <div key={r.product.id} className="card" style={{ padding: '14px 16px' }}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setExpandedId(open ? null : r.product.id)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpandedId(open ? null : r.product.id) } }}
                    className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center cursor-pointer"
                  >
                    <div className="md:col-span-4 min-w-0">
                      <div style={{ fontWeight: 600, color: 'var(--strong)' }}>{r.product.name}</div>
                      <div className="mono text-xs flex flex-wrap gap-x-2" style={{ color: 'var(--dim)' }}>
                        <span>{r.socket}</span>
                        <span>{specStr(r.product, 'cores')}c/{specStr(r.product, 'threads')}t</span>
                        {r.socketChanges && (
                          <span style={{ color: 'var(--warn)' }}>troca placa-mãe</span>
                        )}
                      </div>
                    </div>

                    <div className="md:col-span-3">
                      <div className="flex items-baseline gap-2">
                        <span className="mono text-lg font-semibold" style={{ color: pctColor(r.deltaPct) }}>
                          {fmtPct(r.deltaPct)}
                        </span>
                        <span className="mono text-xs" style={{ color: 'var(--dim)' }}>
                          {r.deltaFps !== null ? `${r.deltaFps > 0 ? '+' : ''}${Math.round(r.deltaFps)} FPS` : '—'}
                        </span>
                      </div>
                      <div style={{ height: 5, background: 'var(--track)', borderRadius: 99, marginTop: 4, overflow: 'hidden' }}>
                        <div style={{ width: `${barPct}%`, height: '100%', background: pctColor(r.deltaPct), borderRadius: 99 }} />
                      </div>
                    </div>

                    <div className="md:col-span-2 mono">
                      <div style={{ color: 'var(--strong)', fontSize: 15 }}>
                        {r.avg !== null ? `${Math.round(r.avg)} FPS` : '—'}
                      </div>
                      <div className="text-xs" style={{ color: 'var(--dim2)' }}>média {res.toUpperCase()}</div>
                    </div>

                    <div className="md:col-span-3 flex items-center justify-between md:justify-end gap-4">
                      <div className="text-left md:text-right mono">
                        <div style={{ color: 'var(--text-mono)', fontSize: 14 }}>{fmtBrl(r.price)}</div>
                        <div className="text-xs" style={{ color: 'var(--dim2)' }}>
                          {r.costPerGain !== null ? `${fmtBrl(r.costPerGain)} / +1 FPS` : 'sem preço/ganho'}
                        </div>
                      </div>
                      {href && (
                        <div className="flex flex-col items-end gap-1" onClick={(e) => e.stopPropagation()}>
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer nofollow sponsored"
                            className="btn text-xs font-bold whitespace-nowrap px-3.5 py-2 rounded-lg"
                            style={{ background: 'var(--accent)', color: 'var(--accent-ink)', textDecoration: 'none' }}
                          >
                            Comprar →
                          </a>
                          {directStoreHref(r.product) && (
                            <a
                              href={directStoreHref(r.product) as string}
                              target="_blank"
                              rel="noopener noreferrer nofollow"
                              className="text-[10px]"
                              style={{ color: 'var(--dim2)', textDecoration: 'underline' }}
                            >
                              direto (adblock)
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {open && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 mt-3 pt-3" style={{ borderTop: '1px solid var(--line2)' }}>
                      {r.perGame.map((g) => (
                        <div key={g.slug} className="rounded-lg p-2" style={{ background: 'var(--panel2)' }}>
                          <div className="text-xs" style={{ color: 'var(--dim)' }}>{g.label}</div>
                          <div className="mono text-sm font-semibold" style={{ color: 'var(--strong)' }}>
                            {g.alt !== null ? Math.round(g.alt) : '—'} <span className="text-xs font-normal" style={{ color: 'var(--dim2)' }}>fps · {res.toUpperCase()}</span>
                          </div>
                          <div className="mono text-xs" style={{ color: pctColor(g.pct) }}>{fmtPct(g.pct)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}

            {cpuRows.rows.length === 0 && (
              <div className="card text-center text-sm" style={{ color: 'var(--dim)' }}>
                Nenhum processador acima do atual rende mais FPS com esta GPU em {res.toUpperCase()} — aqui o gargalo é a placa de vídeo.
              </div>
            )}
          </div>
        </section>
      )}

      {/* ABA: DRIVE / SSD */}
      {tab === 'storage' && (
        <section>
          <div className="card mb-4" style={{ background: 'var(--panel2)', padding: '12px 16px' }}>
            <div className="text-xs leading-relaxed" style={{ color: 'var(--dim)' }}>
              <strong style={{ color: 'var(--strong)' }}>Nota honesta sobre FPS em SSDs:</strong> trocar de HD ou SATA para NVMe
              praticamente <strong>não altera o FPS médio</strong> (cerca de 0%), mas reduz drasticamente o tempo de boot,
              carregamento de jogos e travamentos de streaming de textura. Os múltiplos de leitura abaixo usam a{' '}
              <em>faixa típica da classe de interface</em> (HDD ~150 MB/s · SATA SSD ~550 MB/s · PCIe 3.0 ~3.000 MB/s · PCIe 4.0 ~5.500 MB/s),
              não medição individual de cada modelo.
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            {driveRows.map((r) => {
              const href = offerHref(r.product)
              const inner = (
                <>
                  <div className="md:col-span-4">
                    <div style={{ fontWeight: 600, color: 'var(--strong)' }}>{r.product.name}</div>
                    <div className="mono text-xs" style={{ color: 'var(--dim)' }}>
                      {r.iface} · {r.cap >= 1000 ? `${(r.cap / 1000).toFixed(r.cap % 1000 === 0 ? 0 : 1)} TB` : `${r.cap} GB`}
                    </div>
                  </div>
                  <div className="md:col-span-3 mono">
                    <div style={{ color: pctColor(r.seqPct), fontSize: 16, fontWeight: 600 }}>
                      {r.seqFactor !== null ? `${r.seqFactor.toFixed(1)}×` : '—'}
                      <span className="text-xs font-normal ml-2" style={{ color: 'var(--dim)' }}>
                        ({fmtPct(r.seqPct)} leitura ref.)
                      </span>
                    </div>
                    <div className="text-xs" style={{ color: 'var(--dim2)' }}>FPS médio: ~0% (load/boot)</div>
                  </div>
                  <div className="md:col-span-2 mono">
                    <div style={{ color: pctColor(r.capPct), fontSize: 15 }}>
                      {fmtPct(r.capPct)} espaço
                    </div>
                    <div className="text-xs" style={{ color: 'var(--dim2)' }}>
                      vs {driveBase.capacityGb >= 1000 ? `${driveBase.capacityGb / 1000} TB` : `${driveBase.capacityGb} GB`}
                    </div>
                  </div>
                  <div className="md:col-span-3 flex items-center justify-between md:justify-end gap-3 mono">
                    <div className="text-left md:text-right">
                      <div style={{ color: 'var(--text-mono)', fontSize: 14, fontWeight: 600 }}>{fmtBrl(r.price)}</div>
                      <div className="text-xs" style={{ color: 'var(--dim2)' }}>
                        {r.pricePerTb !== null ? `${fmtBrl(r.pricePerTb)} / TB` : 'sem preço'}
                      </div>
                    </div>
                    {href && (
                      <span
                        className="text-xs font-bold whitespace-nowrap px-3.5 py-2 rounded-lg"
                        style={{ background: 'var(--accent)', color: 'var(--accent-ink)' }}
                      >
                        Comprar →
                      </span>
                    )}
                  </div>
                </>
              )
              return href ? (
                <a
                  key={r.product.id}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer nofollow sponsored"
                  className="card hovcard grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
                  style={{ padding: '14px 16px', borderColor: 'var(--accent-dim)', textDecoration: 'none', color: 'inherit', cursor: 'pointer' }}
                >
                  {inner}
                </a>
              ) : (
                <div key={r.product.id} className="card grid grid-cols-1 md:grid-cols-12 gap-3 items-center" style={{ padding: '14px 16px' }}>
                  {inner}
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* ABA: RAM */}
      {tab === 'ram' && (
        <section>
          <div className="card mb-4" style={{ background: 'var(--panel2)', padding: '12px 16px' }}>
            <div className="text-xs leading-relaxed" style={{ color: 'var(--dim)' }}>
              <strong style={{ color: 'var(--strong)' }}>Nota honesta sobre RAM:</strong> o maior impacto em jogos vem de sair de{' '}
              <strong>8GB para 16GB/32GB</strong> e de <strong>single-channel (1×) para dual-channel (2×)</strong> (reduz quedas de 1% low e engasgos).
              Não exibimos FPS artificial para RAM porque o ganho varia muito por jogo e placa-mãe.
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            {ramRows.map((r) => {
              const href = offerHref(r.product)
              const inner = (
                <>
                  <div className="md:col-span-4">
                    <div style={{ fontWeight: 600, color: 'var(--strong)' }}>{r.product.name}</div>
                    <div className="mono text-xs flex flex-wrap gap-x-2" style={{ color: 'var(--dim)' }}>
                      <span>{r.type} · {r.layout}</span>
                      <span>{r.speed} MT/s</span>
                      {r.platformChanges && <span style={{ color: 'var(--warn)' }}>muda plataforma</span>}
                    </div>
                  </div>
                  <div className="md:col-span-3 mono">
                    <div style={{ color: pctColor(r.capPct), fontSize: 16, fontWeight: 600 }}>
                      {fmtPct(r.capPct)} capacidade
                    </div>
                    <div className="text-xs" style={{ color: r.channelUpgrade ? 'var(--fresh)' : 'var(--dim2)' }}>
                      {r.channelUpgrade ? 'ganho de dual-channel (2×)' : r.channels >= 2 ? 'dual-channel' : 'single-channel'}
                    </div>
                  </div>
                  <div className="md:col-span-2 mono">
                    <div style={{ color: pctColor(r.speedPct), fontSize: 15 }}>
                      {fmtPct(r.speedPct)} freq.
                    </div>
                    <div className="text-xs" style={{ color: 'var(--dim2)' }}>vs {ramBase.speedMts} MT/s</div>
                  </div>
                  <div className="md:col-span-3 flex items-center justify-between md:justify-end gap-3 mono">
                    <div className="text-left md:text-right">
                      <div style={{ color: 'var(--text-mono)', fontSize: 14, fontWeight: 600 }}>{fmtBrl(r.price)}</div>
                      <div className="text-xs" style={{ color: 'var(--dim2)' }}>
                        {r.pricePerGb !== null ? `${fmtBrl(r.pricePerGb)} / GB` : 'sem preço'}
                      </div>
                    </div>
                    {href && (
                      <span
                        className="text-xs font-bold whitespace-nowrap px-3.5 py-2 rounded-lg"
                        style={{ background: 'var(--accent)', color: 'var(--accent-ink)' }}
                      >
                        Comprar →
                      </span>
                    )}
                  </div>
                </>
              )
              return href ? (
                <a
                  key={r.product.id}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer nofollow sponsored"
                  className="card hovcard grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
                  style={{ padding: '14px 16px', borderColor: 'var(--accent-dim)', textDecoration: 'none', color: 'inherit', cursor: 'pointer' }}
                >
                  {inner}
                </a>
              ) : (
                <div key={r.product.id} className="card grid grid-cols-1 md:grid-cols-12 gap-3 items-center" style={{ padding: '14px 16px' }}>
                  {inner}
                </div>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}
