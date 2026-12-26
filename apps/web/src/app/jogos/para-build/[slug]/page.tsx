import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { gamesRobots, isGamesVerticalEnabled, SITE_URL } from '@/lib/games/config'
import { getAllGames } from '@/lib/games/api'
import { getPromoGamesForBuild } from '@/lib/games/editorial'
import { CROWNED_BUILD_MAP } from '@/lib/games/verdict'
import type { CrownedBuildSlug } from '@/lib/games/types'
import GameEditorialCard from '@/components/games/GameEditorialCard'
import GamePreviewBanner from '@/components/games/GamePreviewBanner'

export const dynamic = 'force-dynamic'

function isCrownedSlug(value: string): value is CrownedBuildSlug {
  return value in CROWNED_BUILD_MAP
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  if (!isGamesVerticalEnabled()) return { robots: { index: false, follow: false } }
  const { slug } = await params
  if (!isCrownedSlug(slug)) return { robots: { index: false, follow: false } }
  const build = CROWNED_BUILD_MAP[slug]
  return {
    title: `Jogos em promoção que rodam na build ${build.budget_label} (${build.short_label}) — Rei do FPS`,
    description: `Lista de jogos em promoção na Steam BR compatíveis com a build coroada ${build.label}.`,
    alternates: { canonical: `${SITE_URL}/jogos/para-build/${build.slug}` },
    robots: gamesRobots(),
  }
}

export default async function JogosParaBuildPage({ params }: { params: Promise<{ slug: string }> }) {
  if (!isGamesVerticalEnabled()) notFound()
  const { slug } = await params
  if (!isCrownedSlug(slug)) notFound()

  const build = CROWNED_BUILD_MAP[slug]
  const games = await getAllGames()
  const rows = getPromoGamesForBuild(games, slug)

  return (
    <main style={{ maxWidth: 1040, margin: '0 auto', padding: 'clamp(28px,4vw,48px) clamp(16px,4vw,40px)' }}>
      <GamePreviewBanner sourceMode={games[0]?.source_mode} editorialPending />
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--dim2)', marginBottom: 14 }}>
        <Link href="/jogos" style={{ color: 'var(--dim)' }}>Jogos</Link> {' / '} <span style={{ color: 'var(--text)' }}>{build.short_label}</span>
      </nav>
      <h1 className="disp" style={{ fontSize: 'clamp(26px,4vw,38px)', margin: '0 0 10px', color: 'var(--strong)' }}>
        Em promoção que roda na build {build.budget_label}
      </h1>
      <p style={{ margin: '0 0 14px', color: 'var(--dim)', maxWidth: 720, lineHeight: 1.55 }}>
        Cruzamento entre promoções ativas na Steam BR e requisitos da build coroada <strong style={{ color: 'var(--strong)' }}>{build.label}</strong> ({build.cpu_name} · {build.gpu_name} · {build.ram_gb} GB RAM).
      </p>
      <div style={{ marginBottom: 24 }}>
        <Link href={build.build_href} style={{ fontSize: 13.5, color: 'var(--accent-2)' }}>
          Ver ficha completa da build {build.short_label} →
        </Link>
      </div>

      {rows.length === 0 ? (
        <div className="card" style={{ padding: 22 }}>
          <p style={{ margin: 0, color: 'var(--dim)' }}>Nenhum jogo em promoção compatível encontrado nesta coleta.</p>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
          {rows.map(({ game, fit_label }) => (
            <GameEditorialCard key={game.slug} game={game} extraBadge={fit_label} context={`build-${build.slug}`} />
          ))}
        </div>
      )}
    </main>
  )
}
