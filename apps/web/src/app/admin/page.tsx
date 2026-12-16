import { createHmac, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { notFound } from 'next/navigation'
import AdminDashboard, {
  type AdminClip,
  type AdminOverview,
  type RadarRow,
} from '@/components/AdminDashboard'

export const dynamic = 'force-dynamic'

const COOKIE_NAME = 'rei_admin'
const API = process.env.PCB_API_INTERNAL || 'http://pcb_api:8100'

function signSession(secret: string): string {
  return createHmac('sha256', secret).update('rei-do-fps-admin-v1').digest('hex')
}

function safeEq(a: string, b: string): boolean {
  const ba = Buffer.from(a)
  const bb = Buffer.from(b)
  return ba.length === bb.length && timingSafeEqual(ba, bb)
}

async function adminFetch<T>(path: string, secret: string, init?: RequestInit): Promise<T | null> {
  try {
    const r = await fetch(`${API}${path}`, {
      ...init,
      headers: {
        ...(init?.headers ?? {}),
        'x-admin-token': secret,
      },
      cache: 'no-store',
    })
    if (!r.ok) return null
    return (await r.json()) as T
  } catch {
    return null
  }
}

export default async function AdminPage() {
  const secret = process.env.ADMIN_TOKEN?.trim()
  if (!secret) notFound()

  const jar = await cookies()
  const sig = jar.get(COOKIE_NAME)?.value ?? ''
  const authed = !!sig && safeEq(sig, signSession(secret))

  async function loginAdmin(formData: FormData) {
    'use server'
    const expected = process.env.ADMIN_TOKEN?.trim()
    const input = String(formData.get('token') ?? '').trim()
    if (!expected || !safeEq(input, expected)) return
    const c = await cookies()
    c.set(COOKIE_NAME, signSession(expected), {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/admin',
      maxAge: 60 * 60 * 12,
    })
    revalidatePath('/admin')
  }

  async function logoutAdmin() {
    'use server'
    const c = await cookies()
    c.delete({ name: COOKIE_NAME, path: '/admin' })
    revalidatePath('/admin')
  }

  async function moderateClip(formData: FormData) {
    'use server'
    const expected = process.env.ADMIN_TOKEN?.trim()
    const c = await cookies()
    const cookieSig = c.get(COOKIE_NAME)?.value ?? ''
    if (!expected || !safeEq(cookieSig, signSession(expected))) return
    const id = Number(formData.get('id'))
    const action = String(formData.get('action'))
    if (id > 0 && (action === 'approve' || action === 'reject')) {
      await adminFetch(`/admin/clips/${id}/${action}`, expected, { method: 'POST' })
    }
    revalidatePath('/admin')
  }

  async function triggerSync() {
    'use server'
    const expected = process.env.ADMIN_TOKEN?.trim()
    const c = await cookies()
    const cookieSig = c.get(COOKIE_NAME)?.value ?? ''
    if (!expected || !safeEq(cookieSig, signSession(expected))) return
    await adminFetch('/admin/sync-prices', expected, { method: 'POST' })
    revalidatePath('/admin')
  }

  if (!authed) {
    return (
      <main className="max-w-sm mx-auto py-16 px-4">
        <form action={loginAdmin} className="card space-y-4 p-6">
          <h1 className="text-lg font-bold">Acesso Administrativo</h1>
          <input
            type="password"
            name="token"
            required
            placeholder="ADMIN_TOKEN"
            className="w-full px-3 py-2 rounded text-sm"
            style={{ background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--line)' }}
          />
          <button
            type="submit"
            className="w-full py-2 rounded text-sm font-semibold"
            style={{ background: 'var(--accent)', color: 'var(--accent-ink)', cursor: 'pointer' }}
          >
            Entrar
          </button>
        </form>
      </main>
    )
  }

  const [overview, clips, radarResp] = await Promise.all([
    adminFetch<AdminOverview>('/admin/overview', secret),
    adminFetch<AdminClip[]>('/admin/clips?status=pending', secret),
    adminFetch<{ items: RadarRow[] }>('/admin/radar?days=7', secret),
  ])

  const safeOverview: AdminOverview = overview ?? {
    clicks_7d: 0,
    clicks_30d: 0,
    clicks_by_merchant: [],
    offers_real: 0,
    offers_sample: 0,
    price_alerts_active: 0,
    clips_pending: 0,
    clips_approved: 0,
    visuals_approved: 0,
    visuals_pending: 0,
    conflicts_open: 0,
    integrations: {},
  }

  return (
    <AdminDashboard
      overview={safeOverview}
      clips={clips ?? []}
      radar={radarResp?.items ?? []}
      onModerateClip={moderateClip}
      onSyncPrices={triggerSync}
      onLogout={logoutAdmin}
    />
  )
}
