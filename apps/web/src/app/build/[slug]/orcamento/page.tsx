import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { getLiveBuilds } from '@/lib/live-server'
import OrcamentoWhiteLabel from '@/components/OrcamentoWhiteLabel'

export const metadata: Metadata = {
  title: 'Orçamento White-Label (PDF A4) | Rei do FPS',
  robots: { index: false, follow: false },
}

export default async function BuildOrcamentoPage(props: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await props.params
  const builds = await getLiveBuilds()
  const build = builds?.find((b) => b.slug === slug)
  if (!build) notFound()

  const compEntries = Object.entries(build.components || {})
  const items = compEntries.map(([category, val]) => ({
    category: category.replace(/_id$/i, ''),
    name: typeof val === 'string' || typeof val === 'number' ? String(val) : 'Componente',
    priceBrl: null as number | null,
  }))

  const totalPriceBrl = Number(build.total_price_brl ?? 0)
  const avgFps = Number(build.avg_fps ?? 0)
  const fpsSummary = avgFps > 0
    ? `Média estimada: ${Math.round(avgFps)} FPS (${build.rs_per_fps ? `R$ ${build.rs_per_fps.toFixed(1)}/FPS` : 'estimativa'})`
    : 'Consulte a página da build para o detalhamento por jogo em 1080p, 1440p e 4K.'

  return (
    <main style={{ maxWidth: 960, margin: '0 auto', padding: '24px 16px' }}>
      <OrcamentoWhiteLabel
        buildTitle={build.title || slug}
        buildSlug={slug}
        totalPriceBrl={Number.isFinite(totalPriceBrl) ? totalPriceBrl : 0}
        fpsSummary={fpsSummary}
        items={items}
      />
    </main>
  )
}
