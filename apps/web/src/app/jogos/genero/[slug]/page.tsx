import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { gamesRobots, isGamesVerticalEnabled, SITE_URL } from '@/lib/games/config'
import { getAllGames } from '@/lib/games/api'
import { getGamesByGenre } from '@/lib/games/editorial'
import GameEditorialCard from '@/components/games/GameEditorialCard'
import GamePreviewBanner from '@/components/games/GamePreviewBanner'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  if (!isGamesVerticalEnabled()) return { robots: { index: false, follow: false } }
  const { slug } = await params
  const decoded = decodeURIComponent(slug)
  return {
    title: `Jogos de ${decoded} em promoção — menor preço histórico — Rei do FPS`,
    description: `Ofertas de jogos do gênero ${decoded} na Steam BR com histórico diário e compatibilidade com as builds do Rei.`,
    alternates: { canonical: `${SITE_URL}/jogos/genero/${encodeURIComponent(decoded)}` },
    robots: gamesRobots(),
  }
}

export default async function JogosGeneroPage({ params }: { params: Promise<{ slug: string }> }) {
  if (!isGamesVerticalEnabled()) notFound()
  const { slug } = await params
  const decoded = decodeURIComponent(slug)
  const games = await getAllGames()
  const filtered = getGamesByGenre(games, decoded)

  return (
    <main style={{ maxWidth: 1040, margin: '0 auto', padding: 'clamp(28px,4vw,48px) clamp(16px,4vw,40px)' }}>
      <GamePreviewBanner sourceMode={games[0]?.source_mode} editorialPending />
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--dim2)', marginBottom: 14 }}>
        <Link href="/jogos" style={{ color: 'var(--dim)' }}>Jogos</Link> {' / '} <span style={{ color: 'var(--text)', textTransform: 'capitalize' }}>{decoded}</span>
      </nav>
      <h1 className="disp" style={{ fontSize: 'clamp(26px,4vw,38px)', margin: '0 0 10px', color: 'var(--strong)', textTransform: 'capitalize' }}>
        Jogos de {decoded} em promoção
      </h1>
      <p style={{ margin: '0 0 24px', color: 'var(--dim)', maxWidth: 680 }}>
        Recorte automático do Banco de Jogos ordenado pelo menor preço atual na Steam BR. Ângulo editorial pendente de curadoria antes de ir ao ar.
      </p>

      {filtered.length === 0 ? (
        <div className="card" style={{ padding: 22 }}>
          <p style={{ margin: 0, color: 'var(--dim)' }}>Nenhum jogo encontrado para o gênero &ldquo;{decoded}&rdquo;.</p>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
          {filtered.map((game) => (
            <GameEditorialCard key={game.slug} game={game} context={`genero-${decoded}`} />
          ))}
        </div>
      )}
    </main>
  )
}
