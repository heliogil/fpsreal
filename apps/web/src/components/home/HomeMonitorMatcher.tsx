'use client'

import { useState } from 'react'
import Link from 'next/link'
import type { MonitorProfile } from '@/lib/monitors'

type ResFilter = 'all' | '1080p' | '1440p' | '4k'

const HZ_BAR_PCT: Record<string, number> = {
  '1080p-144': 60,
  '1080p-240': 96,
  '1440p-144': 68,
  '1440p-240': 94,
  '4k-60': 40,
  '4k-144': 86,
}

const FPS_TARGET_HINT: Record<string, string> = {
  '1080p-144': 'Para PCs entregando 100–170 FPS em 1080p',
  '1080p-240': 'Competitivo (CS2, Valorant) acima de 220 FPS em 1080p',
  '1440p-144': 'Equilíbrio entre nitidez e fluidez (110–180 FPS em 1440p)',
  '1440p-240': 'Competitivo + campanha em 27" (180–240 FPS em 1440p)',
  '4k-60': 'Campanha cinematográfica e trabalho (60–100 FPS em 4K)',
  '4k-144': 'Topo de linha OLED ou Mini-LED (120+ FPS em 4K)',
}

export default function HomeMonitorMatcher({ profiles }: { profiles: MonitorProfile[] }) {
  const [filter, setFilter] = useState<ResFilter>('all')

  const filtered = filter === 'all' ? profiles : profiles.filter((p) => p.resolution === filter)

  const tabs: Array<{ key: ResFilter; label: string }> = [
    { key: 'all', label: `Todos (${profiles.length})` },
    { key: '1080p', label: '1080p Full HD' },
    { key: '1440p', label: '1440p Quad HD' },
    { key: '4k', label: '4K Ultra HD' },
  ]

  return (
    <div>
      {/* Abas tipográficas limpas sem caixas aninhadas */}
      <div
        role="tablist"
        aria-label="Filtrar perfis de monitor por resolução"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 22,
          marginBottom: 14,
        }}
      >
        {tabs.map((t) => {
          const active = filter === t.key
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(t.key)}
              style={{
                cursor: 'pointer',
                padding: '6px 0',
                border: 0,
                borderBottom: active ? '2px solid var(--accent)' : '2px solid transparent',
                background: 'transparent',
                color: active ? 'var(--strong)' : 'var(--dim)',
                fontSize: 15,
                fontWeight: active ? 700 : 500,
                transition: 'color .15s ease, border-color .15s ease',
              }}
            >
              {t.label}
            </button>
          )
        })}
      </div>

      {/* Matriz aberta de especificações (zero card-grid) */}
      <div className="monitor-matrix" data-stagger>
        {filtered.map((profile) => {
          const barPct = HZ_BAR_PCT[profile.key] ?? 65
          const hint = FPS_TARGET_HINT[profile.key]
          return (
            <Link
              key={profile.key}
              href={`/monitor?perfil=${profile.key}`}
              className="monitor-row"
              data-umami-event="home-monitor-perfil"
            >
              <div>
                <div className="mono" style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--accent-2)' }}>
                  {profile.resolution.toUpperCase()}
                </div>
                <div className="mono" style={{ fontSize: 13, color: 'var(--dim)' }}>
                  {profile.hzRange}
                </div>
              </div>

              <div>
                <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--strong)' }}>
                  {profile.title}
                </div>
                {hint && (
                  <div style={{ fontSize: 13.5, color: 'var(--dim)', marginTop: 2 }}>
                    {hint}
                  </div>
                )}
              </div>

              <div style={{ fontSize: 14, color: 'var(--dim)', lineHeight: 1.45 }}>
                <span style={{ color: 'var(--text)', fontWeight: 600 }}>{profile.idealSize}</span>
                {' · '}
                {profile.panelTip}
              </div>

              <div data-bar>
                <div className="telemetry-track" style={{ height: 5, marginBottom: 6 }}>
                  <div
                    className="telemetry-fill"
                    style={{
                      width: `${barPct}%`,
                      background: 'var(--accent)',
                    }}
                  />
                </div>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--accent-2)', textAlign: 'right' }}>
                  Testar meu PC
                </div>
              </div>
            </Link>
          )
        })}
      </div>
    </div>
  )
}
