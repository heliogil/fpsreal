import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { gamesRobots, isGamesVerticalEnabled, SITE_URL } from '@/lib/games/config'
import { getAllGames } from '@/lib/games/api'
import { PRICE_RANGES, getGamesByPriceRange } from '@/lib/games/editorial'
import GameEditorialCard from '@/components/games/GameEditorialCard'
import GamePreviewBanner from '@/components/games/GamePreviewBanner'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ faixa: string }> }): Promise<Metadata> {
  if (!isGamesVerticalEnabled()) return { robots: { index: false, follow: false } }
  const { faixa } = await params
  const def = PRICE_RANGES.find((r) => r.slug === faixa)
  if (!def) return { robots: { index: false, follow: false } }
  return {
    title: `Jogos em promoção ${def.label.toLowerCase()} — Rei do FPS`,
    description: `Seleção de jogos na Steam BR ${def.label.toLowerCase()} com menor preço histórico e aderência às builds coroadas.`,
    alternates: { canonical: `${SITE_URL}/jogos/preco/${def.slug}` },
    robots: gamesRobots(),
  }
}

export default async function JogosPrecoPage({ params }: { params: Promise<{ faixa: string }> }) {
  if (!isGamesVerticalEnabled()) notFound()
  const { faixa } = await params
  const def = PRICE_RANGES.find((r) => r.slug === faixa)
  if (!def) notFound()

  const games = await getAllGames()
  const filtered = getGamesByPriceRange(games, def.max_brl)

  return (
    <main style={{ maxWidth: 1040, margin: '0 auto', padding: 'clamp(28px,4vw,48px) clamp(16px,4vw,40px)' }}>
      <GamePreviewBanner sourceMode={games[0]?.source_mode} editorialPending={def.editorial_status !== 'curado'} />
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--dim2)', marginBottom: 14 }}>
        <Link href="/jogos" style={{ color: 'var(--dim)' }}>Jogos</Link> {' / '} <span style={{ color: 'var(--text)' }}>{def.label}</span>
      </nav>
      <h1 className="disp" style={{ fontSize: 'clamp(26px,4vw,38px)', margin: '0 0 10px', color: 'var(--strong)' }}>
        Jogos em promoção {def.label.toLowerCase()}
      </h1>
      <p style={{ margin: '0 0 24px', color: 'var(--dim)', maxWidth: 680 }}>
        {def.editorial_angle || `Recorte automático por faixa de preço (${def.label}) com base no preço atual da Steam BR.`}
      </p>

      {filtered.length === 0 ? (
        <div className="card" style={{ padding: 22 }}>
          <p style={{ margin: 0, color: 'var(--dim)' }}>Nenhum jogo encontrado na faixa {def.label.toLowerCase()}.</p>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
          {filtered.map((game) => (
            <GameEditorialCard key={game.slug} game={game} context={`preco-${def.slug}`} />
          ))}
        </div>
      )}
    </main>
  )
}
