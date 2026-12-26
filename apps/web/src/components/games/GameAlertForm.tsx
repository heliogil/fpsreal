'use client'

import { useState } from 'react'
import { GAME_EVENTS, trackGameEvent } from '@/lib/games/metrics'

interface Props {
  gameSlug: string
  gameTitle: string
  currentPriceBrl: number
}

export default function GameAlertForm({ gameSlug, gameTitle, currentPriceBrl }: Props) {
  const [email, setEmail] = useState('')
  const [target, setTarget] = useState('')
  const [status, setStatus] = useState<'idle' | 'sending' | 'ok' | 'pending_backend'>('idle')

  const apiBase = process.env.NEXT_PUBLIC_API_BASE || '/api'

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!email.trim()) return
    setStatus('sending')
    trackGameEvent(GAME_EVENTS.alertSave, {
      game: gameSlug,
      target_brl: target ? Number(target) : currentPriceBrl,
    })

    try {
      const r = await fetch(`${apiBase}/alerts/game-price-drop`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          game_slug: gameSlug,
          target_price_brl: target ? Number(target) : undefined,
        }),
      })
      setStatus(r.ok ? 'ok' : 'pending_backend')
    } catch {
      setStatus('pending_backend')
    }
  }

  return (
    <div className="card" style={{ padding: '16px 18px' }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--strong)', marginBottom: 4 }}>
        Avisar quando {gameTitle} cair de preço
      </div>
      <p style={{ margin: '0 0 12px', fontSize: 12, color: 'var(--dim)' }}>
        Receba alerta quando atingir seu alvo ou novo menor preço histórico na Steam BR.
      </p>
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Seu e-mail"
          aria-label="Seu e-mail para alerta de queda de preço"
          style={{
            flex: '1 1 190px',
            padding: '9px 12px',
            borderRadius: 8,
            fontSize: 13,
            background: 'var(--bg-0)',
            color: 'var(--text)',
            border: '1px solid var(--line)',
          }}
        />
        <input
          type="number"
          min={1}
          step="0.01"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          placeholder="Alvo R$ (opc.)"
          aria-label="Preço alvo em reais (opcional)"
          style={{
            width: 128,
            padding: '9px 12px',
            borderRadius: 8,
            fontSize: 13,
            background: 'var(--bg-0)',
            color: 'var(--text)',
            border: '1px solid var(--line)',
          }}
        />
        <button
          type="submit"
          disabled={status === 'sending'}
          className="btn"
          style={{
            padding: '9px 16px',
            borderRadius: 8,
            border: 'none',
            background: 'var(--accent)',
            color: 'var(--accent-ink)',
            fontSize: 13,
            fontWeight: 700,
          }}
        >
          {status === 'ok' ? 'Alerta salvo' : status === 'sending' ? 'Salvando…' : 'Salvar alerta'}
        </button>
      </form>
      {status === 'pending_backend' && (
        <p style={{ margin: '10px 0 0', fontSize: 11.5, color: 'var(--warn)' }}>
          Endpoint de alertas de jogos ainda pendente de ativação na API (Frente 1/3). Evento registrado no analytics em preview.
        </p>
      )}
    </div>
  )
}
