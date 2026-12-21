'use client'

import { useMemo, useState } from 'react'

export type CatalogPart = {
  id: number
  sku: string
  name: string
  category: string
  brand: string | null
  specs: Record<string, unknown>
}

type FpsMap = Record<number, Record<string, number>>

const GAMES: [string, string][] = [
  ['cs2', 'CS2'],
  ['valorant', 'Valorant'],
  ['fortnite', 'Fortnite'],
  ['cyberpunk-2077', 'Cyberpunk'],
  ['elden-ring', 'Elden Ring'],
]

const RESOLUTIONS = ['1080p', '1440p', '4k'] as const
type Res = (typeof RESOLUTIONS)[number]

function specVal(p: CatalogPart, key: string): string {
  const v = p.specs?.[key]
  return v === undefined || v === null ? '—' : String(v)
}

function specNum(p: CatalogPart, key: string): number {
  const v = Number(p.specs?.[key])
  return Number.isFinite(v) ? v : 0
}

export default function PecasExplorer({
  gpus,
  cpus,
  initialCpuId,
  initialFps,
}: {
  gpus: CatalogPart[]
  cpus: CatalogPart[]
  initialCpuId: number | null
  initialFps: FpsMap
}) {
  const [res, setRes] = useState<Res>('1080p')
  const [cpuId, setCpuId] = useState<number | null>(initialCpuId)
  const [fpsByGpu, setFpsByGpu] = useState<FpsMap>(initialFps)
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [brand, setBrand] = useState<string>('all')
  const [minVram, setMinVram] = useState<number>(0)

  const brands = useMemo(() => {
    const set = new Set<string>()
    for (const g of gpus) if (g.brand) set.add(g.brand)
    return Array.from(set).sort()
  }, [gpus])

  async function reloadFps(nextCpuId: number | null, nextRes: Res) {
    if (!nextCpuId) return
    setLoading(true)
    try {
      const apiBase = process.env.NEXT_PUBLIC_API_BASE || '/api'
      const r = await fetch(`${apiBase}/fps/by-cpu?cpu=${nextCpuId}&res=${nextRes}`)
      if (!r.ok) return
      const bulk = (await r.json()) as Record<string, Record<string, number>>
      const next: FpsMap = {}
      for (const [gid, games] of Object.entries(bulk)) next[Number(gid)] = games
      setFpsByGpu(next)
    } finally {
      setLoading(false)
    }
  }

  const filteredGpus = useMemo(() => {
    const q = query.trim().toLowerCase()
    return gpus.filter((g) => {
      if (brand !== 'all' && g.brand !== brand) return false
      if (minVram > 0 && specNum(g, 'vram_gb') < minVram) return false
      if (q && !g.name.toLowerCase().includes(q) && !(g.brand ?? '').toLowerCase().includes(q)) {
        return false
      }
      return true
    })
  }, [gpus, brand, minVram, query])

  const filteredCpus = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return cpus
    return cpus.filter(
      (c) => c.name.toLowerCase().includes(q) || (c.brand ?? '').toLowerCase().includes(q),
    )
  }, [cpus, query])

  const selectedCpu = cpus.find((c) => c.id === cpuId)

  return (
    <>
      {/* Banco de FPS interativo */}
      <section className="mb-14">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-4">
          <div>
            <h2 className="text-2xl mb-1" style={{ fontFamily: 'var(--font-plex), "IBM Plex Sans", sans-serif' }}>
              Banco de FPS — estimativas em {res.toUpperCase()}
            </h2>
            <p className="text-sm text-secondary">
              CPU selecionada: <strong>{selectedCpu?.name ?? '—'}</strong> · valores são{' '}
              <strong>estimativas</strong> (âncora+escala), não medições.{' '}
              <a href="/como-medimos" style={{ color: 'var(--accent-gold)' }}>como medimos →</a>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded overflow-hidden" style={{ border: '1px solid var(--line)' }}>
              {RESOLUTIONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => {
                    setRes(r)
                    reloadFps(cpuId, r)
                  }}
                  className="px-3 py-1.5 text-xs uppercase"
                  style={{
                    fontFamily: 'var(--font-plex-mono), monospace',
                    background: res === r ? 'var(--accent)' : 'transparent',
                    color: res === r ? 'var(--accent-ink)' : 'var(--dim)',
                    cursor: 'pointer',
                  }}
                >
                  {r}
                </button>
              ))}
            </div>

            {cpus.length > 0 && (
              <select
                aria-label="CPU para simulação de FPS"
                value={cpuId ?? ''}
                onChange={(e) => {
                  const nextId = Number(e.target.value) || null
                  setCpuId(nextId)
                  reloadFps(nextId, res)
                }}
                className="text-xs px-2.5 py-1.5 rounded"
                style={{
                  background: 'var(--card)',
                  color: 'var(--text)',
                  border: '1px solid var(--line)',
                }}
              >
                {cpus.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Filtros de GPU */}
        <div className="flex flex-wrap gap-2 mb-4">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar GPU ou CPU (ex: RTX 4060, Ryzen)..."
            className="text-xs px-3 py-1.5 rounded flex-1 min-w-[200px]"
            style={{ background: 'var(--card)', color: 'var(--text)', border: '1px solid var(--line)' }}
          />
          <select
            aria-label="Filtrar por marca"
            value={brand}
            onChange={(e) => setBrand(e.target.value)}
            className="text-xs px-2.5 py-1.5 rounded"
            style={{ background: 'var(--card)', color: 'var(--text)', border: '1px solid var(--line)' }}
          >
            <option value="all">Todas as marcas</option>
            {brands.map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>
          <select
            aria-label="Filtrar por VRAM mínima"
            value={minVram}
            onChange={(e) => setMinVram(Number(e.target.value))}
            className="text-xs px-2.5 py-1.5 rounded"
            style={{ background: 'var(--card)', color: 'var(--text)', border: '1px solid var(--line)' }}
          >
            <option value={0}>Qualquer VRAM</option>
            <option value={8}>8 GB+ VRAM</option>
            <option value={12}>12 GB+ VRAM</option>
            <option value={16}>16 GB+ VRAM</option>
          </select>
        </div>

        <div style={{ overflowX: 'auto', opacity: loading ? 0.6 : 1, transition: 'opacity .15s' }}>
          <table className="w-full text-sm" style={{ borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border, #333)' }}>
                <th className="text-left py-2 pr-4">GPU</th>
                {GAMES.map(([, label]) => (
                  <th key={label} className="text-right py-2 px-3" style={{ fontFamily: 'var(--font-plex-mono), monospace' }}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredGpus.map((g) => (
                <tr key={g.id} style={{ borderBottom: '1px solid var(--border, #222)' }}>
                  <td className="py-2 pr-4">
                    <div>{g.name}</div>
                    <div className="text-xs text-secondary">
                      {specVal(g, 'vram_gb')}GB · {specVal(g, 'tdp_w')}W ·{' '}
                      <a href={`/upgrade?gpu=${encodeURIComponent(g.name)}`} style={{ color: 'var(--accent-gold)' }}>
                        simular upgrade →
                      </a>
                    </div>
                  </td>
                  {GAMES.map(([slug]) => {
                    const v = fpsByGpu[g.id]?.[slug]
                    return (
                      <td key={slug} className="text-right py-2 px-3 num-mono" style={{ fontFamily: 'var(--font-plex-mono), monospace' }}>
                        {v !== undefined ? `${Math.round(v)}` : '—'}
                        <span className="text-secondary" style={{ fontSize: '0.7em' }}> fps ({res})</span>
                      </td>
                    )
                  })}
                </tr>
              ))}
              {filteredGpus.length === 0 && (
                <tr>
                  <td colSpan={GAMES.length + 1} className="py-6 text-center text-xs text-secondary">
                    Nenhuma GPU encontrada com esses filtros.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Catálogo filtrado */}
      <section>
        <h2 className="text-2xl mb-4" style={{ fontFamily: 'var(--font-plex), "IBM Plex Sans", sans-serif' }}>
          No catálogo ({filteredGpus.length} GPUs · {filteredCpus.length} CPUs)
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredGpus.map((g) => (
            <div key={g.id} className="card flex justify-between items-center">
              <div>
                <div>{g.name}</div>
                <div className="text-xs text-secondary">{g.brand} · {specVal(g, 'vram_gb')}GB · {specVal(g, 'tdp_w')}W</div>
              </div>
              <div className="text-xs num-mono" style={{ fontFamily: 'var(--font-plex-mono), monospace', color: 'var(--text-mono)' }}>
                {specVal(g, 'length_mm')}mm
              </div>
            </div>
          ))}
          {filteredCpus.map((c) => (
            <div key={c.id} className="card flex justify-between items-center">
              <div>
                <div>{c.name}</div>
                <div className="text-xs text-secondary">{c.brand} · {specVal(c, 'socket')} · {specVal(c, 'cores')}c/{specVal(c, 'threads')}t</div>
              </div>
              <div className="text-xs num-mono" style={{ fontFamily: 'var(--font-plex-mono), monospace', color: 'var(--text-mono)' }}>
                {specVal(c, 'tdp_w')}W
              </div>
            </div>
          ))}
        </div>
      </section>
    </>
  )
}
