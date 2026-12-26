import type { Metadata } from 'next'
import Link from 'next/link'
import {
  getLiveBestOffer,
  getLiveBuilds,
  getLiveInterior,
  getLiveProduct,
} from '@/lib/live-server'
import HeroGabinete from '@/components/home/HeroGabinete'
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
  type HomeCardItem,
  type HomeFlaggedModules,
  type OfferLike,
} from '@/lib/home-config'

export const revalidate = 300  // ISR: regenera a landing a cada 5 minutos

export const metadata: Metadata = {
  title: 'Rei do FPS — O PC com mais FPS pelo seu dinheiro',
  description: 'Diga o orçamento: montamos a build, conferimos se cabe, calculamos o fluxo de ar e mostramos o FPS em 3D, com a margem de erro de cada número. Recalculado todo dia.',
  alternates: { canonical: 'https://reidofps.com.br' },
  openGraph: {
    title: 'Rei do FPS — Melhor build gamer para o seu orçamento',
    description: 'Compare builds gamer por custo/FPS para o mercado brasileiro. Estimativas de FPS com fonte pública e banda de confiança.',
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

function FreshnessPill({ meta }: { meta: BuildPriceMeta }) {
  return (
    <span className={`mono ${meta.isSample ? 'home-pill-sample' : 'home-pill-fresh'}`}>
      {meta.storeLabel ? `${meta.storeLabel} · ${meta.freshnessLabel}` : meta.freshnessLabel}
    </span>
  )
}

function HomeFeatureCard({ card, prominent = false }: { card: HomeCardItem; prominent?: boolean }) {
  return (
    <Link
      href={card.href}
      className={`hovcard home-panel-card ${prominent ? 'home-panel-card-accent' : ''}`}
      data-umami-event={card.umamiEvent}
    >
      <span
        className="mono"
        style={{
          fontSize: 11,
          fontWeight: 600,
          letterSpacing: prominent ? '.06em' : '.05em',
          textTransform: 'uppercase',
          color: prominent ? 'var(--accent-2)' : 'var(--dim2)',
        }}
      >
        {card.eyebrow}
      </span>
      <h3 className="disp" style={{ fontSize: prominent ? 20 : 17, margin: 0, color: 'var(--strong)' }}>
        {card.title}
      </h3>
      <p style={{ fontSize: prominent ? 14 : 13.5, lineHeight: 1.55, color: 'var(--dim)', margin: 0 }}>
        {card.description}
      </p>
      <span className="home-card-cta">{card.cta} →</span>
    </Link>
  )
}

type FlaggedBoxData = NonNullable<HomeFlaggedModules['games']> | NonNullable<HomeFlaggedModules['accounts']>

function FlaggedModuleBox({ mod }: { mod: FlaggedBoxData }) {
  return (
    <div className="home-flagged-box">
      <div className="home-eyebrow">{mod.eyebrow}</div>
      <h2 className="disp" style={{ fontWeight: 700, fontSize: 'clamp(21px,2.9vw,28px)', margin: '0 0 8px', color: 'var(--strong)' }}>
        {mod.title}
      </h2>
      <p style={{ fontSize: 14.5, lineHeight: 1.6, color: 'var(--dim)', maxWidth: 680, margin: '0 0 18px' }}>
        {mod.description}
      </p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {mod.links.map((lnk, idx) => (
          <Link
            key={lnk.href}
            href={lnk.href}
            className="btn"
            data-umami-event={lnk.umamiEvent}
            style={
              idx === 0
                ? { background: 'var(--accent)', color: 'var(--accent-ink)', fontWeight: 600, fontSize: 14, padding: '11px 18px', borderRadius: 8 }
                : { border: '1px solid var(--line)', background: 'var(--bg-1)', color: 'var(--text)', fontWeight: 500, fontSize: 13.5, padding: '10px 16px', borderRadius: 8 }
            }
          >
            {lnk.label} →
          </Link>
        ))}
      </div>
    </div>
  )
}

export default async function HomePage() {
  const ads = adsConfig()
  const flagged = getFlaggedHomeModules({
    gamesEnabled: isGamesVerticalEnabled(),
    accountsEnabled: isAccountsEnabled(),
  })

  const builds = (await getLiveBuilds()) ?? (await getMockRepository().builds.getAll())
  // Exclui faixas sem preço/FPS real (ex.: R$ 0 / R$ 0,00/FPS) até terem oferta válida
  const validBuilds = builds
    .filter((b) => !b.is_rei_absoluto && b.total_price_brl > 0 && b.avg_fps > 0 && b.rs_per_fps > 0)
    .sort((a, b) => a.total_price_brl - b.total_price_brl)

  // Herói = o melhor custo/FPS de hoje (o Rei de referência do site)
  const hero = [...validBuilds].sort((a, b) => a.rs_per_fps - b.rs_per_fps)[0] ?? validBuilds[0]
  const bestSlug = hero?.slug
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
  // atalhos de orçamento: só os que têm página (a canónica do grupo)
  const quick = [5000, 7000, 11000, 20000]
    .map((v) => ({ v, g: groups.find((g) => v >= g.from && v <= g.to) }))
    .filter((x): x is { v: number; g: (typeof groups)[number] } => !!x.g)
  const heroMeta = hero ? buildMeta[hero.slug] : null

  const chip: React.CSSProperties = {
    display: 'inline-flex', alignItems: 'center', fontSize: 14, fontWeight: 600, padding: '9px 14px', borderRadius: 99,
    border: '1px solid var(--line)', background: 'color-mix(in srgb, var(--card) 80%, transparent)', color: 'var(--text)',
  }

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

      {/* ============ HERÓI: o gabinete do Rei (túnel de vento 3D) é o protagonista ============ */}
      <section className="hero-grid home-hero" style={{ position: 'relative', overflow: 'hidden', alignItems: 'center' }}>
        <div style={{ position: 'relative', minWidth: 0, zIndex: 1 }}>
          {hero && heroMeta?.gpu && (
            <Link href={`/build/${hero.slug}`} className="rv" style={{
              display: 'inline-flex', gap: 8, alignItems: 'center', fontSize: 13, color: 'var(--dim)', marginBottom: 20,
              border: '1px solid var(--accent-dim)', borderRadius: 99, padding: '5px 12px', background: 'var(--accent-soft)',
            }}>
              <span style={{ color: 'var(--accent)' }}>♛</span> Rei do custo/FPS hoje: <strong style={{ color: 'var(--text)' }}>{heroMeta.gpu}</strong>
            </Link>
          )}
          <h1 className="disp rv" style={{ fontWeight: 700, fontSize: 'clamp(36px,5.6vw,60px)', lineHeight: 1.04, letterSpacing: '-1px', margin: 0, color: 'var(--strong)', animationDelay: '.08s' }}>
            O PC com mais FPS pelo seu dinheiro.
          </h1>
          <p className="rv" style={{ fontSize: 'clamp(15px,2vw,17.5px)', lineHeight: 1.6, color: 'var(--dim)', maxWidth: 530, margin: '20px 0 26px', animationDelay: '.14s' }}>
            Informe quanto quer gastar: montamos a build, conferimos se cada peça cabe no gabinete, simulamos o fluxo
            de ar em 3D e mostramos o FPS estimado por resolução com a margem de erro de cada número.
          </p>

          {quick.length > 0 && (
            <div className="rv" style={{ animationDelay: '.2s' }}>
              <div style={{ fontSize: 13, color: 'var(--dim2)', marginBottom: 10 }}>Quanto quer gastar?</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 22 }}>
                {quick.map(({ v, g }) => (
                  <Link key={v} href={`/melhor-pc-gamer/${budgetSlug(g.from)}`} className="hovcard" style={chip}
                    data-umami-event="home-orcamento">até R$ {v / 1000} mil</Link>
                ))}
                <Link href="/wizard" style={{ ...chip, color: 'var(--accent-2)', borderStyle: 'dashed' }}>outro valor →</Link>
              </div>
            </div>
          )}

          <div className="rv" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', animationDelay: '.26s' }}>
            <Link className="btn" href="/wizard" style={{ background: 'var(--accent)', color: 'var(--accent-ink)', fontWeight: 600, fontSize: 15, padding: '13px 22px', borderRadius: 8, boxShadow: 'var(--shadow-sm)' }}>
              Montar com os meus jogos →
            </Link>
            <Link className="btn" href="/montar" data-umami-event="home-hero-montar" style={{ border: '1px solid var(--accent-dim)', background: 'var(--accent-soft)', color: 'var(--strong)', fontWeight: 600, fontSize: 14, padding: '12px 18px', borderRadius: 8 }}>
              Montar peça por peça
            </Link>
            <Link className="btn" href="/como-medimos" style={{ border: '1px solid var(--line)', background: 'transparent', color: 'var(--text)', fontSize: 14, padding: '12px 18px', borderRadius: 8 }}>
              Como medimos
            </Link>
          </div>
          <div className="rv proof-strip mono" style={{ marginTop: 22, animationDelay: '.32s', maxWidth: 580 }}>
            <span>✓ Fonte: Tom&apos;s Hardware (anchor+scale)</span>
            <span>· margem ±15–20%</span>
            <span>· ranking recalculado todo dia</span>
          </div>
        </div>

        {/* direita — o gabinete do Rei (túnel de vento 3D) + ficha do Rei logo abaixo */}
        {hero && (
          <div className="hero-panel home-visual" style={{ position: 'relative', minWidth: 0 }}>
            <div aria-hidden className="home-glow" />
            {interior
              ? <HeroGabinete components={comps(hero)} interior={interior} />
              : <div style={{ aspectRatio: '1 / 0.82' }} />}
            <Link href={`/build/${hero.slug}`} className="home-card hovcard" data-umami-event="home-rei-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent-2)', letterSpacing: '.03em' }}>
                  ♛ O REI · {(TIER_LABEL[hero.tier] ?? hero.tier).toUpperCase()}
                </span>
                {heroMeta && <FreshnessPill meta={heroMeta.priceMeta} />}
              </div>
              <div style={{ fontWeight: 600, fontSize: 15, color: 'var(--strong)', margin: '8px 0 10px' }}>
                {heroMeta?.cpu ? `${heroMeta.cpu} + ${heroMeta.gpu}` : hero.title}
              </div>
              <div className="mono" style={{ fontSize: 30, fontWeight: 600, lineHeight: 1, color: 'var(--accent)' }}>
                {fmtCpf(hero.rs_per_fps)}<span style={{ fontSize: 13, color: 'var(--dim)' }}> /FPS · 1080p</span>
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', marginTop: 10, fontSize: 13, color: 'var(--dim)', flexWrap: 'wrap' }}>
                <span className="mono" style={{ color: 'var(--text)', fontWeight: 600 }}>{fmtR(hero.total_price_brl)}</span>
                <span>·</span>
                <span><span className="mono" style={{ color: 'var(--text)' }}>{Math.round(hero.avg_fps)}</span> FPS médios · 1080p</span>
                <span style={{ flex: 1 }} />
                <span style={{ color: 'var(--accent-2)', fontWeight: 600 }}>ver build →</span>
              </div>
            </Link>
          </div>
        )}
      </section>

      {/* ============ 01 · O REI DE CADA FAIXA + POR ORÇAMENTO (o coração) ============ */}
      {(validBuilds.length > 0 || groups.length > 0) && (
        <section id="challengers" className="home-section">
          {validBuilds.length > 0 && (
            <>
              <div className="home-section-head">
                <div>
                  <div className="home-eyebrow">01 · Builds por faixa</div>
                  <h2 className="disp" style={{ fontWeight: 700, fontSize: 'clamp(24px,3.2vw,32px)', margin: 0, color: 'var(--strong)' }}>
                    O Rei de cada faixa
                  </h2>
                  <p className="home-subtitle">
                    A combinação compatível que entrega mais FPS por real em cada patamar de investimento, medida em 1080p.
                  </p>
                </div>
                <Link href="/melhor-pc-gamer" style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--accent-2)' }}>
                  comparar todas as faixas →
                </Link>
              </div>

              <div className="stag" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(225px,1fr))', gap: 16 }}>
                {validBuilds.map((b) => {
                  const best = b.slug === bestSlug
                  const meta = buildMeta[b.slug]
                  return (
                    <Link
                      key={b.slug}
                      href={`/build/${b.slug}`}
                      className={`hovcard rv home-panel-card ${best ? 'home-panel-card-accent' : ''}`}
                    >
                      {best && (
                        <div style={{ position: 'absolute', top: -10, left: 18, background: 'var(--accent)', color: 'var(--accent-ink)', fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 99 }}>
                          ♛ melhor custo/FPS
                        </div>
                      )}
                      <span className="mono" style={{ fontSize: 12, fontWeight: 600, color: 'var(--dim)' }}>
                        {TIER_LABEL[b.tier] ?? b.tier}
                      </span>
                      <span style={{ fontWeight: 600, fontSize: 16, color: 'var(--strong)', minHeight: 44 }}>
                        {meta?.gpu ? (
                          <>
                            {meta.gpu}
                            <span style={{ display: 'block', fontSize: 13, fontWeight: 400, color: 'var(--dim)', marginTop: 2 }}>
                              {meta.cpu}
                            </span>
                          </>
                        ) : b.title}
                      </span>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginTop: 6 }}>
                        <span className="mono" style={{ fontSize: 30, fontWeight: 700, lineHeight: 1, color: 'var(--accent)' }}>
                          {Math.round(b.avg_fps)}
                        </span>
                        <span style={{ fontSize: 13, color: 'var(--dim)' }}>FPS médios · 1080p</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 10, paddingTop: 12, borderTop: '1px solid var(--line2)', fontSize: 13, gap: 8 }}>
                        <span className="mono" style={{ color: 'var(--strong)', fontWeight: 600 }}>{fmtR(b.total_price_brl)}</span>
                        <span className="mono" style={{ color: 'var(--dim)' }}>{fmtCpf(b.rs_per_fps)}/FPS · 1080p</span>
                      </div>
                      {meta && (
                        <div style={{ marginTop: 4 }}>
                          <FreshnessPill meta={meta.priceMeta} />
                        </div>
                      )}
                    </Link>
                  )
                })}
              </div>
            </>
          )}

          {groups.length > 0 && (
            <div style={{ marginTop: validBuilds.length > 0 ? 32 : 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
                <h3 className="disp" style={{ fontWeight: 700, fontSize: 'clamp(18px,2.4vw,22px)', margin: 0, color: 'var(--strong)' }}>
                  Melhor PC por orçamento
                </h3>
                <Link href="/melhor-pc-gamer" style={{ fontSize: 13, color: 'var(--accent-2)' }}>ver a lista completa →</Link>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {groups.map((g) => (
                  <Link
                    key={g.from}
                    href={`/melhor-pc-gamer/${budgetSlug(g.from)}`}
                    className="hovcard"
                    style={{ ...chip, fontWeight: 500, fontSize: 13.5 }}
                  >
                    até {fmtBudget(g.from)}
                    <span className="mono" style={{ color: 'var(--dim)', marginLeft: 8 }}>
                      {Math.round(g.pick.avg_fps)} FPS · 1080p
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* ============ 02 · FERRAMENTAS: MONTAR, UPGRADE, PEÇAS + ESPECIALIZADAS ============ */}
      <section className="home-section">
        <div className="home-section-head">
          <div>
            <div className="home-eyebrow">02 · Ferramentas de decisão</div>
            <h2 className="disp" style={{ fontWeight: 700, fontSize: 'clamp(24px,3.2vw,32px)', margin: 0, color: 'var(--strong)' }}>
              Monte, faça upgrade ou compare peça por peça
            </h2>
            <p className="home-subtitle">
              Todas as ferramentas usam o mesmo catálogo, as mesmas medidas físicas de gabinete e a mesma base de FPS por resolução.
            </p>
          </div>
        </div>

        <div className="home-tools-primary stag">
          {PRIMARY_TOOL_CARDS.map((card) => (
            <HomeFeatureCard key={card.href} card={card} prominent />
          ))}
        </div>

        <div className="home-tools-secondary">
          {SPECIALIZED_TOOL_CARDS.map((card) => (
            <HomeFeatureCard key={card.href} card={card} />
          ))}
        </div>
      </section>

      {/* ============ 03 · VERTICAL DE MONITORES (/monitor + 6 PERFIS) ============ */}
      <section className="home-section">
        <div className="home-section-head">
          <div>
            <div className="home-eyebrow">03 · Vertical de Monitores</div>
            <h2 className="disp" style={{ fontWeight: 700, fontSize: 'clamp(24px,3.2vw,32px)', margin: 0, color: 'var(--strong)' }}>
              Qual monitor casa com o FPS do seu PC?
            </h2>
            <p className="home-subtitle">
              Informe GPU e CPU para estimar seu FPS em 1080p, 1440p e 4K e escolher entre os 6 perfis de tela sem pagar por Hz que o setup não entrega.
            </p>
          </div>
          <Link
            href="/monitor"
            className="btn"
            data-umami-event="home-monitor-cta"
            style={{
              background: 'var(--accent)', color: 'var(--accent-ink)', fontWeight: 600,
              fontSize: 14, padding: '11px 18px', borderRadius: 8, boxShadow: 'var(--shadow-sm)',
            }}
          >
            Abrir calculadora de monitor →
          </Link>
        </div>

        <div className="home-monitor-grid">
          {MONITOR_PROFILE_LIST.map((profile) => (
            <Link
              key={profile.key}
              href={`/monitor?perfil=${profile.key}`}
              className="hovcard home-panel-card"
              data-umami-event="home-monitor-perfil"
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent)' }}>
                  {profile.resolution.toUpperCase()}
                </span>
                <span className="mono" style={{ fontSize: 11.5, color: 'var(--dim)', padding: '2px 8px', borderRadius: 99, border: '1px solid var(--line)' }}>
                  {profile.hzRange}
                </span>
              </div>
              <div style={{ fontWeight: 600, fontSize: 15.5, color: 'var(--strong)' }}>
                {profile.title}
              </div>
              <div style={{ fontSize: 13, lineHeight: 1.5, color: 'var(--dim)' }}>
                <div><strong style={{ color: 'var(--text)' }}>Tamanho:</strong> {profile.idealSize}</div>
                <div><strong style={{ color: 'var(--text)' }}>Painel:</strong> {profile.panelTip}</div>
              </div>
              <span className="home-card-cta">Ver guia e testar meu setup →</span>
            </Link>
          ))}
        </div>
      </section>

      {/* ============ 04 · VERTICAIS EM ROLLOUT (SOMENTE QUANDO AS FLAGS ESTÃO LIGADAS) ============ */}
      {(flagged.games || flagged.accounts) && (
        <section className="home-section">
          <div style={{ display: 'grid', gap: 18 }}>
            {flagged.games && <FlaggedModuleBox mod={flagged.games} />}
            {flagged.accounts && <FlaggedModuleBox mod={flagged.accounts} />}
          </div>
        </section>
      )}

      {/* ============ CAMADA DE CONFIANÇA: COMO MEDIMOS, SOBRE, DADOS E COMUNIDADE ============ */}
      <section className="home-section">
        <div className="home-section-head">
          <div>
            <div className="home-eyebrow">Transparência e Lastro</div>
            <h2 className="disp" style={{ fontWeight: 700, fontSize: 'clamp(22px,2.8vw,28px)', margin: 0, color: 'var(--strong)' }}>
              Como a gente trabalha — sem chute nem ranking comprado
            </h2>
          </div>
        </div>

        <div className="home-trust-grid">
          {TRUST_CARDS.map((card) => (
            <HomeFeatureCard key={card.href} card={card} />
          ))}
        </div>
      </section>

      {/* espaço patrocinado e anúncio: depois das builds e ferramentas, nunca no meio do ranking */}
      <div style={{ padding: '0 clamp(16px,4vw,40px)' }}>
        <Patrocinado placement="home" />
        <AdSlot client={ads?.client} slot={ads?.slots.home_meio} />
      </div>
    </main>
  )
}
