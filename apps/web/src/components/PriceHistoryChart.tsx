'use client'

import { useEffect, useState } from 'react'

type HistoryPoint = { ts: string | null; price_brl: number }

export default function PriceHistoryChart({
  offerId,
  productId,
}: {
  offerId?: number
  productId?: number
}) {
  const [points, setPoints] = useState<HistoryPoint[]>([])
  const [email, setEmail] = useState('')
  const [target, setTarget] = useState('')
  const [status, setStatus] = useState<'idle' | 'sending' | 'ok' | 'err'>('idle')

  const apiBase = process.env.NEXT_PUBLIC_API_BASE || '/api'

  useEffect(() => {
    if (!offerId) return
    let cancelled = false
    fetch(`${apiBase}/offers/${offerId}/history?days=30`)
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: HistoryPoint[]) => {
        if (!cancelled && Array.isArray(rows)) setPoints(rows.slice().reverse())
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [offerId, apiBase])

  async function subscribe(e: React.FormEvent) {
    e.preventDefault()
    if (!email.trim() || !productId) return
    setStatus('sending')
    try {
      const r = await fetch(`${apiBase}/alerts/price-drop`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          product_id: productId,
          target_price_brl: target ? Number(target) : undefined,
        }),
      })
      setStatus(r.ok ? 'ok' : 'err')
    } catch {
      setStatus('err')
    }
  }

  const prices = points.map((p) => p.price_brl)
  const minP = prices.length ? Math.min(...prices) : 0
  const maxP = prices.length ? Math.max(...prices) : 0
  const span = Math.max(maxP - minP, 1)
  const poly = points
    .map((p, i) => {
      const x = points.length > 1 ? (i / (points.length - 1)) * 220 : 110
      const y = 44 - ((p.price_brl - minP) / span) * 36
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')

  return (
    <div className="card" style={{ padding: '12px 14px' }}>
      {points.length > 1 && (
        <div className="mb-3">
          <div className="flex justify-between text-xs text-secondary mb-1">
            <span>Histórico (30d)</span>
            <span className="num-mono">
              min R$ {Math.round(minP)} · max R$ {Math.round(maxP)}
            </span>
          </div>
          <svg viewBox="0 0 220 50" className="w-full" style={{ height: 50, display: 'block' }} aria-label="Histórico de preços">
            <polyline
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2"
              strokeLinejoin="round"
              points={poly}
            />
          </svg>
        </div>
      )}

      {productId && (
        <form onSubmit={subscribe} className="flex flex-wrap gap-2 items-center">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Seu e-mail para alerta de queda"
            className="text-xs px-2.5 py-1.5 rounded flex-1 min-w-[170px]"
            style={{ background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--line)' }}
          />
          <input
            type="number"
            min={1}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="Alvo R$ (opc.)"
            className="text-xs px-2.5 py-1.5 rounded w-28"
            style={{ background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--line)' }}
          />
          <button
            type="submit"
            disabled={status === 'sending'}
            className="text-xs px-3 py-1.5 rounded font-semibold"
            style={{ background: 'var(--accent)', color: 'var(--accent-ink)', cursor: 'pointer' }}
          >
            {status === 'ok' ? 'Alerta salvo ✓' : status === 'sending' ? 'Salvando…' : 'Avisar queda'}
          </button>
          {status === 'err' && (
            <span className="text-xs" style={{ color: 'var(--warn)' }}>Verifique o e-mail informado.</span>
          )}
        </form>
      )}
    </div>
  )
}
