import type { Metadata } from 'next'
import Link from 'next/link'
import {
  getLiveBestOffer,
  getLiveBuilds,
  getLiveInterior,
  getLiveProduct,
} from '@/lib/live-server'
import HeroGabinete from '@/components/home/HeroGabinete'
import HomeMonitorMatcher from '@/components/home/HomeMonitorMatcher'
import { budgetSlug, fmtBudget, getBudgetPicks, groupPicks } from '@/lib/melhor'
import { getMockRepository } from '@/lib/repositories'
import type { CuratedBuild } from '@/lib/repositories/types'
import { TIER_LABEL as TIER_LABEL_BY_KEY } from '@/lib/tiers'
import AdSlot from '@/components/ads/AdSlot'
import Patrocinado from '@/components/ads/Patrocinado'
import { adsConfig } from '@/lib/ads'
import { MONITOR_PROFILES } from '@/lib/monitors'
import { isGamesVerticalEnabled } from '@/lib/games/config'
import { isAccountsEnabled } from '@/lib/accounts'
import {
  PRIMARY_TOOL_CARDS,
  SPECIALIZED_TOOL_CARDS,
  TRUST_CARDS,
  getFlaggedHomeModules,
  resolveBuildPriceMeta,
  type BuildPriceMeta,
  type OfferLike,
} from '@/lib/home-config'

export const revalidate = 300

export const metadata: Metadata = {
  title: 'Rei do FPS — O PC com mais FPS pelo seu dinheiro',
  description:
    'Diga o orçamento: montamos a build, conferimos se cabe em CAD 1:100 mm, simulamos o fluxo de ar em 3D e mostramos o FPS por resolução com a margem de erro de cada número. Recalculado todo dia.',
  alternates: { canonical: 'https://reidofps.com.br' },
  openGraph: {
    title: 'Rei do FPS — Melhor build gamer para o seu orçamento',
    description:
      'Compare builds gamer por custo/FPS para o mercado brasileiro. Estimativas de FPS com fonte pública e banda de confiança.',
    url: 'https://reidofps.com.br',
    siteName: 'Rei do FPS',
    locale: 'pt_BR',
    type: 'website',
    images: [
      {
        url: 'https://reidofps.com.br/og-home.png',
        width: 1200,
        height: 630,
        type: 'image/png',
        alt: 'Rei do FPS — O PC com mais FPS pelo seu dinheiro',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Rei do FPS',
    description: 'Melhor FPS pelo seu dinheiro. Builds curadas para o mercado brasileiro.',
    images: ['https://reidofps.com.br/og-home.png'],
  },
}

const TIER_LABEL: Record<string, string> = TIER_LABEL_BY_KEY
const MONITOR_PROFILE_LIST = Object.values(MONITOR_PROFILES)

const fmtR = (n: number) => 'R$\u00A0' + Math.round(n).toLocaleString('pt-BR')
const fmtCpf = (n: number) =>
  'R$\u00A0' + n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function FreshnessLabel({ meta }: { meta: BuildPriceMeta }) {
  return (
    <span className={meta.isSample ? 'home-pill-sample' : 'home-pill-fresh'}>
      {meta.storeLabel ? `${meta.storeLabel} · ${meta.freshnessLabel}` : meta.freshnessLabel}
    </span>
  )
}

export default async function HomePage() {
  const ads = adsConfig()
  const flagged = getFlaggedHomeModules({
    gamesEnabled: isGamesVerticalEnabled(),
    accountsEnabled: isAccountsEnabled(),
  })

  const builds = (await getLiveBuilds()) ?? (await getMockRepository().builds.getAll())
  const validBuilds = builds
    .filter((b) => !b.is_rei_absoluto && b.total_price_brl > 0 && b.avg_fps > 0 && b.rs_per_fps > 0)
    .sort((a, b) => a.total_price_brl - b.total_price_brl)

  const hero = [...validBuilds].sort((a, b) => a.rs_per_fps - b.rs_per_fps)[0] ?? validBuilds[0]
  const bestSlug = hero?.slug
  const maxArenaFps = Math.max(1, ...validBuilds.map((b) => b.avg_fps))
  const comps = (b: CuratedBuild) => b.components as unknown as Record<string, number>

  const [interior, buildMetaEntries, picks] = await Promise.all([
    hero ? getLiveInterior(comps(hero)) : Promise.resolve(null),
    Promise.all(
      validBuilds.map(async (b) => {
        const [cpu, gpu, gpuOffer, cpuOffer] = await Promise.all([
          getLiveProduct(b.components.cpu_id),
          getLiveProduct(b.components.gpu_id),
          getLiveBestOffer(b.components.gpu_id),
          getLiveBestOffer(b.components.cpu_id),
        ])
        const priceMeta = resolveBuildPriceMeta(b.crowned_at || b.updated_at, [
          gpuOffer as OfferLike | null,
          cpuOffer as OfferLike | null,
        ])
        return [b.slug, { cpu: cpu?.name ?? '', gpu: gpu?.name ?? '', priceMeta }] as const
      }),
    ),
    getBudgetPicks(),
  ])

  const buildMeta = Object.fromEntries(buildMetaEntries) as Record<
    string,
    { cpu: string; gpu: string; priceMeta: BuildPriceMeta }
  >
  const groups = groupPicks(picks)
  const quick = [5000, 7000, 11000, 20000]
    .map((v) => ({ v, g: groups.find((g) => v >= g.from && v <= g.to) }))
    .filter((x): x is { v: number; g: (typeof groups)[number] } => !!x.g)
  const heroMeta = hero ? buildMeta[hero.slug] : null

  const [builderCard, upgradeCard, catalogCard] = PRIMARY_TOOL_CARDS
  const directoryTools = [catalogCard, ...SPECIALIZED_TOOL_CARDS]

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': 'https://reidofps.com.br/#organization',
        name: 'Rei do FPS',
        url: 'https://reidofps.com.br',
        logo: {
          '@type': 'ImageObject',
          url: 'https://reidofps.com.br/icon-512.png',
          width: 512,
          height: 512,
        },
      },
      {
        '@type': 'WebSite',
        '@id': 'https://reidofps.com.br/#website',
        name: 'Rei do FPS',
        url: 'https://reidofps.com.br',
        inLanguage: 'pt-BR',
        publisher: {
          '@id': 'https://reidofps.com.br/#organization',
        },
      },
    ],
  }

  return (
    <main>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      {/* ============ ABERTURA: Tese limpa à esquerda · Espécime 3D acoplado à direita ============ */}
      <section className="opening-stage">
        <div style={{ minWidth: 0 }}>
          <h1
            className="disp rv"
            style={{
              fontWeight: 800,
              fontSize: 'clamp(38px, 5.2vw, 62px)',
              lineHeight: 1.01,
              margin: 0,
              color: 'var(--strong)',
            }}
          >
            O PC com mais FPS pelo seu dinheiro.
          </h1>

          <p
            className="rv"
            style={{
              fontSize: 'clamp(16px, 1.45vw, 18.5px)',
              lineHeight: 1.55,
              color: 'var(--dim)',
              maxWidth: '46ch',
              margin: '20px 0 28px',
              animationDelay: '.06s',
            }}
          >
            Calculamos o R$ por FPS todo dia, conferimos se cada peça cabe em escala CAD 1:100 mm, simulamos o fluxo de ar em 3D e mostramos a margem de erro de cada número.
          </p>

          <div
            className="rv"
            style={{
              display: 'flex',
              gap: 12,
              alignItems: 'center',
              flexWrap: 'wrap',
              marginBottom: 28,
              animationDelay: '.12s',
            }}
          >
            <Link id="hero-primary-cta" className="ts-cta-btn" href="/wizard">
              Escolher pelos meus jogos
            </Link>
            <Link className="ts-secondary-btn" href="/montar" data-umami-event="home-hero-montar">
              Montar peça por peça
            </Link>
            <Link
              href="/upgrade"
              data-umami-event="home-hero-upgrade"
              style={{
                fontSize: 15,
                fontWeight: 600,
                color: 'var(--dim)',
                padding: '8px 6px',
              }}
            >
              Fazer upgrade
            </Link>
          </div>

          {quick.length > 0 && (
            <div className="rv" style={{ marginBottom: 22, animationDelay: '.18s' }}>
              <div style={{ fontSize: 14, color: 'var(--dim)', marginBottom: 8 }}>
                Ou vá direto pelo teto de orçamento:
              </div>
              <div className="budget-ruler">
                {quick.map(({ v, g }) => (
                  <Link
                    key={v}
                    href={`/melhor-pc-gamer/${budgetSlug(g.from)}`}
                    className="budget-ruler-step"
                    data-umami-event="home-orcamento"
                  >
                    até R$ {v / 1000} mil
                  </Link>
                ))}
                <Link href="/melhor-pc-gamer" className="budget-ruler-step">
                  todas as faixas
                </Link>
              </div>
            </div>
          )}

          <p className="rv proof-strip" style={{ margin: 0, animationDelay: '.24s' }}>
            <span>Fonte pública: Tom&apos;s Hardware (anchor+scale)</span>
            <span>· margem ±15–20%</span>
            <span>· comissão nunca altera o ranking</span>
          </p>
        </div>

        {/* Direita: Gabinete 3D + Barra integrada da Build do Rei (uma peça contínua, sem dois cards soltos) */}
        {hero && (
          <div style={{ minWidth: 0 }}>
            {interior ? (
              <HeroGabinete components={comps(hero)} interior={interior} />
            ) : (
              <div style={{ aspectRatio: '16 / 10.5', background: 'var(--bg-1)', border: '1px solid var(--line)', borderRadius: '12px 12px 0 0' }} />
            )}

            <Link
              href={`/build/${hero.slug}`}
              data-umami-event="home-rei-card"
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px 20px',
                padding: '16px 18px',
                background: 'var(--bg-1)',
                border: '1px solid var(--line)',
                borderTop: 'none',
                borderRadius: '0 0 12px 12px',
                color: 'var(--text)',
                textDecoration: 'none',
                transition: 'background-color .18s ease',
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 13 }}>
                  <span style={{ fontWeight: 700, color: 'var(--accent-2)' }}>
                    ♛ Rei do custo/FPS hoje · {TIER_LABEL[hero.tier] ?? hero.tier}
                  </span>
                  {heroMeta && <FreshnessLabel meta={heroMeta.priceMeta} />}
                </div>
                <div style={{ fontWeight: 700, fontSize: 16.5, color: 'var(--strong)', marginTop: 3 }}>
                  {heroMeta?.cpu ? `${heroMeta.cpu} + ${heroMeta.gpu}` : hero.title}
                </div>
              </div>

              <div style={{ textAlign: 'right' }}>
                <div className="mono" style={{ fontSize: 24, fontWeight: 700, lineHeight: 1.1, color: 'var(--accent)' }}>
                  {fmtCpf(hero.rs_per_fps)}
                  <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--dim)' }}>/FPS · 1080p</span>
                </div>
                <div style={{ fontSize: 13.5, color: 'var(--dim)', marginTop: 2 }}>
                  <span className="mono" style={{ color: 'var(--strong)', fontWeight: 600 }}>{fmtR(hero.total_price_brl)}</span>
                  {' · '}
                  <span className="mono" style={{ color: 'var(--text)' }}>{Math.round(hero.avg_fps)}</span> FPS médios (1080p)
                </div>
              </div>
            </Link>
          </div>
        )}
      </section>

      {/* ============ ARENA CUSTO/FPS: TABELA COMPARATIVA ABERTA EM BASE COMPARTILHADA ============ */}
      {(validBuilds.length > 0 || groups.length > 0) && (
        <section
          id="challengers"
          className="monograph-wrap"
          style={{
            paddingTop: 'clamp(36px, 5vw, 64px)',
            paddingBottom: 'clamp(48px, 6vw, 80px)',
            scrollMarginTop: 80,
          }}
        >
          {validBuilds.length > 0 && (
            <>
              <div
                data-reveal
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-end',
                  flexWrap: 'wrap',
                  gap: 16,
                  marginBottom: 24,
                }}
              >
                <div>
                  <h2
                    className="disp"
                    style={{
                      fontWeight: 700,
                      fontSize: 'clamp(26px, 3.3vw, 38px)',
                      lineHeight: 1.08,
                      margin: 0,
                      color: 'var(--strong)',
                    }}
                  >
                    O Rei de cada faixa hoje
                  </h2>
                  <p style={{ fontSize: 16, color: 'var(--dim)', margin: '8px 0 0', maxWidth: '56ch' }}>
                    As quatro faixas medidas na mesma régua de 1080p. O líder em R$ por FPS leva a coroa; desafiantes só assumem com vantagem mínima de 5%.
                  </p>
                </div>
                <Link href="/melhor-pc-gamer" className="ts-secondary-btn">
                  Comparar todas as faixas
                </Link>
              </div>

              <div className="arena-ledger" data-stagger>
                {validBuilds.map((b) => {
                  const best = b.slug === bestSlug
                  const meta = buildMeta[b.slug]
                  const fpsPct = Math.max(14, Math.round((b.avg_fps / maxArenaFps) * 100))
                  return (
                    <Link
                      key={b.slug}
                      href={`/build/${b.slug}`}
                      className={`arena-row ${best ? 'arena-row-crowned' : ''}`}
                    >
                      {/* Coluna 1: Faixa + GPU/CPU */}
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: best ? 'var(--accent-2)' : 'var(--dim)', fontWeight: 600 }}>
                          {best && <span>♛ Melhor R$/FPS</span>}
                          {best && <span>·</span>}
                          <span>{TIER_LABEL[b.tier] ?? b.tier}</span>
                        </div>
                        <div style={{ fontWeight: 700, fontSize: 17.5, color: 'var(--strong)', marginTop: 3 }}>
                          {meta?.gpu || b.title}
                        </div>
                        {meta?.cpu && (
                          <div style={{ fontSize: 14, color: 'var(--dim)', marginTop: 1 }}>
                            {meta.cpu}
                          </div>
                        )}
                      </div>

                      {/* Coluna 2: Régua de FPS 1080p na mesma escala */}
                      <div data-bar>
                        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginBottom: 6 }}>
                          <span className="mono" style={{ fontSize: 22, fontWeight: 700, color: 'var(--strong)' }}>
                            {Math.round(b.avg_fps)}
                          </span>
                          <span style={{ fontSize: 13.5, color: 'var(--dim)' }}>FPS médios · 1080p</span>
                        </div>
                        <div className="telemetry-track" style={{ height: 6 }}>
                          <div
                            className="telemetry-fill"
                            style={{
                              width: `${fpsPct}%`,
                              background: best ? 'var(--accent)' : 'var(--dim)',
                            }}
                          />
                        </div>
                      </div>

                      {/* Coluna 3: Eficiência R$/FPS */}
                      <div>
                        <div style={{ fontSize: 12.5, color: 'var(--dim)' }}>Custo por frame</div>
                        <div className="mono" style={{ fontSize: 18, fontWeight: 700, color: best ? 'var(--accent)' : 'var(--text)' }}>
                          {fmtCpf(b.rs_per_fps)}
                          <span style={{ fontSize: 12.5, fontWeight: 400, color: 'var(--dim)' }}>/FPS · 1080p</span>
                        </div>
                      </div>

                      {/* Coluna 4: Preço total + Frescor */}
                      <div style={{ textAlign: 'right' }}>
                        <div className="mono" style={{ fontSize: 18, fontWeight: 700, color: 'var(--strong)' }}>
                          {fmtR(b.total_price_brl)}
                        </div>
                        {meta && (
                          <div style={{ marginTop: 2 }}>
                            <FreshnessLabel meta={meta.priceMeta} />
                          </div>
                        )}
                      </div>
                    </Link>
                  )
                })}
              </div>
            </>
          )}

          {groups.length > 0 && (
            <div style={{ marginTop: 32, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 14 }} data-reveal>
              <span style={{ fontSize: 14.5, fontWeight: 600, color: 'var(--dim)' }}>
                Recortes diretos por orçamento:
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 20px' }}>
                {groups.map((g) => (
                  <Link
                    key={g.from}
                    href={`/melhor-pc-gamer/${budgetSlug(g.from)}`}
                    style={{ fontSize: 14.5, fontWeight: 600, color: 'var(--text)' }}
                  >
                    até {fmtBudget(g.from)}{' '}
                    <span className="mono" style={{ fontSize: 13, color: 'var(--dim)', fontWeight: 500 }}>
                      ({Math.round(g.pick.avg_fps)} FPS · 1080p)
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* ============ PLANO 2 (--bg-1): BANCADA DE FERRAMENTAS SEM CARD-SOUP ============ */}
      <section className="plane-band-alt">
        <div
          className="monograph-wrap"
          style={{
            paddingTop: 'clamp(48px, 6vw, 80px)',
            paddingBottom: 'clamp(48px, 6vw, 80px)',
          }}
        >
          <div data-reveal style={{ marginBottom: 32 }}>
            <h2
              className="disp"
              style={{
                fontWeight: 700,
                fontSize: 'clamp(26px, 3.3vw, 38px)',
                lineHeight: 1.08,
                margin: 0,
                color: 'var(--strong)',
              }}
            >
              Monte do zero, troque uma peça ou teste no laboratório
            </h2>
            <p style={{ fontSize: 16, color: 'var(--dim)', margin: '10px 0 0', maxWidth: '58ch' }}>
              Todas as ferramentas compartilham o mesmo catálogo, as mesmas cotas físicas de gabinete em milímetros e a mesma base de FPS em 1080p, 1440p e 4K.
            </p>
          </div>

          {/* Duas bancadas principais divididas por fio arquitetural */}
          <div className="workbench-split" data-reveal>
            <Link
              href={builderCard.href}
              className="workbench-pane"
              data-umami-event={builderCard.umamiEvent}
            >
              <h3 className="disp" style={{ fontSize: 'clamp(22px, 2.4vw, 28px)', margin: 0, color: 'var(--strong)' }}>
                {builderCard.title}
              </h3>
              <p style={{ fontSize: 15.5, lineHeight: 1.58, color: 'var(--dim)', margin: 0, maxWidth: '48ch' }}>
                {builderCard.description}
              </p>
              <div className="mono" style={{ fontSize: 13, color: 'var(--fresh)' }}>
                Soquete · DDR · Folga de GPU/cooler em mm · Carga da fonte em watts
              </div>
              <span className="workbench-action">{builderCard.cta} →</span>
            </Link>

            <Link
              href={upgradeCard.href}
              className="workbench-pane"
              data-umami-event={upgradeCard.umamiEvent}
            >
              <h3 className="disp" style={{ fontSize: 'clamp(22px, 2.4vw, 28px)', margin: 0, color: 'var(--strong)' }}>
                {upgradeCard.title}
              </h3>
              <p style={{ fontSize: 15.5, lineHeight: 1.58, color: 'var(--dim)', margin: 0, maxWidth: '48ch' }}>
                {upgradeCard.description}
              </p>
              <div className="mono" style={{ fontSize: 13, color: 'var(--accent-2)' }}>
                Ganho relativo (%) · R$ por +1 FPS ganho · 1080p, 1440p e 4K
              </div>
              <span className="workbench-action">{upgradeCard.cta} →</span>
            </Link>
          </div>

          {/* Diretório aberto dos 5 instrumentos especializados */}
          <div className="instrument-directory" data-stagger style={{ marginTop: 12 }}>
            {directoryTools.map((tool) => (
              <Link
                key={tool.href}
                href={tool.href}
                className="instrument-entry"
                data-umami-event={tool.umamiEvent}
              >
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 }}>
                  <span className="instrument-title">{tool.title}</span>
                </div>
                <p style={{ fontSize: 14.5, lineHeight: 1.55, color: 'var(--dim)', margin: 0 }}>
                  {tool.description}
                </p>
                <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--accent-2)', marginTop: 'auto', paddingTop: 4 }}>
                  {tool.cta}
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* ============ MONITORES: MATRIZ ABERTA DE RESOLUÇÃO × HZ ============ */}
      <section
        className="monograph-wrap"
        style={{
          paddingTop: 'clamp(48px, 6vw, 80px)',
          paddingBottom: 'clamp(48px, 6vw, 80px)',
        }}
      >
        <div
          data-reveal
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            flexWrap: 'wrap',
            gap: 16,
            marginBottom: 24,
          }}
        >
          <div>
            <h2
              className="disp"
              style={{
                fontWeight: 700,
                fontSize: 'clamp(26px, 3.3vw, 38px)',
                lineHeight: 1.08,
                margin: 0,
                color: 'var(--strong)',
              }}
            >
              Qual monitor casa com o FPS do seu PC?
            </h2>
            <p style={{ fontSize: 16, color: 'var(--dim)', margin: '8px 0 0', maxWidth: '56ch' }}>
              Cruze sua placa de vídeo e processador com os seis perfis de tela para não pagar por Hz que o setup não entrega.
            </p>
          </div>
          <Link href="/monitor" className="ts-cta-btn" data-umami-event="home-monitor-cta">
            Abrir calculadora de monitor
          </Link>
        </div>

        <HomeMonitorMatcher profiles={MONITOR_PROFILE_LIST} />
      </section>

      {/* ============ VERTICAIS HABILITADAS POR FLAG (JOGOS STEAM BR & CONTA/ALERTAS) ============ */}
      {(flagged.games || flagged.accounts) && (
        <section className="plane-band-alt">
          <div
            className="monograph-wrap"
            style={{
              paddingTop: 'clamp(44px, 5vw, 72px)',
              paddingBottom: 'clamp(44px, 5vw, 72px)',
              display: 'grid',
              gridTemplateColumns:
                flagged.games && flagged.accounts ? 'repeat(auto-fit, minmax(320px, 1fr))' : '1fr',
              gap: '36px 48px',
            }}
          >
            {flagged.games && (
              <div data-reveal>
                <h2 className="disp" style={{ fontSize: 'clamp(22px, 2.6vw, 30px)', margin: '0 0 10px', color: 'var(--strong)' }}>
                  {flagged.games.title}
                </h2>
                <p style={{ fontSize: 15.5, lineHeight: 1.6, color: 'var(--dim)', margin: '0 0 18px', maxWidth: '52ch' }}>
                  {flagged.games.description}
                </p>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  {flagged.games.links.map((lnk, idx) => (
                    <Link
                      key={lnk.href}
                      href={lnk.href}
                      className={idx === 0 ? 'ts-cta-btn' : 'ts-secondary-btn'}
                      data-umami-event={lnk.umamiEvent}
                    >
                      {lnk.label}
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {flagged.accounts && (
              <div data-reveal>
                <h2 className="disp" style={{ fontSize: 'clamp(22px, 2.6vw, 30px)', margin: '0 0 10px', color: 'var(--strong)' }}>
                  {flagged.accounts.title}
                </h2>
                <p style={{ fontSize: 15.5, lineHeight: 1.6, color: 'var(--dim)', margin: '0 0 18px', maxWidth: '52ch' }}>
                  {flagged.accounts.description}
                </p>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  {flagged.accounts.links.map((lnk, idx) => (
                    <Link
                      key={lnk.href}
                      href={lnk.href}
                      className={idx === 0 ? 'ts-cta-btn' : 'ts-secondary-btn'}
                      data-umami-event={lnk.umamiEvent}
                    >
                      {lnk.label}
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ============ METODOLOGIA, DADOS ABERTOS E INDEPENDÊNCIA (COLUNAS ABERTAS) ============ */}
      <section
        className="monograph-wrap"
        style={{
          paddingTop: 'clamp(48px, 6vw, 80px)',
          paddingBottom: 'clamp(24px, 4vw, 40px)',
        }}
      >
        <div data-reveal style={{ marginBottom: 24 }}>
          <h2
            className="disp"
            style={{
              fontWeight: 700,
              fontSize: 'clamp(24px, 3vw, 34px)',
              lineHeight: 1.1,
              margin: 0,
              color: 'var(--strong)',
            }}
          >
            Como medimos — sem chute nem ranking comprado
          </h2>
        </div>

        <div className="provenance-columns" data-stagger>
          {TRUST_CARDS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              data-umami-event={item.umamiEvent}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                color: 'var(--text)',
                textDecoration: 'none',
              }}
            >
              <h3 className="disp" style={{ fontSize: 18.5, margin: 0, color: 'var(--strong)' }}>
                {item.title}
              </h3>
              <p style={{ fontSize: 14.5, lineHeight: 1.58, color: 'var(--dim)', margin: 0 }}>
                {item.description}
              </p>
              <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--accent-2)', marginTop: 'auto', paddingTop: 4 }}>
                {item.cta}
              </span>
            </Link>
          ))}
        </div>
      </section>

      <div className="monograph-wrap">
        <Patrocinado placement="home" />
        <AdSlot client={ads?.client} slot={ads?.slots.home_meio} />
      </div>
    </main>
  )
}
