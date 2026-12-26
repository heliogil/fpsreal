'use client'

import { useEffect, useState } from 'react'
import type { AccountUser, AuthProviders, CatalogPart, SavedBuild } from '@/lib/accounts'

const SLOTS: Array<{ key: string; label: string; category: string }> = [
  { key: 'cpu_id', label: 'Processador (CPU)', category: 'cpu' },
  { key: 'gpu_id', label: 'Placa de vídeo (GPU)', category: 'gpu' },
  { key: 'motherboard_id', label: 'Placa-mãe', category: 'motherboard' },
  { key: 'ram_id', label: 'Memória RAM', category: 'ram' },
  { key: 'storage_id', label: 'Armazenamento', category: 'storage' },
  { key: 'psu_id', label: 'Fonte (PSU)', category: 'psu' },
  { key: 'case_id', label: 'Gabinete', category: 'case' },
  { key: 'cooler_id', label: 'Cooler', category: 'cooler' },
]

export default function ContaClient({ catalog }: { catalog: CatalogPart[] }) {
  const [loading, setLoading] = useState(true)
  const [user, setUser] = useState<AccountUser | null>(null)
  const [providers, setProviders] = useState<AuthProviders | null>(null)
  const [builds, setBuilds] = useState<SavedBuild[]>([])
  const [email, setEmail] = useState('')
  const [consentPers, setConsentPers] = useState(false)
  const [consentAlerts, setConsentAlerts] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [buildName, setBuildName] = useState('Minha Build Principal')
  const [selection, setSelection] = useState<Record<string, number | ''>>({})
  const [compatErrors, setCompatErrors] = useState<string[]>([])
  const [compatWarnings, setCompatWarnings] = useState<string[]>([])
  const [saving, setSaving] = useState(false)

  const byCategory: Record<string, CatalogPart[]> = {}
  for (const p of catalog) {
    if (!byCategory[p.category]) byCategory[p.category] = []
    byCategory[p.category].push(p)
  }

  async function loadAll() {
    setLoading(true)
    setError(null)
    try {
      const pr = await fetch('/api/accounts/auth/providers', { credentials: 'include' })
      if (pr.ok) setProviders(await pr.json())

      const me = await fetch('/api/accounts/me', { credentials: 'include' })
      if (me.ok) {
        const u: AccountUser = await me.json()
        setUser(u)
        const br = await fetch('/api/accounts/builds', { credentials: 'include' })
        if (br.ok) {
          const list: SavedBuild[] = await br.json()
          setBuilds(list)
          const primary = list.find((b) => b.is_primary)
          if (primary) {
            setBuildName(primary.name)
            const nextSel: Record<string, number | ''> = {}
            for (const s of SLOTS) {
              nextSel[s.key] = primary.components[s.key] ?? ''
            }
            setSelection(nextSel)
          }
        }
      } else {
        setUser(null)
      }
    } catch {
      setError('Falha ao conectar com a API de contas.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadAll()
  }, [])

  async function handleGoogleLogin() {
    setError(null)
    setFeedback(null)
    if (!consentPers) {
      setError('Marque o consentimento de personalização (LGPD) antes de continuar.')
      return
    }
    const r = await fetch(
      `/api/accounts/auth/google/start?consent_alerts=${consentAlerts ? 'true' : 'false'}`,
      { credentials: 'include' },
    )
    if (!r.ok) {
      const d = await r.json().catch(() => ({}))
      setError(d.detail || 'Login Google ainda não configurado neste ambiente.')
      return
    }
    const d = await r.json()
    if (d.auth_url) window.location.href = d.auth_url
  }

  async function handleMagicLink(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setFeedback(null)
    if (!consentPers) {
      setError('Marque o consentimento de personalização (LGPD) antes de continuar.')
      return
    }
    const r = await fetch('/api/accounts/auth/magic-link/request', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        email,
        consent_personalization: consentPers,
        consent_alerts: consentAlerts,
      }),
    })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) {
      setError(d.detail || 'Não foi possível solicitar o link mágico.')
      return
    }
    setFeedback(d.message || 'Solicitação processada.')
  }

  async function handleSaveBuild(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    setFeedback(null)
    const components: Record<string, number> = {}
    for (const s of SLOTS) {
      const val = selection[s.key]
      if (typeof val === 'number' && val > 0) components[s.key] = val
    }
    try {
      const r = await fetch('/api/accounts/builds/primary', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ name: buildName || 'Minha Build Principal', components }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) {
        setError(d.detail || 'Erro ao salvar build.')
        return
      }
      setCompatErrors(d.compatibility?.errors || [])
      setCompatWarnings(d.compatibility?.warnings || [])
      setFeedback('Build principal salva com sucesso.')
      await loadAll()
    } finally {
      setSaving(false)
    }
  }

  async function handleToggleAlerts(next: boolean) {
    const r = await fetch('/api/accounts/me/consents', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ consent_alerts: next }),
    })
    if (r.ok) {
      setUser(await r.json())
      setFeedback(next ? 'Alertas por e-mail ativados.' : 'Alertas por e-mail desativados.')
    }
  }

  async function handleLogout() {
    await fetch('/api/accounts/logout', { method: 'POST', credentials: 'include' })
    setUser(null)
    setBuilds([])
    setFeedback('Você saiu da sua conta.')
  }

  async function handleDeleteAccount() {
    if (!window.confirm('Tem certeza? Isso apaga sua conta, build salva, planos e histórico de alertas de forma definitiva (LGPD).')) {
      return
    }
    const r = await fetch('/api/accounts/me', { method: 'DELETE', credentials: 'include' })
    if (r.ok) {
      setUser(null)
      setBuilds([])
      setFeedback('Conta e dados associados excluídos definitivamente.')
    }
  }

  if (loading) {
    return <p style={{ color: 'var(--dim)' }}>Carregando sua conta…</p>
  }

  if (!user) {
    return (
      <div style={{ display: 'grid', gap: 20, maxWidth: 520 }}>
        <p style={{ color: 'var(--dim)', lineHeight: 1.6 }}>
          Salve sua build para ver o veredito de cada jogo na sua máquina e acompanhe quedas de preço nas suas peças-alvo.
          <strong> Não criamos senha própria</strong>: entre com Google ou link mágico por e-mail.
        </p>

        <div style={{ border: '1px solid var(--line2)', borderRadius: 12, padding: 16, display: 'grid', gap: 10 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13 }}>
            <input type="checkbox" checked={consentPers} onChange={(e) => setConsentPers(e.target.checked)} />
            <span>
              Concordo com o tratamento mínimo dos meus dados (identificador de login e e-mail) para personalização da minha build salva, conforme a{' '}
              <a href="/privacidade" style={{ color: 'var(--accent)', textDecoration: 'underline' }}>Política de Privacidade</a>. (Obrigatório)
            </span>
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13 }}>
            <input type="checkbox" checked={consentAlerts} onChange={(e) => setConsentAlerts(e.target.checked)} />
            <span>
              Aceito receber alertas por e-mail quando uma peça dos meus planos de upgrade atingir o preço-alvo. Posso cancelar em 1 clique a qualquer momento. (Opcional)
            </span>
          </label>
        </div>

        <button
          type="button"
          onClick={handleGoogleLogin}
          style={{
            padding: '12px 18px',
            borderRadius: 8,
            background: 'var(--accent)',
            color: 'var(--accent-ink)',
            fontWeight: 700,
            border: 'none',
            cursor: 'pointer',
          }}
        >
          Entrar com Google {providers && !providers.google_configured ? '(pendente de credencial)' : ''}
        </button>

        <form onSubmit={handleMagicLink} style={{ borderTop: '1px solid var(--line2)', paddingTop: 18, display: 'grid', gap: 10 }}>
          <label style={{ fontSize: 13, fontWeight: 600 }}>Ou entrar com link mágico por e-mail</label>
          <input
            type="email"
            required
            placeholder="voce@exemplo.com.br"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--line2)', background: 'var(--card)', color: 'var(--text)' }}
          />
          <button
            type="submit"
            style={{
              padding: '10px 16px',
              borderRadius: 8,
              border: '1px solid var(--line2)',
              background: 'transparent',
              color: 'var(--text)',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Enviar link de acesso {providers && !providers.email_configured ? '(e-mail não configurado)' : ''}
          </button>
        </form>

        {error && <p style={{ color: '#ef4444', fontSize: 13 }}>{error}</p>}
        {feedback && <p style={{ color: '#10b981', fontSize: 13 }}>{feedback}</p>}
      </div>
    )
  }

  return (
    <div style={{ display: 'grid', gap: 24 }}>
      <div style={{ border: '1px solid var(--line2)', borderRadius: 12, padding: 18, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ fontWeight: 700 }}>{user.display_name || user.email}</div>
          <div style={{ fontSize: 13, color: 'var(--dim)' }}>{user.email}</div>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <a href="/minhas-pecas" style={{ padding: '8px 14px', borderRadius: 8, background: 'var(--accent)', color: 'var(--accent-ink)', fontWeight: 600, fontSize: 13 }}>
            Minhas peças & alertas
          </a>
          <button type="button" onClick={handleLogout} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid var(--line2)', background: 'transparent', color: 'var(--text)', cursor: 'pointer', fontSize: 13 }}>
            Sair
          </button>
        </div>
      </div>

      <form onSubmit={handleSaveBuild} style={{ border: '1px solid var(--line2)', borderRadius: 12, padding: 20, display: 'grid', gap: 14 }}>
        <h2 style={{ fontSize: 20, fontWeight: 700 }}>Minha Build Principal</h2>
        <p style={{ fontSize: 13, color: 'var(--dim)' }}>
          Mesmo catálogo e validações de compatibilidade do <a href="/montar" style={{ color: 'var(--accent)', textDecoration: 'underline' }}>/montar</a>.
        </p>
        <input
          type="text"
          value={buildName}
          onChange={(e) => setBuildName(e.target.value)}
          placeholder="Nome da build"
          style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--line2)', background: 'var(--card)', color: 'var(--text)' }}
        />
        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
          {SLOTS.map((slot) => (
            <label key={slot.key} style={{ display: 'grid', gap: 4, fontSize: 13 }}>
              <span style={{ color: 'var(--dim)' }}>{slot.label}</span>
              <select
                value={selection[slot.key] ?? ''}
                onChange={(e) => setSelection((prev) => ({ ...prev, [slot.key]: e.target.value ? Number(e.target.value) : '' }))}
                style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid var(--line2)', background: 'var(--card)', color: 'var(--text)' }}
              >
                <option value="">— Não selecionado —</option>
                {(byCategory[slot.category] || []).map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </label>
          ))}
        </div>

        {compatErrors.length > 0 && (
          <div style={{ border: '1px solid #ef4444', borderRadius: 8, padding: 12, fontSize: 13, color: '#ef4444' }}>
            <strong>Incompatibilidades encontradas:</strong>
            <ul style={{ marginTop: 4, paddingLeft: 18 }}>
              {compatErrors.map((e, i) => <li key={i}>{e}</li>)}
            </ul>
          </div>
        )}
        {compatWarnings.length > 0 && (
          <div style={{ border: '1px solid #f59e0b', borderRadius: 8, padding: 12, fontSize: 13, color: '#f59e0b' }}>
            <strong>Avisos:</strong>
            <ul style={{ marginTop: 4, paddingLeft: 18 }}>
              {compatWarnings.map((w, i) => <li key={i}>{w}</li>)}
            </ul>
          </div>
        )}

        <button
          type="submit"
          disabled={saving}
          style={{ padding: '10px 18px', borderRadius: 8, background: 'var(--accent)', color: 'var(--accent-ink)', fontWeight: 700, border: 'none', cursor: 'pointer', width: 'fit-content' }}
        >
          {saving ? 'Salvando…' : 'Salvar build principal'}
        </button>
      </form>

      {builds.length > 1 && (
        <div style={{ fontSize: 13, color: 'var(--dim)' }}>
          Builds extras cadastradas: {builds.length - 1}
        </div>
      )}

      <div style={{ border: '1px solid var(--line2)', borderRadius: 12, padding: 20, display: 'grid', gap: 12 }}>
        <h2 style={{ fontSize: 18, fontWeight: 700 }}>Privacidade e consentimentos (LGPD)</h2>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
          <input
            type="checkbox"
            checked={Boolean(user.consent_alerts_at)}
            onChange={(e) => handleToggleAlerts(e.target.checked)}
          />
          <span>Receber alertas de queda de preço por e-mail</span>
        </label>
        <div style={{ borderTop: '1px solid var(--line2)', paddingTop: 12 }}>
          <button
            type="button"
            onClick={handleDeleteAccount}
            style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #ef4444', background: 'transparent', color: '#ef4444', fontWeight: 600, cursor: 'pointer', fontSize: 13 }}
          >
            Excluir conta e apagar todos os dados
          </button>
        </div>
      </div>

      {error && <p style={{ color: '#ef4444', fontSize: 13 }}>{error}</p>}
      {feedback && <p style={{ color: '#10b981', fontSize: 13 }}>{feedback}</p>}
    </div>
  )
}
