'use client'

import type { BuildVerdict, VerdictBand } from '@/lib/accounts'

const BAND_COLORS: Record<VerdictBand, string> = {
  abaixo_do_minimo: '#ef4444',
  minimo: '#f59e0b',
  recomendado: '#10b981',
  sobra: '#D4AF5A',
  indefinido: '#94a3b8',
}

/**
 * Drop-in verdict card for Frente 2 game pages.
 * Replaces the generic selector when the user is logged in and has a saved build.
 * Numeric FPS is displayed ONLY when backed by a sourced benchmark in the database.
 */
export default function BuildVerdictCard({ verdict }: { verdict: BuildVerdict }) {
  const color = BAND_COLORS[verdict.band] ?? '#94a3b8'
  return (
    <div
      style={{
        border: `1px solid ${color}`,
        borderRadius: 12,
        padding: 16,
        background: 'var(--card)',
        display: 'grid',
        gap: 8,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--dim)' }}>
            Veredito na sua build ({verdict.build_name}) · {verdict.resolution}
          </div>
          <div style={{ fontSize: 20, fontWeight: 700, color, marginTop: 2 }}>
            {verdict.label}
          </div>
        </div>
        {verdict.fps_numeric !== null ? (
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 700, color: 'var(--strong)' }}>
              {verdict.fps_numeric} FPS
            </div>
            <div style={{ fontSize: 11, color: 'var(--dim)' }}>
              Fonte: {verdict.fps_sources.join(', ')}
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 12, color: 'var(--dim2)' }}>
            {verdict.fps_note || 'Sem benchmark de fonte no banco'}
          </div>
        )}
      </div>
      <div style={{ fontSize: 12, color: 'var(--dim)' }}>
        <a href="/conta" style={{ color: 'var(--accent)', textDecoration: 'underline' }}>
          Editar minha build
        </a>
        {' · '}
        <a href="/minhas-pecas" style={{ color: 'var(--accent)', textDecoration: 'underline' }}>
          Ver planos de upgrade
        </a>
      </div>
    </div>
  )
}
