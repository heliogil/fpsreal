'use client'

import { useEffect, useMemo, useState } from 'react'
import { detectGpu, loadMeuPc, saveMeuPc } from '@/lib/gpu-detect'
import { MONITOR_PROFILES, type MonitorProfileKey } from '@/lib/monitors'

export type MonitorPart = {
  id: number
  sku: string
  name: string
  brand: string | null
  specs: Record<string, unknown>
}

type Res = '1080p' | '1440p' | '4k'
type FpsByRes = Record<Res, Record<string, number>>

const COMPETITIVE = new Set(['valorant', 'cs2', 'fortnite', 'rainbow-six-siege', 'apex-legends', 'overwatch-2'])

function geomean(vals: number[]): number {
  const pos = vals.filter((v) => Number.isFinite(v) && v > 0)
  if (!pos.length) return 0
  return Math.exp(pos.reduce((a, b) => a + Math.log(b), 0) / pos.length)
}

function hzRangeFor(fps: number): string {
  if (fps <= 0) return '—'
  if (fps < 75) return '60–75 Hz'
  if (fps < 120) return '100–144 Hz'
  if (fps < 165) return '144–165 Hz'
  if (fps < 220) return '165–240 Hz'
  if (fps < 310) return '240 Hz'
  return '240–360 Hz'
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function matchByName(items: MonitorPart[], q: string): MonitorPart | null {
  const t = norm(q)
  if (!t) return null
  const hits = items.filter((p) => norm(p.name).includes(t) || t.includes(norm(p.name)))
  hits.sort((a, b) => a.name.length - b.name.length)
  return hits[0] ?? null
}

function fmtBrl(n: number): string {
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
}

export default function MonitorFinder({
  cpus,
  gpus,
  initialCpuId,
  initialGpuId,
  initialFps,
}: {
  cpus: MonitorPart[]
  gpus: MonitorPart[]
  initialCpuId: number | null
  initialGpuId: number | null
  initialFps: FpsByRes
}) {
  const [cpuId, setCpuId] = useState<number | null>(initialCpuId)
  const [gpuId, setGpuId] = useState<number | null>(initialGpuId)
  const [focus, setFocus] = useState<'balanced' | 'competitive' | 'campaign'>('balanced')
  const [fpsByRes, setFpsByRes] = useState<FpsByRes>(initialFps)
  const [loading, setLoading] = useState(false)
  const [detectNote, setDetectNote] = useState<string | null>(null)

  const apiBase = process.env.NEXT_PUBLIC_API_BASE || '/api'

  // Carrega PC salvo se existir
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

  // Recarrega FPS nas 3 resoluções quando muda CPU ou GPU
  useEffect(() => {
    if (!cpuId || !gpuId) return
    if (cpuId === initialCpuId && gpuId === initialGpuId) return
    let active = true
    setLoading(true)
    Promise.all(
      (['1080p', '1440p', '4k'] as Res[]).map(async (r) => {
        try {
          const resp = await fetch(`${apiBase}/fps/by-cpu?cpu=${cpuId}&res=${r}`)
          if (!resp.ok) return [r, {}] as const
          const bulk = (await resp.json()) as Record<string, Record<string, number>>
          return [r, bulk[String(gpuId)] ?? {}] as const
        } catch {
          return [r, {}] as const
        }
      }),
    )
      .then((entries) => {
        if (!active) return
        setFpsByRes({
          '1080p': entries[0][1],
          '1440p': entries[1][1],
          '4k': entries[2][1],
        })
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [cpuId, gpuId, initialCpuId, initialGpuId, apiBase])

  function handleDetectGpu() {
    const d = detectGpu()
    if (!d.model) {
      setDetectNote('Não foi possível detectar sua GPU neste navegador. Selecione na lista.')
      return
    }
    const m = matchByName(gpus, d.model)
    if (m) {
      setGpuId(m.id)
      const cpuName = cpus.find((c) => c.id === cpuId)?.name
      saveMeuPc(m.name, cpuName)
      setDetectNote(`Detectada: ${m.name}`)
    } else {
      setDetectNote(`Detectamos "${d.model}", fora da lista calibrada — escolha a equivalente mais próxima.`)
    }
  }

  const analysis = useMemo(() => {
    const calc = (r: Res) => {
      const map = fpsByRes[r] ?? {}
      const entries = Object.entries(map).filter(([, v]) => Number(v) > 0)
      const heavy = entries.filter(([slug]) => !COMPETITIVE.has(slug)).map(([, v]) => v)
      const comp = entries.filter(([slug]) => COMPETITIVE.has(slug)).map(([, v]) => v)
      const heavyAvg = geomean(heavy.length ? heavy : entries.map(([, v]) => v))
      const compAvg = geomean(comp)
      const status =
        heavyAvg <= 0
          ? { label: 'sem dados', color: 'var(--dim)', border: 'var(--line)' }
          : heavyAvg < 50
            ? { label: 'força demais', color: 'var(--danger)', border: 'var(--danger-b)' }
            : (r === '1080p' && heavyAvg >= 125) || (r === '1440p' && heavyAvg >= 115)
              ? { label: 'sobra PC', color: 'var(--warn)', border: 'var(--warn-b)' }
              : heavyAvg >= 70
                ? { label: 'equilíbrio ideal', color: 'var(--fresh)', border: 'var(--fresh-b)' }
                : { label: 'aguenta bem', color: 'var(--accent-2)', border: 'var(--accent-dim)' }
      return { res: r, heavyAvg, compAvg, hzHeavy: hzRangeFor(heavyAvg), hzComp: hzRangeFor(compAvg), status }
    }

    const s1080 = calc('1080p')
    const s1440 = calc('1440p')
    const s4k = calc('4k')

    // Escolhe o perfil recomendado conforme foco + desempenho real
    let primaryKey: MonitorProfileKey = '1080p-144'
    let altKey: MonitorProfileKey | null = null
    let avoid = ''

    if (focus === 'competitive') {
      if (s1440.compAvg >= 220) {
        primaryKey = '1440p-240'
        altKey = '1080p-240'
        avoid = 'Evite monitores 4K 60 Hz — derrubam a fluidez no competitivo.'
      } else if (s1080.compAvg >= 210) {
        primaryKey = '1080p-240'
        altKey = s1440.heavyAvg >= 65 ? '1440p-144' : '1080p-144'
        avoid = 'Evite pagar por 1440p 240 Hz se o seu foco é segurar 240+ FPS constantes em Valorant/CS2.'
      } else {
        primaryKey = '1080p-144'
        avoid = 'Evite gastar extra em 240–360 Hz: seu setup entrega melhor fluidez na faixa de 144–165 Hz.'
      }
    } else if (focus === 'campaign') {
      if (s4k.heavyAvg >= 68) {
        primaryKey = '4k-144'
        altKey = '1440p-144'
        avoid = 'Evite ficar preso em 1080p — sua placa tem folga para 4K nítido.'
      } else if (s1440.heavyAvg >= 62) {
        primaryKey = '1440p-144'
        altKey = s4k.heavyAvg >= 45 ? '4k-60' : null
        avoid = 'Evite pagar caro em monitor 4K 144 Hz sem depender de upscaling pesado.'
      } else {
        primaryKey = '1080p-144'
        avoid = 'Evite subir para 1440p/4K no preset alto — você perderia fluidez nos jogos de história.'
      }
    } else {
      // Equilibrado
      if (s4k.heavyAvg >= 70) {
        primaryKey = '4k-144'
        altKey = '1440p-240'
        avoid = 'Evite economizar em monitor 1080p básico — desperdiça o potencial da sua GPU.'
      } else if (s1440.heavyAvg >= 65) {
        primaryKey = '1440p-144'
        altKey = s1080.compAvg >= 220 ? '1080p-240' : null
        avoid = 'Evite monitor 4K 144 Hz aqui: o custo sobe muito e o FPS em jogos pesados cai abaixo do ideal.'
      } else {
        primaryKey = '1080p-144'
        altKey = s1080.compAvg >= 220 ? '1080p-240' : null
        avoid = 'Evite gastar em 1440p ou 240–360 Hz para jogos pesados — 1080p 144–165 Hz é o ponto doce.'
      }
    }

    return {
      cards: [s1080, s1440, s4k],
      primary: MONITOR_PROFILES[primaryKey],
      alt: altKey ? MONITOR_PROFILES[altKey] : null,
      avoid,
    }
  }, [fpsByRes, focus])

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
      {/* Seletor do setup do usuário */}
      <section className="card mb-6" style={{ borderColor: 'var(--accent-dim)' }}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <div className="mono text-xs uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
              Seu setup atual (ou pretendido)
            </div>
            <div className="text-sm" style={{ color: 'var(--dim)' }}>
              Calculamos o FPS real estimado em 1080p, 1440p e 4K para indicar o monitor sem desperdício.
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

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <div>
            <label htmlFor="mon-gpu" className="text-xs block mb-1" style={{ color: 'var(--dim)' }}>
              Placa de vídeo (GPU)
            </label>
            <select
              id="mon-gpu"
              value={gpuId ?? ''}
              onChange={(e) => {
                const id = Number(e.target.value) || null
                setGpuId(id)
                const g = gpus.find((x) => x.id === id)
                const c = cpus.find((x) => x.id === cpuId)
                if (g) saveMeuPc(g.name, c?.name)
              }}
              style={selectStyle}
            >
              {gpus.map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="mon-cpu" className="text-xs block mb-1" style={{ color: 'var(--dim)' }}>
              Processador (CPU)
            </label>
            <select
              id="mon-cpu"
              value={cpuId ?? ''}
              onChange={(e) => {
                const id = Number(e.target.value) || null
                setCpuId(id)
                const g = gpus.find((x) => x.id === gpuId)
                const c = cpus.find((x) => x.id === id)
                if (g) saveMeuPc(g.name, c?.name)
              }}
              style={selectStyle}
            >
              {cpus.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>

          <div>
            <div className="text-xs mb-1" style={{ color: 'var(--dim)' }}>O que você mais joga?</div>
            <div className="grid grid-cols-3 rounded-lg overflow-hidden" style={{ border: '1px solid var(--line)' }}>
              {(
                [
                  ['balanced', 'Misto'],
                  ['competitive', 'Competitivo'],
                  ['campaign', 'Campanha'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFocus(k)}
                  className="text-xs py-2.5 font-semibold"
                  style={{
                    cursor: 'pointer',
                    background: focus === k ? 'var(--accent)' : 'var(--bg-2)',
                    color: focus === k ? 'var(--accent-ink)' : 'var(--dim)',
                  }}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Resultado Herói */}
      <section style={{ opacity: loading ? 0.65 : 1, transition: 'opacity .15s' }}>
        <div
          className="card mb-5"
          style={{
            borderColor: 'var(--accent-dim)',
            background: 'var(--accent-soft)',
            padding: '22px 24px',
          }}
        >
          <div className="mono text-xs uppercase tracking-wider mb-1.5" style={{ color: 'var(--accent)' }}>
            Monitor ideal para o seu PC {loading ? '· recalculando…' : ''}
          </div>
          <div className="disp" style={{ fontSize: 'clamp(24px,4vw,34px)', fontWeight: 700, color: 'var(--strong)', lineHeight: 1.15 }}>
            {analysis.primary.title}
          </div>
          <div className="mono text-xs mt-2" style={{ color: 'var(--text)' }}>
            Tamanho ideal: <strong>{analysis.primary.idealSize}</strong> · Painel: <strong>{analysis.primary.panelTip}</strong>
          </div>
          <div className="text-sm mt-3" style={{ color: 'var(--warn)' }}>
            ⚠ {analysis.avoid}
          </div>

          <div className="proof-strip mono mt-4">
            <span>✓ FPS estimado via Tom&apos;s Hardware (anchor+scale) · margem ±15–20%</span>
            <span>· Regra prática: nunca compre Hz muito acima do que o PC entrega</span>
          </div>
        </div>

        {/* 3 cards: até onde seu PC empurra em 1080p / 1440p / 4K */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-6">
          {analysis.cards.map((c) => {
            const isRec = c.res === analysis.primary.resolution
            return (
              <div
                key={c.res}
                className="card"
                style={{
                  borderColor: isRec ? 'var(--accent-dim)' : 'var(--line)',
                  background: isRec ? 'var(--accent-soft)' : 'var(--bg-1)',
                }}
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="disp text-lg font-bold" style={{ color: 'var(--strong)' }}>
                    {c.res === '1080p' ? '1080p Full HD' : c.res === '1440p' ? '1440p Quad HD' : '4K Ultra HD'}
                  </div>
                  <span
                    className="mono text-[10.5px] font-semibold px-2.5 py-0.5 rounded-full"
                    style={{ color: c.status.color, border: `1px solid ${c.status.border}` }}
                  >
                    {c.status.label}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5 pt-2" style={{ borderTop: '1px solid var(--line2)' }}>
                  <div>
                    <div className="text-[11px]" style={{ color: 'var(--dim2)' }}>Jogos pesados</div>
                    <div className="mono text-xl font-bold" style={{ color: 'var(--strong)' }}>
                      {c.heavyAvg > 0 ? Math.round(c.heavyAvg) : '—'} <span className="text-xs font-normal" style={{ color: 'var(--dim)' }}>FPS · {c.res}</span>
                    </div>
                    <div className="mono text-xs" style={{ color: 'var(--accent-2)' }}>{c.hzHeavy}</div>
                  </div>
                  <div>
                    <div className="text-[11px]" style={{ color: 'var(--dim2)' }}>Competitivos</div>
                    <div className="mono text-xl font-bold" style={{ color: 'var(--strong)' }}>
                      {c.compAvg > 0 ? Math.round(c.compAvg) : '—'} <span className="text-xs font-normal" style={{ color: 'var(--dim)' }}>FPS · {c.res}</span>
                    </div>
                    <div className="mono text-xs" style={{ color: 'var(--accent-2)' }}>{c.hzComp}</div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        {/* Checklist técnico + Slot pronto para ofertas patrocinadas de monitores */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[analysis.primary, ...(analysis.alt ? [analysis.alt] : [])].map((prof, idx) => (
            <div key={prof.key} className="card" style={{ borderColor: idx === 0 ? 'var(--accent-dim)' : 'var(--line)' }}>
              <div className="mono text-[11px] uppercase tracking-wider mb-1" style={{ color: idx === 0 ? 'var(--accent)' : 'var(--dim2)' }}>
                {idx === 0 ? '★ Opção principal' : 'Alternativa válida'}
              </div>
              <div className="disp text-lg font-bold mb-2" style={{ color: 'var(--strong)' }}>{prof.title}</div>
              <ul className="text-xs space-y-1.5 mb-4" style={{ color: 'var(--dim)', paddingLeft: 16 }}>
                <li><strong style={{ color: 'var(--text)' }}>Tela:</strong> {prof.idealSize}</li>
                <li><strong style={{ color: 'var(--text)' }}>Painel:</strong> {prof.panelTip}</li>
                {prof.mustHave.map((m) => (
                  <li key={m}>✓ {m}</li>
                ))}
              </ul>

              {prof.offers.length > 0 ? (
                <div className="flex flex-col gap-2">
                  {prof.offers.map((o) => {
                    const isAmz = o.link_only || o.store.toLowerCase().includes('amazon')
                    return (
                      <a
                        key={o.name}
                        href={o.affiliate_url}
                        target="_blank"
                        rel="noopener noreferrer nofollow sponsored"
                        className="btn flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg"
                        style={{
                          background: isAmz ? 'var(--bg-2)' : 'var(--accent)',
                          color: isAmz ? 'var(--strong)' : 'var(--accent-ink)',
                          border: isAmz ? '1px solid var(--accent-dim)' : '1px solid var(--accent)',
                          textDecoration: 'none',
                        }}
                      >
                        <span className="text-xs font-bold">{o.name}</span>
                        <span className="mono text-xs font-bold whitespace-nowrap">
                          {isAmz ? 'Ver preço na Amazon →' : `${o.price_brl ? fmtBrl(o.price_brl) : ''} · ${o.store} →`}
                        </span>
                      </a>
                    )
                  })}
                </div>
              ) : (
                <div
                  className="mono text-xs px-3 py-2.5 rounded-lg"
                  style={{ background: 'var(--bg-2)', color: 'var(--dim2)', border: '1px dashed var(--line)' }}
                >
                  Ofertas curadas de monitores ({prof.resolution} {prof.hzRange}) entram aqui assim que o lote de links parceiros for cadastrado.
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
