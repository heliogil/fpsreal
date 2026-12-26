'use client'

import { useEffect, useMemo, useState } from 'react'
import { partSpecsSummary } from '@/lib/labels'
import type { LiveCaseOption, LiveInterior, LiveProduct } from '@/lib/live-server'
import GabineteVivoLive from '@/components/interior/GabineteVivoLive'
import HardwareDetectChip from '@/components/HardwareDetectChip'

import {
  SLOTS,
  RESOLUTIONS,
  REF_GAMES,
  geomean,
  fmtBrl,
  specStr,
  specNum,
  storeLabel,
  isDemoOffer,
  formatStoreList,
  isAwinLink,
  type BuilderOffer,
  type BuilderProduct,
  type SlotKey,
  type Res,
  type FpsByGpu,
  type CompatResult,
} from './builder-helpers'

export type { BuilderOffer, BuilderProduct }

export default function SystemBuilder({
  catalog,
  initialSelection,
  initialRes,
  initialFps,
  initialInterior,
  caseOptions,
}: {
  catalog: Record<SlotKey, BuilderProduct[]>
  initialSelection: Record<SlotKey, number | null>
  initialRes: Res
  initialFps: Record<string, FpsByGpu>
  initialInterior: LiveInterior | null
  caseOptions: LiveCaseOption[]
}) {
  const [sel, setSel] = useState<Record<SlotKey, number | null>>(initialSelection)
  const [res, setRes] = useState<Res>(initialRes)
  const [fpsCache, setFpsCache] = useState<Record<string, FpsByGpu>>(initialFps)
  const [compat, setCompat] = useState<CompatResult | null>(null)
  const [interior, setInterior] = useState<LiveInterior | null>(initialInterior)
  const [interiorLoading, setInteriorLoading] = useState(false)
  const [showCompat, setShowCompat] = useState(false)
  const [copied, setCopied] = useState(false)

  // Drawer state (Frame.io V4 style)
  const [drawerSlot, setDrawerSlot] = useState<SlotKey | null>(null)
  const [drawerQuery, setDrawerQuery] = useState('')
  const [drawerBrand, setDrawerBrand] = useState('all')
  const [drawerOnlyInStock, setDrawerOnlyInStock] = useState(false)
  const [drawerOnlyCompat, setDrawerOnlyCompat] = useState(true)
  const [drawerSort, setDrawerSort] = useState<'price_asc' | 'price_desc' | 'fps_desc'>('price_asc')

  const apiBase = process.env.NEXT_PUBLIC_API_BASE || '/api'

  const byId = useMemo(() => {
    const map = new Map<number, BuilderProduct>()
    for (const list of Object.values(catalog)) {
      for (const p of list) map.set(p.id, p)
    }
    return map
  }, [catalog])

  const picked = useMemo(() => {
    const out = {} as Record<SlotKey, BuilderProduct | null>
    for (const s of SLOTS) {
      const id = sel[s.key]
      out[s.key] = id ? byId.get(id) ?? null : null
    }
    return out
  }, [sel, byId])

  // Sync URL permalink silently (PCPartPicker style)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const qs = new URLSearchParams()
    for (const s of SLOTS) {
      if (sel[s.key]) qs.set(s.key, String(sel[s.key]))
    }
    if (res !== '1080p') qs.set('res', res)
    const nextUrl = `/montar?${qs.toString()}`
    window.history.replaceState(null, '', nextUrl)
  }, [sel, res])

  // Fetch FPS for active CPU + res (and all CPUs when CPU drawer opens)
  useEffect(() => {
    const cpuId = sel.cpu
    const needed = drawerSlot === 'cpu'
      ? catalog.cpu.map((c) => c.id)
      : cpuId ? [cpuId] : []
    const missing = needed.filter((id) => !fpsCache[`${id}:${res}`])
    if (!missing.length) return
    let active = true
    Promise.all(
      missing.map(async (id) => {
        try {
          const r = await fetch(`${apiBase}/fps/by-cpu?cpu=${id}&res=${res}`)
          if (!r.ok) return null
          const bulk = (await r.json()) as Record<string, Record<string, number>>
          const mapped: FpsByGpu = {}
          for (const [gid, games] of Object.entries(bulk)) mapped[Number(gid)] = games
          return [`${id}:${res}`, mapped] as const
        } catch {
          return null
        }
      }),
    ).then((entries) => {
      if (!active) return
      setFpsCache((prev) => {
        const next = { ...prev }
        for (const e of entries) if (e) next[e[0]] = e[1]
        return next
      })
    })
    return () => { active = false }
  }, [sel.cpu, res, drawerSlot, catalog.cpu, fpsCache, apiBase])

  // Live compatibility check via API
  useEffect(() => {
    const components: Record<string, number> = {}
    for (const s of SLOTS) {
      if (sel[s.key]) components[`${s.key}_id`] = sel[s.key] as number
    }
    if (Object.keys(components).length < 2) {
      setCompat(null)
      return
    }
    let active = true
    fetch(`${apiBase}/compatibility/check`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ components }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return
        setCompat({
          errors: Array.isArray(data.errors) ? data.errors : [],
          warnings: Array.isArray(data.warnings) ? data.warnings : [],
          checks: Array.isArray(data.checks) ? data.checks : [],
        })
      })
      .catch(() => {})
    return () => { active = false }
  }, [sel, apiBase])

  // Atualiza o visualizador 3D + fluxo de ar ao vivo sempre que alguma peça mudar
  const activeComponents = useMemo(() => {
    const out: Record<string, number> = {}
    for (const s of SLOTS) {
      if (sel[s.key]) out[`${s.key}_id`] = sel[s.key] as number
    }
    return out
  }, [sel])

  const componentsSig = useMemo(
    () => SLOTS.map((s) => `${s.key}:${sel[s.key] ?? 0}`).join('|'),
    [sel],
  )
  const initialSig = useMemo(
    () => SLOTS.map((s) => `${s.key}:${initialSelection[s.key] ?? 0}`).join('|'),
    [initialSelection],
  )

  useEffect(() => {
    if (componentsSig === initialSig && initialInterior) return
    if (Object.keys(activeComponents).length < 2) return
    let active = true
    setInteriorLoading(true)
    fetch(`${apiBase}/interior/estimate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ components: activeComponents }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return
        setInterior(data as LiveInterior)
      })
      .catch(() => {})
      .finally(() => {
        if (active) setInteriorLoading(false)
      })
    return () => { active = false }
  }, [componentsSig, initialSig, initialInterior, activeComponents, apiBase])

  const viewerProducts = useMemo(() => {
    const toLive = (p: BuilderProduct | null): LiveProduct | null =>
      p ? ({ id: p.id, sku: p.sku, name: p.name, category: p.category, brand: p.brand ?? '', specs: p.specs } as LiveProduct) : null
    return {
      gpu: toLive(picked.gpu),
      cooler: toLive(picked.cooler),
      ram: toLive(picked.ram),
      psu: toLive(picked.psu),
      storage: toLive(picked.storage),
      motherboard: toLive(picked.motherboard),
      case: toLive(picked.case),
    }
  }, [picked])

  const activeStores = useMemo(() => {
    const seen = new Set<string>()
    for (const list of Object.values(catalog)) {
      for (const p of list) {
        const o = p.cheapest_offer
        if (o && o.is_available && o.price_brl > 0 && !isDemoOffer(o)) {
          const label = storeLabel(o)
          if (label && label !== 'loja') seen.add(label)
        }
      }
    }
    return Array.from(seen)
  }, [catalog])

  // Metrics
  const totalPrice = useMemo(() => {
    let sum = 0
    let realCount = 0
    for (const s of SLOTS) {
      const o = picked[s.key]?.cheapest_offer
      if (o && o.is_available && o.price_brl > 0) {
        sum += o.price_brl
        realCount++
      }
    }
    return { sum, realCount }
  }, [picked])

  const wattage = useMemo(() => {
    const cpuW = specNum(picked.cpu, 'tdp_w')
    const gpuW = specNum(picked.gpu, 'tdp_w')
    const est = cpuW + gpuW + (cpuW || gpuW ? 65 : 0)
    const psuW = specNum(picked.psu, 'wattage_w') || specNum(picked.psu, 'watts')
    const headroom = psuW > 0 && est > 0 ? Math.round((1 - est / psuW) * 100) : null
    return { est, psuW, headroom }
  }, [picked.cpu, picked.gpu, picked.psu])

  const avgFps = useMemo(() => {
    if (!sel.cpu || !sel.gpu) return null
    const map = fpsCache[`${sel.cpu}:${res}`]?.[sel.gpu]
    if (!map) return null
    const refVals = REF_GAMES.map((g) => map[g]).filter((v) => v > 0)
    return geomean(refVals.length ? refVals : Object.values(map))
  }, [sel.cpu, sel.gpu, res, fpsCache])

  const costPerFps = avgFps && totalPrice.sum > 0 ? totalPrice.sum / avgFps : null

  function openDrawer(slot: SlotKey) {
    setDrawerSlot(slot)
    setDrawerQuery('')
    setDrawerBrand('all')
    setDrawerSort(slot === 'gpu' || slot === 'cpu' ? 'fps_desc' : 'price_asc')
  }

  function handleCopyLink() {
    if (typeof window === 'undefined') return
    navigator.clipboard?.writeText(window.location.href).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2200)
    }).catch(() => {})
  }

  // Drawer candidates
  const drawerBrands = useMemo(() => {
    if (!drawerSlot) return []
    const s = new Set<string>()
    for (const p of catalog[drawerSlot]) if (p.brand) s.add(p.brand)
    return Array.from(s).sort()
  }, [drawerSlot, catalog])

  const drawerItems = useMemo(() => {
    if (!drawerSlot) return []
    const q = drawerQuery.trim().toLowerCase()
    const curCpuSock = specStr(picked.cpu, 'socket').toUpperCase()
    const curMbSock = specStr(picked.motherboard, 'socket').toUpperCase()
    const curMbRam = specStr(picked.motherboard, 'ram_type').toUpperCase()

    return catalog[drawerSlot]
      .map((p) => {
        const price = p.cheapest_offer?.is_available && p.cheapest_offer.price_brl > 0 ? p.cheapest_offer.price_brl : null
        let candFps: number | null = null
        if (drawerSlot === 'gpu' && sel.cpu) {
          const m = fpsCache[`${sel.cpu}:${res}`]?.[p.id]
          if (m) {
            const rv = REF_GAMES.map((g) => m[g]).filter((v) => v > 0)
            candFps = geomean(rv.length ? rv : Object.values(m))
          }
        } else if (drawerSlot === 'cpu' && sel.gpu) {
          const m = fpsCache[`${p.id}:${res}`]?.[sel.gpu]
          if (m) {
            const rv = REF_GAMES.map((g) => m[g]).filter((v) => v > 0)
            candFps = geomean(rv.length ? rv : Object.values(m))
          }
        }
        const deltaPct = avgFps && candFps ? ((candFps / avgFps) - 1) * 100 : null

        // Compatibilidade rápida client-side no filtro do drawer
        let compatible = true
        if (drawerSlot === 'motherboard' && curCpuSock) {
          const s = specStr(p, 'socket').toUpperCase()
          if (s && s !== curCpuSock) compatible = false
        } else if (drawerSlot === 'cpu' && curMbSock) {
          const s = specStr(p, 'socket').toUpperCase()
          if (s && s !== curMbSock) compatible = false
        } else if (drawerSlot === 'ram' && curMbRam) {
          const t = specStr(p, 'type').toUpperCase()
          if (t && t !== curMbRam) compatible = false
        }
        return { p, price, candFps, deltaPct, compatible }
      })
      .filter(({ p, price, compatible }) => {
        if (drawerOnlyCompat && !compatible) return false
        if (drawerOnlyInStock && price === null) return false
        if (drawerBrand !== 'all' && p.brand !== drawerBrand) return false
        if (q && !p.name.toLowerCase().includes(q) && !(p.brand ?? '').toLowerCase().includes(q)) return false
        return true
      })
      .sort((a, b) => {
        if (drawerSort === 'fps_desc') return (b.candFps ?? -1) - (a.candFps ?? -1)
        if (drawerSort === 'price_desc') return (b.price ?? -1) - (a.price ?? -1)
        return (a.price ?? 999999) - (b.price ?? 999999)
      })
  }, [drawerSlot, catalog, drawerQuery, drawerBrand, drawerOnlyInStock, drawerOnlyCompat, drawerSort, picked.cpu, picked.motherboard, sel.cpu, sel.gpu, fpsCache, res, avgFps])

  const compatTone = !compat
    ? { label: 'verificando…', color: 'var(--dim)', border: 'var(--line)', bg: 'transparent' }
    : compat.errors.length > 0
      ? { label: `✕ ${compat.errors.length} incompatibilidade(s)`, color: 'var(--danger)', border: 'var(--danger-b)', bg: 'var(--danger-bg)' }
      : compat.warnings.length > 0
        ? { label: `⚠ ${compat.warnings.length} aviso(s)`, color: 'var(--warn)', border: 'var(--warn-b)', bg: 'var(--warn-bg)' }
        : { label: '✓ Tudo compatível', color: 'var(--fresh)', border: 'var(--fresh-b)', bg: 'var(--fresh-bg)' }

  return (
    <div>
      {/* ── Detecção automática de GPU via WebGL (1 clique) ── */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <HardwareDetectChip
          onUseGpu={(detectedName) => {
            const norm = (s: string) =>
              s
                .toLowerCase()
                .replace(/\b(nvidia|amd|intel|geforce|radeon)\b/g, '')
                .replace(/[^a-z0-9]/g, '')
            const target = norm(detectedName)
            const hits = catalog.gpu
              .filter((g) => {
                const gn = norm(g.name)
                return Boolean(target) && (gn.includes(target) || target.includes(gn))
              })
              .sort((a, b) => a.name.length - b.name.length)
            const hit = hits[0]
            if (hit) {
              setSel((prev) => ({ ...prev, gpu: hit.id }))
              return true
            }
            // Se a GPU detectada ainda não existe no catálogo (ex.: RX 9060 XT),
            // avisa honestamente e abre a gaveta de GPUs filtrada pela marca.
            const low = detectedName.toLowerCase()
            const guessedBrand = low.includes('rx') || low.includes('radeon')
              ? 'AMD'
              : low.includes('rtx') || low.includes('gtx') || low.includes('geforce')
                ? 'NVIDIA'
                : low.includes('arc')
                  ? 'Intel'
                  : 'all'
            openDrawer('gpu')
            if (guessedBrand !== 'all') setDrawerBrand(guessedBrand)
            return `${detectedName} ainda não está no catálogo de /montar — abrimos as GPUs ${guessedBrand !== 'all' ? guessedBrand : ''} para você escolher a equivalente.`
          }}
        />
        <a
          href="/airflow"
          className="text-xs font-semibold hover:underline"
          style={{ color: 'var(--accent-gold, #C9A24B)' }}
        >
          Abrir simulador de fluxo de ar e ruído (dBA) →
        </a>
      </div>

      {/* ── Barra fixa de telemetria (Número-herói: R$/FPS + Preço + Prova) ── */}
      <div className="builder-sticky mb-6" style={{ padding: '16px 20px' }}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          {/* Número-herói (custo/FPS + preço total) */}
          <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
            <div className="mono">
              <span style={{ fontSize: 'clamp(26px,4.5vw,34px)', fontWeight: 700, color: 'var(--accent)', letterSpacing: '-1px', lineHeight: 1 }}>
                {costPerFps ? `R$ ${costPerFps.toFixed(2).replace('.', ',')}` : fmtBrl(totalPrice.sum)}
              </span>
              <span className="text-xs ml-1.5" style={{ color: 'var(--dim)' }}>
                {costPerFps ? `/FPS · ${res.toUpperCase()}` : `${totalPrice.realCount}/8 com preço`}
              </span>
            </div>
            <div className="mono flex items-baseline gap-3">
              <span style={{ fontSize: 18, fontWeight: 700, color: 'var(--strong)' }}>{fmtBrl(totalPrice.sum)}</span>
              <span className="text-xs" style={{ color: 'var(--dim)' }}>
                {avgFps ? `${Math.round(avgFps)} FPS · ${res.toUpperCase()}` : '—'}
              </span>
            </div>
          </div>

          {/* Controles: resolução + compatibilidade + watts + compartilhar */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex rounded-lg overflow-hidden" style={{ border: '1px solid var(--line)' }}>
              {RESOLUTIONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRes(r)}
                  className="mono text-xs px-2.5 py-1.5 uppercase"
                  style={{
                    cursor: 'pointer',
                    background: res === r ? 'var(--accent)' : 'var(--bg-2)',
                    color: res === r ? 'var(--accent-ink)' : 'var(--dim)',
                  }}
                >
                  {r}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowCompat((v) => !v)}
              className="mono text-xs font-semibold px-3 py-1.5 rounded-full"
              style={{
                cursor: 'pointer',
                color: compatTone.color,
                border: `1px solid ${compatTone.border}`,
                background: compatTone.bg,
              }}
            >
              {compatTone.label}
            </button>

            <div className="mono text-xs" style={{ color: 'var(--dim)' }}>
              <strong style={{ color: 'var(--strong)' }}>{wattage.est > 0 ? `${wattage.est}W` : '—'}</strong>
              {wattage.psuW > 0 && (
                <span>
                  /{wattage.psuW}W
                  {wattage.headroom !== null && (
                    <span style={{ color: wattage.headroom < 15 ? 'var(--danger)' : wattage.headroom < 30 ? 'var(--warn)' : 'var(--fresh)' }}>
                      {' '}({wattage.headroom}%)
                    </span>
                  )}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handleCopyLink}
              className="btn text-xs font-semibold px-3.5 py-2 rounded-lg"
              style={{
                background: copied ? 'var(--fresh-bg)' : 'var(--bg-2)',
                color: copied ? 'var(--fresh)' : 'var(--strong)',
                border: `1px solid ${copied ? 'var(--fresh-b)' : 'var(--line)'}`,
              }}
            >
              {copied ? '✓ Copiado' : 'Compartilhar'}
            </button>
          </div>
        </div>

        {/* Barra visual de carga elétrica + progresso de slots */}
        <div className="mt-3 grid grid-cols-1 md:grid-cols-12 gap-3 items-center" style={{ paddingTop: 10, borderTop: '1px solid var(--line)' }}>
          <div className="md:col-span-5 flex items-center gap-3">
            <span className="text-xs" style={{ color: 'var(--dim)' }}>
              Peças: <strong className="mono" style={{ color: 'var(--strong)' }}>{SLOTS.filter((s) => Boolean(picked[s.key])).length}/8</strong>
            </span>
            {wattage.psuW > 0 && wattage.est > 0 && (
              <div className="flex-1 flex items-center gap-2">
                <span className="text-xs" style={{ color: 'var(--dim)' }}>Carga PSU</span>
                <div className="telemetry-track" style={{ flex: 1, height: 5 }}>
                  <div
                    className="telemetry-fill"
                    style={{
                      width: `${Math.min(100, Math.round((wattage.est / wattage.psuW) * 100))}%`,
                      background:
                        (wattage.headroom ?? 0) < 15
                          ? 'var(--danger)'
                          : (wattage.headroom ?? 0) < 30
                            ? 'var(--warn)'
                            : 'var(--fresh)',
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="md:col-span-7 text-xs" style={{ color: 'var(--dim)' }}>
            <span>Fonte pública: Tom&apos;s Hardware (anchor+scale) · margem ±15–20%</span>
            <span>
              {activeStores.length > 0
                ? ` · Ofertas de ${formatStoreList(activeStores)}`
                : ' · Preços de amostra'}
            </span>
          </div>
        </div>

        {/* Checklist expansível de compatibilidade */}
        {showCompat && compat && (
          <div className="mt-3 pt-3 grid grid-cols-1 sm:grid-cols-2 gap-2" style={{ borderTop: '1px solid var(--line2)' }}>
            {compat.checks.map((c, idx) => {
              const col = c.status === 'ok' || c.status === 'pass' ? 'var(--fresh)' : c.status.startsWith('warn') ? 'var(--warn)' : 'var(--danger)'
              const ic = c.status === 'ok' || c.status === 'pass' ? '✓' : c.status.startsWith('warn') ? '⚠' : '✕'
              return (
                <div key={idx} className="flex items-baseline gap-2 text-xs">
                  <span style={{ color: col }}>{ic}</span>
                  <span style={{ color: 'var(--text)' }}>{c.label}</span>
                  {c.message && <span style={{ color: 'var(--dim2)' }}>· {c.message}</span>}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* ── Grid principal: Tabela PCPartPicker à esquerda · Gabinete 3D + Fluxo de Ar ao vivo à direita ── */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      <div
        className="xl:col-span-7"
        style={{
          borderTop: '1px solid var(--line)',
          borderBottom: '1px solid var(--line)',
        }}
      >
        {SLOTS.map((slot, idx) => {
          const p = picked[slot.key]
          const offer = p?.cheapest_offer?.is_available && p.cheapest_offer.price_brl > 0 && !isDemoOffer(p.cheapest_offer)
            ? p.cheapest_offer
            : null
          const summary = p ? partSpecsSummary(slot.key, p.specs) : ''
          const buyHref = offer ? (offer.affiliate_url || offer.url) : null
          const directHref = offer && isAwinLink(offer) ? offer.url : null

          const rawPrice = p?.cheapest_offer?.is_available && p.cheapest_offer.price_brl > 0 ? p.cheapest_offer.price_brl : 0
          const sharePct = totalPrice.sum > 0 && rawPrice > 0 ? Math.round((rawPrice / totalPrice.sum) * 100) : 0
          const isEditingThis = drawerSlot === slot.key

          const mainRowContent = (
            <>
              {/* Col 1: Slot (sem caixa alta estourando largura) */}
              <div className="md:col-span-3 min-w-0">
                <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--strong)' }}>
                  {slot.label}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--dim)' }}>{slot.hint}</div>
              </div>

              {/* Col 2: Peça + Specs + Peso no orçamento */}
              <div className="md:col-span-5 min-w-0">
                {p ? (
                  <>
                    <div style={{ fontWeight: 600, fontSize: 15.5, color: 'var(--strong)' }}>{p.name}</div>
                    {summary && (
                      <div className="mono text-xs mt-0.5" style={{ color: 'var(--dim)' }}>{summary}</div>
                    )}
                    {sharePct > 0 && (
                      <div className="flex items-center gap-2 mt-1.5" style={{ maxWidth: 220 }}>
                        <div className="telemetry-track" style={{ height: 4, flex: 1 }}>
                          <div
                            className="telemetry-fill"
                            style={{
                              width: `${Math.min(100, sharePct)}%`,
                              background: slot.key === 'gpu' || slot.key === 'cpu' ? 'var(--accent)' : 'var(--dim)',
                            }}
                          />
                        </div>
                        <span className="mono text-xs" style={{ color: 'var(--dim)' }}>
                          {sharePct}% do total
                        </span>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-sm" style={{ color: 'var(--dim)' }}>Nenhuma peça escolhida</div>
                )}
              </div>

              {/* Col 3: Preço + CTA de compra em destaque */}
              <div className="md:col-span-4 mono flex items-center justify-between md:justify-end gap-3">
                {offer ? (
                  <span
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg"
                    style={{
                      background: 'var(--accent)',
                      color: 'var(--accent-ink)',
                      fontWeight: 700,
                      fontSize: 13.5,
                    }}
                  >
                    <span>{fmtBrl(offer.price_brl)}</span>
                    <span style={{ opacity: 0.75, fontSize: 11.5 }}>· {storeLabel(offer)} →</span>
                  </span>
                ) : (
                  <span className="text-xs" style={{ color: 'var(--dim2)' }}>sem oferta ativa</span>
                )}
              </div>
            </>
          )

          return (
            <div
              key={slot.key}
              className="flex flex-col md:flex-row md:items-stretch"
              style={{
                borderTop: idx === 0 ? 'none' : '1px solid var(--line2)',
                background: isEditingThis ? 'var(--accent-soft)' : p ? 'transparent' : 'var(--bg-0)',
                transition: 'background-color .18s ease',
              }}
            >
              {/* Toda a área da peça + preço vira um CTA clicável de compra */}
              {offer && buyHref ? (
                <a
                  href={buyHref}
                  target="_blank"
                  rel="noopener noreferrer nofollow sponsored"
                  className="flex-1 grid grid-cols-1 md:grid-cols-12 gap-3 items-center px-5 py-4 transition-colors hover:bg-[var(--bg-2)]"
                  style={{ textDecoration: 'none', color: 'inherit', cursor: 'pointer' }}
                >
                  {mainRowContent}
                </a>
              ) : (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => openDrawer(slot.key)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDrawer(slot.key) } }}
                  className="flex-1 grid grid-cols-1 md:grid-cols-12 gap-3 items-center px-5 py-4 cursor-pointer hover:bg-[var(--bg-2)]"
                >
                  {mainRowContent}
                </div>
              )}

              {/* Ação secundária: Trocar peça (+ fallback adblock discreto) */}
              <div
                className="flex md:flex-col items-center justify-between md:justify-center gap-1.5 px-5 pb-4 md:py-3 md:px-4"
                style={{ borderLeft: '1px solid var(--line2)', minWidth: 132 }}
              >
                <button
                  type="button"
                  onClick={() => openDrawer(slot.key)}
                  className="btn text-xs font-semibold px-3.5 py-2 rounded-lg w-full"
                  style={{
                    background: p ? 'var(--bg-2)' : 'var(--accent)',
                    color: p ? 'var(--strong)' : 'var(--accent-ink)',
                    border: `1px solid ${p ? 'var(--line)' : 'var(--accent)'}`,
                  }}
                >
                  {p ? 'Trocar' : '+ Escolher'}
                </button>
                {directHref && (
                  <a
                    href={directHref}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="text-xs whitespace-nowrap"
                    style={{ color: 'var(--dim)', textDecoration: 'underline' }}
                    title="Use caso seu bloqueador de anúncios bloqueie a rede Awin"
                  >
                    link direto
                  </a>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {/* ── Visualizador 3D + Fluxo de Ar ao vivo (o diferencial / endgame) ── */}
      <div className="xl:col-span-5" style={{ opacity: interiorLoading ? 0.72 : 1, transition: 'opacity .18s' }}>
        {interior ? (
          <GabineteVivoLive
            key={componentsSig}
            initial={interior}
            products={viewerProducts}
            components={activeComponents}
            cases={caseOptions}
            totalBrl={totalPrice.sum > 0 ? totalPrice.sum : undefined}
          />
        ) : (
          <div className="card text-center text-sm" style={{ color: 'var(--dim)', padding: 36 }}>
            Selecione gabinete, GPU e cooler para visualizar o interior em 3D e o fluxo de ar.
          </div>
        )}
      </div>
      </div>

      {/* ── Drawer lateral de troca de peça (Frame.io V4) ── */}
      {drawerSlot && (
        <div
          className="drawer-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Escolher ${SLOTS.find((s) => s.key === drawerSlot)?.label}`}
          onClick={() => setDrawerSlot(null)}
        >
          <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
            {/* Header do drawer */}
            <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--line)' }}>
              <div className="disp text-lg font-bold" style={{ color: 'var(--strong)' }}>
                Trocar {SLOTS.find((s) => s.key === drawerSlot)?.label}
              </div>
              <button
                type="button"
                onClick={() => setDrawerSlot(null)}
                className="text-xs font-semibold px-3 py-1.5 rounded-lg"
                style={{ cursor: 'pointer', background: 'var(--bg-2)', color: 'var(--text)', border: '1px solid var(--line)' }}
              >
                Fechar ✕
              </button>
            </div>

            {/* Filtros do drawer */}
            <div className="px-5 py-3 flex flex-col gap-2.5" style={{ borderBottom: '1px solid var(--line2)', background: 'var(--bg-0)' }}>
              <input
                type="search"
                value={drawerQuery}
                onChange={(e) => setDrawerQuery(e.target.value)}
                placeholder="Buscar modelo ou marca..."
                autoFocus
                className="w-full text-sm px-3 py-2 rounded-lg"
                style={{ background: 'var(--bg-2)', color: 'var(--strong)', border: '1px solid var(--line)' }}
              />

              {drawerBrands.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {['all', ...drawerBrands].map((b) => {
                    const active = drawerBrand === b
                    return (
                      <button
                        key={b}
                        type="button"
                        onClick={() => setDrawerBrand(b)}
                        className="mono text-xs px-2.5 py-1 rounded-full"
                        style={{
                          cursor: 'pointer',
                          background: active ? 'var(--accent)' : 'var(--bg-2)',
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

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs" style={{ color: 'var(--dim)' }}>
                <div className="flex flex-wrap gap-3">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={drawerOnlyCompat}
                      onChange={(e) => setDrawerOnlyCompat(e.target.checked)}
                      style={{ accentColor: 'var(--accent)' }}
                    />
                    Só compatíveis
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={drawerOnlyInStock}
                      onChange={(e) => setDrawerOnlyInStock(e.target.checked)}
                      style={{ accentColor: 'var(--accent)' }}
                    />
                    Só com oferta real
                  </label>
                </div>
                <select
                  aria-label="Ordenar"
                  value={drawerSort}
                  onChange={(e) => setDrawerSort(e.target.value as 'price_asc' | 'price_desc' | 'fps_desc')}
                  className="text-xs px-2 py-1 rounded"
                  style={{ background: 'var(--bg-2)', color: 'var(--text)', border: '1px solid var(--line)' }}
                >
                  {(drawerSlot === 'gpu' || drawerSlot === 'cpu') && (
                    <option value="fps_desc">Mais FPS ({res.toUpperCase()})</option>
                  )}
                  <option value="price_asc">Menor preço</option>
                  <option value="price_desc">Maior preço</option>
                </select>
              </div>
            </div>

            {/* Lista de candidatas */}
            <div className="flex-1 overflow-y-auto px-5 py-3 flex flex-col gap-2">
              {drawerItems.map(({ p, price, candFps, deltaPct }) => {
                const isCurrent = sel[drawerSlot] === p.id
                const summary = partSpecsSummary(drawerSlot, p.specs)
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setSel((prev) => ({ ...prev, [drawerSlot]: p.id }))
                      setDrawerSlot(null)
                    }}
                    className="text-left rounded-xl p-3.5 transition-all"
                    style={{
                      cursor: 'pointer',
                      background: isCurrent ? 'var(--accent-soft)' : 'var(--bg-2)',
                      border: `1px solid ${isCurrent ? 'var(--accent-dim)' : 'var(--line)'}`,
                    }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--strong)' }}>
                          {p.name} {isCurrent && <span className="mono text-[10px]" style={{ color: 'var(--accent)' }}>(atual)</span>}
                        </div>
                        {summary && (
                          <div className="mono text-[11.5px] mt-0.5" style={{ color: 'var(--dim)' }}>{summary}</div>
                        )}
                      </div>
                      <div className="text-right mono flex-none">
                        <div style={{ fontWeight: 600, fontSize: 14, color: price ? 'var(--accent-2)' : 'var(--dim2)' }}>
                          {price ? fmtBrl(price) : 'sem oferta'}
                        </div>
                        {candFps !== null && (
                          <div className="text-[11px]" style={{ color: deltaPct && deltaPct > 0 ? 'var(--fresh)' : deltaPct && deltaPct < 0 ? 'var(--danger)' : 'var(--dim)' }}>
                            {Math.round(candFps)} FPS · {res.toUpperCase()}
                            {deltaPct !== null && !isCurrent && (
                              <span> ({deltaPct > 0 ? '+' : ''}{Math.round(deltaPct)}%)</span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </button>
                )
              })}

              {drawerItems.length === 0 && (
                <div className="text-center text-sm py-8" style={{ color: 'var(--dim)' }}>
                  Nenhuma peça encontrada com esses filtros. Experimente desmarcar &ldquo;Só compatíveis&rdquo; ou &ldquo;Só com oferta real&rdquo;.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
