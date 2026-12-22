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

function pickDefault(items: BuilderProduct[], preferWithOffer = true): number | null {
  if (!items.length) return null
  if (preferWithOffer) {
    const withOffer = items.find((p) => p.cheapest_offer?.is_available && p.cheapest_offer.price_brl > 0)
    if (withOffer) return withOffer.id
  }
  return items[0].id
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

  // Padrão inicial compatível usando peças com oferta real sempre que possível
  const defCpu = fromQuery('cpu') ?? pickDefault(catalog.cpu)
  const cpuObj = catalog.cpu.find((c) => c.id === defCpu)
  const cpuSock = String(cpuObj?.specs?.socket || '').toUpperCase()

  const compatMobos = cpuSock
    ? catalog.motherboard.filter((m) => String(m.specs?.socket || '').toUpperCase() === cpuSock)
    : catalog.motherboard
  const defMobo = fromQuery('motherboard') ?? pickDefault(compatMobos.length ? compatMobos : catalog.motherboard)
  const moboObj = catalog.motherboard.find((m) => m.id === defMobo)
  const moboRam = String(moboObj?.specs?.ram_type || '').toUpperCase()

  const compatRams = moboRam
    ? catalog.ram.filter((r) => String(r.specs?.type || '').toUpperCase() === moboRam)
    : catalog.ram

  const initialSelection: Record<SlotKey, number | null> = {
    cpu: defCpu,
    gpu: fromQuery('gpu') ?? pickDefault(catalog.gpu),
    motherboard: defMobo,
    ram: fromQuery('ram') ?? pickDefault(compatRams.length ? compatRams : catalog.ram),
    storage: fromQuery('storage') ?? pickDefault(catalog.storage),
    psu: fromQuery('psu') ?? pickDefault(catalog.psu),
    case: fromQuery('case') ?? pickDefault(catalog.case),
    cooler: fromQuery('cooler') ?? pickDefault(catalog.cooler),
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
