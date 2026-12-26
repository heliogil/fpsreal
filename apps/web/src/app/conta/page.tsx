import { notFound } from 'next/navigation'
import { isAccountsEnabled, type CatalogPart } from '@/lib/accounts'
import { cached } from '@/lib/server-cache'
import ContaClient from '@/components/ContaClient'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Minha conta e build salva — Rei do FPS',
  robots: { index: false, follow: false },
}

const API = process.env.PCB_API_INTERNAL || 'http://pcb_api:8100'

export default async function ContaPage() {
  if (!isAccountsEnabled()) notFound()

  const catalog =
    (await cached<CatalogPart[]>('GET /products/?limit=300', async () => {
      try {
        const r = await fetch(`${API}/products/?limit=300`, { cache: 'no-store' })
        return r.ok ? ((await r.json()) as CatalogPart[]) : null
      } catch {
        return null
      }
    })) ?? []

  return (
    <main style={{ maxWidth: 960, margin: '0 auto', padding: '40px 16px', display: 'grid', gap: 20 }}>
      <header>
        <h1 style={{ fontSize: 32, fontWeight: 800, color: 'var(--strong)' }}>Minha Conta</h1>
        <p style={{ color: 'var(--dim)', marginTop: 4 }}>
          Login sem senha (Google ou link mágico), build salva e consentimentos LGPD.
        </p>
      </header>
      <ContaClient catalog={catalog} />
    </main>
  )
}
