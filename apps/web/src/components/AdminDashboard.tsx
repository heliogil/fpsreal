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

export type AdminOfferRow = {
  product_id: number
  sku: string
  name: string
  category: string
  offer_id: number | null
  price_brl: number | null
  is_available: boolean
  url: string | null
  merchant_slug: string | null
  merchant_name: string | null
}

export type AdminAnomaly = {
  sku: string
  name: string
  price_brl: number
  merchant: string
  avg_fps: number
  fps_per_1k: number
  briefing: string
}

export type AdminAlertRow = {
  id: number
  email_masked: string
  product_name: string
  target_price_brl: number | null
  created_at: string | null
}

export type AdminSocialPost = {
  id: number
  batch_key: string
  title: string
  platform: string
  format: string
  hook_0_3s: string
  caption: string
  cta_url: string
  status: string
  scheduled_at: string | null
  published_url: string | null
}

export type AdminTraffic = {
  umami: {
    configured: boolean
    history_restored: boolean
    period_7d: { visitors: number; visits: number; pageviews: number }
    period_30d: { visitors: number; visits: number; pageviews: number }
    top_pages_30d: Array<{ path: string; views: number }>
    top_referrers_30d: Array<{ referrer: string; views: number }>
    error: string | null
  }
  gsc: {
    configured: boolean
    clicks_7d: number | null
    impressions_7d: number | null
    clicks_28d: number | null
    impressions_28d: number | null
    indexed_pages: number | null
    discovered_pages: number | null
    updated_at: string | null
  }
}

type Tab = 'overview' | 'traffic' | 'content' | 'offers' | 'clips' | 'radar' | 'alerts' | 'visuals' | 'health'

const INTEGRATION_LABELS: Record<string, string> = {
  awin_api: 'Awin Publisher API (KaBuM!)',
  awin_feed_url: 'Awin Product Feed URL (KaBuM!)',
  ml_api: 'Mercado Livre Developers API',
  ml_affiliate_tag: 'Mercado Livre Afiliados (Tag)',
  amazon_tag: 'Amazon Associados (reidofps-20)',
  brevo_email: 'Brevo (Disparo de Alertas)',
  adsense: 'Google AdSense',
  visuals_review: 'Token de Revisão (/modelos)',
  umami: 'Umami Analytics (self-hosted)',
  gsc_api: 'Google Search Console API',
}

export default function AdminDashboard({
  overview,
  traffic,
  offers,
  offersCoveredReal,
  offersTotalProducts,
  clips,
  radar,
  anomalies,
  alerts,
  socialPosts,
  onModerateClip,
  onToggleOffer,
  onSeedLote01,
  onModerateSocial,
  onSyncPrices,
  onTestEmail,
  onLogout,
}: {
  overview: AdminOverview
  traffic: AdminTraffic
  offers: AdminOfferRow[]
  offersCoveredReal: number
  offersTotalProducts: number
  clips: AdminClip[]
  radar: RadarRow[]
  anomalies: AdminAnomaly[]
  alerts: AdminAlertRow[]
  socialPosts: AdminSocialPost[]
  onModerateClip: (formData: FormData) => Promise<void>
  onToggleOffer: (formData: FormData) => Promise<void>
  onSeedLote01: () => Promise<boolean>
  onModerateSocial: (formData: FormData) => Promise<void>
  onSyncPrices: () => Promise<boolean>
  onTestEmail: () => Promise<boolean>
  onLogout: () => Promise<void>
}) {
  const [tab, setTab] = useState<Tab>('overview')
  const [syncing, setSyncing] = useState(false)
  const [testingEmail, setTestingEmail] = useState(false)
  const [banner, setBanner] = useState<{ ok: boolean; msg: string } | null>(null)
  const [copiedSku, setCopiedSku] = useState<string | null>(null)

  const tabs: Array<[Tab, string]> = [
    ['overview', 'Visão Geral & Funil'],
    ['traffic', 'Tráfego'],
    ['content', `Conteúdo & Agenda (${socialPosts.filter((p) => p.status === 'pending').length})`],
    ['offers', `Ofertas (${offersCoveredReal}/${offersTotalProducts})`],
    ['clips', `Clipes (${overview.clips_pending})`],
    ['radar', `Radar P0 (${radar.filter((r) => r.priority === 'P0').length})`],
    ['alerts', `Alertas (${alerts.length})`],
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
            Afiliados, cobertura de preços, clipes, radar de pautas e saúde das integrações.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <form
            action={async () => {
              setSyncing(true)
              setBanner(null)
              try {
                const ok = await onSyncPrices()
                setBanner({
                  ok,
                  msg: ok ? 'Sync de preços executado com sucesso.' : 'Falha ao rodar sync de preços.',
                })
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

      {banner && (
        <div
          role="status"
          className="card mb-4 text-xs"
          style={{
            borderColor: banner.ok ? 'var(--fresh)' : 'var(--warn)',
            color: banner.ok ? 'var(--fresh)' : 'var(--warn)',
            padding: '10px 14px',
          }}
        >
          {banner.msg}
        </div>
      )}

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

      {/* Aba 1: Visão Geral & Funil */}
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
              <div className="text-xs text-secondary">Cobertura real do catálogo</div>
              <div className="text-2xl font-bold num-mono mt-1">
                <span style={{ color: offersCoveredReal > 0 ? 'var(--fresh)' : 'var(--warn)' }}>
                  {offersCoveredReal}
                </span>
                <span className="text-sm text-secondary"> / {offersTotalProducts}</span>
              </div>
            </div>
            <div className="card">
              <div className="text-xs text-secondary">Alertas de queda ativos</div>
              <div className="text-2xl font-bold num-mono mt-1">{overview.price_alerts_active}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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

            <div className="card text-xs space-y-2">
              <h2 className="text-sm font-semibold">Funil & Telemetria (Umami)</h2>
              <p className="text-secondary">
                Eventos de visita, Wizard, Peças e Upgrade são coletados sem cookies no Umami
                (porta 3300 via túnel SSH na VPS). Meta de validação: <strong>500 cliques /go em 90 dias</strong>.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Aba: Tráfego (Umami + Google Search Console) */}
      {tab === 'traffic' && (
        <div className="space-y-4">
          <div className="card space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold">Umami — Tráfego próprio (sem cookies)</h2>
              <span className="text-xs text-secondary">
                {traffic.umami.configured
                  ? traffic.umami.error
                    ? `Erro de leitura: ${traffic.umami.error}`
                    : 'Ativo · coleta automática via /u/script.js'
                  : 'Não configurado na VPS'}
              </span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-6 gap-3 text-xs">
              <div className="p-3 rounded" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
                <div className="text-secondary">Visitantes 7d</div>
                <div className="num-mono text-xl font-bold mt-1">{traffic.umami.period_7d.visitors}</div>
              </div>
              <div className="p-3 rounded" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
                <div className="text-secondary">Sessões 7d</div>
                <div className="num-mono text-xl font-bold mt-1">{traffic.umami.period_7d.visits}</div>
              </div>
              <div className="p-3 rounded" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
                <div className="text-secondary">Pageviews 7d</div>
                <div className="num-mono text-xl font-bold mt-1">{traffic.umami.period_7d.pageviews}</div>
              </div>
              <div className="p-3 rounded" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
                <div className="text-secondary">Visitantes 30d</div>
                <div className="num-mono text-xl font-bold mt-1">{traffic.umami.period_30d.visitors}</div>
              </div>
              <div className="p-3 rounded" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
                <div className="text-secondary">Sessões 30d</div>
                <div className="num-mono text-xl font-bold mt-1">{traffic.umami.period_30d.visits}</div>
              </div>
              <div className="p-3 rounded" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
                <div className="text-secondary">Pageviews 30d</div>
                <div className="num-mono text-xl font-bold mt-1">{traffic.umami.period_30d.pageviews}</div>
              </div>
            </div>
            {!traffic.umami.history_restored && (
              <p className="text-xs text-secondary">
                Histórico da VPS antiga não estava presente neste banco; medição de <code>reidofps.com.br</code> iniciada do zero em 21/12/2026.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="card space-y-2 text-xs">
              <h3 className="text-sm font-semibold">Páginas mais vistas (30d)</h3>
              {traffic.umami.top_pages_30d.length === 0 ? (
                <p className="text-secondary">Sem pageviews registrados ainda.</p>
              ) : (
                <table className="w-full" style={{ borderCollapse: 'collapse' }}>
                  <tbody>
                    {traffic.umami.top_pages_30d.map((p) => (
                      <tr key={p.path} style={{ borderTop: '1px solid var(--line)' }}>
                        <td className="py-1.5 font-mono">{p.path}</td>
                        <td className="py-1.5 text-right num-mono font-semibold">{p.views}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="card space-y-2 text-xs">
              <h3 className="text-sm font-semibold">Origens / Referrers (30d)</h3>
              {traffic.umami.top_referrers_30d.length === 0 ? (
                <p className="text-secondary">Sem origens registradas ainda.</p>
              ) : (
                <table className="w-full" style={{ borderCollapse: 'collapse' }}>
                  <tbody>
                    {traffic.umami.top_referrers_30d.map((r) => (
                      <tr key={r.referrer} style={{ borderTop: '1px solid var(--line)' }}>
                        <td className="py-1.5">{r.referrer}</td>
                        <td className="py-1.5 text-right num-mono font-semibold">{r.views}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          <div className="card space-y-3 text-xs">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold">Google Search Console (API diária)</h2>
              <span className="text-secondary">
                {traffic.gsc.configured
                  ? traffic.gsc.updated_at
                    ? `Atualizado em ${traffic.gsc.updated_at}`
                    : 'Credencial ativa · aguardando primeiro snapshot'
                  : 'Pendente de credencial no .env da VPS (GSC_SERVICE_ACCOUNT_JSON)'}
              </span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
              <div className="p-3 rounded" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
                <div className="text-secondary">Cliques 7d</div>
                <div className="num-mono text-xl font-bold mt-1">{traffic.gsc.clicks_7d ?? '—'}</div>
              </div>
              <div className="p-3 rounded" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
                <div className="text-secondary">Impressões 7d</div>
                <div className="num-mono text-xl font-bold mt-1">{traffic.gsc.impressions_7d ?? '—'}</div>
              </div>
              <div className="p-3 rounded" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
                <div className="text-secondary">Cliques 28d</div>
                <div className="num-mono text-xl font-bold mt-1">{traffic.gsc.clicks_28d ?? '—'}</div>
              </div>
              <div className="p-3 rounded" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
                <div className="text-secondary">Impressões 28d</div>
                <div className="num-mono text-xl font-bold mt-1">{traffic.gsc.impressions_28d ?? '—'}</div>
              </div>
              <div className="p-3 rounded" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
                <div className="text-secondary">Indexadas</div>
                <div className="num-mono text-xl font-bold mt-1">{traffic.gsc.indexed_pages ?? '—'}</div>
              </div>
              <div className="p-3 rounded" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
                <div className="text-secondary">Descobertas</div>
                <div className="num-mono text-xl font-bold mt-1">{traffic.gsc.discovered_pages ?? '—'}</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Aba: Conteúdo & Agenda */}
      {tab === 'content' && (
        <div className="space-y-4">
          <div className="card flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <strong>Fila Orgânica & Agendamento (Lote 01)</strong>
              <div className="text-secondary">
                Aprova e agenda automaticamente para a próxima janela (ter/qui/sáb 18h BRT).
              </div>
            </div>
            <form
              action={async () => {
                setBanner(null)
                const ok = await onSeedLote01()
                setBanner({
                  ok,
                  msg: ok ? 'Lote 01 carregado na fila!' : 'Falha ao carregar Lote 01.',
                })
              }}
            >
              <button
                type="submit"
                className="px-3 py-1.5 rounded font-semibold"
                style={{ background: 'var(--accent)', color: 'var(--accent-ink)', cursor: 'pointer' }}
              >
                Carregar Lote 01 (6 peças)
              </button>
            </form>
          </div>

          {socialPosts.length === 0 ? (
            <div className="card text-xs text-secondary">
              Fila vazia. Clique em <strong>Carregar Lote 01 (6 peças)</strong> acima.
            </div>
          ) : (
            <div className="space-y-2">
              {socialPosts.map((sp) => (
                <div key={sp.id} className="card flex flex-wrap items-center justify-between gap-4 text-xs">
                  <div className="space-y-1 max-w-2xl">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="px-1.5 py-0.5 rounded uppercase font-semibold"
                        style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}
                      >
                        {sp.platform} · {sp.format}
                      </span>
                      <span className="num-mono text-secondary">{sp.batch_key}</span>
                      <strong className="text-sm">{sp.title}</strong>
                      <span
                        style={{
                          color:
                            sp.status === 'approved'
                              ? 'var(--fresh)'
                              : sp.status === 'rejected'
                              ? 'var(--warn)'
                              : 'var(--accent)',
                          fontWeight: 600,
                        }}
                      >
                        [{sp.status}]
                      </span>
                    </div>
                    <div className="text-secondary">
                      <strong>Hook 0–3s:</strong> {sp.hook_0_3s}
                    </div>
                    <div className="text-secondary">{sp.caption}</div>
                    {sp.scheduled_at && (
                      <div className="num-mono text-secondary">
                        Agendado: {new Date(sp.scheduled_at).toLocaleString('pt-BR')}
                      </div>
                    )}
                  </div>

                  <div className="flex gap-2">
                    {sp.status !== 'approved' && (
                      <form action={onModerateSocial}>
                        <input type="hidden" name="id" value={sp.id} />
                        <input type="hidden" name="action" value="approve" />
                        <button
                          type="submit"
                          className="px-3 py-1.5 rounded font-semibold"
                          style={{ background: 'var(--fresh)', color: '#0d0e11', cursor: 'pointer' }}
                        >
                          Aprovar & Agendar
                        </button>
                      </form>
                    )}
                    <form action={onModerateSocial}>
                      <input type="hidden" name="id" value={sp.id} />
                      <input type="hidden" name="action" value="rework" />
                      <button
                        type="submit"
                        className="px-2.5 py-1.5 rounded"
                        style={{ border: '1px solid var(--line)', cursor: 'pointer' }}
                      >
                        Correção
                      </button>
                    </form>
                    <form action={onModerateSocial}>
                      <input type="hidden" name="id" value={sp.id} />
                      <input type="hidden" name="action" value="reject" />
                      <button
                        type="submit"
                        className="px-2.5 py-1.5 rounded"
                        style={{ border: '1px solid var(--line)', color: 'var(--warn)', cursor: 'pointer' }}
                      >
                        Rejeitar
                      </button>
                    </form>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Aba 2: Ofertas & Moderação */}
      {tab === 'offers' && (
        <div className="card" style={{ overflowX: 'auto' }}>
          <table className="w-full text-xs" style={{ borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--line)' }}>
                <th className="text-left py-2 pr-3">Peça</th>
                <th className="text-left py-2 px-2">Loja</th>
                <th className="text-right py-2 px-2">Preço</th>
                <th className="text-center py-2 px-2">Status</th>
                <th className="text-right py-2 pl-2">Ação</th>
              </tr>
            </thead>
            <tbody>
              {offers.map((o, idx) => (
                <tr key={`${o.product_id}-${o.offer_id ?? idx}`} style={{ borderBottom: '1px solid var(--line2)' }}>
                  <td className="py-2 pr-3">
                    <div className="font-medium">{o.name}</div>
                    <div className="text-secondary">{o.category} · {o.sku}</div>
                  </td>
                  <td className="py-2 px-2">{o.merchant_name ?? '—'}</td>
                  <td className="py-2 px-2 text-right num-mono">
                    {o.price_brl !== null ? `R$ ${o.price_brl.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '—'}
                  </td>
                  <td className="py-2 px-2 text-center">
                    <span style={{ color: o.is_available ? 'var(--fresh)' : 'var(--warn)' }}>
                      {o.offer_id ? (o.is_available ? 'Ativa' : 'Pausada') : 'Sem oferta'}
                    </span>
                  </td>
                  <td className="py-2 pl-2 text-right">
                    {o.offer_id && (
                      <form action={onToggleOffer}>
                        <input type="hidden" name="offer_id" value={o.offer_id} />
                        <button
                          type="submit"
                          className="px-2 py-1 rounded"
                          style={{ border: '1px solid var(--line)', cursor: 'pointer' }}
                        >
                          {o.is_available ? 'Pausar' : 'Reativar'}
                        </button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Aba 3: Clipes da Comunidade */}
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

      {/* Aba 4: Radar P0 + Anomalias R$/FPS */}
      {tab === 'radar' && (
        <div className="space-y-6">
          <section className="space-y-2">
            <h2 className="text-sm font-semibold">Top R$/FPS do Banco (Hooks prontos para Shorts/TikTok)</h2>
            {anomalies.slice(0, 5).map((a) => (
              <div key={a.sku} className="card flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <strong>{a.name}</strong> · {a.avg_fps} FPS médios · R$ {a.price_brl.toLocaleString('pt-BR')} (
                  <span style={{ color: 'var(--fresh)' }}>{a.fps_per_1k} FPS/R$1k</span> · {a.merchant})
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(a.briefing)
                    setCopiedSku(a.sku)
                    setTimeout(() => setCopiedSku(null), 2000)
                  }}
                  className="px-2.5 py-1 rounded"
                  style={{ border: '1px solid var(--line)', cursor: 'pointer' }}
                >
                  {copiedSku === a.sku ? 'Hook copiado ✓' : 'Copiar hook'}
                </button>
              </div>
            ))}
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-semibold">Radar dos 8 Canais Gringos (últimos 7 dias)</h2>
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
          </section>
        </div>
      )}

      {/* Aba 5: Alertas de Preço & Teste Brevo */}
      {tab === 'alerts' && (
        <div className="space-y-4">
          <div className="card flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <strong>Disparo Transacional Brevo</strong>
              <div className="text-secondary">Envia um e-mail de teste para `CONTACT_EMAIL` validando DKIM/DMARC.</div>
            </div>
            <form
              action={async () => {
                setTestingEmail(true)
                setBanner(null)
                try {
                  const ok = await onTestEmail()
                  setBanner({
                    ok,
                    msg: ok
                      ? 'E-mail de teste enviado via Brevo para CONTACT_EMAIL.'
                      : 'Falha ao enviar teste via Brevo (verifique remetente/chave).',
                  })
                } finally {
                  setTestingEmail(false)
                }
              }}
            >
              <button
                type="submit"
                disabled={testingEmail}
                className="px-3 py-1.5 rounded font-semibold"
                style={{ background: 'var(--accent)', color: 'var(--accent-ink)', cursor: 'pointer' }}
              >
                {testingEmail ? 'Enviando…' : 'Enviar e-mail teste Brevo'}
              </button>
            </form>
          </div>

          <div className="space-y-2">
            {alerts.length === 0 ? (
              <div className="card text-xs text-secondary">Nenhum alerta de queda cadastrado ainda.</div>
            ) : (
              alerts.map((al) => (
                <div key={al.id} className="card flex flex-wrap justify-between gap-2 text-xs">
                  <div>
                    <strong>{al.product_name}</strong> · {al.email_masked}
                  </div>
                  <div className="num-mono text-secondary">
                    {al.target_price_brl ? `Alvo: R$ ${al.target_price_brl.toLocaleString('pt-BR')}` : 'Sem alvo fixo'}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Aba 6: Modelos & Conflitos */}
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

      {/* Aba 7: Saúde & Integrações */}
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
