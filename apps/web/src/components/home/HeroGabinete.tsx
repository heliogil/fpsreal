'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import type { LiveInterior } from '@/lib/live-server'
import Gabinete2D from '@/components/interior/Gabinete2D'
import { liveInteriorToAirflowConfig } from '@/lib/interior-to-airflow'
import { solveAirflowClient, type FlowFieldResult } from '@/lib/airflow-webgpu'
import { evaluateAirflowConfig, FAN_PROFILES } from '@/lib/fan-profiles'

type AirflowScene3DType = typeof import('@/components/AirflowScene3D').default

/**
 * O gabinete do Rei como protagonista da home (padrão "produto como herói").
 * - SSR / primeiro paint: corte 2D leve (LCP rápido, zero CLS).
 * - Cliente com WebGL: carrega o motor 3D CAD 1:100 mm + Navier-Stokes 2D
 *   girando suavemente em modo vitrine, com o fluxo de ar e calor vivos.
 */
export default function HeroGabinete({ interior }: {
  components: Record<string, number>
  interior: LiveInterior
}) {
  const [Scene3D, setScene3D] = useState<AirflowScene3DType | null>(null)
  const [gl, setGl] = useState(true)
  const [field, setField] = useState<FlowFieldResult | null>(null)

  const cfg = useMemo(() => liveInteriorToAirflowConfig(interior), [interior])

  useEffect(() => {
    try {
      const c = document.createElement('canvas')
      if (!(c.getContext('webgl2') || c.getContext('webgl'))) {
        setGl(false)
        return
      }
    } catch {
      setGl(false)
      return
    }
    let off = false
    void import('@/components/AirflowScene3D').then((m) => {
      if (!off) setScene3D(() => m.default)
    })
    return () => {
      off = true
    }
  }, [])

  useEffect(() => {
    if (!Scene3D || !gl) return
    let cancelled = false
    const fan = FAN_PROFILES[1] ?? FAN_PROFILES[0]
    const summary = evaluateAirflowConfig(
      cfg.slots,
      fan,
      true,
      24,
      cfg.coolerMode,
      cfg.gpuExhaustMode,
      cfg.gpuTdpW,
      cfg.cpuTdpW,
      cfg.gpuFanCount,
      cfg.psuAirflowMode,
      cfg.gpuProfile.benchTempC,
    )
    void solveAirflowClient(
      cfg.slots,
      summary.perSlot,
      68,
      58,
      cfg.coolerMode,
      cfg.gpuExhaustMode,
      24,
      cfg.caseLayout,
      cfg.gpuTdpW,
      cfg.cpuTdpW,
      {
        depthMm: cfg.caseProfile.depthMm,
        heightMm: cfg.caseProfile.heightMm,
        widthMm: cfg.caseProfile.widthMm,
      },
      cfg.gpuFanCount,
      cfg.psuAirflowMode,
    ).then((res) => {
      if (!cancelled) setField(res)
    })
    return () => {
      cancelled = true
    }
  }, [Scene3D, gl, cfg])

  const flat = (
    <div style={{ width: '100%', maxWidth: 640, margin: '0 auto' }}>
      <Gabinete2D interior={interior} compact />
    </div>
  )

  if (!gl || !Scene3D) {
    return <div style={{ aspectRatio: '1 / 0.82', display: 'grid', placeItems: 'center' }}>{flat}</div>
  }

  return (
    <div
      className="relative w-full overflow-hidden rounded-2xl border"
      style={{
        aspectRatio: '1 / 0.82',
        background: '#0a0c10',
        borderColor: 'var(--line, #222630)',
      }}
    >
      <Scene3D
        slots={cfg.slots}
        caseProfile={cfg.caseProfile}
        gpuProfile={cfg.gpuProfile}
        caseLayout={cfg.caseLayout}
        coolerMode={cfg.coolerMode}
        gpuExhaustMode={cfg.gpuExhaustMode}
        gpuFanCount={cfg.gpuFanCount}
        field={field}
        solving={!field}
        heroMode
        autoRotate
        fillContainer
      />

      {/* Selo discreto no topo esquerdo: motor físico vivo */}
      <div
        className="pointer-events-none absolute left-3 top-3 flex items-center gap-2 rounded-full px-2.5 py-1 text-[11px] font-medium"
        style={{
          background: 'rgba(10, 12, 16, 0.72)',
          border: '1px solid rgba(255,255,255,0.1)',
          color: '#cbd5e1',
          backdropFilter: 'blur(6px)',
        }}
      >
        <span className="inline-block h-2 w-2 rounded-full" style={{ background: '#38bdf8' }} />
        <span>3D CAD 1:100 mm · Túnel de vento ao vivo</span>
      </div>

      {/* Rodapé com atalho direto para o simulador completo */}
      <div
        className="absolute inset-x-3 bottom-3 flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-[11px]"
        style={{
          background: 'rgba(10, 12, 16, 0.78)',
          border: '1px solid rgba(255,255,255,0.09)',
          backdropFilter: 'blur(8px)',
        }}
      >
        <span className="truncate text-neutral-300">
          {interior.case.name ?? cfg.caseProfile.name} · {interior.parts.gpu.name ?? cfg.gpuProfile.name}
        </span>
        <Link
          href="/airflow"
          className="shrink-0 rounded-full px-2.5 py-1 font-semibold transition hover:brightness-110"
          style={{
            background: 'var(--accent-gold, #C9A24B)',
            color: '#111214',
          }}
        >
          Simular meu gabinete →
        </Link>
      </div>
    </div>
  )
}
