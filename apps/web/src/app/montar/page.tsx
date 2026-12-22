import type { Metadata } from 'next'
import { cached } from '@/lib/server-cache'
import { getLiveCases, getLiveInterior } from '@/lib/live-server'
import SystemBuilder, { type BuilderProduct } from '@/components/builder/SystemBuilder'

export const metadata: Metadata = {
  title: 'Montar PC Gamer — System Builder Interativo | Rei do FPS',
  description:
    'Monte ou personalize sua build peça por peça com troca rápida (AMD, NVIDIA, Intel), verificação de compatibilidade, consumo estimado e FPS em 1080p, 1440p e 4K.',
  alternates: { canonical: 'https://reidofps.com.br/montar' },
  openGraph: {
    title: 'Montar PC Gamer — System Builder | Rei do FPS',
    description:
      'Escolha cada peça com compatibilidade ao vivo, consumo em watts e estimativa de FPS por resolução.',
    url: 'https://reidofps.com.br/montar',
  },
}

export const revalidate = 300

const API = process.env.PCB_API_INTERNAL || 'http://pcb_api:8100'

type SlotKey = 'cpu' | 'gpu' | 'motherboard' | 'ram' | 'storage' | 'psu' | 'case' | 'cooler'
type Res = '1080p' | '1440p' | '4k'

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

function pickBySkuOrOffer(
  items: BuilderProduct[],
  preferredSkus: string[],
  predicate?: (p: BuilderProduct) => boolean,
): number | null {
  const pool = predicate ? items.filter(predicate) : items
  const list = pool.length ? pool : items
  if (!list.length) return null
  for (const sku of preferredSkus) {
    const hit = list.find((p) => p.sku === sku)
    if (hit) return hit.id
  }
  const withOffer = list.find((p) => p.cheapest_offer?.is_available && p.cheapest_offer.price_brl > 0)
  return (withOffer ?? list[0]).id
}

export default async function MontarPage(props: {
  searchParams: Promise<Record<string, string | undefined>>
}) {
  const sp = await props.searchParams
  const initialRes: Res = sp.res === '1440p' || sp.res === '4k' ? sp.res : '1080p'

  const all = await jget<BuilderProduct[]>('/products/?limit=200', [])
  const catalog: Record<SlotKey, BuilderProduct[]> = {
    cpu: all.filter((p) => p.category === 'cpu'),
    gpu: all.filter((p) => p.category === 'gpu'),
    motherboard: all.filter((p) => p.category === 'motherboard'),
    ram: all.filter((p) => p.category === 'ram'),
    storage: all.filter((p) => p.category === 'storage'),
    psu: all.filter((p) => p.category === 'psu'),
    case: all.filter((p) => p.category === 'case'),
    cooler: all.filter((p) => p.category === 'cooler'),
  }

  const validIds = new Set(all.map((p) => p.id))
  const fromQuery = (k: SlotKey): number | null => {
    const raw = Number(sp[k])
    return Number.isFinite(raw) && validIds.has(raw) ? raw : null
  }

  // Preset padrão coerente e 100% validado:
  // Ryzen 5 7600 + RTX 5060 + B650M + RAM dual-channel (2x) + NVMe 1TB + PSU 750W+ (folga >60%) + Air 903 MAX + AIO 240.
  const defCpu = fromQuery('cpu') ?? pickBySkuOrOffer(catalog.cpu, ['cpu-r5-7600', 'cpu-r7-9700x', 'cpu-r5-5600'])
  const cpuObj = catalog.cpu.find((c) => c.id === defCpu)
  const cpuSock = String(cpuObj?.specs?.socket || '').toUpperCase()

  const defMobo =
    fromQuery('motherboard') ??
    pickBySkuOrOffer(
      catalog.motherboard,
      ['mb-b650m-ayw', 'mb-b650m-d3hp', 'mb-b650-tuf', 'mb-b550m-aorus'],
      (m) => (!cpuSock || String(m.specs?.socket || '').toUpperCase() === cpuSock) && !m.sku.includes('a620'),
    )
  const moboObj = catalog.motherboard.find((m) => m.id === defMobo)
  const moboRam = String(moboObj?.specs?.ram_type || '').toUpperCase()

  // Prioriza kit dual-channel (2x) compatível com a placa-mãe
  const defRam =
    fromQuery('ram') ??
    pickBySkuOrOffer(
      catalog.ram,
      ['ram-ddr5-6000-16', 'ram-ddr5-6000-32', 'ram-ddr4-3600-16'],
      (r) =>
        (!moboRam || String(r.specs?.type || '').toUpperCase() === moboRam) &&
        /^2\s*x/i.test(String(r.specs?.layout || '')),
    )

  const initialSelection: Record<SlotKey, number | null> = {
    cpu: defCpu,
    gpu: fromQuery('gpu') ?? pickBySkuOrOffer(catalog.gpu, ['gpu-rtx-5060', 'gpu-rtx-5060-ti', 'gpu-rtx-5070', 'gpu-rx-7600']),
    motherboard: defMobo,
    ram: defRam,
    storage: fromQuery('storage') ?? pickBySkuOrOffer(catalog.storage, ['ssd-nv3-1tb', 'ssd-legend860-1tb', 'ssd-nv2-1tb']),
    psu: fromQuery('psu') ?? pickBySkuOrOffer(catalog.psu, ['psu-mwe-750-v3', 'psu-rm750e', 'psu-pq850g', 'psu-rm850e']),
    case: fromQuery('case') ?? pickBySkuOrOffer(catalog.case, ['case-air-903', 'case-4000d', 'case-h5-flow']),
    cooler: fromQuery('cooler') ?? pickBySkuOrOffer(catalog.cooler, ['cooler-mystique-240', 'cooler-lf3-360']),
  }

  const initialComponents: Record<string, number> = {}
  for (const [k, v] of Object.entries(initialSelection)) {
    if (v) initialComponents[`${k}_id`] = v
  }

  const [initialInterior, caseOptions] = await Promise.all([
    Object.keys(initialComponents).length > 0 ? getLiveInterior(initialComponents) : Promise.resolve(null),
    getLiveCases(),
  ])

  const initialFps: Record<string, Record<number, Record<string, number>>> = {}
  if (initialSelection.cpu) {
    const bulk = await jget<Record<string, Record<string, number>>>(
      `/fps/by-cpu?cpu=${initialSelection.cpu}&res=${initialRes}`,
      {},
    )
    const mapped: Record<number, Record<string, number>> = {}
    for (const [gid, games] of Object.entries(bulk)) mapped[Number(gid)] = games
    initialFps[`${initialSelection.cpu}:${initialRes}`] = mapped
  }

  return (
    <main style={{ maxWidth: 1360, margin: '0 auto', padding: 'clamp(24px,4vw,40px) clamp(16px,4vw,40px)' }}>
      <section className="mb-6">
        <div className="mono text-xs uppercase tracking-widest mb-2" style={{ color: 'var(--accent)' }}>
          ● system builder 3D + fluxo de ar ao vivo
        </div>
        <h1 className="disp" style={{ fontSize: 'clamp(28px,4.4vw,42px)', lineHeight: 1.08, margin: '0 0 10px', color: 'var(--strong)' }}>
          Monte e personalize seu PC em 3D
        </h1>
        <p style={{ fontSize: 15.5, lineHeight: 1.6, color: 'var(--dim)', maxWidth: 720, margin: 0 }}>
          Troque qualquer peça sem sair da página e veja em tempo real o <strong>gabinete em 3D</strong>, o{' '}
          <strong>fluxo de ar interno</strong>, a compatibilidade, o consumo em watts e o <strong>custo por FPS</strong>.
        </p>
      </section>

      <SystemBuilder
        catalog={catalog}
        initialSelection={initialSelection}
        initialRes={initialRes}
        initialFps={initialFps}
        initialInterior={initialInterior}
        caseOptions={caseOptions}
      />

      <p className="text-xs mt-6" style={{ color: 'var(--dim2)', lineHeight: 1.6 }}>
        Estimativas de FPS calculadas por média geométrica (Valorant, CS2, Fortnite e GTA V).
        Prefere que o motor escolha tudo pelo seu orçamento? Use o{' '}
        <a href="/wizard" style={{ color: 'var(--accent-2)', textDecoration: 'underline' }}>Guia rápido (/wizard)</a>.
      </p>
    </main>
  )
}
