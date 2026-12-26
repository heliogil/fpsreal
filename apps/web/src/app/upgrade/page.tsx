import type { Metadata } from 'next'
import { cached } from '@/lib/server-cache'
import UpgradeComparator, { type UpgradeProduct } from '@/components/UpgradeComparator'

export const metadata: Metadata = {
  title: 'Comparador de Upgrade — GPU, CPU, SSD e RAM | Rei do FPS',
  description:
    'Tem um PC e quer fazer upgrade? Compare placa de vídeo, processador, SSD e memória RAM separadamente com ganho estimado em % e FPS sobre o seu sistema base.',
  alternates: { canonical: 'https://reidofps.com.br/upgrade' },
  openGraph: {
    title: 'Comparador de Upgrade por peça | Rei do FPS',
    description:
      'Veja o impacto real (%) e em FPS estimado de trocar GPU, CPU, SSD ou RAM no seu PC atual.',
    url: 'https://reidofps.com.br/upgrade',
  },
}

export const revalidate = 300

const API = process.env.PCB_API_INTERNAL || 'http://pcb_api:8100'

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

type Res = '1080p' | '1440p' | '4k'
type TabKey = 'gpu' | 'cpu' | 'storage' | 'ram'

export default async function UpgradePage(props: {
  searchParams: Promise<{ gpu?: string; cpu?: string; res?: string; tab?: string }>
}) {
  const sp = await props.searchParams
  const initialRes: Res = sp.res === '1440p' || sp.res === '4k' ? sp.res : '1080p'
  const initialTab: TabKey =
    sp.tab === 'cpu' || sp.tab === 'storage' || sp.tab === 'ram' ? sp.tab : 'gpu'

  const all = await jget<UpgradeProduct[]>('/products/?limit=200', [])
  const gpus = all.filter((p) => p.category === 'gpu')
  const cpus = all.filter((p) => p.category === 'cpu')
  const storages = all.filter((p) => p.category === 'storage')
  const rams = all.filter((p) => p.category === 'ram')

  // Sistema base inicial representativo (Ryzen 5 5600 + RTX 3060 se existirem)
  const initialCpu =
    cpus.find((c) => c.sku === 'cpu-r5-5600') ??
    cpus.find((c) => c.sku === 'cpu-r5-7600') ??
    cpus[0] ??
    null
  const initialGpu =
    gpus.find((g) => g.sku === 'gpu-rtx-3060') ??
    gpus.find((g) => g.sku === 'gpu-rtx-4060') ??
    gpus[0] ??
    null

  const initialFpsByCpu: Record<number, Record<number, Record<string, number>>> = {}
  if (initialCpu) {
    const bulk = await jget<Record<string, Record<string, number>>>(
      `/fps/by-cpu?cpu=${initialCpu.id}&res=${initialRes}`,
      {},
    )
    const mapped: Record<number, Record<string, number>> = {}
    for (const [gid, games] of Object.entries(bulk)) {
      mapped[Number(gid)] = games
    }
    initialFpsByCpu[initialCpu.id] = mapped
  }

  return (
    <main style={{ maxWidth: 1180, margin: '0 auto', padding: 'clamp(28px,4vw,44px) clamp(18px,4vw,48px)' }}>
      <section className="mb-8">
        <h1 className="disp" style={{ fontSize: 'clamp(30px,4.2vw,44px)', lineHeight: 1.05, margin: '0 0 12px', color: 'var(--strong)' }}>
          Comparador de upgrade por peça
        </h1>
        <p style={{ fontSize: 16.5, lineHeight: 1.58, color: 'var(--dim)', maxWidth: '58ch', margin: 0 }}>
          Escolha seu sistema atual e veja quanto cada opção rende em porcentagem e FPS estimado para placa de vídeo e processador — ou em capacidade e leitura para SSD e memória RAM.
        </p>
      </section>

      <UpgradeComparator
        gpus={gpus}
        cpus={cpus}
        storages={storages}
        rams={rams}
        initialCpuId={initialCpu?.id ?? null}
        initialGpuId={initialGpu?.id ?? null}
        initialRes={initialRes}
        initialTab={initialTab}
        initialGpuQuery={sp.gpu}
        initialCpuQuery={sp.cpu}
        initialFpsByCpu={initialFpsByCpu}
      />

      <p style={{ fontSize: 14, color: 'var(--dim)', lineHeight: 1.6, marginTop: 28 }}>
        Estimativas de FPS calculadas via modelo público âncora+escala (média geométrica dos jogos disponíveis em cada resolução).
        Para conferir se a peça cabe no gabinete e se a fonte aguenta, veja também as{' '}
        <a href="/#challengers" style={{ color: 'var(--accent-2)', textDecoration: 'underline' }}>builds curadas</a> ou o{' '}
        <a href="/meu-pc" style={{ color: 'var(--accent-2)', textDecoration: 'underline' }}>diagnóstico rápido</a>.
      </p>
    </main>
  )
}
