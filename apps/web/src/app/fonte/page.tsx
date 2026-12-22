import type { Metadata } from 'next'
import { cached } from '@/lib/server-cache'
import PsuCalculator, { type PsuPart } from '@/components/PsuCalculator'

export const metadata: Metadata = {
  title: 'Calculadora de Fonte (PSU) — 80+ Bronze vs 80+ Gold | Rei do FPS',
  description:
    'Calcule quantos watts seu PC gamer precisa com base na GPU e CPU. Veja a potência recomendada para fontes 80+ Bronze vs 80+ Gold no Brasil e 3 opções reais com preço.',
  alternates: { canonical: 'https://reidofps.com.br/fonte' },
  openGraph: {
    title: 'Calculadora de Fonte (PSU) — Bronze vs Gold | Rei do FPS',
    description:
      'Descubra a potência ideal da fonte para seu setup (Bronze com folga maior vs Gold) com recomendações reais.',
    url: 'https://reidofps.com.br/fonte',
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

export default async function FontePage() {
  const all = await jget<Array<PsuPart & { category: string }>>('/products/?limit=200', [])
  const cpus = all.filter((p) => p.category === 'cpu')
  const gpus = all.filter((p) => p.category === 'gpu')
  const psus = all.filter((p) => p.category === 'psu')

  const defCpu = cpus.find((c) => c.sku === 'cpu-r5-7600') ?? cpus.find((c) => c.sku === 'cpu-r5-5600') ?? cpus[0] ?? null
  const defGpu = gpus.find((g) => g.sku === 'gpu-rtx-5060') ?? gpus.find((g) => g.sku === 'gpu-rtx-3060') ?? gpus[0] ?? null

  return (
    <main style={{ maxWidth: 1120, margin: '0 auto', padding: 'clamp(24px,4vw,44px) clamp(16px,4vw,40px)' }}>
      <section className="mb-7">
        <div className="mono text-xs uppercase tracking-widest mb-2" style={{ color: 'var(--accent)' }}>
          ● calculadora de potência (psu)
        </div>
        <h1 className="disp" style={{ fontSize: 'clamp(28px,4.4vw,42px)', lineHeight: 1.08, margin: '0 0 10px', color: 'var(--strong)' }}>
          Qual fonte meu PC precisa?
        </h1>
        <p style={{ fontSize: 15.5, lineHeight: 1.6, color: 'var(--dim)', maxWidth: 720, margin: 0 }}>
          Coloque suas peças para calcular o consumo real em carga e a potência recomendada separando{' '}
          <strong>80+ Bronze</strong> (muito comum no Brasil, pede folga maior) vs. <strong>80+ Gold</strong>, já com
          opções reais nas lojas parceiras.
        </p>
      </section>

      <PsuCalculator
        cpus={cpus}
        gpus={gpus}
        psus={psus}
        initialCpuId={defCpu?.id ?? null}
        initialGpuId={defGpu?.id ?? null}
      />

      <p className="text-xs mt-6" style={{ color: 'var(--dim2)', lineHeight: 1.6 }}>
        Estimativa baseada em TDP nominal das peças + margem para placa-mãe, memória, armazenamento, ventoinhas e picos
        transientes de placas modernas. Nunca economize em fonte sem selo 80 Plus real ou marca confiável.
      </p>
    </main>
  )
}
