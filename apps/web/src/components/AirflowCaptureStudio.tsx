'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import AirflowScene3D, { type AirflowCaptureHandle } from '@/components/AirflowScene3D'
import { CASE_PROFILES, GPU_PROFILES } from '@/lib/hardware-dimensions'
import {
  BASE_FAN_SLOTS,
  FAN_PROFILES,
  evaluateAirflowConfig,
  type CoolerMode,
  type FanRole,
  type FanSlotConfig,
  type GpuExhaustMode,
} from '@/lib/fan-profiles'
import { solveAirflowClient, type FlowFieldResult } from '@/lib/airflow-webgpu'

interface ExportFormat {
  id: string
  label: string
  width: number
  height: number
  aspect: string
  maxPreviewW: number
  hint: string
}

const EXPORT_FORMATS: ReadonlyArray<ExportFormat> = [
  { id: 'og-home', label: 'OG / Capa Home', width: 1200, height: 630, aspect: '1200 / 630', maxPreviewW: 720, hint: 'og-home.png · cards de link' },
  { id: 'yt-thumb', label: 'YouTube Thumb', width: 1280, height: 720, aspect: '16 / 9', maxPreviewW: 720, hint: '16:9 HD · capas de vídeo' },
  { id: 'yt-banner', label: 'YouTube Banner', width: 2560, height: 1440, aspect: '16 / 9', maxPreviewW: 760, hint: '2560×1440 · media-kit' },
  { id: 'square', label: 'Feed / Avatar', width: 1080, height: 1080, aspect: '1 / 1', maxPreviewW: 520, hint: '1:1 · Instagram / Avatar' },
  { id: 'shorts', label: 'Shorts / Reels', width: 1080, height: 1920, aspect: '9 / 16', maxPreviewW: 360, hint: '9:16 · TikTok / Reels / Shorts' },
]

function buildSlotsForCase(caseId: string, coolerMode: CoolerMode): FanSlotConfig[] {
  const cp = CASE_PROFILES.find((c) => c.id === caseId) ?? CASE_PROFILES[0]
  const rpm = Math.round((FAN_PROFILES[1]?.maxRpm ?? 1800) * 0.72)
  return BASE_FAN_SLOTS.map((s) => {
    let role: FanRole = 'none'
    if (!cp.blockedSlots[s.id]) {
      if (cp.layout === 'vertical-tower') {
        if (s.id === 'front-low' || s.id === 'front-mid' || s.id === 'bottom-front' || s.id === 'top-rear') {
          role = 'in'
        }
      } else {
        if (s.id === 'front-low' || s.id === 'front-mid' || s.id === 'front-high') role = 'in'
        else if (s.id === 'rear' || s.id === 'top-rear') role = 'out'
        else if (s.id === 'top-front' && coolerMode === 'aio-240-top-out') role = 'out'
      }
    }
    return { ...s, role, rpm }
  })
}

export default function AirflowCaptureStudio({
  initialMetric = '-9 °C',
  initialHeadline = 'na GPU só ajustando o fluxo de ar',
  initialCta = 'reidofps.com.br/airflow',
  initialCaseId = 'deepcool-ch170-plus',
  initialGpuId = 'rx-9060-xt-3f',
  initialFormat = 'og-home',
}: {
  initialMetric?: string
  initialHeadline?: string
  initialCta?: string
  initialCaseId?: string
  initialGpuId?: string
  initialFormat?: string
}) {
  const captureRef = useRef<AirflowCaptureHandle | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const recTimerRef = useRef<number | null>(null)

  const [formatId, setFormatId] = useState(
    EXPORT_FORMATS.some((f) => f.id === initialFormat) ? initialFormat : 'og-home',
  )
  const [caseId, setCaseId] = useState(
    CASE_PROFILES.some((c) => c.id === initialCaseId) ? initialCaseId : CASE_PROFILES[0].id,
  )
  const [gpuId, setGpuId] = useState(
    GPU_PROFILES.some((g) => g.id === initialGpuId) ? initialGpuId : GPU_PROFILES[0].id,
  )
  const [coolerMode, setCoolerMode] = useState<CoolerMode>(() => {
    const cp = CASE_PROFILES.find((c) => c.id === initialCaseId) ?? CASE_PROFILES[0]
    return cp.layout === 'vertical-tower' ? 'aio-240-front-in' : 'aio-240-top-out'
  })
  const [autoRotate, setAutoRotate] = useState(true)
  const [transparentBg, setTransparentBg] = useState(false)
  const [showOverlay, setShowOverlay] = useState(false)
  const [metric, setMetric] = useState(initialMetric)
  const [headline, setHeadline] = useState(initialHeadline)
  const [cta, setCta] = useState(initialCta)
  const [field, setField] = useState<FlowFieldResult | null>(null)
  const [solving, setSolving] = useState(false)
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const [recording, setRecording] = useState(false)
  const [recSeconds, setRecSeconds] = useState(0)

  const fmt = useMemo(
    () => EXPORT_FORMATS.find((f) => f.id === formatId) ?? EXPORT_FORMATS[0],
    [formatId],
  )
  const caseProfile = useMemo(
    () => CASE_PROFILES.find((c) => c.id === caseId) ?? CASE_PROFILES[0],
    [caseId],
  )
  const gpuProfile = useMemo(
    () => GPU_PROFILES.find((g) => g.id === gpuId) ?? GPU_PROFILES[0],
    [gpuId],
  )
  const slots = useMemo(() => buildSlotsForCase(caseProfile.id, coolerMode), [caseProfile.id, coolerMode])
  const gpuExhaustMode: GpuExhaustMode = caseProfile.layout === 'vertical-tower' ? 'right-exhaust' : 'standard'

  // Ajusta cooler padrão ao trocar entre torre vertical e mid-tower
  const handleSelectCase = (nextId: string) => {
    setCaseId(nextId)
    const nextCase = CASE_PROFILES.find((c) => c.id === nextId)
    if (nextCase) {
      setCoolerMode(nextCase.layout === 'vertical-tower' ? 'aio-240-front-in' : 'aio-240-top-out')
    }
  }

  useEffect(() => {
    let cancelled = false
    setSolving(true)
    const fan = FAN_PROFILES[1] ?? FAN_PROFILES[0]
    const summary = evaluateAirflowConfig(
      slots,
      fan,
      true,
      24,
      coolerMode,
      gpuExhaustMode,
      gpuProfile.tdpW,
      105,
      gpuProfile.fanCount,
      'isolated',
      gpuProfile.benchTempC,
    )
    void solveAirflowClient(
      slots,
      summary.perSlot,
      68,
      58,
      coolerMode,
      gpuExhaustMode,
      24,
      caseProfile.layout,
      gpuProfile.tdpW,
      105,
      { depthMm: caseProfile.depthMm, heightMm: caseProfile.heightMm, widthMm: caseProfile.widthMm },
      gpuProfile.fanCount,
      'isolated',
    ).then((res) => {
      if (!cancelled) {
        setField(res)
        setSolving(false)
      }
    })
    return () => {
      cancelled = true
    }
  }, [slots, coolerMode, gpuExhaustMode, caseProfile, gpuProfile])

  useEffect(() => {
    return () => {
      if (recTimerRef.current) window.clearInterval(recTimerRef.current)
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop()
      }
    }
  }, [])

  const handleExportPng = () => {
    const handle = captureRef.current
    if (!handle) return
    const dataUrl = handle.exportPng(fmt.width, fmt.height, transparentBg)
    if (!dataUrl) {
      setStatusMsg('Não foi possível capturar o canvas WebGL.')
      return
    }
    const a = document.createElement('a')
    a.href = dataUrl
    const suffix = transparentBg ? 'transparente' : 'escuro'
    a.download = `reidofps-${caseProfile.id}-${fmt.id}-${fmt.width}x${fmt.height}-${suffix}.png`
    a.click()
    setStatusMsg(`PNG ${fmt.width}×${fmt.height} (${suffix}) exportado!`)
  }

  const stopRecording = () => {
    if (recTimerRef.current) {
      window.clearInterval(recTimerRef.current)
      recTimerRef.current = null
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
    }
    setRecording(false)
  }

  const startRecording = (durationSec?: number) => {
    const canvas = captureRef.current?.getCanvas()
    if (!canvas || typeof MediaRecorder === 'undefined') {
      setStatusMsg('Seu navegador não suporta gravação direta de canvas (use Chrome/Edge).')
      return
    }
    try {
      const stream = canvas.captureStream(60)
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm'
      const chunks: BlobPart[] = []
      const mr = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 })
      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data)
      }
      mr.onstop = () => {
        const blob = new Blob(chunks, { type: mime })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `reidofps-${caseProfile.id}-${fmt.id}-60fps.webm`
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 4000)
        setStatusMsg('Vídeo 60 FPS (.webm) salvo com sucesso!')
      }
      recorderRef.current = mr
      mr.start()
      setRecording(true)
      setRecSeconds(0)
      setStatusMsg(durationSec ? `Gravando loop de ${durationSec}s em 60 FPS…` : 'Gravando em 60 FPS…')

      const startedAt = Date.now()
      recTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt) / 1000)
        setRecSeconds(elapsed)
        if (durationSec && elapsed >= durationSec) {
          stopRecording()
        }
      }, 250)
    } catch {
      setStatusMsg('Falha ao iniciar gravação do canvas WebGL.')
    }
  }

  return (
    <main className="min-h-screen px-4 py-6 text-neutral-100" style={{ background: '#07080b' }}>
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Cabeçalho */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4" style={{ borderColor: '#1e222b' }}>
          <div>
            <div className="text-[11px] font-mono uppercase tracking-wider" style={{ color: '#C9A24B' }}>
              Estúdio de Materiais 3D · Rei do FPS
            </div>
            <h1 className="text-xl font-bold text-white">
              Exportador de Capas, Media-Kit (PNG HD) e Vídeo 60 FPS
            </h1>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <Link
              href="/airflow"
              className="rounded-lg border px-3 py-1.5 text-neutral-300 transition hover:text-white"
              style={{ borderColor: '#2a2f3a', background: '#11141b' }}
            >
              ← Voltar ao Simulador
            </Link>
            <Link
              href="/"
              className="rounded-lg border px-3 py-1.5 text-neutral-300 transition hover:text-white"
              style={{ borderColor: '#2a2f3a', background: '#11141b' }}
            >
              Ver Capa da Home
            </Link>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
          {/* Painel de controle */}
          <aside
            className="space-y-4 rounded-2xl border p-4"
            style={{ background: '#0f1218', borderColor: '#1f2430' }}
          >
            {/* 1. Formato */}
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                1. Formato de Saída
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {EXPORT_FORMATS.map((f) => {
                  const active = f.id === fmt.id
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFormatId(f.id)}
                      className="flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition"
                      style={{
                        background: active ? 'rgba(201,162,75,0.14)' : '#151922',
                        borderColor: active ? '#C9A24B' : '#232836',
                        color: active ? '#fef3c7' : '#cbd5e1',
                      }}
                    >
                      <div>
                        <div className="font-semibold">{f.label}</div>
                        <div className="text-[10px] text-neutral-400">{f.hint}</div>
                      </div>
                      <span className="font-mono text-[11px] text-neutral-300">
                        {f.width}×{f.height}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 2. Hardware */}
            <div className="space-y-2.5 border-t pt-3" style={{ borderColor: '#1f2430' }}>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                2. Build na Cena (Escala 1:100 mm)
              </div>
              <label className="block space-y-1 text-xs">
                <span className="text-neutral-400">Gabinete</span>
                <select
                  value={caseId}
                  onChange={(e) => handleSelectCase(e.target.value)}
                  className="w-full rounded-lg border px-2.5 py-2 text-xs text-white"
                  style={{ background: '#151922', borderColor: '#2a3040' }}
                >
                  {CASE_PROFILES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-xs">
                <span className="text-neutral-400">Placa de Vídeo</span>
                <select
                  value={gpuId}
                  onChange={(e) => setGpuId(e.target.value)}
                  className="w-full rounded-lg border px-2.5 py-2 text-xs text-white"
                  style={{ background: '#151922', borderColor: '#2a3040' }}
                >
                  {GPU_PROFILES.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.lengthMm} mm · {g.fanCount}×)
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-3 gap-1.5 pt-1 text-[11px]">
                {(
                  [
                    ['aio-240-front-in', 'AIO Frente'],
                    ['aio-240-top-out', 'AIO Topo'],
                    ['air-tower', 'Air Cooler'],
                  ] as const
                ).map(([m, lbl]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setCoolerMode(m)}
                    className="rounded-lg border px-2 py-1.5 font-medium transition"
                    style={{
                      background: coolerMode === m ? '#1e293b' : '#151922',
                      borderColor: coolerMode === m ? '#38bdf8' : '#232836',
                      color: coolerMode === m ? '#7dd3fc' : '#94a3b8',
                    }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            {/* 3. Câmera & Fundo */}
            <div className="space-y-2.5 border-t pt-3" style={{ borderColor: '#1f2430' }}>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                3. Câmera e Fundo
              </div>
              <div className="grid grid-cols-4 gap-1.5 text-[11px]">
                {(
                  [
                    ['3d', '3D'],
                    ['hero', 'Vitrine'],
                    ['iso', 'Iso'],
                    ['side', 'Lateral'],
                  ] as const
                ).map(([v, lbl]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => captureRef.current?.setCameraView(v)}
                    className="rounded-lg border px-2 py-1.5 font-medium text-neutral-200 transition hover:border-sky-400"
                    style={{ background: '#151922', borderColor: '#262c3a' }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="flex flex-col gap-2 pt-1 text-xs text-neutral-300">
                <label className="flex cursor-pointer items-center justify-between">
                  <span>Rotação suave (loop vídeo)</span>
                  <input
                    type="checkbox"
                    checked={autoRotate}
                    onChange={(e) => setAutoRotate(e.target.checked)}
                    className="h-4 w-4 accent-amber-500"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between">
                  <span>Fundo transparente (PNG recortado)</span>
                  <input
                    type="checkbox"
                    checked={transparentBg}
                    onChange={(e) => setTransparentBg(e.target.checked)}
                    className="h-4 w-4 accent-sky-400"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between">
                  <span>Mostrar texto viral no preview</span>
                  <input
                    type="checkbox"
                    checked={showOverlay}
                    onChange={(e) => setShowOverlay(e.target.checked)}
                    className="h-4 w-4 accent-emerald-400"
                  />
                </label>
              </div>

              {showOverlay && (
                <div className="space-y-1.5 pt-1 text-xs">
                  <input
                    value={metric}
                    onChange={(e) => setMetric(e.target.value)}
                    placeholder="-9 °C"
                    className="w-full rounded border px-2 py-1 font-mono text-emerald-400"
                    style={{ background: '#151922', borderColor: '#2a3040' }}
                  />
                  <input
                    value={headline}
                    onChange={(e) => setHeadline(e.target.value)}
                    placeholder="Headline curta"
                    className="w-full rounded border px-2 py-1 text-white"
                    style={{ background: '#151922', borderColor: '#2a3040' }}
                  />
                  <input
                    value={cta}
                    onChange={(e) => setCta(e.target.value)}
                    placeholder="reidofps.com.br/airflow"
                    className="w-full rounded border px-2 py-1 text-sky-300"
                    style={{ background: '#151922', borderColor: '#2a3040' }}
                  />
                </div>
              )}
            </div>

            {/* 4. Ações de Exportação */}
            <div className="space-y-2 border-t pt-3" style={{ borderColor: '#1f2430' }}>
              <button
                type="button"
                onClick={handleExportPng}
                className="w-full rounded-xl px-4 py-2.5 text-sm font-bold transition hover:brightness-110"
                style={{ background: '#C9A24B', color: '#111214' }}
              >
                Baixar PNG {fmt.width}×{fmt.height} {transparentBg ? '(Transparente)' : ''}
              </button>

              <div className="grid grid-cols-2 gap-2">
                {!recording ? (
                  <>
                    <button
                      type="button"
                      onClick={() => startRecording(8)}
                      className="rounded-xl border px-3 py-2 text-xs font-semibold text-sky-300 transition hover:bg-sky-500/10"
                      style={{ borderColor: '#2b4a6f', background: '#111a26' }}
                    >
                      ● Gravar 8s (60 FPS)
                    </button>
                    <button
                      type="button"
                      onClick={() => startRecording()}
                      className="rounded-xl border px-3 py-2 text-xs font-semibold text-neutral-200 transition hover:bg-white/5"
                      style={{ borderColor: '#2a3040', background: '#151922' }}
                    >
                      ● Gravar Livre
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="col-span-2 rounded-xl border px-3 py-2 text-xs font-bold text-red-200"
                    style={{ borderColor: '#ef4444', background: 'rgba(239,68,68,0.2)' }}
                  >
                    ■ Parar e Baixar Vídeo ({recSeconds}s)
                  </button>
                )}
              </div>

              {statusMsg && (
                <div className="rounded-lg bg-white/5 px-2.5 py-1.5 text-[11px] text-emerald-300">
                  {statusMsg}
                </div>
              )}
            </div>
          </aside>

          {/* Palco de Preview */}
          <section className="flex flex-col items-center justify-center rounded-2xl border p-5" style={{ background: '#0b0d12', borderColor: '#1f2430' }}>
            <div className="mb-3 flex w-full items-center justify-between text-[11px] text-neutral-400">
              <span>
                Enquadramento: <strong className="text-white">{fmt.label}</strong> ({fmt.width}×{fmt.height} px)
              </span>
              <span>Arraste no 3D para escolher o ângulo exato antes de baixar</span>
            </div>

            <div
              className="relative w-full overflow-hidden rounded-2xl border shadow-2xl"
              style={{
                maxWidth: fmt.maxPreviewW,
                aspectRatio: fmt.aspect,
                borderColor: '#2b3242',
                backgroundImage: transparentBg
                  ? 'linear-gradient(45deg, #1b1f29 25%, transparent 25%), linear-gradient(-45deg, #1b1f29 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1b1f29 75%), linear-gradient(-45deg, transparent 75%, #1b1f29 75%)'
                  : undefined,
                backgroundSize: transparentBg ? '20px 20px' : undefined,
                backgroundPosition: transparentBg ? '0 0, 0 10px, 10px -10px, -10px 0px' : undefined,
                backgroundColor: transparentBg ? '#12151c' : '#0a0c10',
              }}
            >
              <AirflowScene3D
                slots={slots}
                caseProfile={caseProfile}
                gpuProfile={gpuProfile}
                caseLayout={caseProfile.layout}
                coolerMode={coolerMode}
                gpuExhaustMode={gpuExhaustMode}
                gpuFanCount={gpuProfile.fanCount}
                field={field}
                solving={solving}
                heroMode
                autoRotate={autoRotate}
                transparentBg={transparentBg}
                fillContainer
                captureRef={captureRef}
              />

              {showOverlay && (
                <div className="pointer-events-none absolute inset-x-0 top-0 p-5">
                  <div
                    className="font-mono font-extrabold leading-none tracking-tight"
                    style={{ fontSize: fmt.id === 'shorts' ? 48 : 38, color: '#4ade80' }}
                  >
                    {metric}
                  </div>
                  <div className="mt-1 text-base font-bold leading-snug text-white drop-shadow">
                    {headline}
                  </div>
                </div>
              )}

              {showOverlay && (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 p-4 text-center">
                  <span
                    className="inline-block rounded-full px-3 py-1 font-mono text-xs font-semibold text-sky-300"
                    style={{ background: 'rgba(10,12,16,0.75)', border: '1px solid rgba(56,189,248,0.3)' }}
                  >
                    {cta}
                  </span>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  )
}
