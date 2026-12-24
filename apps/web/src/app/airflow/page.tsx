import type { Metadata } from 'next'
import AirflowPlayground from '@/components/AirflowPlayground'

export const metadata: Metadata = {
  title: 'Simulador de Fluxo de Ar e Ruído (Grátis) | Rei do FPS',
  description:
    'Teste layouts de ventoinhas, entrada baixa vs. alta, filtro de poeira e ruído em dBA com solver WebGPU 100% gratuito e comparador A/B — sem paywall.',
  alternates: { canonical: 'https://reidofps.com.br/airflow' },
}

export default async function AirflowPage(props: {
  searchParams: Promise<{ preset?: string }>
}) {
  const sp = await props.searchParams
  const initialPreset = sp.preset || 'vertical-aio-gpu-right'

  return (
    <main style={{ maxWidth: 1180, margin: '0 auto', padding: 'clamp(24px,4vw,44px) clamp(16px,4vw,40px)' }}>
      <section className="mb-8">
        <div className="font-mono text-xs uppercase tracking-widest mb-2" style={{ color: 'var(--accent-gold, #C9A24B)' }}>
          ● 100% gratuito · roda no seu navegador (WebGPU)
        </div>
        <h1 className="text-3xl md:text-5xl font-bold mb-3" style={{ color: 'var(--strong, #fff)' }}>
          Simulador de Fluxo de Ar e Ruído
        </h1>
        <p className="max-w-3xl text-sm md:text-base leading-relaxed" style={{ color: 'var(--dim, #b5b3ae)' }}>
          Teste posições de ventoinha, compare <strong>Cenário A vs. B</strong> lado a lado, estime
          pressão (Pa), vazão (CFM), ruído combinado (dBA) e delta térmico na GPU antes de comprar novas fans.
          Sem cadastro, sem limite de rodadas e com recomendações de custo-benefício em reais.
        </p>
      </section>

      <AirflowPlayground initialPreset={initialPreset} />
    </main>
  )
}
