'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'

export default function VerifyMagicLinkClient({ token }: { token: string | null }) {
  const router = useRouter()
  const [status, setStatus] = useState<'loading' | 'ok' | 'error'>(token ? 'loading' : 'error')
  const [message, setMessage] = useState(
    token ? 'Validando seu link de acesso…' : 'Token ausente no link.',
  )

  useEffect(() => {
    if (!token) return
    fetch('/api/accounts/auth/magic-link/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ token }),
    })
      .then(async (r) => {
        if (!r.ok) {
          const d = await r.json().catch(() => ({}))
          setStatus('error')
          setMessage(d.detail || 'Link inválido ou expirado.')
          return
        }
        setStatus('ok')
        setMessage('Acesso confirmado! Redirecionando para sua conta…')
        setTimeout(() => router.push('/conta'), 800)
      })
      .catch(() => {
        setStatus('error')
        setMessage('Erro ao validar o link.')
      })
  }, [token, router])

  return (
    <main style={{ maxWidth: 520, margin: '0 auto', padding: '60px 16px' }}>
      <h1 style={{ fontSize: 24, fontWeight: 800, marginBottom: 12 }}>
        {status === 'loading' ? 'Verificando acesso…' : status === 'ok' ? 'Acesso liberado' : 'Link inválido'}
      </h1>
      <p style={{ color: status === 'error' ? '#ef4444' : 'var(--dim)' }}>{message}</p>
      {status === 'error' && (
        <a href="/conta" style={{ display: 'inline-block', marginTop: 16, color: 'var(--accent)', textDecoration: 'underline' }}>
          Voltar para login
        </a>
      )}
    </main>
  )
}
