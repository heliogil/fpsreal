'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import {
  AIRFLOW_PRESETS,
  BASE_FAN_SLOTS,
  CASE_PROFILES,
  FAN_PROFILES,
  GPU_PROFILES,
  evaluateAirflowConfig,
  getCaseProfile,
  getFanProfile,
  getGpuProfile,
  getNoiseReference,
  isRadiatorSlot,
  matchGpuProfileByName,
  recommendFansForDeficit,
  type CaseLayout,
  type CoolerMode,
  type FanRole,
  type FanSlotConfig,
  type FanSlotId,
  type GpuExhaustMode,
  type GpuFanCount,
  type PsuAirflowMode,
  type SimulationSummary,
} from '@/lib/fan-profiles'
import { solveAirflowClient, type FlowFieldResult } from '@/lib/airflow-webgpu'
import { AirflowAudioEngine } from '@/lib/airflow-audio'
import HardwareDetectChip from '@/components/HardwareDetectChip'

const AirflowScene3D = dynamic(() => import('@/components/AirflowScene3D'), {
  ssr: false,
  loading: () => (
    <div
      className="flex items-center justify-center rounded-xl border text-xs font-mono"
      style={{ height: 460, background: '#0a0c10', borderColor: '#2b2d33', color: '#9ca3af' }}
    >
      Carregando gabinete 3D…
    </div>
  ),
})

function findPreset(presetId: string) {
  return AIRFLOW_PRESETS.find((p) => p.id === presetId) ?? AIRFLOW_PRESETS[0]
}

function makeInitialSlots(presetId: string): FanSlotConfig[] {
  const preset = findPreset(presetId)
  return BASE_FAN_SLOTS.map((s) => ({
    ...s,
    role: preset.slots[s.id],
    rpm: preset.defaultRpm,
  }))
}

function fmtSigned(n: number, suffix: string): string {
  const r = Number(n.toFixed(1))
  return `${r > 0 ? '+' : ''}${r}${suffix}`
}

export default function AirflowPlayground({
  compact = false,
  initialPreset = 'vertical-aio-gpu-right',
}: {
  compact?: boolean
  initialPreset?: string
}) {
  const initP = useMemo(() => findPreset(initialPreset), [initialPreset])
  const [fanId, setFanId] = useState<string>('deepcool-fk120')
  const [dustFilter, setDustFilter] = useState<boolean>(initP.dustFilter)
  const [ambientC, setAmbientC] = useState<number>(24)
  const [caseProfileId, setCaseProfileId] = useState<string>(initP.caseProfileId)
  const [gpuProfileId, setGpuProfileId] = useState<string>('rx-9060-xt-3f')
  const [coolerMode, setCoolerMode] = useState<CoolerMode>(initP.coolerMode)
  const [gpuExhaustMode, setGpuExhaustMode] = useState<GpuExhaustMode>(initP.gpuExhaustMode)
  const [gpuFanCount, setGpuFanCount] = useState<GpuFanCount>(3)
  const [psuMode, setPsuMode] = useState<PsuAirflowMode>('isolated')
  const [slots, setSlots] = useState<FanSlotConfig[]>(() => makeInitialSlots(initialPreset))
  const [selectedSlotId, setSelectedSlotId] = useState<FanSlotId>('front-low')
  const [activePreset, setActivePreset] = useState<string>(initP.id)
  const [scenarioA, setScenarioA] = useState<{ label: string; summary: SimulationSummary } | null>(null)
  const [field, setField] = useState<FlowFieldResult | null>(null)
  const [solving, setSolving] = useState<boolean>(false)
  const [showNoise, setShowNoise] = useState<boolean>(false)
  const [audioEnabled, setAudioEnabled] = useState<boolean>(false)
  const audioRef = useRef<AirflowAudioEngine | null>(null)

  const caseProfile = useMemo(() => getCaseProfile(caseProfileId), [caseProfileId])
  const gpuProfile = useMemo(() => getGpuProfile(gpuProfileId), [gpuProfileId])
  const gpuFitsCase = gpuProfile.lengthMm <= caseProfile.maxGpuMm
  const caseLayout: CaseLayout = caseProfile.layout
  const fan = useMemo(() => getFanProfile(fanId), [fanId])
  const summary = useMemo(
    () =>
      evaluateAirflowConfig(
        slots,
        fan,
        dustFilter,
        ambientC,
        coolerMode,
        gpuExhaustMode,
        gpuProfile.tdpW,
        105,
        gpuFanCount,
        psuMode,
        gpuProfile.benchTempC,
      ),
    [slots, fan, dustFilter, ambientC, coolerMode, gpuExhaustMode, gpuProfile, gpuFanCount, psuMode],
  )
  const recs = useMemo(() => recommendFansForDeficit(fanId), [fanId])
  const noiseRef = useMemo(() => getNoiseReference(summary.totalDba), [summary.totalDba])

  // Atualiza áudio comparativo em tempo real quando ligado e limpa ao desmontar
  useEffect(() => {
    const engine = audioRef.current
    if (!engine) return
    if (audioEnabled) {
      engine.update({
        totalDba: summary.totalDba,
        avgRpm: summary.avgActiveRpm,
        activeFans: summary.activeCount,
        hasPump: coolerMode !== 'air-tower',
        gpuFanCount,
      })
    } else {
      engine.stop()
    }
  }, [audioEnabled, summary.totalDba, summary.avgActiveRpm, summary.activeCount, coolerMode, gpuFanCount])

  useEffect(() => {
    return () => {
      audioRef.current?.dispose()
      audioRef.current = null
    }
  }, [])

  function handleToggleAudio() {
    if (!audioRef.current) {
      audioRef.current = new AirflowAudioEngine()
    }
    if (audioEnabled) {
      audioRef.current.stop()
      setAudioEnabled(false)
    } else {
      const ok = audioRef.current.start({
        totalDba: summary.totalDba,
        avgRpm: summary.avgActiveRpm,
        activeFans: summary.activeCount,
        hasPump: coolerMode !== 'air-tower',
        gpuFanCount,
      })
      if (ok) setAudioEnabled(true)
    }
  }

  useEffect(() => {
    let alive = true
    setSolving(true)
    const timer = setTimeout(() => {
      solveAirflowClient(
        slots,
        summary.perSlot,
        68,
        58,
        coolerMode,
        gpuExhaustMode,
        ambientC,
        caseLayout,
        gpuProfile.tdpW,
        105,
        {
          depthMm: caseProfile.depthMm,
          heightMm: caseProfile.heightMm,
          widthMm: caseProfile.widthMm,
        },
        gpuFanCount,
        psuMode,
      )
        .then((res) => {
          if (alive) setField(res)
        })
        .finally(() => {
          if (alive) setSolving(false)
        })
    }, 70)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [slots, summary.perSlot, coolerMode, gpuExhaustMode, ambientC, caseLayout, caseProfile, gpuProfile, gpuFanCount, psuMode])

  function applyPreset(presetId: string) {
    const preset = findPreset(presetId)
    setActivePreset(preset.id)
    setDustFilter(preset.dustFilter)
    setCaseProfileId(preset.caseProfileId)
    setCoolerMode(preset.coolerMode)
    setGpuExhaustMode(preset.gpuExhaustMode)
    setSlots(
      BASE_FAN_SLOTS.map((s) => ({
        ...s,
        role: preset.slots[s.id],
        rpm: Math.min(fan.maxRpm, Math.max(fan.minRpm, preset.defaultRpm)),
      })),
    )
  }

  function updateSlotRole(id: FanSlotId, role: FanRole) {
    if (caseProfile.blockedSlots[id]) return
    setActivePreset('custom')
    setSlots((prev) => prev.map((s) => (s.id === id ? { ...s, role } : s)))
  }

  function handleGpuChange(nextId: string) {
    const nextGpu = getGpuProfile(nextId)
    setActivePreset('custom')
    setGpuProfileId(nextId)
    setGpuFanCount(nextGpu.fanCount)
  }

  function handleCaseChange(nextId: string) {
    const nextProf = getCaseProfile(nextId)
    setActivePreset('custom')
    setCaseProfileId(nextId)
    // Desliga automaticamente qualquer fan que ficaria dentro de um slot bloqueado no novo gabinete
    setSlots((prev) =>
      prev.map((s) => (nextProf.blockedSlots[s.id] ? { ...s, role: 'none' } : s)),
    )
  }

  function updateSlotRpm(id: FanSlotId, rpm: number) {
    setActivePreset('custom')
    setSlots((prev) => prev.map((s) => (s.id === id ? { ...s, rpm } : s)))
  }

  function applyGlobalSpeedTier(ratio: number) {
    setActivePreset('custom')
    const target = Math.round((fan.minRpm + (fan.maxRpm - fan.minRpm) * ratio) / 50) * 50
    setSlots((prev) => prev.map((s) => (s.role !== 'none' ? { ...s, rpm: target } : s)))
  }

  const speedTiers = useMemo(() => {
    const mk = (label: string, ratio: number) => ({
      label,
      rpm: Math.round((fan.minRpm + (fan.maxRpm - fan.minRpm) * ratio) / 50) * 50,
    })
    return [mk('Silêncio', 0.35), mk('Normal', 0.62), mk('Turbo', 0.85), mk('Máx', 1.0)]
  }, [fan])

  const deltaGpu = scenarioA ? Number((summary.gpuTempDeltaEst - scenarioA.summary.gpuTempDeltaEst).toFixed(1)) : null
  const deltaCpu = scenarioA ? Number((summary.cpuTempDeltaEst - scenarioA.summary.cpuTempDeltaEst).toFixed(1)) : null
  const deltaDba = scenarioA ? Number((summary.totalDba - scenarioA.summary.totalDba).toFixed(1)) : null
  const needsIntakeUpgrade = summary.pressureBalance === 'negativa' || summary.intakeCfm < 60
  const activePresetLabel = AIRFLOW_PRESETS.find((p) => p.id === activePreset)?.name ?? 'Personalizado'

  return (
    <div className={compact ? 'space-y-3' : 'space-y-6'}>
      {!compact && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {AIRFLOW_PRESETS.map((p) => {
              const active = activePreset === p.id
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p.id)}
                  className="rounded-lg border px-3 py-1.5 text-xs font-medium transition"
                  style={{
                    borderColor: active ? 'var(--accent-gold, #C9A24B)' : 'var(--border, #2b2d33)',
                    background: active ? 'rgba(201, 162, 75, 0.14)' : 'var(--elevated, #181a1f)',
                    color: active ? 'var(--strong, #fff)' : 'var(--dim, #a7a5a0)',
                  }}
                  title={p.description}
                >
                  {p.name}
                </button>
              )
            })}
          </div>
          <HardwareDetectChip
            labelPrefix="Sua GPU:"
            onUseGpu={(detected) => {
              const hit = matchGpuProfileByName(detected)
              if (hit) handleGpuChange(hit.id)
            }}
          />
        </div>
      )}

      <div className={`grid gap-6 ${compact ? 'grid-cols-1' : 'lg:grid-cols-[1.35fr_1fr]'}`}>
        <div className="space-y-3">
          <AirflowScene3D
            slots={slots}
            caseProfile={caseProfile}
            gpuProfile={gpuProfile}
            caseLayout={caseLayout}
            coolerMode={coolerMode}
            gpuExhaustMode={gpuExhaustMode}
            gpuFanCount={gpuFanCount}
            field={field}
            solving={solving}
            compact={compact}
            noiseSummary={summary}
            showNoise={showNoise}
            onToggleNoise={() => setShowNoise((v) => !v)}
            audioEnabled={audioEnabled}
            onToggleAudio={handleToggleAudio}
            onCycleSlot={updateSlotRole}
          />

          {/* KPIs com temperatura esperada em °C, margem segura e referência explícita */}
          <div className={`grid gap-2.5 ${compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4 gap-3'}`}>
            {(() => {
              const tone = (st: 'seguro' | 'quente' | 'limite') =>
                st === 'seguro'
                  ? { color: '#7fd6a3', label: '● Seguro' }
                  : st === 'quente'
                    ? { color: '#f59e0b', label: '● Quente' }
                    : { color: '#ef4444', label: '⚠ Limite' }
              const gTone = tone(summary.gpuStatus)
              const cTone = tone(summary.cpuStatus)
              const gpuBarPct = Math.min(100, Math.max(12, Math.round(((summary.gpuTempEstC - 35) / (90 - 35)) * 100)))
              const cpuBarPct = Math.min(100, Math.max(12, Math.round(((summary.cpuTempEstC - 35) / (98 - 35)) * 100)))
              return (
                <>
                  <div className="rounded-lg border p-2.5 space-y-1" style={{ borderColor: 'var(--border, #2b2d33)', background: 'var(--elevated, #15171c)' }}>
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--dim, #a7a5a0)' }}>GPU em jogo</span>
                      <span className="text-[10px] font-semibold" style={{ color: gTone.color }}>{gTone.label}</span>
                    </div>
                    <div className="flex items-baseline gap-1.5">
                      <span className="font-mono text-xl font-bold whitespace-nowrap" style={{ color: gTone.color }}>
                        ~{summary.gpuTempEstC} °C
                      </span>
                      <span className="font-mono text-[10px]" style={{ color: 'var(--dim, #a7a5a0)' }}>
                        ({fmtSigned(summary.gpuTempDeltaEst, '°')})
                      </span>
                    </div>
                    <div className="h-1 w-full rounded bg-[#232730] overflow-hidden">
                      <div className="h-full rounded transition-all" style={{ width: `${gpuBarPct}%`, background: gTone.color }} />
                    </div>
                    <div className="text-[10px]" style={{ color: 'var(--dim2, #8b8984)' }}>
                      vs. bancada ~{gpuProfile.benchTempC} °C · máx {gpuProfile.maxSafeC} °C
                    </div>
                  </div>

                  <div className="rounded-lg border p-2.5 space-y-1" style={{ borderColor: 'var(--border, #2b2d33)', background: 'var(--elevated, #15171c)' }}>
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--dim, #a7a5a0)' }}>CPU em jogo</span>
                      <span className="text-[10px] font-semibold" style={{ color: cTone.color }}>{cTone.label}</span>
                    </div>
                    <div className="flex items-baseline gap-1.5">
                      <span className="font-mono text-xl font-bold whitespace-nowrap" style={{ color: cTone.color }}>
                        ~{summary.cpuTempEstC} °C
                      </span>
                      <span className="font-mono text-[10px]" style={{ color: 'var(--dim, #a7a5a0)' }}>
                        ({fmtSigned(summary.cpuTempDeltaEst, '°')})
                      </span>
                    </div>
                    <div className="h-1 w-full rounded bg-[#232730] overflow-hidden">
                      <div className="h-full rounded transition-all" style={{ width: `${cpuBarPct}%`, background: cTone.color }} />
                    </div>
                    <div className="text-[10px]" style={{ color: 'var(--dim2, #8b8984)' }}>
                      vs. bancada ~68 °C · máx 95 °C
                    </div>
                  </div>
                </>
              )
            })()}
            <div
              className="rounded-lg border p-2.5 space-y-1 transition"
              style={{
                borderColor: showNoise ? 'rgba(192, 132, 252, 0.55)' : 'var(--border, #2b2d33)',
                background: showNoise ? 'rgba(88, 28, 135, 0.14)' : 'var(--elevated, #15171c)',
              }}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--dim, #a7a5a0)' }}>Ruído total</span>
                {!compact && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setShowNoise((v) => !v)}
                      className="rounded px-1.5 py-0.5 text-[9px] font-semibold transition"
                      style={{
                        background: showNoise ? 'rgba(168,85,247,0.3)' : '#232730',
                        color: showNoise ? '#e9d5ff' : '#cbd5e1',
                      }}
                      title="Abrir mapa 3D e detalhamento de decibéis por fan"
                    >
                      {showNoise ? 'Mapa ON' : 'Ver dBA'}
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleAudio}
                      className="rounded px-1.5 py-0.5 text-[9px] font-semibold transition"
                      style={{
                        background: audioEnabled ? 'rgba(16,185,129,0.28)' : '#232730',
                        color: audioEnabled ? '#6ee7b7' : '#cbd5e1',
                      }}
                      title="Ouvir simulação comparativa de ruído (Web Audio API)"
                    >
                      {audioEnabled ? '🔊' : '🔇'}
                    </button>
                  </div>
                )}
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="font-mono text-xl font-bold whitespace-nowrap" style={{ color: noiseRef.color }}>
                  {summary.totalDba.toFixed(1)} dBA
                </span>
                <span className="text-[10px] font-semibold" style={{ color: noiseRef.color }}>
                  {noiseRef.short}
                </span>
              </div>
              <div className="h-1 w-full rounded bg-[#232730] overflow-hidden">
                <div className="h-full rounded transition-all" style={{ width: `${noiseRef.barPct}%`, background: noiseRef.color }} />
              </div>
              <div className="text-[10px] truncate" style={{ color: 'var(--dim2, #8b8984)' }} title={noiseRef.everyday}>
                {noiseRef.everyday} · {summary.activeCount} fans
              </div>
            </div>
            <div className="rounded-lg border p-2.5 space-y-1" style={{ borderColor: 'var(--border, #2b2d33)', background: 'var(--elevated, #15171c)' }}>
              <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--dim, #a7a5a0)' }}>Balanço CFM</div>
              <div className="font-mono text-xl font-bold whitespace-nowrap">
                {Math.round(summary.intakeCfm)} / {Math.round(summary.exhaustCfm)}
              </div>
              <div
                className="text-[10px] font-semibold uppercase whitespace-nowrap"
                style={{
                  color:
                    summary.pressureBalance === 'positiva'
                      ? '#7fd6a3'
                      : summary.pressureBalance === 'negativa'
                        ? '#ef4444'
                        : '#93c5fd',
                }}
              >
                {summary.pressureBalance} ({fmtSigned(summary.estimatedPa, ' Pa')})
              </div>
            </div>
          </div>

          {/* Raio-X Acústico (dBA por fonte + régua prática + áudio comparativo) */}
          {!compact && showNoise && (
            <div
              className="rounded-lg border px-4 py-3 text-xs space-y-3"
              style={{ borderColor: 'rgba(192, 132, 252, 0.38)', background: 'rgba(88, 28, 135, 0.09)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-semibold" style={{ color: '#f3e8ff' }}>
                    Raio-X Acústico — Soma logarítmica ({summary.totalDba.toFixed(1)} dBA)
                  </div>
                  <div className="text-[11px]" style={{ color: '#d8b4fe' }}>
                    Referência prática: <strong>{noiseRef.everyday}</strong>
                    {summary.dominantNoiseSource && (
                      <>
                        {' '}· Maior fonte:{' '}
                        <strong style={{ color: '#fca5a5' }}>
                          {summary.dominantNoiseSource.label} ({summary.dominantNoiseSource.dba.toFixed(1)} dBA, {summary.dominantNoiseSource.sharePct}% da energia)
                        </strong>
                      </>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleToggleAudio}
                  className="rounded-md border px-2.5 py-1 text-[11px] font-semibold transition"
                  style={{
                    borderColor: audioEnabled ? 'rgba(52,211,153,0.55)' : 'rgba(192,132,252,0.45)',
                    background: audioEnabled ? 'rgba(16,185,129,0.2)' : 'rgba(168,85,247,0.16)',
                    color: audioEnabled ? '#6ee7b7' : '#e9d5ff',
                  }}
                >
                  {audioEnabled ? '🔊 Parar áudio comparativo' : '🔇 Ouvir ruído (comparativo)'}
                </button>
              </div>

              {/* Régua visual 20..48 dBA */}
              <div className="space-y-1">
                <div className="relative h-2 w-full rounded-full overflow-hidden" style={{ background: 'linear-gradient(90deg, #22c55e 0%, #84cc16 32%, #facc15 58%, #f97316 80%, #ef4444 100%)' }}>
                  <div
                    className="absolute top-0 bottom-0 w-1 bg-white shadow"
                    style={{ left: `calc(${noiseRef.barPct}% - 2px)` }}
                  />
                </div>
                <div className="flex justify-between font-mono text-[10px]" style={{ color: 'var(--dim, #a7a5a0)' }}>
                  <span>20 dBA (Quarto)</span>
                  <span>30 dBA (Biblioteca)</span>
                  <span>38 dBA (Escritório)</span>
                  <span>48 dBA (Alto)</span>
                </div>
              </div>

              {/* Fontes ordenadas por dBA */}
              <div className="grid gap-1.5 sm:grid-cols-2">
                {summary.noiseSources.map((src, idx) => {
                  const isDom = idx === 0
                  const barW = Math.max(8, Math.min(100, src.sharePct))
                  return (
                    <div
                      key={src.id}
                      className="rounded border px-2.5 py-1.5 space-y-1"
                      style={{
                        borderColor: isDom ? 'rgba(248, 113, 113, 0.45)' : 'rgba(148, 163, 184, 0.16)',
                        background: isDom ? 'rgba(239, 68, 68, 0.08)' : 'rgba(15, 18, 25, 0.55)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="truncate font-medium" style={{ color: isDom ? '#fecaca' : '#e2e8f0' }}>
                          {isDom ? '★ ' : ''}
                          {src.label}
                          {src.rpm ? ` · ${src.rpm} RPM` : ''}
                        </span>
                        <span className="font-mono font-bold whitespace-nowrap" style={{ color: isDom ? '#fca5a5' : '#d8b4fe' }}>
                          {src.dba.toFixed(1)} dBA <span className="font-normal text-[10px] opacity-80">({src.sharePct}%)</span>
                        </span>
                      </div>
                      <div className="h-1 w-full rounded bg-[#232730] overflow-hidden">
                        <div
                          className="h-full rounded transition-all"
                          style={{ width: `${barW}%`, background: isDom ? '#f87171' : '#a78bfa' }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>

              <div className="text-[10px]" style={{ color: 'var(--dim, #a7a5a0)' }}>
                <strong>Dica acústica:</strong> decibéis somam em escala logarítmica — baixar a RPM da fonte marcada com ★ reduz muito mais o ruído total do que desligar uma fan já silenciosa.
                {audioEnabled && (
                  <>
                    {' '}· <span style={{ color: '#6ee7b7' }}>O áudio sintetizado é <strong>comparativo</strong> (não calibrado em dBA real, pois depende do volume do seu fone/sistema).</span>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Diagnóstico inteligente de hotspots & AIO */}
          {!compact && (
            <div
              className="rounded-lg border px-4 py-3 text-xs space-y-1.5"
              style={{ borderColor: 'var(--border, #2b2d33)', background: 'rgba(56, 189, 248, 0.05)' }}
            >
              <div className="font-semibold" style={{ color: '#e2e8f0' }}>
                Túnel de vento físico (Navier-Stokes 2D + Boussinesq + Watts reais):
              </div>
              {field && (
                <div className="flex flex-wrap gap-3 font-mono text-[11px]" style={{ color: '#bae6fd' }}>
                  <span>Ar na entrada da GPU: <strong>{field.gpuIntakeAirC} °C</strong></span>
                  <span>Pico de ar interno: <strong>{field.maxAirTempC} °C</strong></span>
                  <span>Velocidade média: <strong>{field.avgSpeed} m/s</strong></span>
                  <span>Recirculação/vórtices: <strong>{field.vorticityScore}/100</strong></span>
                </div>
              )}
              <ul className="space-y-1 text-[11px]" style={{ color: 'var(--dim, #a7a5a0)' }}>
                {coolerMode === 'aio-240-front-in' && (
                  <li>
                    • <strong>AIO 240 mm como Intake (esquerda):</strong> a CPU recebe ar 100% ambiente (~5,5 °C mais fria), mas o radiador pré-aquece o ar interno em ~{summary.preheatedIntakeC} °C e exige fans de alta pressão estática.
                  </li>
                )}
                {coolerMode === 'aio-240-top-out' && (
                  <li>
                    • <strong>AIO 240 mm como Exaustão (topo):</strong> a GPU recebe ar 100% frio, porém o radiador puxa o ar já aquecido pela GPU.
                  </li>
                )}
                {gpuExhaustMode === 'right-exhaust' && (
                  <li>
                    • <strong>GPU Triple-Fan exaurindo na direita:</strong> atua como dreno ativo (~+{summary.gpuExhaustAssistCfm} CFM de saída), evitando acúmulo de calor no fundo quando há entradas no topo e na base.
                  </li>
                )}
                {summary.vrmTempWarning && (
                  <li style={{ color: '#fdba74' }}>
                    • ⚠ <strong>Atenção aos VRMs:</strong> com Water Cooler e sem nenhuma fan no topo ou traseira, a região do VRM da placa-mãe acumula calor.
                  </li>
                )}
                <li>
                  • <strong>RAM (DDR5/PMIC ~{summary.ramHeatWattsEst} W) e Fonte/PSU (~{summary.psuHeatWattsEst} W de perdas):</strong> incluídos no campo térmico — a fonte aquece o shroud sob a GPU e os pentes de RAM precisam de brisa superior/frontal{summary.ramHeatWarning ? ' (⚠ fluxo fraco na zona da RAM com AIO!)' : ' (fluxo OK na zona da RAM)'}.
                </li>
              </ul>
            </div>
          )}

          {/* Comparador A/B gratuito */}
          {!compact && (
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs"
              style={{ borderColor: 'var(--border, #2b2d33)', background: 'rgba(123, 168, 106, 0.06)' }}
            >
              <div>
                {scenarioA ? (
                  <div className="space-y-0.5">
                    <div className="font-semibold">Comparando vs. Cenário A ({scenarioA.label})</div>
                    <div className="font-mono">
                      GPU:{' '}
                      <span style={{ color: (deltaGpu ?? 0) <= 0 ? '#7fd6a3' : '#f59e0b' }}>
                        {fmtSigned(deltaGpu ?? 0, ' °C')}
                      </span>{' '}
                      · CPU:{' '}
                      <span style={{ color: (deltaCpu ?? 0) <= 0 ? '#7fd6a3' : '#f59e0b' }}>
                        {fmtSigned(deltaCpu ?? 0, ' °C')}
                      </span>{' '}
                      · Ruído:{' '}
                      <span style={{ color: (deltaDba ?? 0) <= 0 ? '#7fd6a3' : '#f59e0b' }}>
                        {fmtSigned(deltaDba ?? 0, ' dBA')}
                      </span>
                    </div>
                  </div>
                ) : (
                  <span style={{ color: 'var(--dim, #a7a5a0)' }}>
                    Fixe o Cenário A para comparar Air vs. Water Cooler, entrada na base ou exaustão da GPU (100% grátis).
                  </span>
                )}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setScenarioA({
                      label: `${activePresetLabel} · ${summary.activeCount} fans`,
                      summary,
                    })
                  }
                  className="rounded border px-3 py-1.5 font-semibold"
                  style={{ borderColor: 'var(--accent-gold, #C9A24B)', color: 'var(--accent-gold, #C9A24B)' }}
                >
                  {scenarioA ? 'Atualizar Cenário A' : 'Fixar Cenário A'}
                </button>
                {scenarioA && (
                  <button
                    type="button"
                    onClick={() => setScenarioA(null)}
                    className="rounded border px-2 py-1.5"
                    style={{ borderColor: 'var(--border, #2b2d33)', color: 'var(--dim, #a7a5a0)' }}
                  >
                    Limpar
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Controles laterais */}
        {!compact && (
          <div className="space-y-4">
            <div className="rounded-xl border p-4 space-y-3" style={{ borderColor: 'var(--border, #2b2d33)', background: 'var(--elevated, #15171c)' }}>
              <div>
                <label className="block text-xs uppercase tracking-wider mb-1" style={{ color: 'var(--dim, #a7a5a0)' }}>
                  Tamanho / Modelo do Gabinete (dimensões reais em mm)
                </label>
                <select
                  value={caseProfileId}
                  onChange={(e) => handleCaseChange(e.target.value)}
                  className="w-full rounded-md border px-3 py-2 text-xs"
                  style={{ background: '#0e1013', borderColor: 'var(--border, #2b2d33)', color: '#fff' }}
                >
                  {CASE_PROFILES.map((cp) => (
                    <option key={cp.id} value={cp.id}>
                      {cp.name} — {cp.depthMm}×{cp.heightMm}×{cp.widthMm} mm ({cp.volumeL} L)
                    </option>
                  ))}
                </select>
                <div className="mt-1 text-[11px]" style={{ color: 'var(--dim, #a7a5a0)' }}>
                  {caseProfile.note} · Ext: {caseProfile.extDimsLabel} · Troca:{' '}
                  <strong className="font-mono">
                    {((summary.intakeCfm * 28.3168) / Math.max(1, caseProfile.volumeL)).toFixed(0)}×/min
                  </strong>
                </div>
              </div>

              <div>
                <label className="block text-xs uppercase tracking-wider mb-1" style={{ color: 'var(--dim, #a7a5a0)' }}>
                  Placa de Vídeo (dimensões + TDP reais · 15 modelos)
                </label>
                <select
                  value={gpuProfileId}
                  onChange={(e) => handleGpuChange(e.target.value)}
                  className="w-full rounded-md border px-3 py-2 text-xs"
                  style={{ background: '#0e1013', borderColor: gpuFitsCase ? 'var(--border, #2b2d33)' : '#ef4444', color: '#fff' }}
                >
                  {GPU_PROFILES.map((gp) => (
                    <option key={gp.id} value={gp.id}>
                      {gp.name} — {gp.lengthMm}×{gp.thicknessMm} mm · {gp.tdpW} W
                    </option>
                  ))}
                </select>
                {!gpuFitsCase ? (
                  <div className="mt-1 text-[11px] font-semibold" style={{ color: '#f87171' }}>
                    ⚠ Incompatível: GPU ({gpuProfile.lengthMm} mm) excede o máximo do gabinete ({caseProfile.maxGpuMm} mm).
                  </div>
                ) : (
                  <div className="mt-1 text-[11px]" style={{ color: 'var(--dim, #a7a5a0)' }}>
                    Folga de comprimento: <strong className="font-mono">{caseProfile.maxGpuMm - gpuProfile.lengthMm} mm</strong> · TDP {gpuProfile.tdpW} W
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs uppercase tracking-wider mb-1" style={{ color: 'var(--dim, #a7a5a0)' }}>
                  Refrigeração da CPU (Air vs. Water Cooler)
                </label>
                <select
                  value={coolerMode}
                  onChange={(e) => {
                    setActivePreset('custom')
                    setCoolerMode(e.target.value as CoolerMode)
                  }}
                  className="w-full rounded-md border px-3 py-2 text-xs"
                  style={{ background: '#0e1013', borderColor: 'var(--border, #2b2d33)', color: '#fff' }}
                >
                  <option value="aio-240-front-in">Water Cooler 240 mm — Intake na esquerda/frente</option>
                  <option value="aio-240-top-out">Water Cooler 240 mm — Exaustão no topo</option>
                  <option value="air-tower">Air Cooler Torre 120 mm</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-end">
                <div>
                  <label className="block text-xs uppercase tracking-wider mb-1" style={{ color: 'var(--dim, #a7a5a0)' }}>
                    Orientação do vento da GPU
                  </label>
                  <select
                    value={gpuExhaustMode}
                    onChange={(e) => {
                      setActivePreset('custom')
                      setGpuExhaustMode(e.target.value as GpuExhaustMode)
                    }}
                    className="w-full rounded-md border px-3 py-2 text-xs"
                    style={{ background: '#0e1013', borderColor: 'var(--border, #2b2d33)', color: '#fff' }}
                  >
                    <option value="right-exhaust">Exaustão na lateral direita (sopra →)</option>
                    <option value="right-intake">Entrada pela lateral direita (puxa ←)</option>
                    <option value="standard">Axial padrão (puxa de baixo ↑)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs uppercase tracking-wider mb-1" style={{ color: 'var(--dim, #a7a5a0)' }}>
                    Fans GPU
                  </label>
                  <div className="inline-flex rounded-md border overflow-hidden" style={{ borderColor: 'var(--border, #2b2d33)' }}>
                    {([1, 2, 3] as GpuFanCount[]).map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => {
                          setActivePreset('custom')
                          setGpuFanCount(cnt)
                        }}
                        className="px-2.5 py-2 text-xs font-mono font-semibold transition"
                        style={{
                          background: gpuFanCount === cnt ? 'var(--accent-gold, #C9A24B)' : '#0e1013',
                          color: gpuFanCount === cnt ? '#111214' : '#9ca3af',
                        }}
                      >
                        {cnt}×
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs uppercase tracking-wider mb-1" style={{ color: 'var(--dim, #a7a5a0)' }}>
                  Fluxo da Fonte (PSU)
                </label>
                <select
                  value={psuMode}
                  onChange={(e) => setPsuMode(e.target.value as PsuAirflowMode)}
                  className="w-full rounded-md border px-3 py-2 text-xs"
                  style={{ background: '#0e1013', borderColor: 'var(--border, #2b2d33)', color: '#fff' }}
                >
                  <option value="isolated">Isolada — puxa ar frio de fora e joga fora (padrão)</option>
                  <option value="internal-exhaust">Exaustora — puxa ar interno (~24 CFM) e joga fora</option>
                </select>
              </div>

              <div>
                <label className="block text-xs uppercase tracking-wider mb-1" style={{ color: 'var(--dim, #a7a5a0)' }}>
                  Modelo da ventoinha (120 mm)
                </label>
                <select
                  value={fanId}
                  onChange={(e) => setFanId(e.target.value)}
                  className="w-full rounded-md border px-3 py-2 text-xs"
                  style={{ background: '#0e1013', borderColor: 'var(--border, #2b2d33)', color: '#fff' }}
                >
                  {FAN_PROFILES.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} — {f.maxCfm} CFM · {f.maxPressureMmH2o} mmH₂O · {f.maxDba} dBA
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between gap-4 pt-1">
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={dustFilter}
                    onChange={(e) => setDustFilter(e.target.checked)}
                  />
                  Filtro de poeira
                </label>
                <label className="inline-flex items-center gap-2 text-xs">
                  Ambiente:
                  <span className="font-mono font-semibold">{ambientC} °C</span>
                  <input
                    type="range"
                    min={18}
                    max={36}
                    value={ambientC}
                    onChange={(e) => setAmbientC(Number(e.target.value))}
                    className="w-20"
                  />
                </label>
              </div>
            </div>

            {/* Mapa visual interativo dos 8 slots de ventoinhas */}
            <div className="rounded-xl border p-4 space-y-3" style={{ borderColor: 'var(--border, #2b2d33)', background: 'var(--elevated, #15171c)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs uppercase tracking-wider" style={{ color: 'var(--dim, #a7a5a0)' }}>
                  Mapa de ventoinhas (clique para girar In / Out / Off)
                </div>
                <div className="flex items-center gap-1 text-[10px]">
                  <span style={{ color: 'var(--dim2, #8b8984)' }}>Todas:</span>
                  {[
                    { label: 'Silêncio', r: 0.35 },
                    { label: 'Normal', r: 0.62 },
                    { label: 'Turbo', r: 0.85 },
                  ].map((t) => (
                    <button
                      key={t.label}
                      type="button"
                      onClick={() => applyGlobalSpeedTier(t.r)}
                      className="rounded border px-1.5 py-0.5 hover:text-white transition"
                      style={{ borderColor: '#2d3139', color: '#9ca3af' }}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {(() => {
                const byId = Object.fromEntries(slots.map((s) => [s.id, s])) as Record<FanSlotId, FanSlotConfig>
                const cycleRole = (r: FanRole): FanRole => (r === 'none' ? 'in' : r === 'in' ? 'out' : 'none')

                const SlotTile = ({ id, short }: { id: FanSlotId; short: string }) => {
                  const s = byId[id]
                  const blockedReason = caseProfile.blockedSlots[id]
                  const onRad = !blockedReason && isRadiatorSlot(id, coolerMode)
                  const isSel = !blockedReason && selectedSlotId === id

                  if (blockedReason) {
                    return (
                      <div
                        className="flex h-12 w-full flex-col items-center justify-center rounded-lg border border-dashed px-2 text-center select-none opacity-60"
                        style={{ background: 'rgba(255,255,255,0.015)', borderColor: '#252933' }}
                        title={`Indisponível neste gabinete: ${blockedReason}`}
                      >
                        <span className="text-[10px] font-medium leading-tight text-neutral-500 truncate max-w-full">
                          {short}
                        </span>
                        <span className="mt-0.5 font-mono text-[9px] text-neutral-500 truncate max-w-full">
                          🔒 {blockedReason.replace('Ocupado pela ', '').replace('Sem espaço ', '')}
                        </span>
                      </div>
                    )
                  }

                  const bg =
                    s.role === 'in'
                      ? 'rgba(2, 132, 199, 0.24)'
                      : s.role === 'out'
                        ? 'rgba(234, 88, 12, 0.24)'
                        : 'rgba(255, 255, 255, 0.03)'
                  const border =
                    isSel
                      ? 'var(--accent-gold, #C9A24B)'
                      : s.role === 'in'
                        ? '#38bdf8'
                        : s.role === 'out'
                          ? '#f97316'
                          : '#2b2f38'
                  const badgeColor = s.role === 'in' ? '#7dd3fc' : s.role === 'out' ? '#fdba74' : '#6b7280'
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSlotId(id)
                        updateSlotRole(id, cycleRole(s.role))
                      }}
                      className="flex h-12 w-full flex-col items-center justify-center rounded-lg border px-2 text-center transition hover:brightness-110"
                      style={{ background: bg, borderColor: border }}
                      title={`${s.label} — clique para alternar In / Out / Off`}
                    >
                      <span className="text-[10px] font-medium leading-tight text-neutral-200 truncate max-w-full">
                        {short}
                      </span>
                      <span className="mt-0.5 font-mono text-[10px] font-bold uppercase whitespace-nowrap" style={{ color: badgeColor }}>
                        {s.role === 'in' ? '↓ IN' : s.role === 'out' ? '↑ OUT' : 'OFF'}
                        {onRad ? ' · RAD' : ''}
                      </span>
                    </button>
                  )
                }

                const selSlot = byId[selectedSlotId] ?? slots[0]
                const selBlocked = Boolean(caseProfile.blockedSlots[selSlot.id])
                const nearest = speedTiers.reduce((best, cur) =>
                  Math.abs(cur.rpm - selSlot.rpm) < Math.abs(best.rpm - selSlot.rpm) ? cur : best,
                )

                return (
                  <div className="space-y-3">
                    {/* Esquema espacial que alterna entre Torre Vertical (alto) e Mid-Tower Horizontal (largo) */}
                    {caseLayout === 'vertical-tower' ? (
                      <div
                        className="mx-auto max-w-[300px] rounded-lg border p-3 space-y-2"
                        style={{ borderColor: '#252933', background: '#0c0e13' }}
                      >
                        {/* Topo: Fonte ATX (esq) | Fan Topo (dir) */}
                        <div className="grid grid-cols-2 gap-2">
                          <SlotTile id="top-front" short="Fonte ATX" />
                          <SlotTile id="top-rear" short="Topo dir." />
                        </div>

                        {/* Corpo Vertical: AIO/Esq (2 slots) | GPU Vertical (dir) */}
                        <div className="grid grid-cols-2 gap-2 items-stretch">
                          <div className="space-y-2">
                            <SlotTile id="front-mid" short="Esq. sup." />
                            <SlotTile id="front-low" short="Esq. inf." />
                          </div>
                          <div
                            className="flex flex-col items-center justify-center rounded-lg border border-dashed px-2 text-center"
                            style={{
                              borderColor: gpuExhaustMode === 'right-intake' ? 'rgba(56,189,248,0.45)' : 'rgba(249,115,22,0.4)',
                              background: gpuExhaustMode === 'right-intake' ? 'rgba(56,189,248,0.06)' : 'rgba(249,115,22,0.05)',
                            }}
                          >
                            <span
                              className="text-[10px] font-semibold"
                              style={{ color: gpuExhaustMode === 'right-intake' ? '#7dd3fc' : '#fdba74' }}
                            >
                              GPU {gpuFanCount}× Fans
                            </span>
                            <span className="mt-0.5 font-mono text-[9px] text-neutral-400">
                              {gpuExhaustMode === 'right-exhaust'
                                ? 'Exaustão →'
                                : gpuExhaustMode === 'right-intake'
                                  ? '← Entrada'
                                  : 'Axial ↑'}
                            </span>
                            <span className="mt-1 font-mono text-[9px] text-neutral-500">
                              {caseProfile.volumeL} L
                            </span>
                          </div>
                        </div>

                        {/* Base: 1 fan centralizada */}
                        <div className="grid grid-cols-2 gap-2">
                          <SlotTile id="bottom-front" short="Base (piso)" />
                          <SlotTile id="bottom-rear" short="Base tras." />
                        </div>
                      </div>
                    ) : (
                      <div
                        className="rounded-lg border p-3 space-y-2"
                        style={{ borderColor: '#252933', background: '#0c0e13' }}
                      >
                        {/* Topo Horizontal */}
                        <div className="grid grid-cols-3 gap-2">
                          <div className="h-12" />
                          <SlotTile id="top-front" short="Topo front." />
                          <SlotTile id="top-rear" short="Topo tras." />
                        </div>

                        {/* Miolo Horizontal: 3 Frontais | Câmara | Traseira */}
                        <div className="grid grid-cols-3 gap-2 items-center">
                          <div className="space-y-2">
                            <SlotTile id="front-high" short="Frente alta" />
                            <SlotTile id="front-mid" short="Frente média" />
                            <SlotTile id="front-low" short="Frente baixa" />
                          </div>

                          <div
                            className="flex h-full min-h-[156px] flex-col items-center justify-center rounded-lg border border-dashed px-2 text-center font-mono"
                            style={{ borderColor: '#262b36', color: '#64748b' }}
                          >
                            <span className="text-[10px] font-semibold text-neutral-300">HORIZONTAL</span>
                            <span className="mt-1 text-[9px]">{caseProfile.depthMm}×{caseProfile.heightMm} mm</span>
                            <span className="text-[9px]">{caseProfile.volumeL} L</span>
                          </div>

                          <div className="space-y-2">
                            <SlotTile id="rear" short="Traseira" />
                          </div>
                        </div>

                        {/* Base Horizontal */}
                        <div className="grid grid-cols-3 gap-2">
                          <div className="h-12" />
                          <SlotTile id="bottom-front" short="Base front." />
                          <SlotTile id="bottom-rear" short="Base tras." />
                        </div>
                      </div>
                    )}

                    {/* Barra compacta do slot selecionado */}
                    <div
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px]"
                      style={{ borderColor: '#252933', background: '#101319' }}
                    >
                      <div>
                        <span className="font-semibold text-neutral-200">{selSlot.label}</span>
                        {!selBlocked && selSlot.role !== 'none' && (
                          <span className="ml-2 font-mono text-[10px]" style={{ color: 'var(--dim, #a7a5a0)' }}>
                            {selSlot.rpm} RPM · {summary.perSlot[selSlot.id]?.cfm ?? 0} CFM
                          </span>
                        )}
                      </div>
                      {!selBlocked && selSlot.role !== 'none' ? (
                        <div className="inline-flex rounded border overflow-hidden" style={{ borderColor: '#262a33' }}>
                          {speedTiers.map((tier) => {
                            const active = nearest.label === tier.label
                            return (
                              <button
                                key={tier.label}
                                type="button"
                                onClick={() => updateSlotRpm(selSlot.id, tier.rpm)}
                                className="px-2 py-0.5 text-[10px] font-medium transition"
                                style={{
                                  background: active ? 'rgba(201, 162, 75, 0.22)' : 'transparent',
                                  color: active ? '#f3d284' : '#8b92a1',
                                }}
                              >
                                {tier.label}
                              </button>
                            )
                          })}
                        </div>
                      ) : (
                        <span className="text-[10px]" style={{ color: 'var(--dim2, #8b8984)' }}>
                          {selBlocked ? 'Slot bloqueado neste gabinete' : 'Desligada (clique no bloco para ativar)'}
                        </span>
                      )}
                    </div>
                  </div>
                )
              })()}
            </div>

            {/* Recomendações contextuais */}
            <div
              className="rounded-xl border p-4 space-y-2.5"
              style={{
                borderColor: needsIntakeUpgrade ? 'rgba(234, 88, 12, 0.5)' : 'var(--border, #2b2d33)',
                background: needsIntakeUpgrade ? 'rgba(234, 88, 12, 0.06)' : 'var(--elevated, #15171c)',
              }}
            >
              <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--accent-gold, #C9A24B)' }}>
                {coolerMode !== 'air-tower'
                  ? 'Fans de alta pressão recomendadas para radiador AIO'
                  : needsIntakeUpgrade
                    ? '⚠ Fluxo baixo / pressão negativa — opções custo-benefício'
                    : 'Fans com melhor CFM / pressão por R$'}
              </div>
              <div className="space-y-1.5">
                {recs.map((rf) => (
                  <div key={rf.id} className="flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-medium">{rf.name}</div>
                      <div className="text-[11px]" style={{ color: 'var(--dim, #a7a5a0)' }}>
                        {rf.maxCfm} CFM · {rf.maxPressureMmH2o} mmH₂O · ref. R$ {rf.refPriceBrl}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFanId(rf.id)}
                      className="rounded px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition hover:opacity-90"
                      style={{ background: 'var(--accent-gold, #C9A24B)', color: '#111214' }}
                    >
                      Testar no 3D →
                    </button>
                  </div>
                ))}
              </div>
              <div className="text-[10px]" style={{ color: 'var(--dim2, #8b8984)' }}>
                Clique para aplicar a curva real da fan na simulação. Ofertas de ventoinhas avulsas entram no catálogo na próxima etapa dos feeds.
              </div>
            </div>
          </div>
        )}
      </div>

      {!compact && (
        <p className="text-[11px] leading-relaxed" style={{ color: 'var(--dim, #a7a5a0)' }}>
          <strong>Método e transparência:</strong> túnel de vento numérico simplificado em 2D usando{' '}
          <strong>Navier-Stokes incompressível</strong> (projeção de Chorin + confinamento de vorticidade),{' '}
          <strong>empuxo térmico de Boussinesq</strong> (ar quente sobe) e balanço térmico em <strong>Watts reais</strong>{' '}
          (GPU 220 W, CPU/AIO 105 W, PSU ~32 W no shroud, RAM 15 W). Não é CFD 3D calibrado de laboratório
          (OpenFOAM/ANSYS); os deltas em °C e dBA servem para <strong>comparar layouts</strong> com banda estimada de ±4 °C.
        </p>
      )}
    </div>
  )
}
