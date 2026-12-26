import type { MetadataRoute } from 'next'
import { isGamesIndexingEnabled, SITE_URL } from '@/lib/games/config'

export const dynamic = 'force-dynamic'

export default function robots(): MetadataRoute.Robots {
  const sitemaps = [`${SITE_URL}/sitemap.xml`]
  if (isGamesIndexingEnabled()) {
    sitemaps.push(`${SITE_URL}/sitemap-jogos.xml`)
  }
  return {
    rules: {
      userAgent: '*',
      allow: '/',
    },
    sitemap: sitemaps,
  }
}
