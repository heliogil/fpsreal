import type { Metadata } from 'next'
import AirflowPlayground from '@/components/AirflowPlayground'

export const metadata: Metadata = {
  title: 'Estúdio de Captura 9:16 — Airflow | Rei do FPS',
  robots: { index: false, follow: false },
}

/**
 * Rota interna limpa em formato 9:16 (1080×1920 proporcional) para gravar
 * YouTube Shorts / Reels / TikTok no padrão Product-Led Content de alto contraste.
 *
 * Exemplo de uso:
 *   /captura/airflow?metric=-9%C2%B0C&headline=na+GPU+com+intake+baixo&preset=gpu-focus
 */
export default async function CapturaAirflowPage(props: {
  searchParams: Promise<{ metric?: string; headline?: string; cta?: string; preset?: string }>
}) {
  const sp = await props.searchParams
  const metric = sp.metric || '-9 °C'
  const headline = sp.headline || 'na GPU só mudando a altura do intake'
  const cta = sp.cta || 'Teste seu gabinete grátis em reidofps.com.br/airflow'
  const preset = sp.preset || 'gpu-focus'

  return (
    <main
      className="min-h-screen flex items-center justify-center p-4"
      style={{ background: '#050608' }}
    >
      <div
        className="w-full max-w-[440px] rounded-2xl border overflow-hidden p-6 space-y-5"
        style={{
          background: '#0a0b0e',
          borderColor: '#1f232b',
          aspectRatio: '9 / 16',
        }}
      >
        <div className="space-y-1 pt-2">
          <div
            className="font-mono font-extrabold leading-none tracking-tight"
            style={{ fontSize: 'clamp(52px, 14vw, 72px)', color: '#4ade80' }}
          >
            {metric}
          </div>
          <p className="text-xl font-bold leading-snug text-white">
            {headline}
          </p>
        </div>

        <AirflowPlayground compact initialPreset={preset} />

        <div className="pt-2 text-center space-y-1">
          <div className="text-sm font-semibold text-neutral-200">{cta}</div>
          <div className="text-[11px] font-mono" style={{ color: '#60a5fa' }}>
            reidofps.com.br/airflow
          </div>
        </div>
      </div>
    </main>
  )
}
