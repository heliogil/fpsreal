'use client'

import { useEffect, useState } from 'react'
import { fmtBRL, type CatalogPart, type UpgradeAlertItem, type UpgradePlan } from '@/lib/accounts'

export default function MinhasPecasClient({ catalog }: { catalog: CatalogPart[] }) {
  const [loading, setLoading] = useState(true)
  const [unauth, setUnauth] = useState(false)
  const [plans, setPlans] = useState<UpgradePlan[]>([])
  const [alerts, setAlerts] = useState<UpgradeAlertItem[]>([])
  const [emailReady, setEmailReady] = useState(true)
  const [sku, setSku] = useState('')
  const [targetPrice, setTargetPrice] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  async function loadAll() {
    setLoading(true)
    setError(null)
    try {
      const [pr, ar] = await Promise.all([
        fetch('/api/accounts/plans', { credentials: 'include' }),
        fetch('/api/accounts/alerts', { credentials: 'include' }),
      ])
      if (pr.status === 401 || ar.status === 401) {
        setUnauth(true)
        return
      }
      if (pr.ok) setPlans(await pr.json())
      if (ar.ok) {
        const ad = await ar.json()
        setAlerts(ad.items || [])
        setEmailReady(Boolean(ad.email_provider_configured))
      }
    } catch {
      setError('Falha ao carregar seus planos e alertas.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadAll()
  }, [])

  async function handleCreatePlan(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setFeedback(null)
    const price = Number(targetPrice.replace(',', '.'))
    if (!sku || !Number.isFinite(price) || price <= 0) {
      setError('Escolha uma peça e informe um preço-alvo válido.')
      return
    }
    const r = await fetch('/api/accounts/plans', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ sku, target_price_brl: price, note: note || null }),
    })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) {
      setError(d.detail || 'Erro ao criar plano.')
      return
    }
    setSku('')
    setTargetPrice('')
    setNote('')
    setFeedback('Plano de upgrade criado.')
    await loadAll()
  }

  async function handleTogglePlan(plan: UpgradePlan) {
    await fetch(`/api/accounts/plans/${plan.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ is_active: !plan.is_active }),
    })
    await loadAll()
  }

  async function handleDeletePlan(planId: string) {
    await fetch(`/api/accounts/plans/${planId}`, {
      method: 'DELETE',
      credentials: 'include',
    })
    await loadAll()
  }

  async function handleMarkRead(alertId: number) {
    await fetch(`/api/accounts/alerts/${alertId}/read`, {
      method: 'POST',
      credentials: 'include',
    })
    await loadAll()
  }

  if (loading) return <p style={{ color: 'var(--dim)' }}>Carregando minhas peças…</p>

  if (unauth) {
    return (
      <div style={{ border: '1px solid var(--line2)', borderRadius: 12, padding: 20 }}>
        <p style={{ marginBottom: 12 }}>Entre na sua conta para acompanhar suas peças-alvo e alertas de preço.</p>
        <a href="/conta" style={{ padding: '10px 16px', borderRadius: 8, background: 'var(--accent)', color: 'var(--accent-ink)', fontWeight: 700, fontSize: 13 }}>
          Ir para Minha Conta
        </a>
      </div>
    )
  }

  return (
    <div style={{ display: 'grid', gap: 28 }}>
      {!emailReady && (
        <div style={{ border: '1px solid #f59e0b', borderRadius: 10, padding: 14, fontSize: 13, color: '#f59e0b' }}>
          O envio de alertas por e-mail ainda não está configurado neste ambiente. Seus alertas continuam funcionando normalmente aqui no painel.
        </div>
      )}

      <form onSubmit={handleCreatePlan} style={{ border: '1px solid var(--line2)', borderRadius: 12, padding: 20, display: 'grid', gap: 12 }}>
        <h2 style={{ fontSize: 20, fontWeight: 700 }}>Novo plano de upgrade</h2>
        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
          <select
            required
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--line2)', background: 'var(--card)', color: 'var(--text)' }}
          >
            <option value="">— Escolha a peça (SKU) —</option>
            {catalog.map((p) => (
              <option key={p.id} value={p.sku}>{p.category.toUpperCase()} · {p.name}</option>
            ))}
          </select>
          <input
            required
            type="number"
            step="0.01"
            min="1"
            placeholder="Preço-alvo (R$)"
            value={targetPrice}
            onChange={(e) => setTargetPrice(e.target.value)}
            style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--line2)', background: 'var(--card)', color: 'var(--text)' }}
          />
          <input
            type="text"
            placeholder="Observação opcional (ex.: trocar minha RTX 3060)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--line2)', background: 'var(--card)', color: 'var(--text)' }}
          />
        </div>
        <button
          type="submit"
          style={{ padding: '10px 18px', borderRadius: 8, background: 'var(--accent)', color: 'var(--accent-ink)', fontWeight: 700, border: 'none', cursor: 'pointer', width: 'fit-content' }}
        >
          Criar plano de upgrade
        </button>
        {error && <p style={{ color: '#ef4444', fontSize: 13 }}>{error}</p>}
        {feedback && <p style={{ color: '#10b981', fontSize: 13 }}>{feedback}</p>}
      </form>

      <section style={{ display: 'grid', gap: 12 }}>
        <h2 style={{ fontSize: 20, fontWeight: 700 }}>Meus planos ativos ({plans.filter((p) => p.is_active).length})</h2>
        {plans.length === 0 ? (
          <p style={{ color: 'var(--dim)', fontSize: 14 }}>Nenhum plano cadastrado ainda.</p>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {plans.map((pl) => (
              <div key={pl.id} style={{ border: '1px solid var(--line2)', borderRadius: 10, padding: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', opacity: pl.is_active ? 1 : 0.6 }}>
                <div>
                  <div style={{ fontWeight: 700 }}>{pl.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--dim)' }}>
                    SKU: {pl.sku} · Alvo: <strong>{fmtBRL(pl.target_price_brl)}</strong> · Melhor oferta real: {fmtBRL(pl.best_real_price_brl)}
                  </div>
                  {pl.note && <div style={{ fontSize: 12, color: 'var(--dim2)', marginTop: 2 }}>{pl.note}</div>}
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" onClick={() => handleTogglePlan(pl)} style={{ padding: '6px 12px', borderRadius: 6, border: '1px solid var(--line2)', background: 'transparent', color: 'var(--text)', cursor: 'pointer', fontSize: 12 }}>
                    {pl.is_active ? 'Pausar' : 'Reativar'}
                  </button>
                  <button type="button" onClick={() => handleDeletePlan(pl.id)} style={{ padding: '6px 12px', borderRadius: 6, border: '1px solid #ef4444', background: 'transparent', color: '#ef4444', cursor: 'pointer', fontSize: 12 }}>
                    Remover
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section style={{ display: 'grid', gap: 12 }}>
        <h2 style={{ fontSize: 20, fontWeight: 700 }}>Alertas disparados ({alerts.length})</h2>
        {alerts.length === 0 ? (
          <p style={{ color: 'var(--dim)', fontSize: 14 }}>Nenhum alerta disparado ainda. Quando uma oferta real ou do Radar Telegram atingir seu preço-alvo, ela aparece aqui.</p>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {alerts.map((al) => (
              <div key={al.id} style={{ border: al.read ? '1px solid var(--line2)' : '1px solid var(--accent)', borderRadius: 10, padding: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontWeight: 700 }}>
                    {al.product_name} — <span style={{ color: '#10b981' }}>{fmtBRL(al.price_brl)}</span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--dim)' }}>
                    Origem: {al.merchant_name || al.source} · Alvo: {fmtBRL(al.target_price_brl)} · E-mail: {al.email_status}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  {al.affiliate_url && (
                    <a href={al.affiliate_url} target="_blank" rel="noopener noreferrer" style={{ padding: '6px 12px', borderRadius: 6, background: 'var(--accent)', color: 'var(--accent-ink)', fontWeight: 600, fontSize: 12 }}>
                      Ver oferta
                    </a>
                  )}
                  {!al.read && (
                    <button type="button" onClick={() => handleMarkRead(al.id)} style={{ padding: '6px 12px', borderRadius: 6, border: '1px solid var(--line2)', background: 'transparent', color: 'var(--text)', cursor: 'pointer', fontSize: 12 }}>
                      Marcar lido
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
