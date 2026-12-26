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
  getRecommendedPromos,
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
  const recommended = getRecommendedPromos(games)
  const atlToday = getAllTimeLowToday(games)
  const drops = getBiggestDropsVsHistory(games)
  const expiring = getExpiringWithin48h(games)
  const genres = collectGenres(games)

  return (
    <main style={{ maxWidth: 1240, margin: '0 auto', padding: 'clamp(28px,4vw,48px) clamp(18px,4vw,48px)' }}>
      <GamePreviewBanner sourceMode={sourceMode} editorialPending={EDITORIAL_CUTS.some((c) => c.editorial_status !== 'curado')} />

      <header style={{ marginBottom: 28 }}>
        <h1 className="disp" style={{ fontSize: 'clamp(30px,4.2vw,46px)', lineHeight: 1.05, margin: '0 0 12px', color: 'var(--strong)' }}>
          Ofertas medidas contra o histórico — e contra o seu PC
        </h1>
        <p style={{ margin: 0, maxWidth: '58ch', fontSize: 16.5, lineHeight: 1.58, color: 'var(--dim)' }}>
          Não basta dizer &ldquo;-50% na vitrine&rdquo;. Aqui cada oferta mostra o menor preço histórico na base, o desconto real contra a referência, o preço com DLCs essenciais e se roda nas builds coroadas.
        </p>

        {games.length > 0 && (
          <div
            data-stagger
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
              gap: '14px 28px',
              marginTop: 24,
              padding: '16px 0',
              borderTop: '1px solid var(--line)',
              borderBottom: '1px solid var(--line)',
            }}
          >
            {[
              { label: 'Ofertas monitoradas', val: games.length, color: 'var(--strong)' },
              { label: 'Menor histórico hoje', val: atlToday.length, color: 'var(--fresh)' },
              { label: 'Expiram em ≤ 48h', val: expiring.length, color: 'var(--warn)' },
              { label: 'Estúdios brasileiros', val: games.filter((g) => g.is_br_studio).length, color: 'var(--accent-2)' },
            ].map((stat) => (
              <div key={stat.label}>
                <div className="mono" style={{ fontSize: 24, fontWeight: 700, color: stat.color, lineHeight: 1.1 }}>
                  {stat.val}
                </div>
                <div style={{ fontSize: 13.5, color: 'var(--dim)', marginTop: 2 }}>
                  {stat.label}
                </div>
              </div>
            ))}
          </div>
        )}
      </header>

      <GameSearchBox />

      {/* Cortes editoriais e filtros sem caixas pesadas */}
      <section style={{ marginBottom: 32 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          {EDITORIAL_CUTS.map((cut) => (
            <Link
              key={cut.slug}
              href={`/jogos/ofertas/${cut.slug}`}
              className="ts-secondary-btn"
              style={{ padding: '9px 15px', fontSize: 14 }}
            >
              {cut.title}
            </Link>
          ))}
        </div>
      </section>

      {/* Recortes por build coroada em linha aberta */}
      <section data-reveal style={{ marginBottom: 36 }}>
        <h2 className="disp" style={{ fontSize: 20, color: 'var(--strong)', margin: '0 0 12px' }}>
          Em promoção que roda na build do Rei
        </h2>
        <div
          data-stagger
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '12px 28px',
            padding: '14px 0',
            borderTop: '1px solid var(--line)',
            borderBottom: '1px solid var(--line)',
          }}
        >
          {CROWNED_BUILD_PROFILES.map((b) => (
            <Link
              key={b.slug}
              href={`/jogos/para-build/${b.slug}`}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
                padding: '6px 0',
                color: 'var(--text)',
                textDecoration: 'none',
              }}
            >
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--accent-2)' }}>{b.short_label}</span>
              <span style={{ fontSize: 16, fontWeight: 700, color: 'var(--strong)' }}>Build {b.budget_label}</span>
              <span style={{ fontSize: 13.5, color: 'var(--dim)' }}>{b.gpu_name}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* Faixa de preço e gênero sem cards emoldurados */}
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 28, marginBottom: 42 }}>
        <div>
          <h2 className="disp" style={{ fontSize: 17, color: 'var(--strong)', margin: '0 0 10px' }}>Por faixa de preço</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 16px' }}>
            {PRICE_RANGES.map((r) => (
              <Link
                key={r.slug}
                href={`/jogos/preco/${r.slug}`}
                style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}
              >
                {r.label}
              </Link>
            ))}
          </div>
        </div>

        <div>
          <h2 className="disp" style={{ fontSize: 17, color: 'var(--strong)', margin: '0 0 10px' }}>Por gênero</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 16px' }}>
            {genres.length === 0 ? (
              <span style={{ fontSize: 14, color: 'var(--dim)' }}>Aguardando coleta de gêneros (Frente 1).</span>
            ) : (
              genres.map((genre) => (
                <Link
                  key={genre}
                  href={`/jogos/genero/${encodeURIComponent(genre)}`}
                  style={{ fontSize: 14, fontWeight: 500, color: 'var(--dim)', textTransform: 'capitalize' }}
                >
                  {genre}
                </Link>
              ))
            )}
          </div>
        </div>
      </section>

      {games.length === 0 ? (
        <p style={{ color: 'var(--dim)', fontSize: 15 }}>
          Nenhum jogo disponível ainda. Esta superfície depende da coleta do Banco de Jogos (Frente 1).
        </p>
      ) : (
        <>
          {recommended.length > 0 && (
            <section style={{ marginBottom: 48 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 12, marginBottom: 6 }}>
                <h2 className="disp" style={{ fontSize: 24, margin: 0, color: 'var(--strong)' }}>
                  Recomendadas pelo Rei
                </h2>
                <span style={{ fontSize: 13.5, color: 'var(--dim)' }}>
                  Desconto real + avaliação Steam + Metacritic + piso da base
                </span>
              </div>
              <p style={{ margin: '0 0 18px', fontSize: 14.5, color: 'var(--dim)' }}>
                Promoções ordenadas por critérios próprios e transparentes (sem patrocínio).
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(270px, 1fr))', gap: '28px 22px' }}>
                {recommended.slice(0, 6).map((game) => (
                  <GameEditorialCard key={`rec-${game.slug}`} game={game} context="hub-recomendadas" />
                ))}
              </div>
            </section>
          )}

          {atlToday.length > 0 && (
            <section style={{ marginBottom: 48 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 18 }}>
                <h2 className="disp" style={{ fontSize: 24, margin: 0, color: 'var(--strong)' }}>Menor preço histórico do dia</h2>
                <Link href="/jogos/ofertas/menor-historico-do-dia" style={{ fontSize: 14, fontWeight: 600, color: 'var(--accent-2)' }}>Ver todos</Link>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(270px, 1fr))', gap: '28px 22px' }}>
                {atlToday.slice(0, 6).map((game) => (
                  <GameEditorialCard key={game.slug} game={game} context="hub-atl" />
                ))}
              </div>
            </section>
          )}

          {drops.length > 0 && (
            <section style={{ marginBottom: 48 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 18 }}>
                <h2 className="disp" style={{ fontSize: 24, margin: 0, color: 'var(--strong)' }}>Maiores quedas da semana</h2>
                <Link href="/jogos/ofertas/maiores-quedas-da-semana" style={{ fontSize: 14, fontWeight: 600, color: 'var(--accent-2)' }}>Ver todos</Link>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(270px, 1fr))', gap: '28px 22px' }}>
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
            <section style={{ marginBottom: 24 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 18 }}>
                <h2 className="disp" style={{ fontSize: 24, margin: 0, color: 'var(--strong)' }}>Expiram em até 48h</h2>
                <Link href="/jogos/ofertas/expiram-em-48h" style={{ fontSize: 14, fontWeight: 600, color: 'var(--accent-2)' }}>Ver todos</Link>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(270px, 1fr))', gap: '28px 22px' }}>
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
