import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { gamesRobots, isGamesVerticalEnabled, SITE_URL } from '@/lib/games/config'
import { getGameBySlug } from '@/lib/games/api'
import { formatBRL, formatDateBR, formatUpdatedAgo } from '@/lib/games/metrics'
import {
  computeRealHistoricalDiscountPct,
  computeTruePrice,
  filterAuthorizedOffers,
  isAllTimeLow,
} from '@/lib/games/verdict'
import { isEditorialReady } from '@/lib/games/editorial'
import {
  buildBreadcrumbJsonLd,
  buildGameJsonLd,
  buildGameSeoDescription,
  buildGameSeoTitle,
} from '@/lib/games/seo'
import GamePriceHistoryChart from '@/components/games/GamePriceHistoryChart'
import BuildFitSelector from '@/components/games/BuildFitSelector'
import GameAlertForm from '@/components/games/GameAlertForm'
import GameAffiliateButton from '@/components/games/GameAffiliateButton'
import GamePreviewBanner from '@/components/games/GamePreviewBanner'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  if (!isGamesVerticalEnabled()) {
    return { robots: { index: false, follow: false } }
  }
  const { slug } = await params
  const game = await getGameBySlug(slug)
  if (!game) {
    return { title: 'Jogo não encontrado — Rei do FPS', robots: { index: false, follow: false } }
  }
  return {
    title: buildGameSeoTitle(game),
    description: buildGameSeoDescription(game),
    alternates: { canonical: `${SITE_URL}/jogos/${game.slug}` },
    robots: game.is_relevant === false ? { index: false, follow: false } : gamesRobots(),
  }
}

export default async function GameDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  if (!isGamesVerticalEnabled()) notFound()

  const { slug } = await params
  const game = await getGameBySlug(slug)
  if (!game) notFound()

  const atl = isAllTimeLow(game.current_price_brl, game.all_time_low_brl)
  const realDiscountPct = computeRealHistoricalDiscountPct(game.current_price_brl, game.historical_ref_price_brl)
  const truePrice = computeTruePrice(game.current_price_brl, game.dlcs)
  const authorizedOffers = filterAuthorizedOffers(game.store_offers)
  const hasCuratedAwards = game.awards.length > 0
  const hasAffiliateLink = game.is_steam_affiliate || authorizedOffers.some((o) => o.is_affiliate)
  const editorialPending = !isEditorialReady(game.editorial)

  const productJsonLd = buildGameJsonLd(game)
  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: 'Início', path: '/' },
    { name: 'Jogos', path: '/jogos' },
    { name: game.title, path: `/jogos/${game.slug}` },
  ])

  return (
    <main style={{ maxWidth: 980, margin: '0 auto', padding: 'clamp(24px,4vw,44px) clamp(16px,4vw,40px)' }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(productJsonLd).replace(/</g, '\\u003c') }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd).replace(/</g, '\\u003c') }} />

      <GamePreviewBanner sourceMode={game.source_mode} editorialPending={editorialPending} />

      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--dim2)', marginBottom: 16 }}>
        <Link href="/jogos" style={{ color: 'var(--dim)' }}>Jogos</Link>
        {' / '}
        <span style={{ color: 'var(--text)' }}>{game.title}</span>
      </nav>

      <header style={{ marginBottom: 24 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 10 }}>
          {game.is_br_studio && <span className="mono br-studio-badge">Feito no Brasil</span>}
          {atl && (
            <span
              className="mono"
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                padding: '4px 10px',
                borderRadius: 999,
                color: 'var(--fresh)',
                background: 'var(--fresh-bg)',
                border: '1px solid var(--fresh-b)',
              }}
            >
              Menor registrado na nossa base (steam_own)
            </span>
          )}
          {game.genres.map((genre) => (
            <Link
              key={genre}
              href={`/jogos/genero/${encodeURIComponent(genre)}`}
              style={{
                fontSize: 11.5,
                padding: '3px 9px',
                borderRadius: 999,
                border: '1px solid var(--line)',
                background: 'var(--bg-2)',
                color: 'var(--dim)',
                textTransform: 'capitalize',
              }}
            >
              {genre}
            </Link>
          ))}
        </div>

        <h1 className="disp" style={{ fontSize: 'clamp(28px,4vw,42px)', margin: '0 0 8px', color: 'var(--strong)' }}>
          {game.title}
        </h1>
        {game.release_date && (
          <div style={{ fontSize: 13.5, color: 'var(--dim)', marginBottom: 8 }}>
            Lançamento: <strong className="mono" style={{ color: 'var(--text)' }}>{formatDateBR(game.release_date) !== '—' ? formatDateBR(game.release_date) : game.release_date}</strong>
          </div>
        )}
        <p style={{ margin: 0, fontSize: 15.5, color: 'var(--dim)', lineHeight: 1.55, maxWidth: 740 }}>
          {game.editorial.angle || game.short_description}
        </p>
      </header>

      {/* BLOCO 1 — Preço atual na Steam BR + menor preço histórico + selo ATL */}
      <section aria-labelledby="bloco-preco" style={{ marginBottom: 28 }}>
        <h2 id="bloco-preco" style={{ fontSize: 14, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--dim2)', margin: '0 0 10px' }}>
          1. Preço na Steam BR e menor histórico
        </h2>
        <div className="card" style={{ padding: '22px 24px', display: 'flex', flexWrap: 'wrap', gap: 24, justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 12, color: 'var(--dim2)', marginBottom: 4 }}>Preço atual na Steam BR</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 12 }}>
              <span className="mono" style={{ fontSize: 36, fontWeight: 700, color: 'var(--accent)', lineHeight: 1 }}>
                {formatBRL(game.current_price_brl)}
              </span>
              {game.discount_pct > 0 && game.regular_price_brl > game.current_price_brl && (
                <>
                  <span className="mono" style={{ fontSize: 14, color: 'var(--dim2)', textDecoration: 'line-through' }}>
                    {formatBRL(game.regular_price_brl)}
                  </span>
                  <span className="mono" style={{ fontSize: 13, fontWeight: 700, color: 'var(--fresh)' }}>
                    -{game.discount_pct}% vitrine
                  </span>
                </>
              )}
            </div>

            <div className="mono" style={{ marginTop: 10, fontSize: 13, color: 'var(--dim)', lineHeight: 1.7 }}>
              Menor registrado na nossa base (steam_own):{' '}
              <strong style={{ color: 'var(--strong)' }}>{formatBRL(game.all_time_low_brl)}</strong>{' '}
              em <strong style={{ color: 'var(--text)' }}>{formatDateBR(game.all_time_low_date)}</strong>
              {realDiscountPct > 0 && (
                <>
                  <br />
                  Desconto real contra a referência histórica: <strong style={{ color: 'var(--fresh)' }}>-{realDiscountPct}%</strong>
                </>
              )}
              {game.promo_ends_at && game.discount_pct > 0 && (
                <>
                  <br />
                  Promoção válida até: <strong style={{ color: 'var(--warn)' }}>{formatDateBR(game.promo_ends_at)}</strong>
                </>
              )}
            </div>
          </div>

          <GameAffiliateButton
            href={game.steam_store_url}
            label="Ver na Steam BR →"
            storeName="steam_br"
            gameSlug={game.slug}
            isAffiliate={game.is_steam_affiliate}
          />
        </div>
      </section>

      {/* BLOCO 2 — Gráfico de histórico diário */}
      <section aria-labelledby="bloco-historico" style={{ marginBottom: 28 }}>
        <h2 id="bloco-historico" style={{ fontSize: 14, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--dim2)', margin: '0 0 10px' }}>
          2. Histórico diário de preços
        </h2>
        <GamePriceHistoryChart
          points={game.daily_history}
          allTimeLowBrl={game.all_time_low_brl}
          allTimeLowDate={game.all_time_low_date}
          currentPriceBrl={game.current_price_brl}
        />
      </section>

      {/* BLOCO 3 — Avaliações cruzadas */}
      <section aria-labelledby="bloco-avaliacoes" style={{ marginBottom: 28 }}>
        <h2 id="bloco-avaliacoes" style={{ fontSize: 14, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--dim2)', margin: '0 0 10px' }}>
          3. Avaliações cruzadas (Metacritic × Steam)
        </h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
          <div className="card" style={{ padding: '18px 20px' }}>
            <div style={{ fontSize: 12, color: 'var(--dim2)', marginBottom: 4 }}>Steam (% positivas)</div>
            <div className="mono" style={{ fontSize: 28, fontWeight: 700, color: 'var(--strong)' }}>
              {game.reviews.steam_positive_pct !== null ? `${game.reviews.steam_positive_pct}%` : 'Não confirmado'}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--dim)', marginTop: 4 }}>
              {game.reviews.steam_summary_label ?? 'Resumo indisponível'}
              {game.reviews.steam_review_count !== null
                ? ` · ${game.reviews.steam_review_count.toLocaleString('pt-BR')} avaliações`
                : ''}
            </div>
          </div>

          <div className="card" style={{ padding: '18px 20px' }}>
            <div style={{ fontSize: 12, color: 'var(--dim2)', marginBottom: 4 }}>Metacritic</div>
            <div className="mono" style={{ fontSize: 28, fontWeight: 700, color: 'var(--strong)' }}>
              {game.reviews.metacritic_score !== null ? `${game.reviews.metacritic_score}/100` : 'Sem nota'}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--dim)', marginTop: 4 }}>
              Coleta em {formatDateBR(game.reviews.collected_at)}
            </div>
          </div>
        </div>
      </section>

      {/* BLOCO 4 — Edições comparadas, DLCs essenciais × cosméticos e Preço Verdadeiro */}
      <section aria-labelledby="bloco-edicoes" style={{ marginBottom: 28 }}>
        <h2 id="bloco-edicoes" style={{ fontSize: 14, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--dim2)', margin: '0 0 10px' }}>
          4. Edições comparadas e Preço Verdadeiro
        </h2>
        <div className="card" style={{ padding: '20px' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: 14,
              padding: '14px 16px',
              borderRadius: 10,
              background: 'var(--bg-2)',
              border: '1px solid var(--line2)',
              marginBottom: 18,
            }}
          >
            <div>
              <div style={{ fontSize: 11.5, color: 'var(--dim2)' }}>Preço da vitrine (jogo base)</div>
              <div className="mono" style={{ fontSize: 22, fontWeight: 700, color: 'var(--text)' }}>
                {formatBRL(game.current_price_brl)}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 11.5, color: 'var(--accent-2)' }}>
                PREÇO VERDADEIRO (base + {truePrice.essential_count} {truePrice.essential_count === 1 ? 'DLC essencial' : 'DLCs essenciais'})
              </div>
              <div className="mono" style={{ fontSize: 22, fontWeight: 700, color: 'var(--accent)' }}>
                {formatBRL(truePrice.true_price_brl)}
              </div>
              {truePrice.cosmetic_count > 0 && (
                <div style={{ fontSize: 11, color: 'var(--dim2)', marginTop: 2 }}>
                  {truePrice.cosmetic_count} {truePrice.cosmetic_count === 1 ? 'item cosmético' : 'itens cosméticos'} excluído(s) da conta.
                </div>
              )}
            </div>
          </div>

          {game.editions.length > 0 && (
            <div style={{ marginBottom: game.dlcs.length > 0 ? 18 : 0 }}>
              <h3 style={{ fontSize: 14, margin: '0 0 10px', color: 'var(--strong)' }}>Edições e pacotes</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
                {game.editions.map((ed) => (
                  <div
                    key={ed.id}
                    style={{
                      padding: '14px 16px',
                      borderRadius: 10,
                      border: `1px solid ${ed.is_recommended ? 'var(--accent-dim)' : 'var(--line)'}`,
                      background: ed.is_recommended ? 'var(--accent-soft)' : 'var(--bg-0)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                      <strong style={{ fontSize: 14.5, color: 'var(--strong)' }}>{ed.name}</strong>
                      <span className="mono" style={{ fontSize: 14, fontWeight: 700, color: 'var(--accent)' }}>
                        {formatBRL(ed.price_brl)}
                      </span>
                    </div>
                    {ed.is_recommended && (
                      <div className="mono" style={{ fontSize: 10.5, color: 'var(--accent-2)', marginTop: 4, fontWeight: 700 }}>
                        Melhor custo-benefício
                      </div>
                    )}
                    <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 12.5, color: 'var(--dim)', lineHeight: 1.55 }}>
                      {ed.includes.map((inc) => <li key={inc}>{inc}</li>)}
                    </ul>
                    {ed.recommendation_note && (
                      <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--text)' }}>{ed.recommendation_note}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {game.dlcs.length > 0 && (
            <div>
              <h3 style={{ fontSize: 14, margin: '0 0 10px', color: 'var(--strong)' }}>DLCs: essenciais × cosméticos</h3>
              <div style={{ display: 'grid', gap: 8 }}>
                {game.dlcs.map((dlc) => (
                  <div
                    key={dlc.id}
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                      padding: '10px 14px',
                      borderRadius: 8,
                      border: '1px solid var(--line2)',
                      background: 'var(--bg-0)',
                    }}
                  >
                    <div>
                      <strong style={{ fontSize: 13.5, color: 'var(--strong)' }}>{dlc.name}</strong>
                      <span
                        className="mono"
                        style={{
                          marginLeft: 8,
                          fontSize: 10.5,
                          padding: '2px 7px',
                          borderRadius: 999,
                          color: dlc.classification === 'essencial' ? 'var(--accent-2)' : 'var(--dim2)',
                          background: dlc.classification === 'essencial' ? 'var(--accent-soft)' : 'var(--bg-2)',
                          border: `1px solid ${dlc.classification === 'essencial' ? 'var(--accent-dim)' : 'var(--line)'}`,
                        }}
                      >
                        {dlc.classification === 'essencial' ? 'Essencial' : dlc.classification === 'cosmetico' ? 'Cosmético' : 'Outro'}
                      </span>
                      {dlc.summary && <div style={{ fontSize: 12, color: 'var(--dim)', marginTop: 2 }}>{dlc.summary}</div>}
                    </div>
                    <span className="mono" style={{ fontSize: 13.5, color: 'var(--text)' }}>{formatBRL(dlc.price_brl)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* BLOCO 5 — Premiações (SOMENTE quando preenchido por curadoria) */}
      {hasCuratedAwards && (
        <section aria-labelledby="bloco-premiacoes" style={{ marginBottom: 28 }}>
          <h2 id="bloco-premiacoes" style={{ fontSize: 14, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--dim2)', margin: '0 0 10px' }}>
            5. Premiações (curadoria verificada)
          </h2>
          <div className="card" style={{ padding: '18px 20px', display: 'grid', gap: 10 }}>
            {game.awards.map((award) => (
              <div key={`${award.organization}-${award.title}-${award.year}`} style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <strong style={{ color: 'var(--strong)' }}>{award.title}</strong>{' '}
                  <span style={{ color: 'var(--dim)', fontSize: 13 }}>· {award.organization} ({award.year})</span>
                </div>
                <span className="mono" style={{ fontSize: 11, color: 'var(--dim2)' }}>
                  Curadoria: {award.curated_by} ({formatDateBR(award.curated_at)})
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* BLOCO 6 — Camada do Rei: "Roda no seu PC?" */}
      <section aria-labelledby="bloco-build" style={{ marginBottom: 28 }}>
        <h2 id="bloco-build" style={{ fontSize: 14, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--dim2)', margin: '0 0 10px' }}>
          {hasCuratedAwards ? '6.' : '5.'} Camada do Rei — Roda no seu PC?
        </h2>
        <BuildFitSelector
          gameSlug={game.slug}
          gameTitle={game.title}
          minimum={game.requirements.minimum}
          recommended={game.requirements.recommended}
          benchmarks={game.benchmarks}
        />
      </section>

      {/* BLOCO 7 — Melhor preço entre lojas (SOMENTE lojas autorizadas, nunca keyshop) */}
      {authorizedOffers.length > 0 && (
        <section aria-labelledby="bloco-lojas" style={{ marginBottom: 28 }}>
          <h2 id="bloco-lojas" style={{ fontSize: 14, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--dim2)', margin: '0 0 10px' }}>
            Melhor preço entre lojas autorizadas
          </h2>
          <div className="card" style={{ padding: '16px 18px', display: 'grid', gap: 10 }}>
            {authorizedOffers.map((offer) => (
              <div
                key={`${offer.store_id}-${offer.url}`}
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  padding: '10px 12px',
                  borderRadius: 8,
                  background: 'var(--bg-0)',
                  border: '1px solid var(--line2)',
                }}
              >
                <div>
                  <strong style={{ color: 'var(--strong)' }}>{offer.store_name}</strong>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--dim2)' }}>
                    Conferido em {formatDateBR(offer.checked_at)}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <span className="mono" style={{ fontSize: 18, fontWeight: 700, color: 'var(--accent)' }}>
                    {formatBRL(offer.price_brl)}
                  </span>
                  <GameAffiliateButton
                    href={offer.url}
                    label="Ir à loja →"
                    storeName={offer.store_id}
                    gameSlug={game.slug}
                    isAffiliate={offer.is_affiliate}
                    variant="secondary"
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Alerta de queda de preço */}
      <section style={{ marginBottom: 28 }}>
        <GameAlertForm
          gameSlug={game.slug}
          gameTitle={game.title}
          currentPriceBrl={game.current_price_brl}
        />
      </section>

      {/* BLOCO 8 — Selo "atualizado há X" + disclosure de afiliado */}
      <footer className="proof-strip mono" style={{ justifyContent: 'space-between' }}>
        <span>Atualizado {formatUpdatedAgo(game.updated_at)}</span>
        <span>
          {hasAffiliateLink
            ? 'Contém link(s) de afiliado — o preço para você não muda.'
            : 'Preços coletados de fonte oficial da loja Steam BR; sem links monetizados ativos nesta ficha.'}
        </span>
      </footer>
    </main>
  )
}
