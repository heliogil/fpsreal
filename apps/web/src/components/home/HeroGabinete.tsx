'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import type { LiveInterior } from '@/lib/live-server'
import Gabinete2D from '@/components/interior/Gabinete2D'
import { liveInteriorToAirflowConfig, type AdaptedAirflowConfig } from '@/lib/interior-to-airflow'
import { solveAirflowClient, type FlowFieldResult } from '@/lib/airflow-webgpu'
import {
  BASE_FAN_SLOTS,
  evaluateAirflowConfig,
  FAN_PROFILES,
  getNoiseReference,
  type FanRole,
} from '@/lib/fan-profiles'
import { CASE_PROFILES, GPU_PROFILES } from '@/lib/hardware-dimensions'
import type { AirflowCaptureHandle } from '@/components/AirflowScene3D'

type AirflowScene3DType = typeof import('@/components/AirflowScene3D').default
type HeroPreset = 'flagship' | 'rei' | 'trap'
type CamView = '3d' | 'side'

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

function buildThermalTrapConfig(): AdaptedAirflowConfig {
  const caseProfile =
    CASE_PROFILES.find((c) => c.id === 'montech-air-903-max') ??
    CASE_PROFILES.find((c) => c.layout === 'mid-tower') ??
    CASE_PROFILES[0]
  const gpuProfile = GPU_PROFILES.find((g) => g.id === 'rx-9060-xt-3f') ?? GPU_PROFILES[0]
  const rpm = 1200

  const slots = BASE_FAN_SLOTS.map((s) => {
    let role: FanRole = 'none'
    if (!caseProfile.blockedSlots[s.id]) {
      if (s.id === 'front-high') role = 'in'
      else if (s.id === 'rear' || s.id === 'top-rear') role = 'out'
    }
    return { ...s, role, rpm }
  })

  return {
    caseProfile,
    gpuProfile,
    caseLayout: caseProfile.layout,
    coolerMode: 'air-tower',
    gpuExhaustMode: 'standard',
    gpuFanCount: gpuProfile.fanCount,
    psuAirflowMode: 'isolated',
    slots,
    gpuTdpW: gpuProfile.tdpW,
    cpuTdpW: 105,
  }
}

/**
 * Palco 3D acoplado sem pílulas flutuantes sobre o modelo:
 * - Barra superior dedicada para cenários (CH170 Ideal · Build do Rei · Armadilha °C) e vistas (Corte 2D · Ondas dBA).
 * - Viewport 3D 100% desobstruído no centro.
 * - Régua inferior de telemetria física em 12.5–14px (WCAG AA+, zero texto abaixo de 12px).
 */
export default function HeroGabinete({
  interior,
}: {
  components: Record<string, number>
  interior: LiveInterior
}) {
  const [Scene3D, setScene3D] = useState<AirflowScene3DType | null>(null)
  const [gl, setGl] = useState(true)
  const [mode, setMode] = useState<HeroPreset>('flagship')
  const [camView, setCamView] = useState<CamView>('3d')
  const [showNoise, setShowNoise] = useState(false)
  const [field, setField] = useState<FlowFieldResult | null>(null)
  const captureRef = useRef<AirflowCaptureHandle | null>(null)

  const flagshipCfg = useMemo(() => buildFlagshipShowcaseConfig(), [])
  const reiCfg = useMemo(() => liveInteriorToAirflowConfig(interior), [interior])
  const trapCfg = useMemo(() => buildThermalTrapConfig(), [])

  const cfg = mode === 'flagship' ? flagshipCfg : mode === 'rei' ? reiCfg : trapCfg

  const summary = useMemo(() => {
    const fan = FAN_PROFILES[1] ?? FAN_PROFILES[0]
    return evaluateAirflowConfig(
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
  }, [cfg])

  const noiseRef = useMemo(() => getNoiseReference(summary.totalDba), [summary.totalDba])
  const gpuClearanceMm = useMemo(() => {
    if (mode === 'rei' && interior.clearances?.gpu?.remaining_mm != null) {
      return Math.round(interior.clearances.gpu.remaining_mm)
    }
    return Math.round(cfg.caseProfile.maxGpuMm - cfg.gpuProfile.lengthMm)
  }, [mode, interior, cfg])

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
      if (!cancelled) setField(res)
    })
    return () => {
      cancelled = true
    }
  }, [Scene3D, gl, cfg, summary])

  const handleToggleCamera = () => {
    const next: CamView = camView === '3d' ? 'side' : '3d'
    setCamView(next)
    captureRef.current?.setCameraView(next === 'side' ? 'side' : 'hero')
  }

  if (!gl || !Scene3D) {
    return (
      <div style={{ aspectRatio: '16 / 11', display: 'grid', placeItems: 'center', background: 'var(--bg-1)', border: '1px solid var(--line)', borderRadius: 12 }}>
        <div style={{ width: '100%', maxWidth: 640, margin: '0 auto' }}>
          <Gabinete2D interior={interior} compact />
        </div>
      </div>
    )
  }

  const tempColor =
    summary.gpuStatus === 'seguro'
      ? 'var(--fresh)'
      : summary.gpuStatus === 'quente'
        ? 'var(--warn)'
        : 'var(--danger)'

  const presetButtons: Array<{ key: HeroPreset; label: string }> = [
    { key: 'flagship', label: 'CH170 Ideal' },
    { key: 'rei', label: 'Build do Rei' },
    { key: 'trap', label: 'Armadilha °C' },
  ]

  return (
    <div
      style={{
        borderRadius: '12px 12px 0 0',
        overflow: 'hidden',
        border: '1px solid var(--line)',
        background: 'var(--stage-bg)',
        transition: 'background-color .28s ease, border-color .28s ease',
      }}
    >
      {/* Barra superior acoplada (acompanha 100% tema claro e escuro) */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          padding: '10px 16px',
          background: 'var(--bg-1)',
          borderBottom: '1px solid var(--line)',
          transition: 'background-color .28s ease, border-color .28s ease',
        }}
      >
        <div role="group" aria-label="Cenário do túnel de vento 3D" style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          {presetButtons.map((p) => {
            const active = mode === p.key
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => setMode(p.key)}
                data-umami-event={`hero-3d-preset-${p.key}`}
                style={{
                  cursor: 'pointer',
                  padding: '4px 0',
                  border: 0,
                  borderBottom: active ? '2px solid var(--accent)' : '2px solid transparent',
                  background: 'transparent',
                  color: active ? 'var(--strong)' : 'var(--dim)',
                  fontSize: 13,
                  fontWeight: active ? 700 : 500,
                  transition: 'color .15s ease, border-color .15s ease',
                }}
              >
                {p.label}
              </button>
            )
          })}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            onClick={handleToggleCamera}
            data-umami-event="hero-3d-camera"
            style={{
              cursor: 'pointer',
              padding: '4px 10px',
              borderRadius: 6,
              border: `1px solid ${camView === 'side' ? 'var(--accent-dim)' : 'var(--line)'}`,
              background: camView === 'side' ? 'var(--accent-soft)' : 'var(--bg-2)',
              color: camView === 'side' ? 'var(--accent-2)' : 'var(--text)',
              fontSize: 12.5,
              fontWeight: 600,
            }}
          >
            {camView === '3d' ? 'Corte 2D' : 'Órbita 3D'}
          </button>

          <button
            type="button"
            onClick={() => setShowNoise((v) => !v)}
            aria-pressed={showNoise}
            data-umami-event="hero-3d-noise"
            style={{
              cursor: 'pointer',
              padding: '4px 10px',
              borderRadius: 6,
              border: `1px solid ${showNoise ? 'var(--accent-dim)' : 'var(--line)'}`,
              background: showNoise ? 'var(--accent-soft)' : 'var(--bg-2)',
              color: showNoise ? 'var(--accent-2)' : 'var(--text)',
              fontSize: 12.5,
              fontWeight: 600,
            }}
          >
            Ondas dBA
          </button>
        </div>
      </div>

      {/* Palco 3D livre de sobreposições (fundo acompanha tema claro/escuro) */}
      <div style={{ position: 'relative', width: '100%', aspectRatio: '16 / 10.5', background: 'var(--stage-bg)' }}>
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
          autoRotate={camView === '3d'}
          fillContainer
          captureRef={captureRef}
          noiseSummary={summary}
          showNoise={showNoise}
        />
      </div>

      {/* Régua inferior de telemetria física acoplada (tema claro e escuro) */}
      <div
        style={{
          padding: '12px 16px',
          background: 'var(--bg-1)',
          borderTop: '1px solid var(--line)',
          transition: 'background-color .28s ease, border-color .28s ease',
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
            gap: 12,
            paddingBottom: 10,
            marginBottom: 10,
            borderBottom: '1px solid var(--line2)',
          }}
        >
          <div>
            <div style={{ fontSize: 12, color: 'var(--dim)' }}>GPU em carga</div>
            <div className="mono" style={{ fontSize: 14, fontWeight: 700, color: tempColor }}>
              ~{Math.round(summary.gpuTempEstC)}°C · {summary.gpuStatus}
            </div>
          </div>

          <div>
            <div style={{ fontSize: 12, color: 'var(--dim)' }}>Vazão e pressão</div>
            <div className="mono" style={{ fontSize: 14, fontWeight: 600, color: 'var(--strong)' }}>
              {Math.round(summary.intakeCfm)} CFM · {summary.pressureBalance}
            </div>
          </div>

          <div>
            <div style={{ fontSize: 12, color: 'var(--dim)' }}>Acústica</div>
            <div className="mono" style={{ fontSize: 14, fontWeight: 600, color: 'var(--strong)' }}>
              {summary.totalDba.toFixed(1)} dBA · {noiseRef.short.toLowerCase()}
            </div>
          </div>

          <div>
            <div style={{ fontSize: 12, color: 'var(--dim)' }}>Folga CAD</div>
            <div
              className="mono"
              style={{
                fontSize: 14,
                fontWeight: 600,
                color: gpuClearanceMm >= 20 ? 'var(--fresh)' : gpuClearanceMm >= 0 ? 'var(--warn)' : 'var(--danger)',
              }}
            >
              {gpuClearanceMm >= 0 ? `+${gpuClearanceMm}` : gpuClearanceMm} mm
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <span style={{ fontSize: 13, color: 'var(--dim)' }}>
            {mode === 'flagship'
              ? 'Escala 1:100 mm · DeepCool CH170 PLUS · AIO 240 · RX 9060 XT'
              : mode === 'trap'
                ? 'Contraste térmico · 1 entrada alta + 2 saídas (GPU sem ar frio)'
                : `${interior.case.name ?? cfg.caseProfile.name} · ${interior.parts.gpu.name ?? cfg.gpuProfile.name}`}
          </span>
          <Link
            href="/airflow"
            data-umami-event="hero-3d-open-lab"
            style={{
              fontSize: 13.5,
              fontWeight: 600,
              color: 'var(--accent-2)',
              textDecoration: 'none',
            }}
          >
            Abrir túnel de vento
          </Link>
        </div>
      </div>
    </div>
  )
}
