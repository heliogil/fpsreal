import { createHmac, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { notFound } from 'next/navigation'
import AdminDashboard, {
  type AdminAlertRow,
  type AdminAnomaly,
  type AdminClip,
  type AdminOfferRow,
  type AdminOverview,
  type AdminSocialPost,
  type AdminTraffic,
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

async function isAuthed(expected: string): Promise<boolean> {
  const c = await cookies()
  const sig = c.get(COOKIE_NAME)?.value ?? ''
  return !!sig && safeEq(sig, signSession(expected))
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

  const authed = await isAuthed(secret)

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
    if (!expected || !(await isAuthed(expected))) return
    const id = Number(formData.get('id'))
    const action = String(formData.get('action'))
    if (id > 0 && (action === 'approve' || action === 'reject')) {
      await adminFetch(`/admin/clips/${id}/${action}`, expected, { method: 'POST' })
    }
    revalidatePath('/admin')
  }

  async function toggleOffer(formData: FormData) {
    'use server'
    const expected = process.env.ADMIN_TOKEN?.trim()
    if (!expected || !(await isAuthed(expected))) return
    const offerId = Number(formData.get('offer_id'))
    if (offerId > 0) {
      await adminFetch(`/admin/offers/${offerId}/toggle`, expected, { method: 'POST' })
    }
    revalidatePath('/admin')
  }

  async function triggerSync(): Promise<boolean> {
    'use server'
    const expected = process.env.ADMIN_TOKEN?.trim()
    if (!expected || !(await isAuthed(expected))) return false
    const res = await adminFetch<{ ok: boolean }>('/admin/sync-prices', expected, { method: 'POST' })
    revalidatePath('/admin')
    return Boolean(res?.ok)
  }

  async function testEmail(): Promise<boolean> {
    'use server'
    const expected = process.env.ADMIN_TOKEN?.trim()
    if (!expected || !(await isAuthed(expected))) return false
    const res = await adminFetch<{ ok: boolean }>('/admin/test-email', expected, { method: 'POST' })
    revalidatePath('/admin')
    return Boolean(res?.ok)
  }

  async function seedLote01(): Promise<boolean> {
    'use server'
    const expected = process.env.ADMIN_TOKEN?.trim()
    if (!expected || !(await isAuthed(expected))) return false
    const res = await adminFetch<{ ok: boolean }>('/admin/social/seed-lote-01', expected, { method: 'POST' })
    revalidatePath('/admin')
    return Boolean(res?.ok)
  }

  async function moderateSocial(formData: FormData) {
    'use server'
    const expected = process.env.ADMIN_TOKEN?.trim()
    if (!expected || !(await isAuthed(expected))) return
    const id = Number(formData.get('id'))
    const action = String(formData.get('action'))
    if (id > 0 && (action === 'approve' || action === 'reject' || action === 'rework')) {
      await adminFetch(`/admin/social/${id}/${action}`, expected, { method: 'POST' })
    }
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

  const [overview, traffic, offersResp, clips, radarResp, anomalies, alerts, socialPosts] = await Promise.all([
    adminFetch<AdminOverview>('/admin/overview', secret),
    adminFetch<AdminTraffic>('/admin/traffic', secret),
    adminFetch<{ total_products: number; covered_real: number; rows: AdminOfferRow[] }>('/admin/offers', secret),
    adminFetch<AdminClip[]>('/admin/clips?status=pending', secret),
    adminFetch<{ items: RadarRow[] }>('/admin/radar?days=7', secret),
    adminFetch<AdminAnomaly[]>('/admin/anomalies', secret),
    adminFetch<AdminAlertRow[]>('/admin/alerts', secret),
    adminFetch<AdminSocialPost[]>('/admin/social', secret),
  ])

  const safeTraffic: AdminTraffic = traffic ?? {
    umami: {
      configured: false,
      history_restored: false,
      period_7d: { visitors: 0, visits: 0, pageviews: 0 },
      period_30d: { visitors: 0, visits: 0, pageviews: 0 },
      top_pages_30d: [],
      top_referrers_30d: [],
      error: null,
    },
    gsc: {
      configured: false,
      clicks_7d: null,
      impressions_7d: null,
      clicks_28d: null,
      impressions_28d: null,
      indexed_pages: null,
      discovered_pages: null,
      updated_at: null,
    },
  }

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
      traffic={safeTraffic}
      offers={offersResp?.rows ?? []}
      offersCoveredReal={offersResp?.covered_real ?? 0}
      offersTotalProducts={offersResp?.total_products ?? 0}
      clips={clips ?? []}
      radar={radarResp?.items ?? []}
      anomalies={anomalies ?? []}
      alerts={alerts ?? []}
      socialPosts={socialPosts ?? []}
      onModerateClip={moderateClip}
      onToggleOffer={toggleOffer}
      onSeedLote01={seedLote01}
      onModerateSocial={moderateSocial}
      onSyncPrices={triggerSync}
      onTestEmail={testEmail}
      onLogout={logoutAdmin}
    />
  )
}
