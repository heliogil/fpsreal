import type { Metadata } from 'next'
import { cached } from '@/lib/server-cache'
import PecasExplorer, { type CatalogPart, type UsedIndicative } from '@/components/PecasExplorer'

export const metadata: Metadata = {
  title: 'Catálogo de Peças — GPUs, CPUs, Placas-mãe, RAM, SSDs e Fontes | Rei do FPS',
  description:
    'Explore todas as peças cobertas pelo Rei do FPS com métricas técnicas por categoria, FPS estimado em GPUs e menor oferta real em KaBuM!, Terabyte e Mercado Livre.',
  alternates: { canonical: 'https://reidofps.com.br/pecas' },
  openGraph: {
    title: 'Catálogo de Peças | Rei do FPS',
    description:
      'Compare GPUs, CPUs, placas-mãe, memórias RAM, SSDs, fontes, gabinetes e coolers com ofertas reais.',
    url: 'https://reidofps.com.br/pecas',
  },
}

export const revalidate = 300

const API = process.env.PCB_API_INTERNAL || 'http://pcb_api:8100'

type CatKey = 'gpu' | 'cpu' | 'motherboard' | 'ram' | 'storage' | 'psu' | 'case' | 'cooler'

async function jget<T>(path: string, fallback: T): Promise<T> {
  const v = await cached<T>(`GET ${path}`, async () => {
    try {
      const r = await fetch(`${API}${path}`, { cache: 'no-store' })
      return r.ok ? ((await r.json()) as T) : null
    } catch {
      return null
    }
  })
  return v ?? fallback
}

export default async function PecasPage() {
  const all = await jget<CatalogPart[]>('/products/?limit=200', [])
  const usedBySku = await jget<Record<string, UsedIndicative[]>>('/used-prices/', {})
  const byCategory: Record<CatKey, CatalogPart[]> = {
    gpu: all.filter((p) => p.category === 'gpu'),
    cpu: all.filter((p) => p.category === 'cpu'),
    motherboard: all.filter((p) => p.category === 'motherboard'),
    ram: all.filter((p) => p.category === 'ram'),
    storage: all.filter((p) => p.category === 'storage'),
    psu: all.filter((p) => p.category === 'psu'),
    case: all.filter((p) => p.category === 'case'),
    cooler: all.filter((p) => p.category === 'cooler'),
  }

  const refCpu =
    byCategory.cpu.find((c) => c.sku === 'cpu-r7-9800x3d') ??
    byCategory.cpu.find((c) => c.sku === 'cpu-r5-7600') ??
    byCategory.cpu[0] ??
    null

  const fpsByGpu: Record<number, Record<string, number>> = {}
  if (refCpu) {
    const bulk = await jget<Record<string, Record<string, number>>>(
      `/fps/by-cpu?cpu=${refCpu.id}&res=1080p`,
      {},
    )
    for (const [gpuId, games] of Object.entries(bulk)) {
      fpsByGpu[Number(gpuId)] = games
    }
  }

  return (
    <main style={{ maxWidth: 1180, margin: '0 auto', padding: 'clamp(24px,4vw,44px) clamp(16px,4vw,40px)' }}>
      <section className="mb-7">
        <div className="mono text-xs uppercase tracking-widest mb-2" style={{ color: 'var(--accent)' }}>
          {all.length > 0 ? `● ${all.length} peças no catálogo ao vivo` : '○ catálogo indisponível'}
        </div>
        <h1 className="disp" style={{ fontSize: 'clamp(28px,4.4vw,42px)', lineHeight: 1.08, margin: '0 0 10px', color: 'var(--strong)' }}>
          Catálogo de Peças
        </h1>
        <p style={{ fontSize: 15.5, lineHeight: 1.6, color: 'var(--dim)', maxWidth: 700, margin: 0 }}>
          Alterne entre todas as categorias cobertas pela plataforma com as métricas fundamentais de cada segmento,
          FPS estimado em placas de vídeo e menor preço encontrado nas lojas parceiras.
        </p>
        <div className="flex flex-wrap gap-3 mt-4 text-xs">
          <a href="/montar" style={{ color: 'var(--accent-2)', textDecoration: 'underline' }}>Montar PC em 3D →</a>
          <a href="/upgrade" style={{ color: 'var(--accent-2)', textDecoration: 'underline' }}>Comparar upgrade →</a>
          <a href="/monitor" style={{ color: 'var(--accent-2)', textDecoration: 'underline' }}>Qual monitor comprar? →</a>
          <a href="/fonte" style={{ color: 'var(--accent-2)', textDecoration: 'underline' }}>Calculadora de fonte →</a>
        </div>
      </section>

      <PecasExplorer
        byCategory={byCategory}
        initialCpuId={refCpu?.id ?? null}
        initialFps={fpsByGpu}
        usedBySku={usedBySku}
      />
    </main>
  )
}
