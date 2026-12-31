'use client'

import { useMemo, useState } from 'react'

export type CatalogOffer = {
  merchant_id: number
  price_brl: number
  url: string
  affiliate_url: string | null
  is_available: boolean
}

export type AmazonLink = {
  url: string
  label: string
  position: 'below_primary' | 'normal' | string
  link_only: boolean
}

export type PisoGamerInfo = {
  version: string
  anchor_sku: string
  threshold_fps: number
  suite_fps: number | null
  status: 'acima_do_piso' | 'abaixo_do_piso' | 'sem_dados' | string
  ratio: number | null
  label: string
  gamer_eligible: boolean
  is_apu?: boolean
  build_label?: string
}

export type UsedIndicative = {
  product_sku: string
  source: 'olx' | 'ml_usado' | string
  n_valid: number
  median_brl: number
  p25_brl: number
  p75_brl: number
  collected_at: string
  label: string
  is_offer: boolean
}

export type CatalogPart = {
  id: number
  sku: string
  name: string
  category: string
  brand: string | null
  specs: Record<string, unknown>
  cheapest_offer?: CatalogOffer | null
  offer_label?: string | null
  amazon_link?: AmazonLink | null
  piso_gamer?: PisoGamerInfo | null
  fps_grade?: string | null
}

type FpsMap = Record<number, Record<string, number>>
type CatKey = 'gpu' | 'cpu' | 'motherboard' | 'ram' | 'storage' | 'psu' | 'case' | 'cooler'

const CATEGORIES: ReadonlyArray<{ key: CatKey; label: string; short: string }> = [
  { key: 'gpu', label: 'Placas de vídeo', short: 'GPUs' },
  { key: 'cpu', label: 'Processadores', short: 'CPUs' },
  { key: 'motherboard', label: 'Placas-mãe', short: 'Placas-mãe' },
  { key: 'ram', label: 'Memória RAM', short: 'RAM' },
  { key: 'storage', label: 'Armazenamento', short: 'SSDs' },
  { key: 'psu', label: 'Fontes', short: 'Fontes' },
  { key: 'case', label: 'Gabinetes', short: 'Gabinetes' },
  { key: 'cooler', label: 'Coolers', short: 'Coolers' },
]

const GAMES: ReadonlyArray<readonly [string, string]> = [
  ['cs2', 'CS2'],
  ['valorant', 'Valorant'],
  ['fortnite', 'Fortnite'],
  ['cyberpunk-2077', 'Cyberpunk'],
  ['rdr2', 'RDR2'],
]

const RESOLUTIONS = ['1080p', '1440p', '4k'] as const
type Res = (typeof RESOLUTIONS)[number]

function specVal(p: CatalogPart, key: string): string {
  const v = p.specs?.[key]
  return v === undefined || v === null || String(v).trim() === '' ? '—' : String(v)
}

function specNum(p: CatalogPart, key: string): number {
  const v = Number(p.specs?.[key])
  return Number.isFinite(v) && v > 0 ? v : 0
}

function fmtBrl(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n) || n <= 0) return '—'
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
}

function isDemoOffer(o: CatalogOffer | null | undefined): boolean {
  if (!o) return false
  const u = (o.url || '').toLowerCase()
  return !u || u.includes('amostra') || u.includes('example.com')
}

function validOffer(p: CatalogPart): CatalogOffer | null {
  const o = p.cheapest_offer
  if (!o || !o.is_available || !(o.price_brl > 0) || isDemoOffer(o)) return null
  return o
}

function storeLabel(o: CatalogOffer): string {
  const u = (o.url || '').toLowerCase()
  if (u.includes('kabum')) return 'KaBuM!'
  if (u.includes('terabyte')) return 'Terabyte'
  if (u.includes('mercadolivre') || u.includes('mercadolibre') || u.includes('meli')) return 'Mercado Livre'
  if (u.includes('pichau')) return 'Pichau'
  if (u.includes('amazon')) return 'Amazon'
  return 'Loja'
}

function isAwin(o: CatalogOffer): boolean {
  return Boolean(o.affiliate_url && o.affiliate_url.toLowerCase().includes('awin1.com'))
}

function PisoBadge({ part }: { part: CatalogPart }) {
  const pg = part.piso_gamer
  if (!pg) return null
  if (pg.is_apu) {
    return (
      <span
        className="mono text-[10px] px-1.5 py-0.5 rounded ml-1.5 align-middle"
        style={{ background: 'var(--bg-2)', color: 'var(--accent-2)', border: '1px solid var(--line)' }}
      >
        {pg.build_label || 'Base para upgrade'}
      </span>
    )
  }
  if (pg.status === 'abaixo_do_piso') {
    return (
      <span
        className="mono text-[10px] px-1.5 py-0.5 rounded ml-1.5 align-middle"
        style={{ background: 'rgba(234,179,8,0.12)', color: '#eab308', border: '1px solid rgba(234,179,8,0.35)' }}
      >
        Abaixo do Piso Gamer
      </span>
    )
  }
  return null
}

function UsedIndicativeNote({ items }: { items?: UsedIndicative[] }) {
  if (!items || items.length === 0) return null
  return (
    <div className="flex flex-col items-end gap-0.5 mt-1">
      {items.map((u) => (
        <div
          key={`${u.product_sku}-${u.source}`}
          className="mono text-[10px] text-right"
          style={{ color: 'var(--dim)', maxWidth: 260 }}
          title={u.label}
        >
          <span>{u.label}:</span>{' '}
          <strong style={{ color: 'var(--text)' }}>{fmtBrl(u.median_brl)}</strong>{' '}
          <span style={{ color: 'var(--dim2)' }}>
            (p25–p75: {fmtBrl(u.p25_brl)}–{fmtBrl(u.p75_brl)})
          </span>
        </div>
      ))}
    </div>
  )
}

function OfferCell({ part, used }: { part: CatalogPart; used?: UsedIndicative[] }) {
  const o = validOffer(part)
  const amz = part.amazon_link
  const label = part.offer_label || 'Menor oferta'

  if (!o && !amz) {
    return (
      <div className="flex flex-col items-end">
        <span className="mono text-xs" style={{ color: 'var(--dim2)' }}>sem oferta ativa</span>
        <UsedIndicativeNote items={used} />
      </div>
    )
  }
  const href = o ? o.affiliate_url || o.url : null
  return (
    <div className="flex flex-col items-end gap-1">
      {o && href && (
        <>
          <span className="mono text-[10px]" style={{ color: label === 'Oportunidade sugerida' ? 'var(--accent-2)' : 'var(--dim2)' }}>
            {label}
          </span>
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer nofollow sponsored"
            className="btn mono text-xs font-bold whitespace-nowrap px-3 py-1.5 rounded-lg"
            style={{ background: 'var(--accent)', color: 'var(--accent-ink)', textDecoration: 'none' }}
          >
            {fmtBrl(o.price_brl)} · {storeLabel(o)} →
          </a>
        </>
      )}
      {amz && (
        <a
          href={amz.url}
          target="_blank"
          rel="noopener noreferrer nofollow sponsored"
          className="btn mono text-[11px] font-semibold whitespace-nowrap px-3 py-1.5 rounded-lg"
          style={{
            background: 'var(--bg-2)',
            color: 'var(--strong)',
            border: `1px solid ${amz.position === 'below_primary' ? 'var(--accent-dim)' : 'var(--line)'}`,
            textDecoration: 'none',
          }}
        >
          Ver preço na Amazon →
        </a>
      )}
      {o && isAwin(o) && (
        <a
          href={o.url}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="mono text-[10px]"
          style={{ color: 'var(--dim2)', textDecoration: 'underline' }}
        >
          direto (adblock)
        </a>
      )}
      <UsedIndicativeNote items={used} />
    </div>
  )
}

export default function PecasExplorer({
  byCategory,
  initialCpuId,
  initialFps,
  usedBySku = {},
}: {
  byCategory: Record<CatKey, CatalogPart[]>
  initialCpuId: number | null
  initialFps: FpsMap
  usedBySku?: Record<string, UsedIndicative[]>
}) {
  const [activeCat, setActiveCat] = useState<CatKey>('gpu')
  const [gpuView, setGpuView] = useState<'fps' | 'specs'>('fps')
  const [priceTrack, setPriceTrack] = useState<'novo' | 'usado'>('novo')
  const [res, setRes] = useState<Res>('1080p')
  const [cpuId, setCpuId] = useState<number | null>(initialCpuId)
  const [fpsByGpu, setFpsByGpu] = useState<FpsMap>(initialFps)
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [brand, setBrand] = useState<string>('all')
  const [onlyInStock, setOnlyInStock] = useState(false)
  const [minVram, setMinVram] = useState<number>(0)

  const cpus = byCategory.cpu
  const activeItems = byCategory[activeCat]

  const brands = useMemo(() => {
    const set = new Set<string>()
    for (const item of activeItems) if (item.brand) set.add(item.brand)
    return Array.from(set).sort()
  }, [activeItems])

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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return activeItems
      .filter((item) => {
        if (brand !== 'all' && item.brand !== brand) return false
        if (onlyInStock && !validOffer(item)) return false
        if (activeCat === 'gpu' && minVram > 0 && specNum(item, 'vram_gb') < minVram) return false
        if (q && !item.name.toLowerCase().includes(q) && !(item.brand ?? '').toLowerCase().includes(q)) {
          return false
        }
        return true
      })
      .sort((a, b) => {
        if (activeCat === 'gpu' && priceTrack === 'usado') {
          const ua = usedBySku[a.sku]?.[0]?.median_brl ?? 9999999
          const ub = usedBySku[b.sku]?.[0]?.median_brl ?? 9999999
          return ua - ub
        }
        const pa = validOffer(a)?.price_brl ?? 9999999
        const pb = validOffer(b)?.price_brl ?? 9999999
        return pa - pb
      })
  }, [activeItems, activeCat, brand, onlyInStock, minVram, query, priceTrack, usedBySku])

  const selectedCpu = cpus.find((c) => c.id === cpuId)

  return (
    <div>
      {/* Menu de abas para todas as 8 categorias */}
      <div
        role="tablist"
        aria-label="Categorias de peças"
        style={{
          display: 'flex',
          gap: 8,
          overflowX: 'auto',
          paddingBottom: 6,
          marginBottom: 20,
          scrollbarWidth: 'none',
        }}
      >
        {CATEGORIES.map((c) => {
          const active = activeCat === c.key
          const count = byCategory[c.key].length
          return (
            <button
              key={c.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setActiveCat(c.key)
                setBrand('all')
                setMinVram(0)
              }}
              className="btn whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2"
              style={{
                background: active ? 'var(--accent)' : 'var(--bg-1)',
                color: active ? 'var(--accent-ink)' : 'var(--text)',
                border: `1px solid ${active ? 'var(--accent)' : 'var(--line)'}`,
              }}
            >
              <span>{c.label}</span>
              <span
                className="mono text-[10.5px] px-1.5 py-0.5 rounded-full"
                style={{
                  background: active ? 'rgba(10,11,14,0.18)' : 'var(--bg-2)',
                  color: active ? 'var(--accent-ink)' : 'var(--dim)',
                }}
              >
                {count}
              </span>
            </button>
          )
        })}
      </div>

      {/* Controles de busca e filtro */}
      <div className="card mb-5" style={{ padding: '14px 16px' }}>
        <div className="flex flex-wrap gap-2.5 items-center">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Buscar em ${CATEGORIES.find((c) => c.key === activeCat)?.label}...`}
            className="text-sm px-3 py-2 rounded-lg flex-1 min-w-[200px]"
            style={{ background: 'var(--bg-2)', color: 'var(--strong)', border: '1px solid var(--line)' }}
          />
          <select
            aria-label="Filtrar por marca"
            value={brand}
            onChange={(e) => setBrand(e.target.value)}
            className="text-xs px-3 py-2 rounded-lg"
            style={{ background: 'var(--bg-2)', color: 'var(--text)', border: '1px solid var(--line)' }}
          >
            <option value="all">Todas as marcas</option>
            {brands.map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>

          {activeCat === 'gpu' && (
            <>
              <div className="flex rounded-lg overflow-hidden" role="group" aria-label="Modo de visualização de GPUs" style={{ border: '1px solid var(--line)' }}>
                {(
                  [
                    ['fps', 'FPS por jogo'],
                    ['specs', 'Métricas técnicas'],
                  ] as const
                ).map(([mode, lbl]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setGpuView(mode)}
                    className="px-3 py-2 text-xs font-semibold whitespace-nowrap"
                    style={{
                      background: gpuView === mode ? 'var(--accent)' : 'var(--bg-2)',
                      color: gpuView === mode ? 'var(--accent-ink)' : 'var(--dim)',
                      cursor: 'pointer',
                    }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <select
                aria-label="Filtrar por VRAM mínima"
                value={minVram}
                onChange={(e) => setMinVram(Number(e.target.value))}
                className="text-xs px-3 py-2 rounded-lg"
                style={{ background: 'var(--bg-2)', color: 'var(--text)', border: '1px solid var(--line)' }}
              >
                <option value={0}>Qualquer VRAM</option>
                <option value={8}>8 GB+ VRAM</option>
                <option value={12}>12 GB+ VRAM</option>
                <option value={16}>16 GB+ VRAM</option>
              </select>

              {gpuView === 'fps' && (
                <>
                  {Object.keys(usedBySku).length > 0 && (
                    <div className="flex rounded-lg overflow-hidden" role="group" aria-label="Trilha de custo-benefício" style={{ border: '1px solid var(--line)' }}>
                      {(
                        [
                          ['novo', 'Novo (loja)'],
                          ['usado', 'Usado (indicativo)'],
                        ] as const
                      ).map(([t, lbl]) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setPriceTrack(t)}
                          className="px-2.5 py-2 text-xs font-semibold whitespace-nowrap"
                          style={{
                            background: priceTrack === t ? 'var(--accent)' : 'var(--bg-2)',
                            color: priceTrack === t ? 'var(--accent-ink)' : 'var(--dim)',
                            cursor: 'pointer',
                          }}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="flex rounded-lg overflow-hidden" style={{ border: '1px solid var(--line)' }}>
                    {RESOLUTIONS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => {
                          setRes(r)
                          reloadFps(cpuId, r)
                        }}
                        className="mono px-2.5 py-2 text-xs uppercase"
                        style={{
                          background: res === r ? 'var(--accent)' : 'var(--bg-2)',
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
                      aria-label="CPU de referência para FPS"
                      value={cpuId ?? ''}
                      onChange={(e) => {
                        const nextId = Number(e.target.value) || null
                        setCpuId(nextId)
                        reloadFps(nextId, res)
                      }}
                      className="text-xs px-2.5 py-2 rounded-lg"
                      style={{ background: 'var(--bg-2)', color: 'var(--text)', border: '1px solid var(--line)' }}
                    >
                      {cpus.map((c) => (
                        <option key={c.id} value={c.id}>CPU ref.: {c.name}</option>
                      ))}
                    </select>
                  )}
                </>
              )}
            </>
          )}

          <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer" style={{ color: 'var(--dim)' }}>
            <input
              type="checkbox"
              checked={onlyInStock}
              onChange={(e) => setOnlyInStock(e.target.checked)}
              style={{ accentColor: 'var(--accent)' }}
            />
            Só com oferta ativa
          </label>
        </div>
      </div>

      {/* ── ABA GPU: alterna entre FPS por jogo e Métricas técnicas ── */}
      {activeCat === 'gpu' && gpuView === 'fps' && (
        <section>
          <div className="proof-strip mono mb-4">
            <span>✓ FPS estimado em {res.toUpperCase()} com {selectedCpu?.name ?? 'CPU ref.'} (anchor+scale · Tom&apos;s Hardware)</span>
            <span>· <a href="/monitor" style={{ color: 'var(--accent-2)', textDecoration: 'underline' }}>Qual monitor combina?</a></span>
            <span>· <a href="/fonte" style={{ color: 'var(--accent-2)', textDecoration: 'underline' }}>Calcular fonte</a></span>
          </div>

          <div style={{ overflowX: 'auto', opacity: loading ? 0.6 : 1, transition: 'opacity .15s' }}>
            <table className="w-full text-sm" style={{ borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--line)' }}>
                  <th className="text-left py-2.5 pr-4">Placa de vídeo</th>
                  {GAMES.map(([, label]) => (
                    <th key={label} className="text-right py-2.5 px-2.5 mono text-xs" style={{ color: 'var(--dim)' }}>
                      {label}
                    </th>
                  ))}
                  <th className="text-right py-2.5 pl-4 mono text-xs" style={{ color: 'var(--dim)' }}>Menor oferta</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((g) => (
                  <tr key={g.id} style={{ borderBottom: '1px solid var(--line2)' }}>
                    <td className="py-3 pr-4">
                      <div style={{ fontWeight: 600, color: 'var(--strong)' }}>
                        {g.name}
                        <PisoBadge part={g} />
                      </div>
                      <div className="mono text-xs mt-0.5" style={{ color: 'var(--dim)' }}>
                        {specVal(g, 'vram_gb')}GB VRAM · {specVal(g, 'tdp_w')}W · {specVal(g, 'length_mm')}mm ·{' '}
                        <a href={`/upgrade?tab=gpu&gpu=${encodeURIComponent(g.name)}`} style={{ color: 'var(--accent-2)' }}>
                          simular upgrade →
                        </a>
                      </div>
                    </td>
                    {GAMES.map(([slug]) => {
                      const v = fpsByGpu[g.id]?.[slug]
                      return (
                        <td key={slug} className="text-right py-3 px-2.5 mono" style={{ color: 'var(--strong)' }}>
                          {v !== undefined ? `${Math.round(v)}` : '—'}
                          <span style={{ color: 'var(--dim2)', fontSize: '0.72em' }}> fps ({res})</span>
                        </td>
                      )
                    })}
                    <td className="text-right py-3 pl-4">
                      <OfferCell part={g} used={usedBySku[g.sku]} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ── ABA GPU (Métricas técnicas: VRAM, TDP, comprimento, barramento, conector, slots) ── */}
      {activeCat === 'gpu' && gpuView === 'specs' && (
        <section className="flex flex-col gap-2.5">
          {filtered.map((g) => {
            const vram = specNum(g, 'vram_gb')
            const tdp = specNum(g, 'tdp_w')
            const len = specNum(g, 'length_mm')
            const thick = specNum(g, 'thickness_mm')
            const slots = specVal(g, 'slots')
            const bus = specVal(g, 'bus')
            const conn = specVal(g, 'power_connector')
            const gpuMetrics = [
              { label: 'VRAM', value: vram ? `${vram} GB` : '—' },
              { label: 'Consumo (TDP)', value: tdp ? `${tdp} W` : '—' },
              { label: 'Comprimento', value: len ? `${Math.round(len)} mm` : '—' },
              { label: 'Espessura', value: thick ? `${Math.round(thick)} mm${slots !== '—' ? ` (${slots}s)` : ''}` : slots !== '—' ? `${slots} slots` : '—' },
              { label: 'Barramento', value: bus },
              { label: 'Conector', value: conn },
            ]
            return (
              <div
                key={g.id}
                className="card grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
                style={{ padding: '14px 18px' }}
              >
                <div className="md:col-span-3 min-w-0">
                  <div style={{ fontWeight: 600, fontSize: 15, color: 'var(--strong)' }}>
                    {g.name}
                    <PisoBadge part={g} />
                  </div>
                  <div className="mono text-xs mt-0.5" style={{ color: 'var(--dim2)' }}>
                    {g.brand ?? '—'} ·{' '}
                    <a href={`/upgrade?tab=gpu&gpu=${encodeURIComponent(g.name)}`} style={{ color: 'var(--accent-2)' }}>
                      simular upgrade →
                    </a>
                  </div>
                </div>
                <div className="md:col-span-6 grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {gpuMetrics.map((m) => (
                    <div key={m.label} className="rounded-lg px-2.5 py-1.5" style={{ background: 'var(--bg-2)' }}>
                      <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--dim2)' }}>{m.label}</div>
                      <div className="mono text-xs font-semibold mt-0.5" style={{ color: 'var(--strong)' }}>{m.value}</div>
                    </div>
                  ))}
                </div>
                <div className="md:col-span-3 flex justify-start md:justify-end">
                  <OfferCell part={g} used={usedBySku[g.sku]} />
                </div>
              </div>
            )
          })}
          {filtered.length === 0 && (
            <div className="card text-center text-sm" style={{ color: 'var(--dim)' }}>
              Nenhuma GPU encontrada com esses filtros.
            </div>
          )}
        </section>
      )}

      {/* ── DEMAIS 7 CATEGORIAS: métricas fundamentais do segmento + oferta real ── */}
      {activeCat !== 'gpu' && (
        <section className="flex flex-col gap-2.5">
          {filtered.map((item) => {
            const o = validOffer(item)
            const metrics: Array<{ label: string; value: string }> = []

            if (activeCat === 'cpu') {
              metrics.push({ label: 'Socket', value: specVal(item, 'socket') })
              const c = specNum(item, 'cores'), t = specNum(item, 'threads')
              metrics.push({ label: 'Núcleos', value: c && t ? `${c}c / ${t}t` : '—' })
              metrics.push({ label: 'TDP', value: specNum(item, 'tdp_w') ? `${specNum(item, 'tdp_w')}W` : '—' })
            } else if (activeCat === 'motherboard') {
              metrics.push({ label: 'Socket', value: specVal(item, 'socket') })
              metrics.push({ label: 'Formato', value: specVal(item, 'form_factor') })
              metrics.push({ label: 'Memória', value: specVal(item, 'ram_type') })
            } else if (activeCat === 'ram') {
              const cap = specNum(item, 'capacity_gb')
              const layout = specVal(item, 'layout')
              metrics.push({ label: 'Capacidade', value: cap ? `${cap} GB (${layout})` : '—' })
              metrics.push({ label: 'Tipo / Freq.', value: `${specVal(item, 'type')} · ${specVal(item, 'speed_mts')} MT/s` })
              metrics.push({ label: 'R$/GB', value: o && cap ? fmtBrl(o.price_brl / cap) : '—' })
            } else if (activeCat === 'storage') {
              const cap = specNum(item, 'capacity_gb')
              metrics.push({ label: 'Capacidade', value: cap >= 1000 ? `${cap / 1000} TB` : cap ? `${cap} GB` : '—' })
              metrics.push({ label: 'Interface', value: specVal(item, 'interface') })
              metrics.push({ label: 'R$/TB', value: o && cap ? fmtBrl(o.price_brl / (cap / 1000)) : '—' })
            } else if (activeCat === 'psu') {
              const w = specNum(item, 'wattage_w') || specNum(item, 'watts')
              metrics.push({ label: 'Potência', value: w ? `${w}W` : '—' })
              metrics.push({ label: 'Selo', value: specVal(item, 'efficiency') !== '—' ? specVal(item, 'efficiency') : specVal(item, 'rating') })
              metrics.push({ label: 'R$/100W', value: o && w ? fmtBrl((o.price_brl / w) * 100) : '—' })
            } else if (activeCat === 'case') {
              metrics.push({ label: 'Placa máx.', value: specVal(item, 'max_mobo') !== '—' ? specVal(item, 'max_mobo') : specVal(item, 'form_factor') })
              const mg = specNum(item, 'max_gpu_length_mm') || specNum(item, 'max_gpu_mm')
              metrics.push({ label: 'GPU máx.', value: mg ? `${Math.round(mg)} mm` : '—' })
              metrics.push({ label: 'Fluxo de ar', value: specVal(item, 'airflow_class') })
            } else if (activeCat === 'cooler') {
              const ct = specVal(item, 'cooler_type')
              metrics.push({ label: 'Tipo', value: ct.startsWith('aio') ? 'Water Cooler AIO' : ct !== '—' ? 'Air Cooler' : '—' })
              const dim = specNum(item, 'radiator_mm') || specNum(item, 'height_mm')
              metrics.push({ label: ct.startsWith('aio') ? 'Radiador' : 'Altura', value: dim ? `${Math.round(dim)} mm` : '—' })
              metrics.push({ label: 'TDP máx.', value: specNum(item, 'tdp_rating_w') ? `${specNum(item, 'tdp_rating_w')}W` : '—' })
            }

            return (
              <div
                key={item.id}
                className="card grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
                style={{ padding: '14px 18px' }}
              >
                <div className="md:col-span-4 min-w-0">
                  <div style={{ fontWeight: 600, fontSize: 15, color: 'var(--strong)' }}>
                    {item.name}
                    <PisoBadge part={item} />
                  </div>
                  <div className="mono text-xs mt-0.5" style={{ color: 'var(--dim2)' }}>
                    {item.brand ?? '—'} · {item.sku}
                  </div>
                </div>
                <div className="md:col-span-5 grid grid-cols-3 gap-2">
                  {metrics.map((m) => (
                    <div key={m.label} className="rounded-lg px-2.5 py-1.5" style={{ background: 'var(--bg-2)' }}>
                      <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--dim2)' }}>{m.label}</div>
                      <div className="mono text-xs font-semibold mt-0.5" style={{ color: 'var(--strong)' }}>{m.value}</div>
                    </div>
                  ))}
                </div>
                <div className="md:col-span-3 flex justify-start md:justify-end">
                  <OfferCell part={item} />
                </div>
              </div>
            )
          })}

          {filtered.length === 0 && (
            <div className="card text-center text-sm" style={{ color: 'var(--dim)' }}>
              Nenhuma peça encontrada com esses filtros.
            </div>
          )}
        </section>
      )}
    </div>
  )
}
