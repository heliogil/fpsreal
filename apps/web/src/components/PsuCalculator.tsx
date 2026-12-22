'use client'

import { useEffect, useMemo, useState } from 'react'
import { detectGpu, loadMeuPc } from '@/lib/gpu-detect'

export type PsuOffer = {
  merchant_id: number
  price_brl: number
  url: string
  affiliate_url: string | null
  is_available: boolean
}

export type PsuPart = {
  id: number
  sku: string
  name: string
  brand: string | null
  specs: Record<string, unknown>
  cheapest_offer?: PsuOffer | null
}

const PSU_STEPS = [450, 500, 550, 600, 650, 750, 850, 1000, 1200]

function roundUpPsu(watts: number): number {
  for (const s of PSU_STEPS) {
    if (s >= watts) return s
  }
  return Math.ceil(watts / 100) * 100
}

function specNum(p: PsuPart | null | undefined, k: string): number {
  const v = Number(p?.specs?.[k])
  return Number.isFinite(v) && v > 0 ? v : 0
}

function specStr(p: PsuPart | null | undefined, k: string): string {
  const v = p?.specs?.[k]
  return v === undefined || v === null ? '' : String(v).trim()
}

function fmtBrl(n: number): string {
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
}

function isDemoOffer(o: PsuOffer | null | undefined): boolean {
  if (!o) return false
  const u = (o.url || '').toLowerCase()
  return !u || u.includes('amostra') || u.includes('example.com')
}

function validOffer(p: PsuPart): PsuOffer | null {
  const o = p.cheapest_offer
  if (!o || !o.is_available || !(o.price_brl > 0) || isDemoOffer(o)) return null
  return o
}

function storeLabel(o: PsuOffer): string {
  const u = (o.url || '').toLowerCase()
  if (u.includes('kabum')) return 'KaBuM!'
  if (u.includes('terabyte')) return 'Terabyte'
  if (u.includes('mercadolivre') || u.includes('mercadolibre') || u.includes('meli')) return 'Mercado Livre'
  if (u.includes('pichau')) return 'Pichau'
  if (u.includes('amazon')) return 'Amazon'
  return 'Loja'
}

function isAwin(o: PsuOffer): boolean {
  return Boolean(o.affiliate_url && o.affiliate_url.toLowerCase().includes('awin1.com'))
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function matchByName(items: PsuPart[], q: string): PsuPart | null {
  const t = norm(q)
  if (!t) return null
  const hits = items.filter((p) => norm(p.name).includes(t) || t.includes(norm(p.name)))
  hits.sort((a, b) => a.name.length - b.name.length)
  return hits[0] ?? null
}

function psuTier(p: PsuPart): 'gold' | 'bronze' | 'other' {
  const eff = (specStr(p, 'efficiency') || specStr(p, 'rating') || p.name).toLowerCase()
  if (eff.includes('gold') || eff.includes('platinum') || eff.includes('titanium')) return 'gold'
  if (eff.includes('bronze')) return 'bronze'
  return 'other'
}

function psuWatts(p: PsuPart): number {
  const direct = specNum(p, 'wattage_w') || specNum(p, 'watts')
  if (direct > 0) return direct
  const m = p.name.match(/\b(\d{3,4})\s*W\b/i)
  return m ? Number(m[1]) : 0
}

export default function PsuCalculator({
  cpus,
  gpus,
  psus,
  initialCpuId,
  initialGpuId,
}: {
  cpus: PsuPart[]
  gpus: PsuPart[]
  psus: PsuPart[]
  initialCpuId: number | null
  initialGpuId: number | null
}) {
  const [cpuId, setCpuId] = useState<number | null>(initialCpuId)
  const [gpuId, setGpuId] = useState<number | null>(initialGpuId)
  const [cooling, setCooling] = useState<'air' | 'aio'>('air')
  const [ramSticks, setRamSticks] = useState<number>(2)
  const [drives, setDrives] = useState<number>(1)
  const [fans, setFans] = useState<number>(4)
  const [detectNote, setDetectNote] = useState<string | null>(null)

  useEffect(() => {
    const saved = loadMeuPc()
    if (saved?.gpu) {
      const g = matchByName(gpus, saved.gpu)
      if (g) setGpuId(g.id)
    }
    if (saved?.cpu) {
      const c = matchByName(cpus, saved.cpu)
      if (c) setCpuId(c.id)
    }
  }, [gpus, cpus])

  function handleDetectGpu() {
    const d = detectGpu()
    if (!d.model) {
      setDetectNote('Não foi possível detectar sua GPU neste navegador. Selecione na lista.')
      return
    }
    const m = matchByName(gpus, d.model)
    if (m) {
      setGpuId(m.id)
      setDetectNote(`Detectada: ${m.name}`)
    } else {
      setDetectNote(`Detectamos "${d.model}", fora da lista calibrada — escolha a equivalente mais próxima.`)
    }
  }

  const cpu = cpus.find((c) => c.id === cpuId) ?? null
  const gpu = gpus.find((g) => g.id === gpuId) ?? null

  const calc = useMemo(() => {
    const cpuW = specNum(cpu, 'tdp_w') || 65
    const gpuW = specNum(gpu, 'tdp_w') || 150
    const moboW = 40
    const coolerW = cooling === 'aio' ? 22 : 8
    const ramW = ramSticks * 5
    const drivesW = drives * 8
    const fansW = fans * 4
    const systemW = cpuW + gpuW + moboW + coolerW + ramW + drivesW + fansW

    // Kicker BR:
    // - 80+ Bronze (~82-85%): precisa de folga maior (~45%) para operar na zona
    //   ótima (50-65% de carga) e absorver picos transientes de GPU com segurança.
    // - 80+ Gold (~87-90%): melhor regulação 12V e menor perda térmica → folga ~30%.
    const goldMinW = roundUpPsu(Math.max(450, systemW * 1.3))
    const bronzeMinW = roundUpPsu(Math.max(500, systemW * 1.45))

    // Seleciona até 3 fontes reais do catálogo com oferta ativa
    const realPsus = psus
      .map((p) => ({
        p,
        offer: validOffer(p),
        watts: psuWatts(p),
        tier: psuTier(p),
      }))
      .filter((x): x is { p: PsuPart; offer: PsuOffer; watts: number; tier: 'gold' | 'bronze' | 'other' } =>
        x.offer !== null && x.watts > 0,
      )
      .sort((a, b) => a.offer.price_brl - b.offer.price_brl)

    const picks: Array<{
      badge: string
      reason: string
      p: PsuPart
      offer: PsuOffer
      watts: number
      tier: 'gold' | 'bronze' | 'other'
      headroomPct: number
    }> = []
    const usedIds = new Set<number>()

    // 1. Melhor custo 80+ Bronze (se couber no limite seguro de Bronze)
    const bestBronze = realPsus.find((x) => x.tier === 'bronze' && x.watts >= bronzeMinW)
    if (bestBronze) {
      usedIds.add(bestBronze.p.id)
      picks.push({
        badge: 'Econômica 80+ Bronze',
        reason: `Atende o mínimo Bronze (${bronzeMinW}W) com folga segura`,
        ...bestBronze,
        headroomPct: Math.round((1 - systemW / bestBronze.watts) * 100),
      })
    }

    // 2. Melhor custo-benefício 80+ Gold
    const bestGold = realPsus.find((x) => !usedIds.has(x.p.id) && x.tier === 'gold' && x.watts >= goldMinW)
    if (bestGold) {
      usedIds.add(bestGold.p.id)
      picks.push({
        badge: '★ Recomendada 80+ Gold',
        reason: `Melhor eficiência e regulação 12V a partir de ${goldMinW}W`,
        ...bestGold,
        headroomPct: Math.round((1 - systemW / bestGold.watts) * 100),
      })
    }

    // 3. Folga para upgrade futuro (próximo degrau Gold acima ou segunda opção Gold)
    const upgradeGold =
      realPsus.find((x) => !usedIds.has(x.p.id) && x.tier === 'gold' && x.watts >= goldMinW + 100) ??
      realPsus.find((x) => !usedIds.has(x.p.id) && x.watts >= goldMinW)
    if (upgradeGold) {
      usedIds.add(upgradeGold.p.id)
      picks.push({
        badge: 'Folga para upgrade',
        reason: `Segura futuros upgrades de GPU sem trocar a fonte`,
        ...upgradeGold,
        headroomPct: Math.round((1 - systemW / upgradeGold.watts) * 100),
      })
    }

    return { cpuW, gpuW, otherW: moboW + coolerW + ramW + drivesW + fansW, systemW, bronzeMinW, goldMinW, picks }
  }, [cpu, gpu, cooling, ramSticks, drives, fans, psus])

  const selectStyle: React.CSSProperties = {
    background: 'var(--bg-2)',
    color: 'var(--strong)',
    border: '1px solid var(--line)',
    borderRadius: 8,
    padding: '10px 12px',
    width: '100%',
    fontSize: 13.5,
  }

  return (
    <div>
      {/* Formulário do setup */}
      <section className="card mb-6" style={{ borderColor: 'var(--accent-dim)' }}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <div className="mono text-xs uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
              Configure seu PC
            </div>
            <div className="text-sm" style={{ color: 'var(--dim)' }}>
              Calculamos o consumo real estimado e a potência ideal separando <strong>80+ Bronze</strong> vs. <strong>80+ Gold</strong>.
            </div>
          </div>
          <button
            type="button"
            onClick={handleDetectGpu}
            className="btn text-xs font-semibold px-3.5 py-2 rounded-lg"
            style={{ background: 'var(--bg-2)', border: '1px solid var(--line)', color: 'var(--strong)' }}
          >
            Detectar minha GPU
          </button>
        </div>

        {detectNote && (
          <div className="text-xs mb-3 px-3 py-2 rounded-lg" style={{ background: 'var(--bg-2)', color: 'var(--accent-2)' }}>
            {detectNote}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
          <div>
            <label htmlFor="psu-gpu" className="text-xs block mb-1" style={{ color: 'var(--dim)' }}>Placa de vídeo (GPU)</label>
            <select id="psu-gpu" value={gpuId ?? ''} onChange={(e) => setGpuId(Number(e.target.value) || null)} style={selectStyle}>
              {gpus.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} {specNum(g, 'tdp_w') ? `(${specNum(g, 'tdp_w')}W)` : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="psu-cpu" className="text-xs block mb-1" style={{ color: 'var(--dim)' }}>Processador (CPU)</label>
            <select id="psu-cpu" value={cpuId ?? ''} onChange={(e) => setCpuId(Number(e.target.value) || null)} style={selectStyle}>
              {cpus.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {specNum(c, 'tdp_w') ? `(${specNum(c, 'tdp_w')}W)` : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div>
            <label htmlFor="psu-cool" className="text-xs block mb-1" style={{ color: 'var(--dim)' }}>Cooler</label>
            <select id="psu-cool" value={cooling} onChange={(e) => setCooling(e.target.value as 'air' | 'aio')} style={selectStyle}>
              <option value="air">Air Cooler (~8W)</option>
              <option value="aio">Water Cooler AIO (~22W)</option>
            </select>
          </div>
          <div>
            <label htmlFor="psu-ram" className="text-xs block mb-1" style={{ color: 'var(--dim)' }}>Pentes de RAM</label>
            <select id="psu-ram" value={ramSticks} onChange={(e) => setRamSticks(Number(e.target.value))} style={selectStyle}>
              <option value={1}>1 pente</option>
              <option value={2}>2 pentes (dual)</option>
              <option value={4}>4 pentes</option>
            </select>
          </div>
          <div>
            <label htmlFor="psu-drives" className="text-xs block mb-1" style={{ color: 'var(--dim)' }}>SSDs / HDs</label>
            <select id="psu-drives" value={drives} onChange={(e) => setDrives(Number(e.target.value))} style={selectStyle}>
              <option value={1}>1 drive</option>
              <option value={2}>2 drives</option>
              <option value={3}>3+ drives</option>
            </select>
          </div>
          <div>
            <label htmlFor="psu-fans" className="text-xs block mb-1" style={{ color: 'var(--dim)' }}>Ventoinhas</label>
            <select id="psu-fans" value={fans} onChange={(e) => setFans(Number(e.target.value))} style={selectStyle}>
              <option value={2}>2 ventoinhas</option>
              <option value={4}>4 ventoinhas</option>
              <option value={6}>6+ ventoinhas</option>
            </select>
          </div>
        </div>
      </section>

      {/* Resultado Herói: Consumo + Kicker Brasileiro (Bronze vs Gold) */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <div className="card">
          <div className="mono text-[11px] uppercase tracking-wider mb-1" style={{ color: 'var(--dim)' }}>
            Consumo estimado em carga
          </div>
          <div className="mono" style={{ fontSize: 'clamp(34px,5vw,44px)', fontWeight: 700, color: 'var(--strong)', lineHeight: 1.05 }}>
            {calc.systemW}<span className="text-base font-normal ml-1" style={{ color: 'var(--dim)' }}>W</span>
          </div>
          <div className="mono text-xs mt-2.5 space-y-0.5" style={{ color: 'var(--dim)' }}>
            <div>GPU: <strong style={{ color: 'var(--text)' }}>{calc.gpuW}W</strong> · CPU: <strong style={{ color: 'var(--text)' }}>{calc.cpuW}W</strong></div>
            <div>Placa-mãe, RAM, SSD, fans: <strong style={{ color: 'var(--text)' }}>{calc.otherW}W</strong></div>
          </div>
        </div>

        <div className="card" style={{ borderColor: 'var(--warn-b)', background: 'var(--warn-bg)' }}>
          <div className="mono text-[11px] uppercase tracking-wider mb-1" style={{ color: 'var(--warn)' }}>
            Se escolher 80+ Bronze (BR)
          </div>
          <div className="mono" style={{ fontSize: 'clamp(34px,5vw,44px)', fontWeight: 700, color: 'var(--strong)', lineHeight: 1.05 }}>
            {calc.bronzeMinW}<span className="text-base font-normal ml-1" style={{ color: 'var(--dim)' }}>W+</span>
          </div>
          <p className="text-xs mt-2 leading-relaxed" style={{ color: 'var(--text)', margin: '8px 0 0' }}>
            No Brasil fontes <strong>80+ Bronze</strong> são super comuns — deixe ~45% de folga para trabalhar na faixa ótima de eficiência e segurar picos da GPU.
          </p>
        </div>

        <div className="card" style={{ borderColor: 'var(--accent-dim)', background: 'var(--accent-soft)' }}>
          <div className="mono text-[11px] uppercase tracking-wider mb-1" style={{ color: 'var(--accent)' }}>
            Se escolher 80+ Gold
          </div>
          <div className="mono" style={{ fontSize: 'clamp(34px,5vw,44px)', fontWeight: 700, color: 'var(--accent)', lineHeight: 1.05 }}>
            {calc.goldMinW}<span className="text-base font-normal ml-1" style={{ color: 'var(--dim)' }}>W+</span>
          </div>
          <p className="text-xs mt-2 leading-relaxed" style={{ color: 'var(--text)', margin: '8px 0 0' }}>
            Fontes <strong>80+ Gold</strong> têm melhor regulação na linha 12V, aquecem menos e permitem trabalhar com ~30% de folga com segurança e menor conta de luz.
          </p>
        </div>
      </section>

      {/* 2 a 3 opções recomendadas com oferta real (CTA de ponta a ponta) */}
      <section>
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
          <h2 className="disp text-xl font-bold" style={{ color: 'var(--strong)', margin: 0 }}>
            Fontes recomendadas para este setup ({calc.picks.length})
          </h2>
          <span className="mono text-xs" style={{ color: 'var(--dim2)' }}>
            ofertas reais ativas nas lojas parceiras
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {calc.picks.map((item) => {
            const href = item.offer.affiliate_url || item.offer.url
            const direct = isAwin(item.offer) ? item.offer.url : null
            return (
              <div
                key={item.p.id}
                className="card hovcard flex flex-col justify-between gap-3"
                style={{
                  borderColor: item.tier === 'gold' ? 'var(--accent-dim)' : 'var(--line)',
                  padding: 0,
                  overflow: 'hidden',
                }}
              >
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer nofollow sponsored"
                  className="flex-1 flex flex-col justify-between gap-3 p-5"
                  style={{ textDecoration: 'none', color: 'inherit', cursor: 'pointer' }}
                >
                  <div>
                    <span
                      className="mono text-[10.5px] font-semibold px-2.5 py-0.5 rounded-full inline-block mb-2"
                      style={{
                        color: item.tier === 'gold' ? 'var(--accent-2)' : 'var(--warn)',
                        border: `1px solid ${item.tier === 'gold' ? 'var(--accent-dim)' : 'var(--warn-b)'}`,
                      }}
                    >
                      {item.badge}
                    </span>
                    <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--strong)' }}>{item.p.name}</div>
                    <div className="mono text-xs mt-1" style={{ color: 'var(--dim)' }}>
                      {item.watts}W · {specStr(item.p, 'efficiency') || (item.tier === 'gold' ? '80+ Gold' : '80+ Bronze')} ·{' '}
                      <span style={{ color: 'var(--fresh)' }}>{item.headroomPct}% de folga</span>
                    </div>
                    <p className="text-xs mt-2" style={{ color: 'var(--dim)', margin: '8px 0 0' }}>{item.reason}</p>
                  </div>

                  <div
                    className="btn mono text-sm font-bold flex items-center justify-between px-3.5 py-2.5 rounded-lg mt-2"
                    style={{ background: 'var(--accent)', color: 'var(--accent-ink)' }}
                  >
                    <span>{fmtBrl(item.offer.price_brl)}</span>
                    <span>{storeLabel(item.offer)} →</span>
                  </div>
                </a>

                {direct && (
                  <div className="px-5 pb-3 text-right">
                    <a
                      href={direct}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="mono text-[10.5px]"
                      style={{ color: 'var(--dim2)', textDecoration: 'underline' }}
                    >
                      abrir direto na loja (adblock)
                    </a>
                  </div>
                )}
              </div>
            )
          })}

          {calc.picks.length === 0 && (
            <div className="card md:col-span-3 text-sm text-center" style={{ color: 'var(--dim)' }}>
              Nenhuma fonte ativa no catálogo cobre {calc.goldMinW}W+ no momento.
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
