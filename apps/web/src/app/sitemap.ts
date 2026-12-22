import type { MetadataRoute } from 'next'
import { budgetSlug, getBudgetPicks, groupPicks } from '@/lib/melhor'

const BASE = 'https://reidofps.com.br'
const API  = process.env.PCB_API_INTERNAL || 'http://pcb_api:8100'

// Datas reais do último commit de cada rota estática / comparativo /vs
const STATIC_LASTMOD = {
  home:        new Date('2026-12-20T03:30:21+01:00'),
  pecas:       new Date('2026-12-20T03:30:21+01:00'),
  wizard:      new Date('2026-11-18T23:23:54-03:00'),
  meuPc:       new Date('2026-11-18T23:23:54-03:00'),
  vs:          new Date('2026-12-20T03:30:21+01:00'),
  montar:      new Date('2026-12-21T22:25:00-03:00'),
  monitor:     new Date('2026-12-22T07:05:00-03:00'),
  fonte:       new Date('2026-12-22T07:05:00-03:00'),
  upgrade:     new Date('2026-12-21T20:35:00-03:00'),
  comoMedimos: new Date('2026-12-21T12:00:00-03:00'),
  sobre:       new Date('2026-12-22T08:47:00-03:00'),
  dadosQ4:     new Date('2026-12-21T12:00:00-03:00'),
  vsDetail:    new Date('2026-12-20T03:30:21+01:00'),
} as const

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const statics: MetadataRoute.Sitemap = [
    { url: BASE,                   lastModified: STATIC_LASTMOD.home,        changeFrequency: 'daily',   priority: 1.0 },
    { url: `${BASE}/pecas`,        lastModified: STATIC_LASTMOD.pecas,       changeFrequency: 'daily',   priority: 0.8 },
    { url: `${BASE}/wizard`,       lastModified: STATIC_LASTMOD.wizard,      changeFrequency: 'monthly', priority: 0.7 },
    { url: `${BASE}/montar`,       lastModified: STATIC_LASTMOD.montar,      changeFrequency: 'weekly',  priority: 0.9 },
    { url: `${BASE}/monitor`,      lastModified: STATIC_LASTMOD.monitor,     changeFrequency: 'weekly',  priority: 0.8 },
    { url: `${BASE}/fonte`,        lastModified: STATIC_LASTMOD.fonte,       changeFrequency: 'weekly',  priority: 0.8 },
    { url: `${BASE}/meu-pc`,       lastModified: STATIC_LASTMOD.meuPc,       changeFrequency: 'monthly', priority: 0.7 },
    { url: `${BASE}/upgrade`,      lastModified: STATIC_LASTMOD.upgrade,     changeFrequency: 'weekly',  priority: 0.8 },
    { url: `${BASE}/vs`,           lastModified: STATIC_LASTMOD.vs,          changeFrequency: 'weekly',  priority: 0.7 },
    { url: `${BASE}/como-medimos`, lastModified: STATIC_LASTMOD.comoMedimos, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${BASE}/sobre`,        lastModified: STATIC_LASTMOD.sobre,       changeFrequency: 'monthly', priority: 0.6 },
    { url: `${BASE}/dados/fps-por-real-2026-q4`, lastModified: STATIC_LASTMOD.dadosQ4, changeFrequency: 'monthly', priority: 0.8 },
  ]

  let buildEntries: MetadataRoute.Sitemap = []
  try {
    const r = await fetch(`${API}/builds/`, { cache: 'no-store', signal: AbortSignal.timeout(3000) })
    if (r.ok) {
      const builds = (await r.json()) as Array<{ slug: string; is_active: boolean; crowned_at?: string | null }>
      buildEntries = builds
        .filter((b) => b.is_active)
        .map((b) => ({
          url: `${BASE}/build/${b.slug}`,
          ...(b.crowned_at ? { lastModified: new Date(b.crowned_at) } : {}),
          changeFrequency: 'daily' as const,
          priority: 0.9,
        }))
    }
  } catch { /* API indisponível no build — sitemap sem build entries */ }

  // "Melhor PC gamer até R$ X": só a página canónica de cada grupo de
  // orçamentos com a mesma build (as outras apontam para ela).
  // Usa computed_at real gravado pelo job diário best_by_budget.
  let melhorEntries: MetadataRoute.Sitemap = []
  try {
    const groups = groupPicks(await getBudgetPicks())
    if (groups.length) {
      const hubDate = groups
        .map((g) => (g.pick.computed_at ? new Date(g.pick.computed_at) : null))
        .filter((d): d is Date => d !== null && !Number.isNaN(d.getTime()))
        .sort((a, b) => b.getTime() - a.getTime())[0]

      melhorEntries = [
        {
          url: `${BASE}/melhor-pc-gamer`,
          ...(hubDate ? { lastModified: hubDate } : {}),
          changeFrequency: 'daily' as const,
          priority: 0.9,
        },
        ...groups.map((g) => ({
          url: `${BASE}/melhor-pc-gamer/${budgetSlug(g.from)}`,
          ...(g.pick.computed_at ? { lastModified: new Date(g.pick.computed_at) } : {}),
          changeFrequency: 'daily' as const,
          priority: 0.8,
        })),
      ]
    }
  } catch { /* API indisponível — sitemap sem estas páginas */ }

  const vsPairs: Array<[string, string]> = [
    ['rtx-5070-ti', 'rtx-4070-super'],
    ['rtx-5070', 'rtx-4070-super'],
    ['rtx-5060-ti', 'rtx-4060-ti'],
    ['rtx-4060', 'rtx-3060'],
    ['rtx-4070-super', 'rx-9070-xt'],
    ['rtx-4060', 'rx-7600'],
    ['rtx-4060-ti', 'rx-7700-xt'],
    ['rtx-5070-ti', 'rx-7900-xtx'],
    ['rtx-5090', 'rtx-4090'],
    ['rtx-5080', 'rtx-4090'],
    ['rx-7900-xtx', 'rtx-4070-super'],
  ]
  const vsEntries: MetadataRoute.Sitemap = vsPairs.map(([a, b]) => ({
    url: `${BASE}/vs/${a}/${b}`,
    lastModified: STATIC_LASTMOD.vsDetail,
    changeFrequency: 'weekly',
    priority: 0.7,
  }))

  return [...statics, ...buildEntries, ...melhorEntries, ...vsEntries]
}
