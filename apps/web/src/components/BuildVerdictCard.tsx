'use client'

import type { BuildVerdict, VerdictBand } from '@/lib/accounts'

const BAND_META: Record<
  VerdictBand,
  { color: string; bg: string; border: string; step: number; subtitle: string }
> = {
  abaixo_do_minimo: {
    color: 'var(--danger)',
    bg: 'var(--danger-bg)',
    border: 'var(--danger-b)',
    step: 1,
    subtitle: 'Abaixo do requisito mínimo oficial',
  },
  minimo: {
    color: 'var(--warn)',
    bg: 'var(--warn-bg)',
    border: 'var(--warn-b)',
    step: 2,
    subtitle: 'Atende ao mínimo (pode exigir ajuste de preset)',
  },
  recomendado: {
    color: 'var(--accent-2)',
    bg: 'var(--accent-soft)',
    border: 'var(--accent-dim)',
    step: 3,
    subtitle: 'Atende ao requisito recomendado',
  },
  sobra: {
    color: 'var(--fresh)',
    bg: 'var(--fresh-bg)',
    border: 'var(--fresh-b)',
    step: 4,
    subtitle: 'Acima do recomendado com folga',
  },
  indefinido: {
    color: 'var(--dim)',
    bg: 'var(--bg-2)',
    border: 'var(--line)',
    step: 0,
    subtitle: 'Requisitos não confirmados no banco',
  },
}

const STAGES: Array<{ key: VerdictBand; label: string }> = [
  { key: 'abaixo_do_minimo', label: 'Abaixo do mínimo' },
  { key: 'minimo', label: 'Roda no mínimo' },
  { key: 'recomendado', label: 'Roda no recomendado' },
  { key: 'sobra', label: 'Roda com sobra' },
]

/**
 * Faixa larga de veredito para a build salva do usuário autenticado.
 * FPS numérico só é exibido quando respaldado por benchmark com fonte no banco.
 */
export default function BuildVerdictCard({ verdict }: { verdict: BuildVerdict }) {
  const meta = BAND_META[verdict.band] ?? BAND_META.indefinido

  return (
    <div
      style={{
        border: `1px solid ${meta.border}`,
        borderRadius: 10,
        padding: '18px 20px',
        background: 'var(--bg-1)',
        display: 'grid',
        gap: 14,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 13, color: 'var(--dim)' }}>
            Na sua build ({verdict.build_name}) · {verdict.resolution}
          </div>
          <div className="disp" style={{ fontSize: 22, fontWeight: 700, color: meta.color, marginTop: 2 }}>
            {verdict.label}
          </div>
          <div style={{ fontSize: 13.5, color: 'var(--dim)', marginTop: 2 }}>
            {meta.subtitle}
          </div>
        </div>

        {verdict.fps_numeric !== null ? (
          <div style={{ textAlign: 'right' }}>
            <div className="mono" style={{ fontSize: 24, fontWeight: 700, color: 'var(--strong)' }}>
              {verdict.fps_numeric} FPS · {verdict.resolution}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--dim)' }}>
              Fonte: {verdict.fps_sources.join(', ')}
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 13, color: 'var(--dim)' }}>
            {verdict.fps_note || 'Sem benchmark de fonte no banco'}
          </div>
        )}
      </div>

      {/* Escala larga de 4 níveis */}
      {meta.step > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
            gap: 8,
          }}
        >
          {STAGES.map((st, idx) => {
            const isCurrent = st.key === verdict.band
            const isPassed = idx + 1 <= meta.step
            return (
              <div
                key={st.key}
                style={{
                  padding: '8px 11px',
                  borderRadius: 8,
                  background: isCurrent ? meta.bg : 'var(--bg-0)',
                  border: `1px solid ${isCurrent ? meta.border : 'var(--line2)'}`,
                  opacity: isCurrent ? 1 : isPassed ? 0.8 : 0.45,
                }}
              >
                <div
                  style={{
                    height: 4,
                    borderRadius: 99,
                    background: isPassed ? meta.color : 'var(--track)',
                    marginBottom: 6,
                  }}
                />
                <div style={{ fontSize: 12.5, fontWeight: isCurrent ? 700 : 500, color: isCurrent ? meta.color : 'var(--dim)' }}>
                  {st.label}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <div style={{ fontSize: 13, color: 'var(--dim)' }}>
        <a href="/conta" style={{ color: 'var(--accent-2)', textDecoration: 'underline' }}>
          Editar minha build
        </a>
        {' · '}
        <a href="/minhas-pecas" style={{ color: 'var(--accent-2)', textDecoration: 'underline' }}>
          Ver planos de upgrade
        </a>
      </div>
    </div>
  )
}
