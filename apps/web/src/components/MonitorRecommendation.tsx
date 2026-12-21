import type { FpsEstimate } from '@/lib/repositories/types'
import { REFERENCE_GAMES } from '@/lib/metrics'

type Res = '1080p' | '1440p' | '4k'

const COMPETITIVE_SLUGS = new Set([
  'valorant',
  'cs2',
  'fortnite',
  'rainbow-six-siege',
  'apex-legends',
  'overwatch-2',
])

const RES_META: Record<Res, { title: string; subtitle: string; pixelsHint: string }> = {
  '1080p': {
    title: '1080p (Full HD)',
    subtitle: '1920 × 1080',
    pixelsHint: 'menor peso na GPU',
  },
  '1440p': {
    title: '1440p (Quad HD)',
    subtitle: '2560 × 1440',
    pixelsHint: '+78% pixels vs 1080p',
  },
  '4k': {
    title: '4K (Ultra HD)',
    subtitle: '3840 × 2160',
    pixelsHint: '4× pixels vs 1080p',
  },
}

function geomean(values: number[]): number {
  const pos = values.filter((v) => Number.isFinite(v) && v > 0)
  if (pos.length === 0) return 0
  return Math.exp(pos.reduce((acc, v) => acc + Math.log(v), 0) / pos.length)
}

function recommendedHz(fps: number): { label: string; cap: number } {
  if (fps <= 0) return { label: '—', cap: 0 }
  if (fps < 75) return { label: '60–75 Hz', cap: 75 }
  if (fps < 120) return { label: '100–144 Hz', cap: 144 }
  if (fps < 165) return { label: '144–165 Hz', cap: 165 }
  if (fps < 220) return { label: '165–240 Hz', cap: 240 }
  if (fps < 310) return { label: '240 Hz', cap: 240 }
  return { label: '240–360 Hz', cap: 360 }
}

type ResStats = {
  res: Res
  refAvg: number
  heavyAvg: number
  compAvg: number
  hzHeavy: { label: string; cap: number }
  hzComp: { label: string; cap: number }
  verdict: 'ideal' | 'ok' | 'sobra' | 'forca' | 'sem_dado'
  badge: string
  tone: string
  border: string
  bg: string
  reason: string
}

function analyzeRes(res: Res, rows: FpsEstimate[]): ResStats {
  const refSet = new Set(REFERENCE_GAMES as string[])
  const refAvg = geomean(rows.filter((r) => refSet.has(r.game_slug)).map((r) => r.fps))
  const heavyRows = rows.filter((r) => !COMPETITIVE_SLUGS.has(r.game_slug))
  const compRows = rows.filter((r) => COMPETITIVE_SLUGS.has(r.game_slug))

  const heavyAvg = geomean((heavyRows.length ? heavyRows : rows).map((r) => r.fps))
  const compAvg = geomean(compRows.map((r) => r.fps))

  const hzHeavy = recommendedHz(heavyAvg)
  const hzComp = recommendedHz(compAvg)

  if (rows.length === 0 || (heavyAvg === 0 && refAvg === 0)) {
    return {
      res,
      refAvg: 0,
      heavyAvg: 0,
      compAvg: 0,
      hzHeavy,
      hzComp,
      verdict: 'sem_dado',
      badge: 'sem dados',
      tone: 'var(--dim)',
      border: 'var(--line)',
      bg: 'transparent',
      reason: 'Ainda não há estimativas suficientes para recomendar monitor nesta resolução.',
    }
  }

  let verdict: ResStats['verdict']
  let badge: string
  let tone: string
  let border: string
  let bg: string
  let reason: string

  if (heavyAvg < 50) {
    verdict = 'forca'
    badge = 'força demais'
    tone = 'var(--danger)'
    border = 'var(--danger-b)'
    bg = 'transparent'
    reason = 'Em jogos pesados fica abaixo de 50 FPS no alto — só vale se você aceitar reduzir gráficos ou usar upscaling (DLSS/FSR).'
  } else if (res === '1080p' && heavyAvg >= 125) {
    verdict = 'sobra'
    badge = 'sobra PC'
    tone = 'var(--warn)'
    border = 'var(--warn-b)'
    bg = 'var(--warn-bg)'
    reason = 'Esta build entrega folga grande em 1080p. Se não jogar só competitivo, você aproveita melhor a nitidez de um monitor 1440p.'
  } else if (res === '1440p' && heavyAvg >= 115) {
    verdict = 'sobra'
    badge = 'sobra PC'
    tone = 'var(--warn)'
    border = 'var(--warn-b)'
    bg = 'var(--warn-bg)'
    reason = 'Sobra desempenho mesmo em 1440p — dá para buscar 240 Hz competitivos ou até subir para 4K.'
  } else if (heavyAvg >= 70) {
    verdict = 'ideal'
    badge = 'equilíbrio ideal'
    tone = 'var(--fresh)'
    border = 'var(--fresh-b)'
    bg = 'var(--fresh-bg)'
    reason = `Empurra jogos pesados com fluidez (${Math.round(heavyAvg)} FPS) sem obrigar você a pagar por resolução ou Hz que o PC não entrega.`
  } else {
    verdict = 'ok'
    badge = 'aguenta bem'
    tone = 'var(--accent-2)'
    border = 'var(--accent-dim)'
    bg = 'var(--accent-soft)'
    reason = `Roda na faixa dos ${Math.round(heavyAvg)} FPS em jogos pesados. Bom para campanha em 60–100 Hz; acima disso você paga por Hz ocioso.`
  }

  return { res, refAvg, heavyAvg, compAvg, hzHeavy, hzComp, verdict, badge, tone, border, bg, reason }
}

function pickSweetSpot(stats: ResStats[]): { res: Res; headline: string; summary: string } {
  const s1080 = stats.find((s) => s.res === '1080p')!
  const s1440 = stats.find((s) => s.res === '1440p')!
  const s4k = stats.find((s) => s.res === '4k')!

  if (s4k.heavyAvg >= 70) {
    return {
      res: '4k',
      headline: `4K ${s4k.hzHeavy.label} (ou 1440p ${s1440.hzComp.label} se o foco for competitivo)`,
      summary: `A build segura cerca de ${Math.round(s4k.heavyAvg)} FPS em jogos pesados em 4K. Não vale economizar demais no monitor nem travar em 1080p, a menos que seu foco principal seja FPS competitivo.`,
    }
  }
  if (s1440.heavyAvg >= 65) {
    return {
      res: '1440p',
      headline: `1440p ${s1440.hzHeavy.label}`,
      summary: `Melhor custo-benefício para esta build: em 1440p ela mantém ~${Math.round(s1440.heavyAvg)} FPS em jogos pesados${s1440.compAvg > 0 ? ` e ~${Math.round(s1440.compAvg)} FPS em competitivos` : ''}. Comprar 4K aqui derruba demais os quadros sem ganho proporcional.`,
    }
  }
  return {
    res: '1080p',
    headline: `1080p ${s1080.hzHeavy.label}${s1080.compAvg >= 180 ? ` (até ${s1080.hzComp.label} em competitivos)` : ''}`,
    summary: `Fique em 1080p para manter alta fluidez (~${Math.round(s1080.heavyAvg)} FPS em pesados). Subir para 1440p/4K ou pagar por 240–360 Hz para jogos história seria gastar dinheiro à toa com esta configuração.`,
  }
}

export default function MonitorRecommendation({
  byRes,
  activeRes,
}: {
  byRes: Record<Res, FpsEstimate[]>
  activeRes: Res
}) {
  const stats: ResStats[] = (['1080p', '1440p', '4k'] as Res[]).map((r) =>
    analyzeRes(r, byRes[r] ?? []),
  )
  const hasAny = stats.some((s) => s.verdict !== 'sem_dado')
  if (!hasAny) return null

  const sweet = pickSweetSpot(stats)
  const avoidTip =
    sweet.res === '1080p'
      ? 'Evite pagar extra por monitor 4K ou 240–360 Hz se você não joga competitivo leve (Valorant/CS2).'
      : sweet.res === '1440p'
        ? 'Evite pagar caro em monitor 4K 144 Hz se pretende jogar no preset alto sem upscaling pesado.'
        : 'Evite monitor 1080p 60–144 Hz — ele limita a nitidez que essa placa de vídeo consegue entregar.'

  return (
    <section style={{ marginTop: 'clamp(28px,4vw,44px)' }} aria-labelledby="monitor-rec-title">
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        <h2 id="monitor-rec-title" className="disp" style={{ fontWeight: 700, fontSize: 'clamp(20px,2.6vw,26px)', margin: 0, color: 'var(--strong)' }}>
          Monitor ideal para esta build
        </h2>
        <span style={{ fontSize: 12, color: 'var(--dim2)' }}>
          para não gastar dinheiro à toa em resolução ou Hz sobrando
        </span>
      </div>

      {/* Veredito principal */}
      <div
        style={{
          background: 'var(--card)',
          border: '1px solid var(--accent-dim)',
          borderRadius: 12,
          padding: '18px 22px',
          marginBottom: 14,
        }}
      >
        <div className="mono" style={{ fontSize: 11, fontWeight: 600, letterSpacing: '.06em', color: 'var(--accent)', marginBottom: 6 }}>
          RECOMENDAÇÃO PRINCIPAL
        </div>
        <div className="disp" style={{ fontSize: 'clamp(19px,2.4vw,24px)', fontWeight: 700, color: 'var(--strong)', marginBottom: 6 }}>
          {sweet.headline}
        </div>
        <p style={{ margin: '0 0 8px', fontSize: 14, lineHeight: 1.55, color: 'var(--text)' }}>
          {sweet.summary}
        </p>
        <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: 'var(--warn)' }}>
          ⚠ {avoidTip}
        </p>
      </div>

      {/* 3 cards: 1080p, 1440p, 4K */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12 }}>
        {stats.map((s) => {
          const meta = RES_META[s.res]
          const isSweet = s.res === sweet.res
          return (
            <div
              key={s.res}
              style={{
                background: isSweet ? 'var(--accent-soft)' : 'var(--card)',
                border: `1px solid ${isSweet ? 'var(--accent-dim)' : 'var(--line)'}`,
                borderRadius: 12,
                padding: '16px 18px',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 15.5, color: 'var(--strong)' }}>
                    {meta.title}
                    {s.res === activeRes && (
                      <span className="mono" style={{ fontSize: 10, color: 'var(--dim2)', marginLeft: 6 }}>
                        (ativa)
                      </span>
                    )}
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--dim2)' }}>
                    {meta.subtitle} · {meta.pixelsHint}
                  </div>
                </div>
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: 99,
                    whiteSpace: 'nowrap',
                    color: s.tone,
                    border: `1px solid ${s.border}`,
                    background: s.bg,
                  }}
                >
                  {s.badge}
                </span>
              </div>

              {s.verdict !== 'sem_dado' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, paddingTop: 6, borderTop: '1px solid var(--line2)' }}>
                  <div>
                    <div style={{ fontSize: 10.5, color: 'var(--dim2)' }}>Jogos pesados</div>
                    <div className="mono" style={{ fontSize: 17, fontWeight: 600, color: 'var(--strong)' }}>
                      {Math.round(s.heavyAvg)} <span style={{ fontSize: 11, color: 'var(--dim)' }}>FPS</span>
                    </div>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--accent-2)' }}>
                      {s.hzHeavy.label}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: 10.5, color: 'var(--dim2)' }}>Competitivos</div>
                    <div className="mono" style={{ fontSize: 17, fontWeight: 600, color: 'var(--strong)' }}>
                      {s.compAvg > 0 ? Math.round(s.compAvg) : '—'}
                      {s.compAvg > 0 && <span style={{ fontSize: 11, color: 'var(--dim)' }}> FPS</span>}
                    </div>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--accent-2)' }}>
                      {s.compAvg > 0 ? s.hzComp.label : '—'}
                    </div>
                  </div>
                </div>
              )}

              <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: 'var(--dim)' }}>
                {s.reason}
              </p>
            </div>
          )
        })}
      </div>

      {/* Guia curto para não gastar dinheiro à toa */}
      <div
        style={{
          marginTop: 12,
          background: 'var(--panel2)',
          border: '1px solid var(--line2)',
          borderRadius: 10,
          padding: '14px 18px',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: 14,
          fontSize: 12.5,
          lineHeight: 1.5,
          color: 'var(--dim)',
        }}
      >
        <div>
          <strong style={{ color: 'var(--strong)' }}>Hz ≠ FPS.</strong> Um monitor de 240 Hz não cria quadros novos: se o PC entrega 90 FPS, você continua vendo ~90 quadros por segundo.
        </div>
        <div>
          <strong style={{ color: 'var(--strong)' }}>Priorize VRR (FreeSync / G-Sync).</strong> Quando o FPS oscila entre 65 e 120, a taxa variável deixa tudo fluido e evita cortes na tela — vale mais que comprar Hz acima do seu teto.
        </div>
        <div>
          <strong style={{ color: 'var(--strong)' }}>Competitivo vs. campanha.</strong> Se 80% do tempo é Valorant/CS2, priorize mais Hz em 1080p/1440p. Se é história/AAA, prefira resolução e qualidade de painel (IPS ou OLED).
        </div>
      </div>
    </section>
  )
}
