import type { Metadata } from 'next'
import { cached } from '@/lib/server-cache'
import MonitorFinder, { type MonitorPart } from '@/components/MonitorFinder'

export const metadata: Metadata = {
  title: 'Qual monitor devo comprar? — Calculadora por FPS e Resolução | Rei do FPS',
  description:
    'Informe sua placa de vídeo e processador: estimamos o FPS em 1080p, 1440p e 4K e dizemos qual monitor (resolução e Hz) vale comprar sem gastar dinheiro à toa.',
  alternates: { canonical: 'https://reidofps.com.br/monitor' },
  openGraph: {
    title: 'Qual monitor devo comprar para o meu PC? | Rei do FPS',
    description:
      'Veja até qual resolução e taxa de atualização (Hz) seu setup empurra em jogos pesados e competitivos.',
    url: 'https://reidofps.com.br/monitor',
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

export default async function MonitorPage() {
  const all = await jget<Array<MonitorPart & { category: string }>>('/products/?limit=200', [])
  const cpus = all.filter((p) => p.category === 'cpu')
  const gpus = all.filter((p) => p.category === 'gpu')

  const defCpu = cpus.find((c) => c.sku === 'cpu-r5-7600') ?? cpus.find((c) => c.sku === 'cpu-r5-5600') ?? cpus[0] ?? null
  const defGpu = gpus.find((g) => g.sku === 'gpu-rtx-5060') ?? gpus.find((g) => g.sku === 'gpu-rtx-3060') ?? gpus[0] ?? null

  const initialFps: Record<'1080p' | '1440p' | '4k', Record<string, number>> = {
    '1080p': {},
    '1440p': {},
    '4k': {},
  }

  if (defCpu && defGpu) {
    const [b1080, b1440, b4k] = await Promise.all([
      jget<Record<string, Record<string, number>>>(`/fps/by-cpu?cpu=${defCpu.id}&res=1080p`, {}),
      jget<Record<string, Record<string, number>>>(`/fps/by-cpu?cpu=${defCpu.id}&res=1440p`, {}),
      jget<Record<string, Record<string, number>>>(`/fps/by-cpu?cpu=${defCpu.id}&res=4k`, {}),
    ])
    initialFps['1080p'] = b1080[String(defGpu.id)] ?? {}
    initialFps['1440p'] = b1440[String(defGpu.id)] ?? {}
    initialFps['4k'] = b4k[String(defGpu.id)] ?? {}
  }

  return (
    <main style={{ maxWidth: 1120, margin: '0 auto', padding: 'clamp(24px,4vw,44px) clamp(16px,4vw,40px)' }}>
      <section className="mb-7">
        <div className="mono text-xs uppercase tracking-widest mb-2" style={{ color: 'var(--accent)' }}>
          ● recomendador de monitor por setup
        </div>
        <h1 className="disp" style={{ fontSize: 'clamp(28px,4.4vw,42px)', lineHeight: 1.08, margin: '0 0 10px', color: 'var(--strong)' }}>
          Qual monitor devo comprar?
        </h1>
        <p style={{ fontSize: 15.5, lineHeight: 1.6, color: 'var(--dim)', maxWidth: 700, margin: 0 }}>
          Informe sua placa de vídeo e processador. Estimamos quantos FPS seu PC empurra em <strong>1080p, 1440p e 4K</strong>{' '}
          para você não gastar dinheiro à toa em resolução ou taxa de atualização (Hz) que o setup não entrega.
        </p>
      </section>

      <MonitorFinder
        cpus={cpus}
        gpus={gpus}
        initialCpuId={defCpu?.id ?? null}
        initialGpuId={defGpu?.id ?? null}
        initialFps={initialFps}
      />
    </main>
  )
}
