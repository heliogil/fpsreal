import { isGamesIndexingEnabled, SITE_URL } from '@/lib/games/config'
import { getAllGames } from '@/lib/games/api'
import { EDITORIAL_CUTS, PRICE_RANGES, collectGenres } from '@/lib/games/editorial'
import { CROWNED_BUILD_PROFILES } from '@/lib/games/verdict'

export const dynamic = 'force-dynamic'

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/**
 * Sitemap próprio de jogos.
 * Permanece 404 enquanto `GAMES_VERTICAL_ENABLED` e `GAMES_INDEXING_ENABLED`
 * não estiverem ambos ligados após aprovação do portão da Frente 1.
 */
export async function GET() {
  if (!isGamesIndexingEnabled()) {
    return new Response('Not found', { status: 404 })
  }

  const games = await getAllGames()
  const genres = collectGenres(games)

  const urls: Array<{ loc: string; lastmod?: string; changefreq: string; priority: string }> = [
    { loc: `${SITE_URL}/jogos`, changefreq: 'daily', priority: '0.9' },
    ...EDITORIAL_CUTS.map((c) => ({
      loc: `${SITE_URL}/jogos/ofertas/${c.slug}`,
      changefreq: 'daily',
      priority: '0.8',
    })),
    ...PRICE_RANGES.map((r) => ({
      loc: `${SITE_URL}/jogos/preco/${r.slug}`,
      changefreq: 'daily',
      priority: '0.7',
    })),
    ...CROWNED_BUILD_PROFILES.map((b) => ({
      loc: `${SITE_URL}/jogos/para-build/${b.slug}`,
      changefreq: 'daily',
      priority: '0.8',
    })),
    ...genres.map((g) => ({
      loc: `${SITE_URL}/jogos/genero/${encodeURIComponent(g)}`,
      changefreq: 'daily',
      priority: '0.7',
    })),
    ...games.map((g) => ({
      loc: `${SITE_URL}/jogos/${g.slug}`,
      lastmod: g.updated_at,
      changefreq: 'daily',
      priority: '0.9',
    })),
  ]

  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map((u) => {
      const lastmodTag = u.lastmod ? `<lastmod>${escapeXml(u.lastmod)}</lastmod>` : ''
      return `  <url><loc>${escapeXml(u.loc)}</loc>${lastmodTag}<changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`
    }),
    '</urlset>',
  ].join('\n')

  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    },
  })
}
