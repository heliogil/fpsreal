'use client'

import { GAME_EVENTS } from '@/lib/games/metrics'

interface Props {
  href: string
  label: string
  storeName: string
  gameSlug: string
  isAffiliate: boolean
  variant?: 'primary' | 'secondary'
}

export default function GameAffiliateButton({
  href,
  label,
  storeName,
  gameSlug,
  isAffiliate,
  variant = 'primary',
}: Props) {
  return (
    <div style={{ display: 'inline-flex', flexDirection: 'column', gap: 4 }}>
      <a
        href={href}
        target="_blank"
        rel={isAffiliate ? 'noopener noreferrer sponsored nofollow' : 'noopener noreferrer'}
        data-umami-event={GAME_EVENTS.storeClick}
        data-umami-event-store={storeName}
        data-umami-event-game={gameSlug}
        className="btn"
        style={
          variant === 'primary'
            ? {
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '12px 20px',
                borderRadius: 8,
                background: 'var(--accent)',
                color: 'var(--accent-ink)',
                fontWeight: 700,
                fontSize: 14,
              }
            : {
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '8px 14px',
                borderRadius: 8,
                border: '1px solid var(--line)',
                background: 'var(--bg-2)',
                color: 'var(--text)',
                fontWeight: 600,
                fontSize: 13,
              }
        }
      >
        {label}
      </a>
      {isAffiliate && (
        <span style={{ fontSize: 10.5, color: 'var(--dim2)' }}>
          Link de afiliado — o preço para você não muda.
        </span>
      )}
    </div>
  )
}
