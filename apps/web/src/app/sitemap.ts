import type { MetadataRoute } from 'next'
import { budgetSlug, getBudgetPicks, groupPicks } from '@/lib/melhor'

const BASE = 'https://reidofps.com.br'
const API  = process.env.PCB_API_INTERNAL || 'http://pcb_api:8100'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const statics: MetadataRoute.Sitemap = [
    { url: BASE,                   lastModified: new Date(), changeFrequency: 'daily',   priority: 1.0 },
    { url: `${BASE}/pecas`,        lastModified: new Date(), changeFrequency: 'daily',   priority: 0.8 },
    { url: `${BASE}/wizard`,       lastModified: new Date(), changeFrequency: 'monthly', priority: 0.7 },
    { url: `${BASE}/meu-pc`,       lastModified: new Date(), changeFrequency: 'monthly', priority: 0.7 },
    { url: `${BASE}/vs`,           lastModified: new Date(), changeFrequency: 'weekly',  priority: 0.7 },
    { url: `${BASE}/como-medimos`, lastModified: new Date(), changeFrequency: 'monthly', priority: 0.5 },
  ]

  let buildEntries: MetadataRoute.Sitemap = []
  try {
    const r = await fetch(`${API}/builds/`, { cache: 'no-store', signal: AbortSignal.timeout(3000) })
    if (r.ok) {
      const builds = (await r.json()) as Array<{ slug: string; is_active: boolean }>
      buildEntries = builds
        .filter((b) => b.is_active)
        .map((b) => ({
          url: `${BASE}/build/${b.slug}`,
          lastModified: new Date(),
          changeFrequency: 'daily' as const,
          priority: 0.9,
        }))
    }
  } catch { /* API indisponível no build — sitemap sem build entries */ }

  // "Melhor PC gamer até R$ X": só a página canónica de cada grupo de
  // orçamentos com a mesma build (as outras apontam para ela)
  let melhorEntries: MetadataRoute.Sitemap = []
  try {
    const groups = groupPicks(await getBudgetPicks())
    if (groups.length) {
      melhorEntries = [
        { url: `${BASE}/melhor-pc-gamer`, lastModified: new Date(), changeFrequency: 'daily' as const, priority: 0.9 },
        ...groups.map((g) => ({
          url: `${BASE}/melhor-pc-gamer/${budgetSlug(g.from)}`,
          lastModified: new Date(), changeFrequency: 'daily' as const, priority: 0.8,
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
    lastModified: new Date(),
    changeFrequency: 'weekly',
    priority: 0.7,
  }))

  return [...statics, ...buildEntries, ...melhorEntries, ...vsEntries]
}
