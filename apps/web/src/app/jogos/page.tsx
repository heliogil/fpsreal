import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { gamesRobots, isGamesVerticalEnabled, SITE_URL } from '@/lib/games/config'
import { getAllGames } from '@/lib/games/api'
import {
  EDITORIAL_CUTS,
  PRICE_RANGES,
  collectGenres,
  getAllTimeLowToday,
  getBiggestDropsVsHistory,
  getExpiringWithin48h,
} from '@/lib/games/editorial'
import { CROWNED_BUILD_PROFILES } from '@/lib/games/verdict'
import GameEditorialCard from '@/components/games/GameEditorialCard'
import GamePreviewBanner from '@/components/games/GamePreviewBanner'
import GameSearchBox from '@/components/games/GameSearchBox'

export const dynamic = 'force-dynamic'

export function generateMetadata(): Metadata {
  if (!isGamesVerticalEnabled()) {
    return { robots: { index: false, follow: false } }
  }
  return {
    title: 'Jogos em promoção — menor preço histórico e build do Rei — Rei do FPS',
    description:
      'Ofertas da Steam BR com histórico diário, menor preço registrado na nossa base (steam_own), desconto real contra o histórico e compatibilidade com as builds coroadas do Rei do FPS.',
    alternates: { canonical: `${SITE_URL}/jogos` },
    robots: gamesRobots(),
  }
}

export default async function JogosHubPage() {
  if (!isGamesVerticalEnabled()) notFound()

  const games = await getAllGames()
  const sourceMode = games[0]?.source_mode
  const atlToday = getAllTimeLowToday(games)
  const drops = getBiggestDropsVsHistory(games)
  const expiring = getExpiringWithin48h(games)
  const genres = collectGenres(games)

  return (
    <main style={{ maxWidth: 1080, margin: '0 auto', padding: 'clamp(28px,4vw,48px) clamp(16px,4vw,40px)' }}>
      <GamePreviewBanner sourceMode={sourceMode} editorialPending={EDITORIAL_CUTS.some((c) => c.editorial_status !== 'curado')} />

      <header style={{ marginBottom: 32 }}>
        <div className="mono" style={{ fontSize: 12, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--accent-2)', marginBottom: 8 }}>
          Linha Editorial · Jogos Steam BR
        </div>
        <h1 className="disp" style={{ fontSize: 'clamp(28px,4vw,42px)', margin: '0 0 12px', color: 'var(--strong)' }}>
          Ofertas medidas contra o histórico — e contra o seu PC
        </h1>
        <p style={{ margin: 0, maxWidth: 720, fontSize: 16, lineHeight: 1.6, color: 'var(--dim)' }}>
          Não basta dizer &ldquo;-50% na vitrine&rdquo;. Aqui cada oferta mostra o menor preço histórico, o desconto real
          contra a referência do banco, o preço verdadeiro com DLCs essenciais e se roda nas builds coroadas do Rei.
        </p>
      </header>

      <GameSearchBox />

      {/* Navegação dos cortes editoriais */}
      <section style={{ marginBottom: 36 }}>
        <h2 style={{ fontSize: 16, color: 'var(--strong)', margin: '0 0 12px' }}>Cortes editoriais</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          {EDITORIAL_CUTS.map((cut) => (
            <Link
              key={cut.slug}
              href={`/jogos/ofertas/${cut.slug}`}
              className="btn"
              style={{
                padding: '9px 14px',
                borderRadius: 8,
                border: '1px solid var(--accent-dim)',
                background: 'var(--accent-soft)',
                color: 'var(--accent-2)',
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              {cut.title}
            </Link>
          ))}
        </div>
      </section>

      {/* Recortes por build coroada */}
      <section style={{ marginBottom: 36 }}>
        <h2 style={{ fontSize: 16, color: 'var(--strong)', margin: '0 0 12px' }}>
          Em promoção que roda na build do Rei
        </h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          {CROWNED_BUILD_PROFILES.map((b) => (
            <Link
              key={b.slug}
              href={`/jogos/para-build/${b.slug}`}
              className="card hovcard"
              style={{ padding: '14px 16px', color: 'var(--text)' }}
            >
              <div className="mono" style={{ fontSize: 11, color: 'var(--accent-2)', marginBottom: 4 }}>{b.short_label}</div>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--strong)' }}>Build {b.budget_label}</div>
              <div style={{ fontSize: 12, color: 'var(--dim)', marginTop: 4 }}>{b.gpu_name}</div>
            </Link>
          ))}
        </div>
      </section>

      {/* Recortes por faixa de preço e gênero */}
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 20, marginBottom: 40 }}>
        <div className="card" style={{ padding: '16px 18px' }}>
          <h2 style={{ fontSize: 15, color: 'var(--strong)', margin: '0 0 10px' }}>Por faixa de preço</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {PRICE_RANGES.map((r) => (
              <Link
                key={r.slug}
                href={`/jogos/preco/${r.slug}`}
                className="mono"
                style={{
                  padding: '6px 11px',
                  borderRadius: 999,
                  border: '1px solid var(--line)',
                  background: 'var(--bg-2)',
                  fontSize: 12,
                  color: 'var(--text)',
                }}
              >
                {r.label}
              </Link>
            ))}
          </div>
        </div>

        <div className="card" style={{ padding: '16px 18px' }}>
          <h2 style={{ fontSize: 15, color: 'var(--strong)', margin: '0 0 10px' }}>Por gênero</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {genres.length === 0 ? (
              <span style={{ fontSize: 12.5, color: 'var(--dim2)' }}>Aguardando coleta de gêneros (Frente 1).</span>
            ) : (
              genres.map((genre) => (
                <Link
                  key={genre}
                  href={`/jogos/genero/${encodeURIComponent(genre)}`}
                  style={{
                    padding: '6px 11px',
                    borderRadius: 999,
                    border: '1px solid var(--line)',
                    background: 'var(--bg-2)',
                    fontSize: 12,
                    color: 'var(--text)',
                    textTransform: 'capitalize',
                  }}
                >
                  {genre}
                </Link>
              ))
            )}
          </div>
        </div>
      </section>

      {games.length === 0 ? (
        <div className="card" style={{ padding: 24 }}>
          <p style={{ margin: 0, color: 'var(--dim)', fontSize: 14 }}>
            Nenhum jogo disponível ainda. Esta superfície depende da coleta do Banco de Jogos (Frente 1).
          </p>
        </div>
      ) : (
        <>
          {atlToday.length > 0 && (
            <section style={{ marginBottom: 38 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 14 }}>
                <h2 style={{ fontSize: 20, margin: 0, color: 'var(--strong)' }}>Menor preço histórico do dia</h2>
                <Link href="/jogos/ofertas/menor-historico-do-dia" style={{ fontSize: 13, color: 'var(--accent-2)' }}>Ver todos →</Link>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
                {atlToday.slice(0, 6).map((game) => (
                  <GameEditorialCard key={game.slug} game={game} context="hub-atl" />
                ))}
              </div>
            </section>
          )}

          {drops.length > 0 && (
            <section style={{ marginBottom: 38 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 14 }}>
                <h2 style={{ fontSize: 20, margin: 0, color: 'var(--strong)' }}>Maiores quedas da semana (real)</h2>
                <Link href="/jogos/ofertas/maiores-quedas-da-semana" style={{ fontSize: 13, color: 'var(--accent-2)' }}>Ver todos →</Link>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
                {drops.slice(0, 6).map((game) => (
                  <GameEditorialCard
                    key={game.slug}
                    game={game}
                    extraBadge={`-${game.real_discount_pct}% vs histórico`}
                    context="hub-quedas"
                  />
                ))}
              </div>
            </section>
          )}

          {expiring.length > 0 && (
            <section style={{ marginBottom: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 14 }}>
                <h2 style={{ fontSize: 20, margin: 0, color: 'var(--strong)' }}>Expiram em até 48h</h2>
                <Link href="/jogos/ofertas/expiram-em-48h" style={{ fontSize: 13, color: 'var(--accent-2)' }}>Ver todos →</Link>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
                {expiring.slice(0, 6).map((game) => (
                  <GameEditorialCard key={game.slug} game={game} extraBadge="Expira em ≤ 48h" context="hub-48h" />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </main>
  )
}
