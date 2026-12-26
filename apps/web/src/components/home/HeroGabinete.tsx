'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import type { LiveInterior } from '@/lib/live-server'
import Gabinete2D from '@/components/interior/Gabinete2D'
import { liveInteriorToAirflowConfig, type AdaptedAirflowConfig } from '@/lib/interior-to-airflow'
import { solveAirflowClient, type FlowFieldResult } from '@/lib/airflow-webgpu'
import { BASE_FAN_SLOTS, evaluateAirflowConfig, FAN_PROFILES, type FanRole } from '@/lib/fan-profiles'
import { CASE_PROFILES, GPU_PROFILES } from '@/lib/hardware-dimensions'

type AirflowScene3DType = typeof import('@/components/AirflowScene3D').default

/**
 * Vitrine de referência calibrada em escala 1:100 mm:
 * DeepCool CH170 PLUS + DeepCool Mystique AIO 240 + RX 9060 XT 16GB Triple-Fan (Alternate Spinning).
 */
function buildFlagshipShowcaseConfig(): AdaptedAirflowConfig {
  const caseProfile = CASE_PROFILES.find((c) => c.id === 'deepcool-ch170-plus') ?? CASE_PROFILES[0]
  const gpuProfile = GPU_PROFILES.find((g) => g.id === 'rx-9060-xt-3f') ?? GPU_PROFILES[0]
  const rpm = Math.round((FAN_PROFILES[1]?.maxRpm ?? 1800) * 0.72)

  const slots = BASE_FAN_SLOTS.map((s) => {
    let role: FanRole = 'none'
    if (
      !caseProfile.blockedSlots[s.id] &&
      (s.id === 'front-low' || s.id === 'front-mid' || s.id === 'bottom-front' || s.id === 'top-rear')
    ) {
      role = 'in'
    }
    return { ...s, role, rpm }
  })

  return {
    caseProfile,
    gpuProfile,
    caseLayout: 'vertical-tower',
    coolerMode: 'aio-240-front-in',
    gpuExhaustMode: 'right-exhaust',
    gpuFanCount: 3,
    psuAirflowMode: 'isolated',
    slots,
    gpuTdpW: gpuProfile.tdpW,
    cpuTdpW: 105,
  }
}

/**
 * O gabinete em 3D como protagonista da home (padrão "produto como herói").
 * - SSR / primeiro paint: corte 2D leve (LCP rápido, zero CLS).
 * - Cliente com WebGL: abre na vitrine calibrada 1:100 mm (DeepCool CH170 PLUS + RX 9060 XT Triple-Fan
 *   com Alternate Spinning e túnel de vento Navier-Stokes 2D), com opção de alternar para a build do dia.
 */
export default function HeroGabinete({ interior }: {
  components: Record<string, number>
  interior: LiveInterior
}) {
  const [Scene3D, setScene3D] = useState<AirflowScene3DType | null>(null)
  const [gl, setGl] = useState(true)
  const [mode, setMode] = useState<'flagship' | 'rei'>('flagship')
  const [field, setField] = useState<FlowFieldResult | null>(null)

  const flagshipCfg = useMemo(() => buildFlagshipShowcaseConfig(), [])
  const reiCfg = useMemo(() => liveInteriorToAirflowConfig(interior), [interior])
  const cfg = mode === 'flagship' ? flagshipCfg : reiCfg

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
      cfg.gpuProfile.alternateSpinning ?? cfg.gpuFanCount === 3,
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

      {/* Selo discreto no topo esquerdo + alternador Vitrine / Build do dia */}
      <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-2">
        <div
          className="pointer-events-none flex items-center gap-2 rounded-full px-2.5 py-1 text-[11px] font-medium"
          style={{
            background: 'rgba(10, 12, 16, 0.74)',
            border: '1px solid rgba(255,255,255,0.1)',
            color: '#cbd5e1',
            backdropFilter: 'blur(6px)',
          }}
        >
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: '#38bdf8' }} />
          <span>3D CAD 1:100 mm · Túnel de vento</span>
        </div>

        <button
          type="button"
          onClick={() => setMode((m) => (m === 'flagship' ? 'rei' : 'flagship'))}
          className="rounded-full px-2.5 py-1 text-[10px] font-medium text-neutral-300 transition hover:text-white"
          style={{
            background: 'rgba(10, 12, 16, 0.74)',
            border: '1px solid rgba(255,255,255,0.12)',
            backdropFilter: 'blur(6px)',
          }}
        >
          {mode === 'flagship' ? 'Ver build do dia ↻' : 'Ver CH170 PLUS ↻'}
        </button>
      </div>

      {/* Rodapé com especificação real e atalho direto para o simulador */}
      <div
        className="absolute inset-x-3 bottom-3 flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-[11px]"
        style={{
          background: 'rgba(10, 12, 16, 0.78)',
          border: '1px solid rgba(255,255,255,0.09)',
          backdropFilter: 'blur(8px)',
        }}
      >
        <span className="truncate text-neutral-300">
          {mode === 'flagship'
            ? 'DeepCool CH170 PLUS · AIO 240 · RX 9060 XT 3-Fan'
            : `${interior.case.name ?? cfg.caseProfile.name} · ${interior.parts.gpu.name ?? cfg.gpuProfile.name}`}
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
