import type { Metadata } from 'next'
import AirflowCaptureStudio from '@/components/AirflowCaptureStudio'

export const metadata: Metadata = {
  title: 'Estúdio de Captura 3D (PNG HD e Vídeo 60 FPS) — Airflow | Rei do FPS',
  robots: { index: false, follow: false },
}

/**
 * Estúdio interno para exportar PNGs HD (escuro ou transparente) e vídeos 60 FPS
 * direto do motor 3D CAD 1:100 mm + Navier-Stokes 2D para capas, OG, media-kit e Shorts.
 *
 * Exemplo de uso:
 *   /captura/airflow?case=deepcool-ch170-plus&gpu=rx-9060-xt-3f&format=og-home
 */
export default async function CapturaAirflowPage(props: {
  searchParams: Promise<{
    metric?: string
    headline?: string
    cta?: string
    case?: string
    gpu?: string
    format?: string
  }>
}) {
  const sp = await props.searchParams

  return (
    <AirflowCaptureStudio
      initialMetric={sp.metric || '-9 °C'}
      initialHeadline={sp.headline || 'na GPU só ajustando o fluxo de ar'}
      initialCta={sp.cta || 'reidofps.com.br/airflow'}
      initialCaseId={sp.case || 'deepcool-ch170-plus'}
      initialGpuId={sp.gpu || 'rx-9060-xt-3f'}
      initialFormat={sp.format || 'og-home'}
    />
  )
}
