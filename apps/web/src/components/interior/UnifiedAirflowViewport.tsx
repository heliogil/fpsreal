'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import type { LiveInterior } from '@/lib/live-server'
import AirflowScene3D from '@/components/AirflowScene3D'
import { liveInteriorToAirflowConfig } from '@/lib/interior-to-airflow'
import { solveAirflowClient, type FlowFieldResult } from '@/lib/airflow-webgpu'
import { evaluateAirflowConfig, FAN_PROFILES } from '@/lib/fan-profiles'

/**
 * Viewport unificado que pluga o motor único `AirflowScene3D` (CAD 1:100 mm +
 * Navier-Stokes 2D) dentro do `GabineteVivoLive` (/montar e páginas de build),
 * eliminando o antigo Viewer3D / glTF estático.
 */
export default function UnifiedAirflowViewport({
  interior,
}: {
  interior: LiveInterior
}) {
  const cfg = useMemo(() => liveInteriorToAirflowConfig(interior), [interior])
  const [field, setField] = useState<FlowFieldResult | null>(null)
  const [solving, setSolving] = useState(true)

  useEffect(() => {
    let cancelled = false
    setSolving(true)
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
      cfg.gpuProfile.alternateSpinning ?? cfg.gpuFanCount === 3,
      cfg.gpuProfile.lengthMm,
    ).then((res) => {
      if (!cancelled) {
        setField(res)
        setSolving(false)
      }
    })
    return () => {
      cancelled = true
    }
  }, [cfg])

  return (
    <div className="space-y-2">
      <AirflowScene3D
        slots={cfg.slots}
        caseProfile={cfg.caseProfile}
        gpuProfile={cfg.gpuProfile}
        caseLayout={cfg.caseLayout}
        coolerMode={cfg.coolerMode}
        gpuExhaustMode={cfg.gpuExhaustMode}
        gpuFanCount={cfg.gpuFanCount}
        field={field}
        solving={solving}
      />
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2 text-xs"
        style={{ color: 'var(--dim)' }}
      >
        <span>
          Motor unificado 1:100 mm · {cfg.caseProfile.name} · {cfg.gpuProfile.name}
        </span>
        <Link
          href="/airflow"
          className="font-semibold underline-offset-2 hover:underline"
          style={{ color: 'var(--accent, #C9A24B)' }}
        >
          Abrir no Simulador Completo (16 gabinetes) →
        </Link>
      </div>
    </div>
  )
}
