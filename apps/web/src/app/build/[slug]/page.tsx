import Link from 'next/link'
import { notFound } from 'next/navigation'
import {
  getLiveBuilds,
  getLiveFpsByBuild,
  checkLiveCompatibility,
  getLiveProduct,
  getLiveBestOffer,
  getLiveInterior,
  getLiveCases,
} from '@/lib/live-server'
import type { LiveProduct } from '@/lib/live-server'
import GabineteVivoLive from '@/components/interior/GabineteVivoLive'
import MonitorRecommendation from '@/components/MonitorRecommendation'
import { REFERENCE_GAMES } from '@/lib/metrics'
import type { BuildComponents } from '@/lib/repositories/types'
import { gameLabel, partSpecsSummary } from '@/lib/labels'

export const revalidate = 3600  // ISR: renderiza na 1a request, cacheia por 1h

const VALID_RES = ['1080p', '1440p', '4k'] as const
type Res = (typeof VALID_RES)[number]

interface PageProps {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ res?: string }>
}

import { TIER_LABEL as TIER_LABEL_BY_KEY } from '@/lib/tiers'
import AdSlot from '@/components/ads/AdSlot'
import Patrocinado from '@/components/ads/Patrocinado'
import { adsConfig } from '@/lib/ads'
import { isGamesVerticalEnabled } from '@/lib/games/config'
import { CROWNED_BUILD_MAP } from '@/lib/games/verdict'
const TIER_LABEL: Record<string, string> = TIER_LABEL_BY_KEY

const fmtR = (v: number) => 'R$ ' + Math.round(v).toLocaleString('pt-BR')
const fmtCpf = (v: number) => 'R$ ' + v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const SLOTS: Array<{ key: keyof BuildComponents; slot: string; label: string }> = [
  { key: 'cpu_id', slot: 'cpu', label: 'Processador' },
  { key: 'motherboard_id', slot: 'motherboard', label: 'Placa-mãe' },
  { key: 'ram_id', slot: 'ram', label: 'Memória RAM' },
  { key: 'gpu_id', slot: 'gpu', label: 'Placa de vídeo' },
  { key: 'storage_id', slot: 'storage', label: 'Armazenamento' },
  { key: 'psu_id', slot: 'psu', label: 'Fonte' },
  { key: 'case_id', slot: 'case', label: 'Gabinete' },
  { key: 'cooler_id', slot: 'cooler', label: 'Cooler' },
]


const SITE = 'https://reidofps.com.br'

export async function generateMetadata(props: PageProps) {
  const params = await props.params
  const builds = await getLiveBuilds()
  const build = builds?.find((b) => b.slug === params.slug)
  if (!build) return { title: 'Build | Rei do FPS' }
  const tierLabel = TIER_LABEL[build.tier] ?? build.tier
  return {
    title: `${build.title} — ${tierLabel} | Rei do FPS`,
    description:
      build.subtitle ||
      `Build gamer ${tierLabel} com melhor custo/FPS. ${build.description || 'Componentes compatíveis, FPS estimado com fonte.'}`,
    alternates: { canonical: `${SITE}/build/${params.slug}` },
    openGraph: {
      title: `${build.title} — Rei do FPS`,
      description: build.subtitle || `Build ${tierLabel} com melhor custo/FPS`,
      url: `${SITE}/build/${params.slug}`,
    },
  }
}

export default async function BuildDetailPage(props: PageProps) {
  const [params, searchParams] = await Promise.all([props.params, props.searchParams])
  const ads = adsConfig()
  const gamesEnabled = isGamesVerticalEnabled()
  const builds = await getLiveBuilds()
  const build = builds?.find((b) => b.slug === params.slug)
  if (!build) notFound()

  const res: Res = VALID_RES.includes(searchParams.res as Res) ? (searchParams.res as Res) : '1080p'

  const components = build.components as unknown as Record<string, number>

  const [fps1080, fps1440, fps4k, compatRaw, interior, caseOptions, cpfs, slotData] = await Promise.all([
    getLiveFpsByBuild(build.components.cpu_id, build.components.gpu_id, '1080p'),
    getLiveFpsByBuild(build.components.cpu_id, build.components.gpu_id, '1440p'),
    getLiveFpsByBuild(build.components.cpu_id, build.components.gpu_id, '4k'),
    checkLiveCompatibility(components),
    getLiveInterior(components),
    getLiveCases(),
    Promise.resolve((builds ?? []).map((b) => ({ slug: b.slug, cpf: b.rs_per_fps, absoluto: b.is_rei_absoluto }))),
    Promise.all(
      SLOTS.map(async ({ key, slot, label }) => {
        const productId = build.components[key]
        const product = await getLiveProduct(productId)
        const offer = product ? await getLiveBestOffer(productId) : null
        return { slot, label, product, offer }
      }),
    ),
  ])
  const fpsByRes = { '1080p': fps1080, '1440p': fps1440, '4k': fps4k }
  const fpsEstimates = fpsByRes[res]

  const compat = compatRaw ?? { errors: [], warnings: [], clearances: {}, checks: [], airflow: [] }
  const products: Record<string, LiveProduct | null> = Object.fromEntries(slotData.map((s) => [s.slot, s.product]))
  // oferta por peça p/ a ficha do viewer (tocar na peça → preço + link)
  const viewerOffers: Record<string, { id: number; price_brl: number; demo: boolean }> = Object.fromEntries(
    slotData.filter((s) => s.offer).map((s) => [s.slot, {
      id: s.offer!.id, price_brl: s.offer!.price_brl,
      demo: s.offer!.merchant.name.toLowerCase().includes('amostra'),
    }]),
  )

  // custo/FPS desta build + o Rei da arena
  const mine = cpfs.find((c) => c.slug === build.slug)?.cpf ?? 0
  const contenders = cpfs.filter((c) => c.cpf > 0 && !c.absoluto)
  const rei = contenders.length ? contenders.reduce((a, b) => (a.cpf <= b.cpf ? a : b)) : null
  const souORei = rei?.slug === build.slug
  const reiBuild = rei ? builds?.find((b) => b.slug === rei.slug) : null
  const avgFps = build.avg_fps

  const checks = compat.checks ?? []
  const allOk = compat.errors.length === 0 && compat.warnings.length === 0
  const statusTone = (st: string) =>
    st === 'ok' || st === 'pass'
      ? { icon: '✓', color: 'var(--fresh)' }
      : st.startsWith('warn')
        ? { icon: '⚠', color: 'var(--warn)' }
        : { icon: '✕', color: 'var(--danger)' }

  const allDemo = slotData.every((e) => !e.offer || e.offer.merchant.name.toLowerCase().includes('amostra'))
  const realOffers = slotData.filter((e) => e.offer && !e.offer.merchant.name.toLowerCase().includes('amostra'))
  const primaryOffers = [
    realOffers.find((e) => e.slot === 'gpu'),
    realOffers.find((e) => e.slot === 'cpu'),
    ...realOffers.filter((e) => e.slot !== 'gpu' && e.slot !== 'cpu'),
  ].filter((e): e is (typeof slotData)[number] => Boolean(e)).slice(0, 2)
  const topOffer = primaryOffers[0] ?? null
  const avgBand = fpsEstimates.length
    ? Math.round(fpsEstimates.reduce((a, e) => a + e.confidence_band_pct, 0) / fpsEstimates.length)
    : 15
  const updatedLabel = (() => {
    const raw = build.crowned_at || build.updated_at
    if (!raw) return 'recalculado diariamente'
    const d = new Date(raw)
    return Number.isNaN(d.getTime())
      ? 'recalculado diariamente'
      : `coleta ${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })}`
  })()


  const hasRealOffers = !allDemo && build.total_price_brl > 0

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      ...(hasRealOffers ? [{
        '@type': 'Product',
        name: build.title,
        description: build.subtitle || `Build gamer ${TIER_LABEL[build.tier] ?? build.tier}`,
        offers: {
          '@type': 'Offer',
          price: Math.round(build.total_price_brl),
          priceCurrency: 'BRL',
          availability: 'https://schema.org/InStock',
          url: `${SITE}/build/${build.slug}`,
        },
      }] : []),
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Início', item: SITE },
          { '@type': 'ListItem', position: 2, name: 'Builds curadas', item: `${SITE}/#challengers` },
          { '@type': 'ListItem', position: 3, name: build.title },
        ],
      },
    ],
  }

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
    <main className={topOffer ? 'has-mobile-cta' : undefined} style={{ padding: '24px clamp(16px,4vw,40px) 0' }}>
      <Link href="/#challengers" className="navlink" style={{ fontSize: 12, color: 'var(--dim2)' }}>
        ← voltar às builds
      </Link>

      {/* header editorial */}
      <header style={{ margin: '18px 0 18px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 11.5, fontWeight: 600, letterSpacing: '.05em', color: 'var(--dim)' }}>
          {souORei && (
            <span style={{ background: 'var(--accent)', color: 'var(--accent-ink)', padding: '3px 10px', borderRadius: 99, letterSpacing: '.06em' }}>♛ O REI</span>
          )}
          {build.is_rei_absoluto && (
            <span style={{ border: '1px solid var(--accent-dim)', color: 'var(--accent-2)', padding: '3px 10px', borderRadius: 99, letterSpacing: '.06em' }}>♛ REI ABSOLUTO</span>
          )}
          <span>{TIER_LABEL[build.tier] ?? build.tier}</span>
          <span style={{ color: 'var(--dim2)' }}>·</span>
          <span>custo-benefício</span>
        </div>
        <h1 className="disp" style={{ fontWeight: 700, fontSize: 'clamp(30px,4.5vw,44px)', letterSpacing: '-.8px', margin: '10px 0 6px', color: 'var(--strong)' }}>
          {build.title}
        </h1>
        <p style={{ fontSize: 15, color: 'var(--dim)', margin: 0, maxWidth: 560 }}>{build.subtitle}</p>
      </header>

      {/* Barra rápida de navegação interna + abertura direta no Montador 3D */}
      <nav aria-label="Seções desta build" className="page-jump-bar" style={{ marginBottom: 22 }}>
        <a href="#visao-geral" className="page-jump-pill">♛ Visão Geral & 3D</a>
        <a href="#fps-build" className="page-jump-pill">FPS por Jogo ({res})</a>
        <a href="#pecas-build" className="page-jump-pill">Peças & Ofertas ({slotData.filter((s) => s.product).length})</a>
        <span style={{ flex: 1 }} />
        <Link
          href={`/montar?${Object.entries(components).filter(([, v]) => Boolean(v)).map(([k, v]) => `${k.replace(/_id$/, '')}=${v}`).join('&')}`}
          className="mono"
          style={{
            fontSize: 12,
            fontWeight: 700,
            padding: '6px 12px',
            borderRadius: 8,
            border: '1px solid var(--accent-dim)',
            background: 'var(--accent-soft)',
            color: 'var(--accent-2)',
            textDecoration: 'none',
          }}
        >
          Personalizar no Montador 3D →
        </Link>
      </nav>

      {/* ── grid principal: métricas à esquerda · GABINETE VIVO em destaque à direita ── */}
      <div id="visao-geral" className="build-grid" style={{ gap: 'clamp(18px,3vw,30px)', alignItems: 'start', scrollMarginTop: 84 }}>
        {/* esquerda */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* NÚMERO-HERÓI + CTA DE OFERTA SEM FRICÇÃO + PROVA ACIMA DA DOBRA */}
          <div className="rv" style={{ background: 'var(--card)', border: '1px solid var(--accent-dim)', borderRadius: 14, padding: '20px 22px', boxShadow: 'var(--shadow-sm)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
              <span className="mono" style={{ fontSize: 11, fontWeight: 600, letterSpacing: '.06em', color: 'var(--accent-2)' }}>
                CUSTO POR FPS · 1080P
              </span>
              <span className="mono" style={{ fontSize: 11, color: 'var(--dim2)' }}>
                ±{avgBand}% margem
              </span>
            </div>

            <div className="mono metric" style={{ fontSize: 'clamp(42px,8vw,58px)', fontWeight: 700, lineHeight: 1, letterSpacing: '-2px', color: 'var(--accent)' }}>
              {mine > 0 ? fmtCpf(mine) : '—'}
              <span style={{ fontSize: 17, fontWeight: 500, color: 'var(--dim)', letterSpacing: 0 }}> /FPS</span>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 18px', alignItems: 'baseline', marginTop: 12 }}>
              <span className="mono" style={{ fontSize: 'clamp(22px,4vw,26px)', fontWeight: 700, color: 'var(--strong)' }}>
                {build.total_price_brl > 0 ? fmtR(build.total_price_brl) : '—'}
              </span>
              {avgFps > 0 && (
                <span className="mono" style={{ fontSize: 13, color: 'var(--dim)' }}>
                  {Math.round(avgFps)} FPS médios (1080p)
                </span>
              )}
            </div>

            {/* Prova & Confiança visível sem scroll */}
            <div className="proof-strip mono" style={{ marginTop: 14 }}>
              <span>✓ Fonte: Tom&apos;s Hardware (anchor+scale)</span>
              <span>· {updatedLabel}</span>
              <span>· margem ±{avgBand}%</span>
            </div>

            {/* CTA de oferta real acima da dobra (KaBuM / Terabyte / Mercado Livre) */}
            {primaryOffers.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 14 }}>
                {primaryOffers.map((item, idx) => (
                  <a
                    key={item.slot}
                    data-umami-event="hero-comprar"
                    href={`/go/${item.offer!.id}?utm_source=build&utm_medium=hero&utm_campaign=${build.slug}`}
                    className="btn"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: idx === 0 ? '12px 16px' : '10px 14px',
                      borderRadius: 10,
                      background: idx === 0 ? 'var(--accent)' : 'var(--bg-2)',
                      color: idx === 0 ? 'var(--accent-ink)' : 'var(--strong)',
                      border: idx === 0 ? '1px solid var(--accent)' : '1px solid var(--line)',
                      textDecoration: 'none',
                    }}
                  >
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 10.5, fontWeight: 700, opacity: idx === 0 ? 0.8 : 0.65, letterSpacing: '.04em' }}>
                        {item.label.toUpperCase()} · {item.offer!.merchant.name.toUpperCase()}
                      </span>
                      <span style={{ display: 'block', fontSize: 13.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {item.product?.name}
                      </span>
                    </span>
                    <span className="mono" style={{ flex: 'none', fontSize: 14, fontWeight: 700 }}>
                      {fmtR(item.offer!.price_brl)} →
                    </span>
                  </a>
                ))}
                {realOffers.length > primaryOffers.length && (
                  <a href="#pecas-build" style={{ fontSize: 12, color: 'var(--accent-2)', textAlign: 'center', paddingTop: 2 }}>
                    ver todas as {realOffers.length} ofertas reais abaixo ↓
                  </a>
                )}
              </div>
            ) : allDemo ? (
              <div style={{ marginTop: 12, fontSize: 11.5, color: 'var(--dim2)' }}>
                preços de amostra · ofertas reais de loja entram automaticamente na próxima coleta
              </div>
            ) : null}

            {gamesEnabled && (
              <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--line2)' }}>
                <Link
                  href={build.slug in CROWNED_BUILD_MAP ? `/jogos/para-build/${build.slug}` : '/jogos'}
                  data-umami-event="build-ver-jogos"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '10px 14px',
                    borderRadius: 10,
                    border: '1px solid var(--accent-dim)',
                    background: 'var(--accent-soft)',
                    color: 'var(--strong)',
                    fontSize: 13.5,
                    fontWeight: 600,
                    textDecoration: 'none',
                  }}
                >
                  <span>Ver jogos que rodam nesta build</span>
                  <span className="mono" style={{ color: 'var(--accent-2)', fontSize: 12 }}>Steam BR →</span>
                </Link>
              </div>
            )}
          </div>

          {/* esta build vs o Rei */}
          <div className="rv" style={{ background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 12, padding: '20px 24px', animationDelay: '.08s' }}>
            <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '.05em', color: 'var(--accent-2)', marginBottom: 14 }}>
              ♛ ESTA BUILD vs O REI
            </div>
            {souORei ? (
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: 'var(--text)' }}>
                Esta build <strong style={{ color: 'var(--accent-2)' }}>é o Rei da arena</strong> — o melhor custo por FPS entre as builds curadas hoje. O trono se defende no empate: challenger só destrona com vantagem ≥5%.
              </p>
            ) : rei && reiBuild && mine > 0 ? (
              <div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div style={{ border: '1px solid var(--line)', borderRadius: 8, padding: '12px 14px' }}>
                    <div style={{ fontSize: 10, color: 'var(--dim2)', marginBottom: 6 }}>ESTA BUILD</div>
                    <div className="mono" style={{ fontSize: 22, fontWeight: 600, color: 'var(--text)' }}>{fmtCpf(mine)}<span style={{ fontSize: 11, color: 'var(--dim)' }}>/FPS</span></div>
                  </div>
                  <div style={{ border: '1px solid var(--accent-dim)', borderRadius: 8, padding: '12px 14px', background: 'var(--accent-soft)' }}>
                    <div style={{ fontSize: 10, color: 'var(--accent-2)', marginBottom: 6 }}>♛ {reiBuild.title.toUpperCase()}</div>
                    <div className="mono" style={{ fontSize: 22, fontWeight: 600, color: 'var(--accent)' }}>{fmtCpf(rei.cpf)}<span style={{ fontSize: 11, color: 'var(--dim)' }}>/FPS</span></div>
                  </div>
                </div>
                <p style={{ margin: '12px 0 0', fontSize: 11.5, lineHeight: 1.5, color: 'var(--dim)' }}>
                  o Rei entrega {Math.round((mine / rei.cpf - 1) * 100)}% mais FPS por real ·{' '}
                  <Link href={`/build/${rei.slug}`} style={{ color: 'var(--accent-2)' }}>ver o Rei →</Link>
                </p>
              </div>
            ) : (
              <p style={{ margin: 0, fontSize: 12, color: 'var(--dim2)' }}>comparação indisponível</p>
            )}
          </div>

          {/* compatibilidade — checklist com margens (handoff screenshot 04) */}
          <div className="rv" style={{ background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 12, padding: '20px 24px', animationDelay: '.16s' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
              <span style={{ fontWeight: 600, fontSize: 15, color: 'var(--strong)' }}>Compatibilidade</span>
              <span style={{ fontSize: 10.5, fontWeight: 600, padding: '3px 10px', borderRadius: 99, color: allOk ? 'var(--fresh)' : 'var(--warn)', border: `1px solid ${allOk ? 'var(--fresh-b)' : 'var(--warn-b)'}` }}>
                {allOk ? '✓ tudo certo' : `⚠ ${compat.errors.length + compat.warnings.length} aviso(s)`}
              </span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {checks.map((c, i) => {
                const t = statusTone(c.status)
                return (
                  <div key={i} style={{ display: 'flex', alignItems: 'baseline', gap: 10, padding: '8px 0', borderTop: i === 0 ? 'none' : '1px solid var(--line2)' }}>
                    <span style={{ color: t.color, fontSize: 12, flex: 'none' }}>{t.icon}</span>
                    <span style={{ fontSize: 13, color: 'var(--text)', flex: 1 }}>{c.label}</span>
                    {c.message && <span style={{ fontSize: 10.5, color: 'var(--dim)', textAlign: 'right' }}>{c.message}</span>}
                  </div>
                )
              })}
              {compat.clearances.gpu && (
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, padding: '8px 0', borderTop: '1px solid var(--line2)' }}>
                  <span style={{ color: compat.clearances.gpu.is_tight ? 'var(--warn)' : 'var(--fresh)', fontSize: 12 }}>{compat.clearances.gpu.is_tight ? '⚠' : '✓'}</span>
                  <span style={{ fontSize: 13, color: 'var(--text)', flex: 1 }}>Folga da GPU no gabinete</span>
                  <span style={{ fontSize: 10.5, color: 'var(--dim)' }}>{Math.round(compat.clearances.gpu.remaining_mm)}mm restantes</span>
                </div>
              )}
              {compat.clearances.cooler && (
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, padding: '8px 0', borderTop: '1px solid var(--line2)' }}>
                  <span style={{ color: compat.clearances.cooler.is_tight ? 'var(--warn)' : 'var(--fresh)', fontSize: 12 }}>{compat.clearances.cooler.is_tight ? '⚠' : '✓'}</span>
                  <span style={{ fontSize: 13, color: 'var(--text)', flex: 1 }}>Altura do cooler</span>
                  <span style={{ fontSize: 10.5, color: 'var(--dim)' }} title={compat.clearances.cooler.source === 'medido_noctua' ? 'medido pela Noctua, não a ficha do fabricante' : undefined}>
                    {Math.round(compat.clearances.cooler.remaining_mm)}mm restantes{compat.clearances.cooler.source === 'medido_noctua' ? ' · medido' : ''}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* direita — O MOAT: gabinete vivo em destaque */}
        <div className="rv" style={{ animationDelay: '.1s' }}>
          {interior ? (
            <>
              <GabineteVivoLive
                initial={interior}
                products={products}
                offers={viewerOffers}
                components={components}
                cases={caseOptions}
                totalBrl={build.total_price_brl}
                modelHref={`/build/${build.slug}/modelo.gltf`}
              />
            </>
          ) : (
            <div style={{ background: 'var(--card)', border: '1px dashed var(--line)', borderRadius: 12, padding: 40, textAlign: 'center' }}>
              <span style={{ fontSize: 12, color: 'var(--dim2)' }}>interior em análise — sem dados do gabinete</span>
            </div>
          )}
        </div>
      </div>

      {/* ── FPS estimado com régua visual + banda de confiança ── */}
      <section id="fps-build" data-reveal style={{ marginTop: 'clamp(28px,4vw,44px)', scrollMarginTop: 84 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
          <div>
            <h2 className="disp" style={{ fontWeight: 700, fontSize: 'clamp(20px,2.6vw,26px)', margin: 0, color: 'var(--strong)' }}>FPS estimado por jogo</h2>
            <p style={{ fontSize: 12.5, color: 'var(--dim)', margin: '3px 0 0' }}>
              A barra dourada indica a estimativa central; a faixa translúcida representa a banda de confiança declarada.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8 }} role="group" aria-label="Resolução">
            {VALID_RES.map((r) => (
              <a key={r} href={`?res=${r}`} className="seg mono" aria-current={r === res ? 'true' : undefined} style={{ fontSize: 12, fontWeight: 600, padding: '6px 13px', borderRadius: 8, border: `1px solid ${r === res ? 'var(--accent)' : 'var(--line)'}`, color: r === res ? 'var(--accent-ink)' : 'var(--dim)', background: r === res ? 'var(--accent)' : 'var(--bg-1)' }}>
                {r.toUpperCase()}
              </a>
            ))}
          </div>
        </div>
        {(() => {
          const ref = REFERENCE_GAMES as string[]
          const main = ref.map((g) => fpsEstimates.find((e) => e.game_slug === g)).filter((e): e is (typeof fpsEstimates)[number] => !!e)
          const rest = fpsEstimates.filter((e) => !ref.includes(e.game_slug)).sort((x, y) => gameLabel(x.game_slug).localeCompare(gameLabel(y.game_slug)))
          const maxScale = Math.max(240, ...fpsEstimates.map((e) => Math.round(e.fps * (1 + e.confidence_band_pct / 100))))
          const row = (e: (typeof fpsEstimates)[number]) => {
            const lo = Math.round(e.fps * (1 - e.confidence_band_pct / 100))
            const hi = Math.round(e.fps * (1 + e.confidence_band_pct / 100))
            const midPct = Math.max(6, Math.min(100, Math.round((e.fps / maxScale) * 100)))
            const loPct = Math.max(0, Math.min(100, Math.round((lo / maxScale) * 100)))
            const bandWidthPct = Math.max(3, Math.min(100 - loPct, Math.round(((hi - lo) / maxScale) * 100)))
            const hzBadge = e.fps >= 240 ? '240+ Hz' : e.fps >= 144 ? '144+ Hz' : e.fps >= 60 ? '60+ Hz' : '< 60 Hz'
            return (
              <div key={e.id} style={{ padding: '12px 0', borderTop: '1px solid var(--line2)' }} data-bar>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 6, flexWrap: 'wrap' }}>
                  <span style={{ flex: 1, minWidth: 140, color: 'var(--strong)', fontWeight: 600, fontSize: 14.5 }}>
                    {gameLabel(e.game_slug)}
                  </span>
                  <span className="mono" style={{ fontSize: 10.5, padding: '2px 7px', borderRadius: 99, border: '1px solid var(--line)', background: 'var(--bg-2)', color: e.fps >= 144 ? 'var(--fresh)' : 'var(--dim)' }}>
                    {hzBadge}
                  </span>
                  <span className="mono" style={{ fontSize: 18, fontWeight: 700, color: 'var(--accent)' }}>
                    {Math.round(e.fps)}
                  </span>
                  <span style={{ fontSize: 12, color: 'var(--dim2)', minWidth: 126, textAlign: 'right' }}>
                    <span className="mono">{lo}–{hi}</span> fps · {res}
                  </span>
                </div>
                <div className="telemetry-track" style={{ height: 7 }}>
                  <div
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      left: `${loPct}%`,
                      width: `${bandWidthPct}%`,
                      background: 'rgba(212, 175, 90, 0.25)',
                      borderRadius: 999,
                    }}
                  />
                  <div
                    className="telemetry-fill"
                    style={{
                      width: `${midPct}%`,
                      background: e.fps >= 144 ? 'linear-gradient(90deg, var(--accent) 0%, var(--fresh) 100%)' : 'var(--accent)',
                    }}
                  />
                </div>
              </div>
            )
          }
          return (
            <div style={{ background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 14, padding: '6px 20px 14px' }}>
              {fpsEstimates.length === 0 && (
                <p style={{ padding: 18, textAlign: 'center', color: 'var(--dim)', margin: 0 }}>Sem estimativas para este par CPU+GPU em {res}.</p>
              )}
              {main.map(row)}
              {rest.length > 0 && (
                <details style={{ borderTop: '1px solid var(--line2)' }}>
                  <summary data-umami-event="fps-ver-todos" style={{ cursor: 'pointer', padding: '11px 0', fontSize: 13.5, fontWeight: 600, color: 'var(--accent-2)' }}>
                    ver mais {rest.length} jogos do catálogo
                  </summary>
                  {rest.map(row)}
                </details>
              )}
              <p style={{ fontSize: 12, lineHeight: 1.6, color: 'var(--dim2)', margin: '12px 0 4px' }}>
                estimativa a partir de testes públicos, preset alto · a faixa é a margem de erro ·{' '}
                <Link href="/como-medimos" style={{ color: 'var(--accent-2)' }}>como medimos →</Link>
              </p>
            </div>
          )
        })()}
      </section>

      {/* ── recomendação de monitor ideal (evita gastar em resolução/Hz sobrando) ── */}
      <MonitorRecommendation byRes={fpsByRes} activeRes={res} />

      {/* anúncio: depois da lista de FPS — nunca no visualizador nem junto do veredicto */}
      <AdSlot client={ads?.client} slot={ads?.slots.build_fps} />

      {/* ── componentes ── */}
      <section id="pecas-build" style={{ marginTop: 'clamp(28px,4vw,44px)', scrollMarginTop: 80 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
          <h2 className="disp" style={{ fontWeight: 700, fontSize: 'clamp(20px,2.6vw,26px)', margin: 0, color: 'var(--strong)' }}>Peças desta build</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            {(() => {
              const qGpu = products.gpu ? `&gpu=${encodeURIComponent(products.gpu.name)}` : ''
              const qCpu = products.cpu ? `&cpu=${encodeURIComponent(products.cpu.name)}` : ''
              const builderQs = new URLSearchParams()
              for (const [k, v] of Object.entries(components)) {
                if (v) builderQs.set(k.replace(/_id$/, ''), String(v))
              }
              const pill: React.CSSProperties = {
                fontSize: 12, padding: '5px 10px', borderRadius: 99,
                border: '1px solid var(--line)', color: 'var(--text)', background: 'var(--card)',
                textDecoration: 'none',
              }
              return (
                <>
                  <Link href={`/montar?${builderQs.toString()}`} style={{ ...pill, borderColor: 'var(--accent-dim)', color: 'var(--accent-2)', fontWeight: 600 }}>
                    Personalizar no montador →
                  </Link>
                  <Link href={`/upgrade?tab=gpu${qGpu}${qCpu}`} style={pill}>Trocar GPU (AMD/NVIDIA)</Link>
                  <Link href={`/upgrade?tab=cpu${qGpu}${qCpu}`} style={pill}>Trocar CPU (AMD/Intel)</Link>
                  <Link href="/upgrade?tab=storage" style={pill}>Trocar SSD</Link>
                  <Link href="/upgrade?tab=ram" style={pill}>Trocar RAM</Link>
                </>
              )
            })()}
          </div>
        </div>
        <div style={{ borderTop: '1px solid var(--line)' }}>
          {slotData.map(({ slot, label, product, offer }) => {
            if (!product) return null
            const demo = !offer || offer.merchant.name.toLowerCase().includes('amostra')
            const inner = (
              <>
                <div style={{ minWidth: 140 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--dim)' }}>{label}</div>
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 15.5, color: 'var(--strong)' }}>{product.name}</div>
                  {(() => {
                    const summary = partSpecsSummary(slot, product.specs)
                    return summary ? (
                      <div className="mono" style={{ fontSize: 12.5, color: 'var(--dim)', marginTop: 2 }}>{summary}</div>
                    ) : null
                  })()}
                </div>
                <div style={{ textAlign: 'right', flex: 'none' }}>
                  <div className="mono" style={{ fontSize: 16.5, fontWeight: 700, color: 'var(--strong)' }}>{offer ? fmtR(offer.price_brl) : '—'}</div>
                  {demo ? (
                    <span style={{ fontSize: 12.5, color: 'var(--dim)' }}>preço de amostra</span>
                  ) : (
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--accent-2)' }}>
                      comprar na {offer!.merchant.name} →
                    </span>
                  )}
                </div>
              </>
            )
            if (demo) {
              return (
                <div key={slot} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 20px', borderBottom: '1px solid var(--line)', padding: '15px 4px' }}>
                  {inner}
                </div>
              )
            }
            return (
              <a
                key={slot}
                data-umami-event="lista-comprar"
                href={`/go/${offer!.id}?utm_source=build&utm_medium=detalhe&utm_campaign=${build.slug}`}
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: '8px 20px',
                  borderBottom: '1px solid var(--line)',
                  padding: '15px 4px',
                  textDecoration: 'none',
                  color: 'inherit',
                  cursor: 'pointer',
                }}
              >
                {inner}
              </a>
            )
          })}
        </div>
      </section>

      {/* patrocínio (fora do ranking e do cálculo do Rei) + anúncio */}
      <Patrocinado placement="build" />
      <AdSlot client={ads?.client} slot={ads?.slots.build_pecas} />

      {/* CTA */}
      <section style={{ textAlign: 'center', padding: '40px 0 8px' }}>
        <p style={{ color: 'var(--dim)', fontSize: 14, marginBottom: 14 }}>Quer isso adaptado ao SEU orçamento e aos SEUS jogos?</p>
        <Link href="/wizard" className="btn" style={{ background: 'var(--accent)', color: 'var(--accent-ink)', font: "600 15px var(--font-sans),'Plus Jakarta Sans'", padding: '13px 26px', borderRadius: 8, display: 'inline-block' }}>
          Montar minha build →
        </Link>
      </section>
    </main>

    {/* Barra fixa mobile: número-herói + CTA de oferta real sem fricção */}
    {topOffer && (
      <div className="mobile-sticky-cta">
        <div className="mono" style={{ minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--accent)', lineHeight: 1.1 }}>
            {mine > 0 ? `${fmtCpf(mine)}/FPS` : fmtR(build.total_price_brl)}
          </div>
          <div style={{ fontSize: 11, color: 'var(--dim)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {topOffer.offer!.merchant.name} · {fmtR(topOffer.offer!.price_brl)}
          </div>
        </div>
        <a
          data-umami-event="mobile-sticky-comprar"
          href={`/go/${topOffer.offer!.id}?utm_source=build&utm_medium=mobile_bar&utm_campaign=${build.slug}`}
          className="btn"
          style={{
            background: 'var(--accent)',
            color: 'var(--accent-ink)',
            fontWeight: 700,
            fontSize: 13,
            padding: '10px 16px',
            borderRadius: 10,
            whiteSpace: 'nowrap',
            textDecoration: 'none',
          }}
        >
          Ver oferta →
        </a>
      </div>
    )}
    </>
  )
}
