import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { gamesRobots, isGamesVerticalEnabled, SITE_URL } from '@/lib/games/config'
import { getAllGames } from '@/lib/games/api'
import {
  EDITORIAL_CUTS,
  getAllTimeLowToday,
  getBiggestDropsVsHistory,
  getExpiringWithin48h,
} from '@/lib/games/editorial'
import GameEditorialCard from '@/components/games/GameEditorialCard'
import GamePreviewBanner from '@/components/games/GamePreviewBanner'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ corte: string }> }): Promise<Metadata> {
  if (!isGamesVerticalEnabled()) return { robots: { index: false, follow: false } }
  const { corte } = await params
  const def = EDITORIAL_CUTS.find((c) => c.slug === corte)
  if (!def) return { robots: { index: false, follow: false } }
  return {
    title: def.seo_title,
    description: def.description,
    alternates: { canonical: `${SITE_URL}/jogos/ofertas/${def.slug}` },
    robots: gamesRobots(),
  }
}

export default async function JogosOfertasCortePage({ params }: { params: Promise<{ corte: string }> }) {
  if (!isGamesVerticalEnabled()) notFound()
  const { corte } = await params
  const def = EDITORIAL_CUTS.find((c) => c.slug === corte)
  if (!def) notFound()

  const games = await getAllGames()
  const sourceMode = games[0]?.source_mode

  const items =
    def.slug === 'menor-historico-do-dia'
      ? getAllTimeLowToday(games).map((game) => ({ game, badge: null as string | null }))
      : def.slug === 'maiores-quedas-da-semana'
        ? getBiggestDropsVsHistory(games).map((game) => ({ game, badge: `-${game.real_discount_pct}% vs histórico` }))
        : getExpiringWithin48h(games).map((game) => ({ game, badge: 'Expira em ≤ 48h' }))

  return (
    <main style={{ maxWidth: 1040, margin: '0 auto', padding: 'clamp(28px,4vw,48px) clamp(16px,4vw,40px)' }}>
      <GamePreviewBanner sourceMode={sourceMode} editorialPending={def.editorial_status !== 'curado'} />
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--dim2)', marginBottom: 14 }}>
        <Link href="/jogos" style={{ color: 'var(--dim)' }}>Jogos</Link> {' / '} <span style={{ color: 'var(--text)' }}>{def.title}</span>
      </nav>
      <h1 className="disp" style={{ fontSize: 'clamp(26px,4vw,38px)', margin: '0 0 10px', color: 'var(--strong)' }}>
        {def.title}
      </h1>
      <p style={{ margin: '0 0 24px', color: 'var(--dim)', maxWidth: 700, lineHeight: 1.55 }}>
        {def.editorial_angle || def.description}
      </p>

      {items.length === 0 ? (
        <div className="card" style={{ padding: 22 }}>
          <p style={{ margin: 0, color: 'var(--dim)' }}>Nenhum jogo neste corte no momento.</p>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
          {items.map(({ game, badge }) => (
            <GameEditorialCard key={game.slug} game={game} extraBadge={badge} context={def.slug} />
          ))}
        </div>
      )}
    </main>
  )
}
