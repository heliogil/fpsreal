import Link from 'next/link'
import { GAME_EVENTS, formatBRL, formatDateBR } from '@/lib/games/metrics'
import { isAllTimeLow } from '@/lib/games/verdict'
import type { GameRecord } from '@/lib/games/types'

interface Props {
  game: GameRecord
  extraBadge?: string | null
  context?: string
}

export default function GameEditorialCard({ game, extraBadge, context = 'editorial' }: Props) {
  const atl = isAllTimeLow(game.current_price_brl, game.all_time_low_brl)

  return (
    <Link
      href={`/jogos/${game.slug}`}
      data-umami-event={GAME_EVENTS.editorialClick}
      data-umami-event-game={game.slug}
      data-umami-event-context={context}
      className="card hovcard"
      style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '18px 20px', color: 'var(--text)' }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        {game.is_br_studio && <span className="mono br-studio-badge">Feito no Brasil</span>}
        {atl && (
          <span
            className="mono"
            style={{
              fontSize: 10.5,
              fontWeight: 700,
              padding: '3px 8px',
              borderRadius: 999,
              color: 'var(--fresh)',
              background: 'var(--fresh-bg)',
              border: '1px solid var(--fresh-b)',
            }}
          >
            Menor na nossa base (steam_own)
          </span>
        )}
        {extraBadge && (
          <span
            className="mono"
            style={{
              fontSize: 10.5,
              fontWeight: 600,
              padding: '3px 8px',
              borderRadius: 999,
              color: 'var(--accent-2)',
              background: 'var(--accent-soft)',
              border: '1px solid var(--accent-dim)',
            }}
          >
            {extraBadge}
          </span>
        )}
      </div>

      <div>
        <h3 style={{ margin: 0, fontSize: 17, color: 'var(--strong)' }}>{game.title}</h3>
        <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--dim)', lineHeight: 1.45 }}>
          {game.editorial.angle || game.short_description}
        </p>
      </div>

      <div style={{ marginTop: 'auto', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, paddingTop: 8, borderTop: '1px solid var(--line2)' }}>
        <div>
          <div className="mono" style={{ fontSize: 20, fontWeight: 700, color: 'var(--accent)' }}>
            {formatBRL(game.current_price_brl)}
          </div>
          <div className="mono" style={{ fontSize: 11, color: 'var(--dim2)' }}>
            Mín. na base (steam_own): {formatBRL(game.all_time_low_brl)} ({formatDateBR(game.all_time_low_date)})
          </div>
        </div>

        <div className="mono" style={{ textAlign: 'right', fontSize: 11.5, color: 'var(--dim)' }}>
          {game.discount_pct > 0 && (
            <div style={{ color: 'var(--fresh)', fontWeight: 700 }}>-{game.discount_pct}% vitrine</div>
          )}
          {game.reviews.steam_positive_pct !== null && (
            <div>Steam {game.reviews.steam_positive_pct}%+</div>
          )}
        </div>
      </div>
    </Link>
  )
}
