'use client'

import { useState } from 'react'

export type AdminOverview = {
  clicks_7d: number
  clicks_30d: number
  clicks_by_merchant: Array<{ slug: string; name: string; cnt: number }>
  offers_real: number
  offers_sample: number
  price_alerts_active: number
  clips_pending: number
  clips_approved: number
  visuals_approved: number
  visuals_pending: number
  conflicts_open: number
  integrations: Record<string, boolean>
}

export type AdminClip = {
  id: number
  video_url: string
  game_slug: string
  cpu_name: string
  gpu_name: string
  resolution: string
  avg_fps: number | null
  handle: string
  status: string
  created_at: string | null
}

export type RadarRow = {
  priority: 'P0' | 'P1' | 'P2'
  channel: string
  focus: string
  published: string
  title: string
  url: string
}

type Tab = 'overview' | 'clips' | 'radar' | 'visuals' | 'health'

const INTEGRATION_LABELS: Record<string, string> = {
  awin_api: 'Awin Publisher API (KaBuM!)',
  awin_feed_url: 'Awin Product Feed URL (KaBuM!)',
  ml_api: 'Mercado Livre Developers API',
  ml_affiliate_tag: 'Mercado Livre Afiliados (Tag)',
  amazon_tag: 'Amazon Associados (reidofps-20)',
  brevo_email: 'Brevo (Disparo de Alertas)',
  adsense: 'Google AdSense',
  visuals_review: 'Token de Revisão (/modelos)',
}

export default function AdminDashboard({
  overview,
  clips,
  radar,
  onModerateClip,
  onSyncPrices,
  onLogout,
}: {
  overview: AdminOverview
  clips: AdminClip[]
  radar: RadarRow[]
  onModerateClip: (formData: FormData) => Promise<void>
  onSyncPrices: () => Promise<void>
  onLogout: () => Promise<void>
}) {
  const [tab, setTab] = useState<Tab>('overview')
  const [syncing, setSyncing] = useState(false)

  const tabs: Array<[Tab, string]> = [
    ['overview', 'Visão Geral & Cliques'],
    ['clips', `Clipes (${overview.clips_pending})`],
    ['radar', `Radar P0 (${radar.filter((r) => r.priority === 'P0').length})`],
    ['visuals', 'Modelos & Conflitos'],
    ['health', 'Saúde & Integrações'],
  ]

  return (
    <div className="max-w-5xl mx-auto py-8 px-4">
      <header className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold" style={{ fontFamily: 'var(--font-plex), "IBM Plex Sans", sans-serif' }}>
            Painel Operacional — Rei do FPS
          </h1>
          <p className="text-xs text-secondary">
            Afiliados, clipes da comunidade, radar de pautas e saúde das integrações.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <form
            action={async () => {
              setSyncing(true)
              try {
                await onSyncPrices()
              } finally {
                setSyncing(false)
              }
            }}
          >
            <button
              type="submit"
              disabled={syncing}
              className="text-xs px-3 py-1.5 rounded font-semibold"
              style={{ background: 'var(--accent)', color: 'var(--accent-ink)', cursor: 'pointer' }}
            >
              {syncing ? 'Sincronizando…' : 'Rodar Sync de Preços'}
            </button>
          </form>

          <form action={onLogout}>
            <button
              type="submit"
              className="text-xs px-3 py-1.5 rounded"
              style={{ border: '1px solid var(--line)', color: 'var(--dim)', cursor: 'pointer' }}
            >
              Sair
            </button>
          </form>
        </div>
      </header>

      {/* Navegação por abas */}
      <nav className="flex flex-wrap gap-2 mb-6 pb-3" style={{ borderBottom: '1px solid var(--line)' }}>
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className="text-xs px-3 py-1.5 rounded"
            style={{
              background: tab === id ? 'var(--accent)' : 'var(--card)',
              color: tab === id ? 'var(--accent-ink)' : 'var(--text)',
              border: '1px solid var(--line)',
              cursor: 'pointer',
              fontWeight: tab === id ? 600 : 400,
            }}
          >
            {label}
          </button>
        ))}
      </nav>

      {/* Aba 1: Visão Geral */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="card">
              <div className="text-xs text-secondary">Cliques afiliado (7d)</div>
              <div className="text-2xl font-bold num-mono mt-1">{overview.clicks_7d}</div>
            </div>
            <div className="card">
              <div className="text-xs text-secondary">Cliques afiliado (30d)</div>
              <div className="text-2xl font-bold num-mono mt-1">{overview.clicks_30d}</div>
            </div>
            <div className="card">
              <div className="text-xs text-secondary">Ofertas reais / amostra</div>
              <div className="text-2xl font-bold num-mono mt-1">
                <span style={{ color: overview.offers_real > 0 ? 'var(--fresh)' : 'var(--warn)' }}>
                  {overview.offers_real}
                </span>
                <span className="text-sm text-secondary"> / {overview.offers_sample}</span>
              </div>
            </div>
            <div className="card">
              <div className="text-xs text-secondary">Alertas de preço ativos</div>
              <div className="text-2xl font-bold num-mono mt-1">{overview.price_alerts_active}</div>
            </div>
          </div>

          <div className="card">
            <h2 className="text-sm font-semibold mb-3">Cliques por loja (30 dias)</h2>
            {overview.clicks_by_merchant.length === 0 ? (
              <p className="text-xs text-secondary">Nenhum clique registrado ainda nos últimos 30 dias.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {overview.clicks_by_merchant.map((m) => (
                  <div key={m.slug} className="flex justify-between">
                    <span>{m.name}</span>
                    <span className="num-mono font-semibold">{m.cnt}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Aba 2: Clipes da Comunidade */}
      {tab === 'clips' && (
        <div className="space-y-3">
          {clips.length === 0 ? (
            <div className="card text-xs text-secondary">Nenhum clipe pendente de moderação.</div>
          ) : (
            clips.map((c) => (
              <div key={c.id} className="card flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1 text-xs">
                  <div className="font-semibold text-sm">
                    {c.handle} · {c.game_slug} ({c.resolution})
                    {c.avg_fps ? ` · ${c.avg_fps} FPS` : ''}
                  </div>
                  <div className="text-secondary">
                    {c.cpu_name} + {c.gpu_name}
                  </div>
                  <a
                    href={c.video_url}
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: 'var(--accent-gold)', textDecoration: 'underline' }}
                  >
                    Abrir vídeo enviado →
                  </a>
                </div>

                <div className="flex gap-2">
                  <form action={onModerateClip}>
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="action" value="approve" />
                    <button
                      type="submit"
                      className="text-xs px-3 py-1.5 rounded font-semibold"
                      style={{ background: 'var(--fresh)', color: '#0d0e11', cursor: 'pointer' }}
                    >
                      Aprovar
                    </button>
                  </form>
                  <form action={onModerateClip}>
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="action" value="reject" />
                    <button
                      type="submit"
                      className="text-xs px-3 py-1.5 rounded"
                      style={{ border: '1px solid var(--line)', color: 'var(--warn)', cursor: 'pointer' }}
                    >
                      Rejeitar
                    </button>
                  </form>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Aba 3: Radar Gringo */}
      {tab === 'radar' && (
        <div className="space-y-3">
          {radar.map((item, idx) => (
            <div key={idx} className="card flex flex-wrap items-baseline justify-between gap-2 text-xs">
              <div>
                <span
                  className="px-1.5 py-0.5 rounded font-semibold mr-2"
                  style={{
                    background:
                      item.priority === 'P0'
                        ? 'var(--warn)'
                        : item.priority === 'P1'
                        ? 'var(--accent)'
                        : 'var(--bg)',
                    color: item.priority === 'P2' ? 'var(--dim)' : '#0d0e11',
                  }}
                >
                  {item.priority}
                </span>
                <strong>{item.channel}</strong> ·{' '}
                <a
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: 'var(--text)', textDecoration: 'underline' }}
                >
                  {item.title}
                </a>
              </div>
              <span className="text-secondary num-mono">{item.published}</span>
            </div>
          ))}
        </div>
      )}

      {/* Aba 4: Modelos & Conflitos */}
      {tab === 'visuals' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="card space-y-2 text-xs">
            <div className="text-sm font-semibold">Descritores 3D / Visuais (`product_visuals`)</div>
            <div>Aprovados: <strong>{overview.visuals_approved}</strong></div>
            <div>Pendentes: <strong>{overview.visuals_pending}</strong></div>
            <p className="text-secondary">
              Acesse <code>/modelos?token=VISUALS_REVIEW_TOKEN</code> para revisar em lote.
            </p>
          </div>
          <div className="card space-y-2 text-xs">
            <div className="text-sm font-semibold">Conflitos de Especificação (`spec_conflicts`)</div>
            <div>Em aberto: <strong>{overview.conflicts_open}</strong></div>
          </div>
        </div>
      )}

      {/* Aba 5: Saúde & Integrações (somente booleanos — zero segredos) */}
      {tab === 'health' && (
        <div className="card space-y-2 text-xs">
          <h2 className="text-sm font-semibold mb-2">Status das Integrações (variáveis de ambiente)</h2>
          {Object.entries(overview.integrations).map(([key, active]) => (
            <div key={key} className="flex justify-between py-1.5" style={{ borderBottom: '1px solid var(--line2)' }}>
              <span>{INTEGRATION_LABELS[key] ?? key}</span>
              <span style={{ color: active ? 'var(--fresh)' : 'var(--warn)', fontWeight: 600 }}>
                {active ? 'Configurado' : 'Pendente'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
