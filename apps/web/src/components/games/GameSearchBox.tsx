'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { formatBRL } from '@/lib/games/metrics'
import type { GameRecord } from '@/lib/games/types'

export default function GameSearchBox() {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<GameRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(false)

  useEffect(() => {
    const term = query.trim()
    if (term.length < 2) {
      setResults([])
      setSearched(false)
      setLoading(false)
      return
    }
    const ctrl = new AbortController()
    const timer = setTimeout(async () => {
      setLoading(true)
      try {
        const res = await fetch(`/api/games/?q=${encodeURIComponent(term)}&limit=12`, {
          signal: ctrl.signal,
        })
        if (res.ok) {
          const data = (await res.json()) as GameRecord[]
          setResults(Array.isArray(data) ? data : [])
        } else {
          setResults([])
        }
        setSearched(true)
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setResults([])
          setSearched(true)
        }
      } finally {
        setLoading(false)
      }
    }, 240)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [query])

  return (
    <section aria-label="Buscar jogo no catálogo completo" style={{ marginBottom: 24 }}>
      <div
        className="card"
        style={{
          padding: '14px 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar qualquer jogo coletado na Steam BR pelo nome…"
            aria-label="Buscar jogo pelo nome"
            style={{
              flex: '1 1 260px',
              padding: '10px 14px',
              borderRadius: 8,
              border: '1px solid var(--line)',
              background: 'var(--bg-2)',
              color: 'var(--strong)',
              fontSize: 14,
            }}
          />
          <span className="mono" style={{ fontSize: 11.5, color: 'var(--dim2)' }}>
            {loading ? 'buscando…' : 'busca nominal sobre todo o catálogo coletado'}
          </span>
        </div>

        {searched && (
          <div style={{ display: 'grid', gap: 8 }}>
            {results.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--dim)' }}>
                Nenhum jogo encontrado para &ldquo;{query.trim()}&rdquo; no catálogo coletado.
              </div>
            ) : (
              results.map((g) => (
                <Link
                  key={g.slug}
                  href={`/jogos/${g.slug}`}
                  className="hovcard"
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: '1px solid var(--line2)',
                    background: 'var(--bg-2)',
                    color: 'var(--text)',
                  }}
                >
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: 14, color: 'var(--strong)' }}>{g.title}</strong>
                    {g.is_br_studio && <span className="mono br-studio-badge">Feito no Brasil</span>}
                  </div>
                  <div className="mono" style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13 }}>
                    {g.discount_pct > 0 && (
                      <span style={{ color: 'var(--fresh)', fontWeight: 700 }}>-{g.discount_pct}%</span>
                    )}
                    <span style={{ color: 'var(--accent)', fontWeight: 700 }}>{formatBRL(g.current_price_brl)}</span>
                  </div>
                </Link>
              ))
            )}
          </div>
        )}
      </div>
    </section>
  )
}
