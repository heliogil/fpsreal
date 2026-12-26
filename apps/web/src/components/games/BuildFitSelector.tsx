'use client'

import { useState } from 'react'
import Link from 'next/link'
import { CROWNED_BUILD_PROFILES, computeBuildFit } from '@/lib/games/verdict'
import { GAME_EVENTS, trackGameEvent } from '@/lib/games/metrics'
import type {
  CrownedBuildSlug,
  GameBenchmarkEntry,
  GameFitVerdict,
  GameRequirementTier,
  UserSavedBuildProfile,
} from '@/lib/games/types'

interface Props {
  gameSlug: string
  gameTitle: string
  minimum: GameRequirementTier | null
  recommended: GameRequirementTier | null
  benchmarks: GameBenchmarkEntry[]
  /** Ponto de extensão para Frente 3 (build salva do usuário autenticado). */
  userSavedBuild?: UserSavedBuildProfile | null
  initialBuildSlug?: CrownedBuildSlug
}

const VERDICT_STYLE: Record<GameFitVerdict, { color: string; bg: string; border: string }> = {
  sobra: { color: 'var(--fresh)', bg: 'var(--fresh-bg)', border: 'var(--fresh-b)' },
  recomendado: { color: 'var(--fresh)', bg: 'var(--fresh-bg)', border: 'var(--fresh-b)' },
  minimo: { color: 'var(--warn)', bg: 'var(--warn-bg)', border: 'var(--warn-b)' },
  abaixo_do_minimo: { color: 'var(--danger)', bg: 'var(--danger-bg)', border: 'var(--danger-b)' },
}

export default function BuildFitSelector({
  gameSlug,
  gameTitle,
  minimum,
  recommended,
  benchmarks,
  userSavedBuild = null,
  initialBuildSlug = 'rei-r5k',
}: Props) {
  const [selectedSlug, setSelectedSlug] = useState<string>(
    userSavedBuild ? `user:${userSavedBuild.id}` : initialBuildSlug,
  )

  const selectedCrowned = CROWNED_BUILD_PROFILES.find((b) => b.slug === selectedSlug) ?? null
  const activeSpec = selectedSlug.startsWith('user:') && userSavedBuild
    ? userSavedBuild
    : selectedCrowned ?? CROWNED_BUILD_PROFILES[1]

  const fit = computeBuildFit(
    { requirements: { minimum, recommended }, benchmarks },
    selectedCrowned?.slug ?? activeSpec.cpu_name,
    activeSpec,
  )
  const tone = VERDICT_STYLE[fit.verdict]

  function handleSelect(slug: string) {
    setSelectedSlug(slug)
    trackGameEvent(GAME_EVENTS.buildSelectorChange, { game: gameSlug, build: slug })
  }

  return (
    <div className="card" style={{ padding: '20px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 18 }}>
        {userSavedBuild && (
          <button
            type="button"
            className="seg"
            onClick={() => handleSelect(`user:${userSavedBuild.id}`)}
            aria-pressed={selectedSlug === `user:${userSavedBuild.id}`}
            style={{
              padding: '8px 14px',
              borderRadius: 8,
              border: `1px solid ${selectedSlug === `user:${userSavedBuild.id}` ? 'var(--accent)' : 'var(--line)'}`,
              background: selectedSlug === `user:${userSavedBuild.id}` ? 'var(--accent-soft)' : 'var(--bg-2)',
              color: selectedSlug === `user:${userSavedBuild.id}` ? 'var(--accent-2)' : 'var(--dim)',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Minha build salva ({userSavedBuild.label})
          </button>
        )}

        {CROWNED_BUILD_PROFILES.map((b) => {
          const active = selectedSlug === b.slug
          return (
            <button
              key={b.slug}
              type="button"
              className="seg"
              onClick={() => handleSelect(b.slug)}
              aria-pressed={active}
              style={{
                padding: '8px 14px',
                borderRadius: 8,
                border: `1px solid ${active ? 'var(--accent)' : 'var(--line)'}`,
                background: active ? 'var(--accent-soft)' : 'var(--bg-2)',
                color: active ? 'var(--accent-2)' : 'var(--dim)',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {b.short_label} · {b.budget_label}
            </button>
          )
        })}
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) auto',
          gap: 16,
          alignItems: 'center',
          padding: '16px 18px',
          borderRadius: 10,
          background: 'var(--bg-2)',
          border: '1px solid var(--line2)',
        }}
      >
        <div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginBottom: 6 }}>
            <span
              className="mono"
              style={{
                display: 'inline-block',
                padding: '4px 10px',
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 700,
                color: tone.color,
                background: tone.bg,
                border: `1px solid ${tone.border}`,
              }}
            >
              {fit.verdict_label}
            </span>
            <span style={{ fontSize: 13, color: 'var(--dim)' }}>
              para <strong style={{ color: 'var(--strong)' }}>{gameTitle}</strong>
            </span>
          </div>

          <p style={{ margin: '6px 0 10px', fontSize: 13.5, color: 'var(--text)', lineHeight: 1.5 }}>
            {fit.reason}
          </p>

          <div className="mono" style={{ fontSize: 11.5, color: 'var(--dim2)', lineHeight: 1.6 }}>
            Perfil analisado: {activeSpec.cpu_name} · {activeSpec.gpu_name} · {activeSpec.ram_gb} GB RAM · {activeSpec.vram_gb} GB VRAM
            <br />
            {fit.benchmark ? (
              <span>
                Benchmark com fonte:{' '}
                <strong style={{ color: 'var(--accent-2)' }}>
                  {Math.round(fit.benchmark.fps_avg)} FPS médios ({fit.benchmark.resolution} · {fit.benchmark.preset})
                </strong>{' '}
                — fonte: {fit.benchmark.source_name}
              </span>
            ) : (
              <span>FPS numérico não exibido: sem benchmark com fonte no banco para esta combinação (apenas faixa de requisitos).</span>
            )}
          </div>
        </div>

        {selectedCrowned && (
          <Link
            href={selectedCrowned.build_href}
            data-umami-event={GAME_EVENTS.buildClick}
            data-umami-event-build={selectedCrowned.slug}
            data-umami-event-game={gameSlug}
            className="btn"
            style={{
              padding: '10px 16px',
              borderRadius: 8,
              border: '1px solid var(--accent-dim)',
              background: 'var(--accent-soft)',
              color: 'var(--accent-2)',
              fontSize: 13,
              fontWeight: 600,
              whiteSpace: 'nowrap',
            }}
          >
            Ver build {selectedCrowned.short_label} →
          </Link>
        )}
      </div>

      {!userSavedBuild && (
        <p style={{ margin: '12px 0 0', fontSize: 12, color: 'var(--dim2)' }}>
          Sem login, comparamos com as 4 builds coroadas do Rei. Com conta e build salva (Frente 3), este bloco usará automaticamente o seu PC.{' '}
          <Link href="/meu-pc" style={{ color: 'var(--accent-2)' }}>Configurar meu PC →</Link>
        </p>
      )}
    </div>
  )
}
