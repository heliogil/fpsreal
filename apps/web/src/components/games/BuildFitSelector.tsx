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

const VERDICT_SCALE: Array<{
  key: GameFitVerdict
  short: string
  full: string
  color: string
  bg: string
  border: string
}> = [
  {
    key: 'abaixo_do_minimo',
    short: 'Abaixo do mínimo',
    full: 'Abaixo do requisito mínimo oficial',
    color: 'var(--danger)',
    bg: 'var(--danger-bg)',
    border: 'var(--danger-b)',
  },
  {
    key: 'minimo',
    short: 'Roda no mínimo',
    full: 'Atende ao mínimo (exige reduzir preset)',
    color: 'var(--warn)',
    bg: 'var(--warn-bg)',
    border: 'var(--warn-b)',
  },
  {
    key: 'recomendado',
    short: 'Roda no recomendado',
    full: 'Atende ao requisito recomendado do estúdio',
    color: 'var(--accent-2)',
    bg: 'var(--accent-soft)',
    border: 'var(--accent-dim)',
  },
  {
    key: 'sobra',
    short: 'Roda com sobra',
    full: 'Acima do recomendado com folga de hardware',
    color: 'var(--fresh)',
    bg: 'var(--fresh-bg)',
    border: 'var(--fresh-b)',
  },
]

function evalPartStatus(
  have: number,
  minNeed: number | null | undefined,
  recNeed: number | null | undefined,
): { label: string; color: string } {
  if (recNeed && recNeed > 0) {
    const r = have / recNeed
    if (r >= 1.25) return { label: 'Com sobra', color: 'var(--fresh)' }
    if (r >= 1) return { label: 'Recomendado', color: 'var(--accent-2)' }
  }
  if (minNeed && minNeed > 0) {
    if (have >= minNeed) return { label: 'Mínimo', color: 'var(--warn)' }
    return { label: 'Abaixo do mínimo', color: 'var(--danger)' }
  }
  return { label: 'Sem requisito', color: 'var(--dim)' }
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
  const activeSpec =
    selectedSlug.startsWith('user:') && userSavedBuild
      ? userSavedBuild
      : selectedCrowned ?? CROWNED_BUILD_PROFILES[1]

  const fit = computeBuildFit(
    { requirements: { minimum, recommended }, benchmarks },
    selectedCrowned?.slug ?? activeSpec.cpu_name,
    activeSpec,
  )

  const activeIndex = Math.max(
    0,
    VERDICT_SCALE.findIndex((s) => s.key === fit.verdict),
  )
  const tone = VERDICT_SCALE[activeIndex] ?? VERDICT_SCALE[0]

  const partChecks = [
    {
      name: 'Placa de vídeo (GPU)',
      spec: activeSpec.gpu_name,
      ...evalPartStatus(activeSpec.gpu_tier_score, minimum?.gpu_tier_score, recommended?.gpu_tier_score),
    },
    {
      name: 'Processador (CPU)',
      spec: activeSpec.cpu_name,
      ...evalPartStatus(activeSpec.cpu_tier_score, minimum?.cpu_tier_score, recommended?.cpu_tier_score),
    },
    {
      name: 'Memória RAM',
      spec: `${activeSpec.ram_gb} GB`,
      ...evalPartStatus(activeSpec.ram_gb, minimum?.ram_gb, recommended?.ram_gb),
    },
    {
      name: 'VRAM da GPU',
      spec: `${activeSpec.vram_gb} GB`,
      ...evalPartStatus(activeSpec.vram_gb, minimum?.vram_gb, recommended?.vram_gb),
    },
  ]

  function handleSelect(slug: string) {
    setSelectedSlug(slug)
    trackGameEvent(GAME_EVENTS.buildSelectorChange, { game: gameSlug, build: slug })
  }

  return (
    <div style={{ padding: '22px 0', borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)' }}>
      {/* Seletor das builds */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 20 }}>
        {userSavedBuild && (
          <button
            type="button"
            className="seg"
            onClick={() => handleSelect(`user:${userSavedBuild.id}`)}
            aria-pressed={selectedSlug === `user:${userSavedBuild.id}`}
            style={{
              padding: '9px 15px',
              borderRadius: 8,
              border: `1px solid ${selectedSlug === `user:${userSavedBuild.id}` ? 'var(--accent)' : 'var(--line)'}`,
              background: selectedSlug === `user:${userSavedBuild.id}` ? 'var(--accent-soft)' : 'var(--bg-1)',
              color: selectedSlug === `user:${userSavedBuild.id}` ? 'var(--accent-2)' : 'var(--dim)',
              fontSize: 13.5,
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
                padding: '9px 15px',
                borderRadius: 8,
                border: `1px solid ${active ? 'var(--accent)' : 'var(--line)'}`,
                background: active ? 'var(--accent-soft)' : 'var(--bg-1)',
                color: active ? 'var(--accent-2)' : 'var(--dim)',
                fontSize: 13.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {b.short_label} · {b.budget_label}
            </button>
          )
        })}
      </div>

      {/* Régua larga de 4 níveis (substitui tag estreita) */}
      <div
        style={{
          padding: '18px 20px',
          borderRadius: 10,
          background: 'var(--bg-1)',
          border: `1px solid ${tone.border}`,
          display: 'grid',
          gap: 16,
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 14 }}>
          <div>
            <div className="disp" style={{ fontSize: 22, fontWeight: 700, color: tone.color, lineHeight: 1.15 }}>
              {fit.verdict_label}
            </div>
            <div style={{ fontSize: 14, color: 'var(--text)', marginTop: 4 }}>
              {tone.full} em <strong style={{ color: 'var(--strong)' }}>{gameTitle}</strong>. {fit.reason}
            </div>
          </div>

          {selectedCrowned && (
            <Link
              href={selectedCrowned.build_href}
              data-umami-event={GAME_EVENTS.buildClick}
              data-umami-event-build={selectedCrowned.slug}
              data-umami-event-game={gameSlug}
              className="ts-secondary-btn"
              style={{ padding: '10px 16px', fontSize: 14 }}
            >
              Ver build {selectedCrowned.short_label} →
            </Link>
          )}
        </div>

        {/* Barra de 4 estágios com largura generosa */}
        <div
          role="meter"
          aria-label={`Nível de compatibilidade: ${fit.verdict_label}`}
          aria-valuemin={1}
          aria-valuemax={4}
          aria-valuenow={activeIndex + 1}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
            gap: 8,
          }}
        >
          {VERDICT_SCALE.map((stage, idx) => {
            const isCurrent = idx === activeIndex
            const isPassed = idx <= activeIndex
            return (
              <div
                key={stage.key}
                style={{
                  padding: '9px 12px',
                  borderRadius: 8,
                  background: isCurrent ? stage.bg : 'var(--bg-0)',
                  border: `1px solid ${isCurrent ? stage.border : 'var(--line2)'}`,
                  opacity: isCurrent ? 1 : isPassed ? 0.8 : 0.45,
                }}
              >
                <div
                  style={{
                    height: 4,
                    borderRadius: 99,
                    background: isPassed ? tone.color : 'var(--track)',
                    marginBottom: 7,
                  }}
                />
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: isCurrent ? 700 : 500,
                    color: isCurrent ? stage.color : 'var(--dim)',
                  }}
                >
                  {stage.short}
                </div>
              </div>
            )
          })}
        </div>

        {/* Leitura por componente (GPU, CPU, RAM, VRAM) */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 10,
            paddingTop: 12,
            borderTop: '1px solid var(--line)',
          }}
        >
          {partChecks.map((part) => (
            <div key={part.name}>
              <div style={{ fontSize: 12, color: 'var(--dim)' }}>{part.name}</div>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: part.color }}>{part.label}</div>
              <div className="mono" style={{ fontSize: 12, color: 'var(--dim)' }}>{part.spec}</div>
            </div>
          ))}
        </div>

        {/* Benchmark com fonte (ou nota honesta) */}
        <div style={{ fontSize: 13, color: 'var(--dim)', paddingTop: 10, borderTop: '1px solid var(--line2)' }}>
          {fit.benchmark ? (
            <span>
              Benchmark com fonte:{' '}
              <strong className="mono" style={{ color: 'var(--accent-2)' }}>
                {Math.round(fit.benchmark.fps_avg)} FPS médios ({fit.benchmark.resolution} · {fit.benchmark.preset})
              </strong>{' '}
              — fonte: {fit.benchmark.source_name}
            </span>
          ) : (
            <span>FPS numérico não exibido: sem benchmark com fonte no banco para esta combinação (avaliação baseada nos requisitos oficiais).</span>
          )}
        </div>
      </div>

      {!userSavedBuild && (
        <p style={{ margin: '12px 0 0', fontSize: 13, color: 'var(--dim)' }}>
          Sem login, comparamos com as 4 builds coroadas do Rei. Com conta e build salva, este bloco usa automaticamente o seu PC.{' '}
          <Link href="/meu-pc" style={{ color: 'var(--accent-2)', textDecoration: 'underline' }}>
            Configurar meu PC
          </Link>
        </p>
      )}
    </div>
  )
}
