import type { GamePricePoint } from '@/lib/games/types'
import { formatBRL, formatDateBR } from '@/lib/games/metrics'

interface Props {
  points: GamePricePoint[]
  allTimeLowBrl: number
  allTimeLowDate: string
  currentPriceBrl: number
}

export default function GamePriceHistoryChart({
  points,
  allTimeLowBrl,
  allTimeLowDate,
  currentPriceBrl,
}: Props) {
  const sorted = [...points]
    .filter((p) => Number.isFinite(p.price_brl) && p.price_brl > 0)
    .sort((a, b) => a.date.localeCompare(b.date))

  if (sorted.length < 2) {
    return (
      <div className="card" style={{ padding: 20 }}>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--dim)' }}>
          Histórico diário insuficiente ainda para traçar o gráfico. Assim que a coleta diária acumular 2 ou mais dias, o gráfico aparece aqui.
        </p>
      </div>
    )
  }

  const W = 680
  const H = 190
  const padX = 16
  const padY = 20
  const prices = sorted.map((p) => p.price_brl)
  const minP = Math.min(...prices, allTimeLowBrl)
  const maxP = Math.max(...prices, currentPriceBrl)
  const span = Math.max(maxP - minP, 1)

  const coords = sorted.map((p, i) => {
    const x = padX + (i / (sorted.length - 1)) * (W - padX * 2)
    const y = padY + (1 - (p.price_brl - minP) / span) * (H - padY * 2)
    return { x, y, ...p }
  })

  const linePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ')
  const areaPath = `M ${coords[0].x.toFixed(1)},${(H - padY).toFixed(1)} L ${coords
    .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(' L ')} L ${coords[coords.length - 1].x.toFixed(1)},${(H - padY).toFixed(1)} Z`

  const atlY = padY + (1 - (allTimeLowBrl - minP) / span) * (H - padY * 2)
  const last = coords[coords.length - 1]

  return (
    <div className="card" style={{ padding: '18px 20px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
        <div>
          <span style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--dim2)' }}>
            Agregado diário ({sorted.length} registros)
          </span>
        </div>
        <div className="mono" style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: 12, color: 'var(--dim)' }}>
          <span>Máx: <strong style={{ color: 'var(--text)' }}>{formatBRL(maxP)}</strong></span>
          <span>
            Mín histórico:{' '}
            <strong style={{ color: 'var(--fresh)' }}>{formatBRL(allTimeLowBrl)}</strong>
            {' '}({formatDateBR(allTimeLowDate)})
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Gráfico de histórico de preço em reais de ${formatDateBR(sorted[0].date)} a ${formatDateBR(sorted[sorted.length - 1].date)}`}
        style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
      >
        {/* Linha tracejada do menor histórico */}
        <line
          x1={padX}
          y1={atlY}
          x2={W - padX}
          y2={atlY}
          stroke="var(--fresh)"
          strokeOpacity="0.45"
          strokeDasharray="4 4"
          strokeWidth="1"
        />
        {/* Área suave sob a curva */}
        <path d={areaPath} fill="var(--accent-soft)" />
        {/* Linha de preço */}
        <polyline
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={linePoints}
        />
        {/* Ponto atual */}
        <circle cx={last.x} cy={last.y} r="4.5" fill="var(--accent)" stroke="var(--bg-0)" strokeWidth="2" />
      </svg>

      <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--dim2)', marginTop: 8 }}>
        <span>{formatDateBR(sorted[0].date)}</span>
        <span>{formatDateBR(sorted[sorted.length - 1].date)}</span>
      </div>
    </div>
  )
}
