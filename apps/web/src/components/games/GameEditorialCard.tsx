import Link from 'next/link'
import { GAME_EVENTS, formatBRL, formatDateBR } from '@/lib/games/metrics'
import { isAllTimeLow } from '@/lib/games/verdict'
import { scoreGamePromo } from '@/lib/games/editorial'
import type { GameRecord } from '@/lib/games/types'

interface Props {
  game: GameRecord
  extraBadge?: string | null
  context?: string
}

function resolveCoverUrl(game: GameRecord): string | null {
  if (game.cover_image_url) return game.cover_image_url
  if (game.steam_app_id > 0) {
    return `https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/${game.steam_app_id}/header.jpg`
  }
  return null
}

function formatReleaseLabel(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) return null
  const formatted = formatDateBR(raw)
  if (formatted && formatted !== '—') return formatted
  return raw.trim()
}

type FitMeterSpec = {
  level: 1 | 2 | 3 | 4
  label: string
  hint: string
  color: string
  bg: string
  border: string
}

function resolveFitMeter(badge: string | null | undefined): FitMeterSpec | null {
  if (!badge) return null
  const low = badge.trim().toLowerCase()
  if (low.includes('sobra') || low.includes('folga')) {
    return {
      level: 4,
      label: badge,
      hint: 'Acima do recomendado com folga',
      color: 'var(--fresh)',
      bg: 'var(--fresh-bg)',
      border: 'var(--fresh-b)',
    }
  }
  if (low.includes('recomendado')) {
    return {
      level: 3,
      label: badge,
      hint: 'Atende ao requisito recomendado',
      color: 'var(--accent-2)',
      bg: 'var(--accent-soft)',
      border: 'var(--accent-dim)',
    }
  }
  if (low.includes('abaixo') || low.includes('não roda') || low.includes('nao roda')) {
    return {
      level: 1,
      label: badge,
      hint: 'Abaixo do requisito mínimo oficial',
      color: 'var(--danger)',
      bg: 'var(--danger-bg)',
      border: 'var(--danger-b)',
    }
  }
  if (low.includes('mínimo') || low.includes('minimo')) {
    return {
      level: 2,
      label: badge,
      hint: 'Atende ao mínimo (ajuste gráfico)',
      color: 'var(--warn)',
      bg: 'var(--warn-bg)',
      border: 'var(--warn-b)',
    }
  }
  return null
}

/**
 * Figura editorial limpa de jogo:
 * Capa Steam em destaque + data de lançamento + nota editorial + faixa larga de aderência à build (quando aplicável) + preço e piso histórico.
 */
export default function GameEditorialCard({ game, extraBadge, context = 'editorial' }: Props) {
  const atl = isAllTimeLow(game.current_price_brl, game.all_time_low_brl)
  const promo = scoreGamePromo(game)
  const coverUrl = resolveCoverUrl(game)
  const releaseLabel = formatReleaseLabel(game.release_date)
  const fitMeter = resolveFitMeter(extraBadge)

  const statusParts: string[] = []
  if (promo.label) statusParts.push(promo.label)
  if (atl) statusParts.push('Menor na base')
  if (extraBadge && !fitMeter) statusParts.push(extraBadge)

  return (
    <Link
      href={`/jogos/${game.slug}`}
      data-umami-event={GAME_EVENTS.editorialClick}
      data-umami-event-game={game.slug}
      data-umami-event-context={context}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        color: 'var(--text)',
        textDecoration: 'none',
        paddingBottom: 16,
        borderBottom: '1px solid var(--line)',
      }}
    >
      {coverUrl && (
        <div
          className="game-cover-wrap"
          style={{
            position: 'relative',
            width: '100%',
            aspectRatio: '460 / 215',
            borderRadius: 8,
            overflow: 'hidden',
            border: '1px solid var(--line)',
            background: 'var(--bg-1)',
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={coverUrl}
            alt={`Capa de ${game.title}`}
            loading="lazy"
            decoding="async"
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: 'block',
            }}
          />
          {game.discount_pct > 0 && (
            <span
              className="mono"
              style={{
                position: 'absolute',
                top: 8,
                right: 8,
                fontSize: 12.5,
                fontWeight: 700,
                padding: '3px 9px',
                borderRadius: 6,
                background: '#0D1117',
                border: '1px solid rgba(52, 211, 153, 0.45)',
                color: '#34D399',
              }}
            >
              -{game.discount_pct}%
            </span>
          )}
        </div>
      )}

      {(statusParts.length > 0 || game.is_br_studio) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 10px', alignItems: 'center', fontSize: 12.5 }}>
          {game.is_br_studio && <span className="br-studio-badge">Feito no Brasil</span>}
          {statusParts.length > 0 && (
            <span
              title={promo.reasons.length ? `Critérios: ${promo.reasons.join(' · ')}` : undefined}
              style={{
                fontWeight: 600,
                color: atl ? 'var(--fresh)' : 'var(--accent-2)',
              }}
            >
              {statusParts.join(' · ')}
            </span>
          )}
        </div>
      )}

      <div>
        <h3 className="disp" style={{ margin: 0, fontSize: 18, lineHeight: 1.24, color: 'var(--strong)' }}>
          {game.title}
        </h3>
        {releaseLabel && (
          <div style={{ fontSize: 12.5, color: 'var(--dim)', marginTop: 3 }}>
            Lançamento: <span className="mono">{releaseLabel}</span>
          </div>
        )}
        <p
          style={{
            margin: '5px 0 0',
            fontSize: 14,
            color: 'var(--dim)',
            lineHeight: 1.48,
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          {game.editorial.angle || game.short_description}
        </p>
      </div>

      {/* Faixa larga de aderência à build (4 níveis visuais em vez de tag curta) */}
      {fitMeter && (
        <div
          style={{
            width: '100%',
            padding: '9px 12px',
            borderRadius: 8,
            background: fitMeter.bg,
            border: `1px solid ${fitMeter.border}`,
            display: 'grid',
            gap: 6,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13.5, fontWeight: 700, color: fitMeter.color }}>
              {fitMeter.label}
            </span>
            <span style={{ fontSize: 12, color: 'var(--dim)' }}>
              {fitMeter.hint}
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }} aria-hidden="true">
            {[1, 2, 3, 4].map((step) => (
              <span
                key={step}
                style={{
                  height: 5,
                  borderRadius: 99,
                  background: step <= fitMeter.level ? fitMeter.color : 'var(--track)',
                }}
              />
            ))}
          </div>
        </div>
      )}

      <div
        style={{
          marginTop: 'auto',
          paddingTop: 6,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          gap: 12,
        }}
      >
        <div>
          <div className="mono" style={{ fontSize: 20, fontWeight: 700, lineHeight: 1.15, color: 'var(--accent)' }}>
            {formatBRL(game.current_price_brl)}
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--dim)', marginTop: 2 }}>
            Piso: <span className="mono">{formatBRL(game.all_time_low_brl)}</span> ({formatDateBR(game.all_time_low_date)})
          </div>
        </div>

        <div className="mono" style={{ textAlign: 'right', fontSize: 12.5, color: 'var(--dim)', flexShrink: 0 }}>
          {game.reviews.steam_positive_pct !== null && (
            <div>Steam {game.reviews.steam_positive_pct}%+</div>
          )}
          {game.reviews.metacritic_score !== null && (
            <div>MC {game.reviews.metacritic_score}</div>
          )}
        </div>
      </div>
    </Link>
  )
}
