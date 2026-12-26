/**
 * Adaptador canônico: converte `LiveInterior` (da API do Rei do FPS)
 * para os parâmetros exatos do motor 3D CAD 1:100 mm + Navier-Stokes 2D.
 *
 * Permite usar o mesmo `AirflowScene3D` na capa da Home, em `/build/[slug]`,
 * em `/montar` e no estúdio `/captura/airflow` sem duplicar regras geométricas.
 */

import type { LiveInterior } from './live-server'
import {
  CASE_PROFILES,
  GPU_PROFILES,
  type CaseProfile,
  type GpuProfile,
} from './hardware-dimensions'
import {
  BASE_FAN_SLOTS,
  FAN_PROFILES,
  type CaseLayout,
  type CoolerMode,
  type FanRole,
  type FanSlotConfig,
  type GpuExhaustMode,
  type GpuFanCount,
  type PsuAirflowMode,
} from './fan-profiles'

export interface AdaptedAirflowConfig {
  caseProfile: CaseProfile
  gpuProfile: GpuProfile
  caseLayout: CaseLayout
  coolerMode: CoolerMode
  gpuExhaustMode: GpuExhaustMode
  gpuFanCount: GpuFanCount
  psuAirflowMode: PsuAirflowMode
  slots: FanSlotConfig[]
  gpuTdpW: number
  cpuTdpW: number
}

function norm(s: string | null | undefined): string {
  return (s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

function matchCaseProfile(interior: LiveInterior): CaseProfile {
  const name = norm(interior.case.name)
  // 1) Tenta match por modelo/família no catálogo oficial
  for (const cp of CASE_PROFILES) {
    const cpName = norm(cp.name)
    const tokens = cp.id.split('-').filter((t) => t.length >= 3)
    if (tokens.length >= 2 && tokens.every((t) => name.includes(t))) {
      return cp
    }
    if (name && cpName.includes(name)) {
      return cp
    }
  }
  // 2) Heurística por tipo de gabinete
  if (name.includes('ch170')) {
    return CASE_PROFILES.find((c) => c.id === 'deepcool-ch170-plus') ?? CASE_PROFILES[0]
  }
  if (name.includes('ch270') || name.includes('tower 300') || name.includes('vertical')) {
    return CASE_PROFILES.find((c) => c.id === 'deepcool-ch270') ?? CASE_PROFILES[0]
  }
  if (name.includes('o11') || name.includes('aquario') || name.includes('cv100') || name.includes('king 95')) {
    return CASE_PROFILES.find((c) => c.id === 'lian-li-o11-vision') ?? CASE_PROFILES[2]
  }
  if (name.includes('air 903') || name.includes('montech')) {
    return CASE_PROFILES.find((c) => c.id === 'montech-air-903') ?? CASE_PROFILES[2]
  }
  if (name.includes('4000d') || name.includes('corsair')) {
    return CASE_PROFILES.find((c) => c.id === 'corsair-4000d') ?? CASE_PROFILES[2]
  }
  // 3) Padrão mid-tower mesh brasileiro equilibrado
  return CASE_PROFILES.find((c) => c.id === 'montech-air-903') ?? CASE_PROFILES[2] ?? CASE_PROFILES[0]
}

function matchGpuProfile(interior: LiveInterior): GpuProfile {
  const gName = norm(interior.parts.gpu.name)
  const len = interior.parts.gpu.length_mm || 0
  const tdp = interior.parts.gpu.tdp_w || 0

  for (const gp of GPU_PROFILES) {
    const tokens = gp.id.split('-').filter((t) => t.length >= 3 && t !== 'gpu')
    if (tokens.length >= 2 && tokens.every((t) => gName.includes(t))) {
      return gp
    }
  }

  // Constrói perfil sob medida com as medidas reais do LiveInterior (sem inventar)
  const clampedLen = Math.max(175, Math.min(355, len || 260))
  const fanCount: GpuFanCount = clampedLen >= 275 ? 3 : clampedLen >= 210 ? 2 : 1
  const thicknessMm = interior.parts.gpu.thickness_mm
    ? Math.max(38, Math.min(72, Math.round(interior.parts.gpu.thickness_mm)))
    : fanCount === 3
      ? 52
      : 42
  const brand: GpuProfile['brand'] = gName.includes('rx ') || gName.includes('radeon')
    ? 'AMD'
    : gName.includes('arc ') || gName.includes('intel')
      ? 'Intel'
      : 'NVIDIA'

  return {
    id: 'live-build-gpu',
    name: interior.parts.gpu.name ?? 'Placa de vídeo da build',
    brand,
    lengthMm: Math.round(clampedLen),
    thicknessMm,
    widthMm: fanCount === 3 ? 128 : 118,
    fanCount,
    alternateSpinning: fanCount === 3,
    tdpW: Math.max(75, Math.min(575, Math.round(tdp || 180))),
    benchTempC: 65,
    maxSafeC: 83,
    source: 'Dados dimensionais da build ativa (Rei do FPS)',
  }
}

function detectCoolerMode(interior: LiveInterior, layout: CaseLayout): CoolerMode {
  const cName = norm(interior.parts.cooler.name)
  const isAio =
    cName.includes('water') ||
    cName.includes('aio') ||
    cName.includes('liquid') ||
    cName.includes('mystique') ||
    cName.includes('le520') ||
    cName.includes('le500') ||
    cName.includes('240') ||
    cName.includes('360') ||
    cName.includes('masterliquid') ||
    cName.includes('kraken')
  if (!isAio) return 'air-tower'
  return layout === 'vertical-tower' ? 'aio-240-front-in' : 'aio-240-top-out'
}

export function liveInteriorToAirflowConfig(interior: LiveInterior): AdaptedAirflowConfig {
  const caseProfile = matchCaseProfile(interior)
  const caseLayout = caseProfile.layout
  const gpuProfile = matchGpuProfile(interior)
  const coolerMode = detectCoolerMode(interior, caseLayout)
  const gpuFanCount: GpuFanCount = gpuProfile.fanCount
  const gpuExhaustMode: GpuExhaustMode = caseLayout === 'vertical-tower' ? 'right-exhaust' : 'standard'
  const psuAirflowMode: PsuAirflowMode = 'isolated'

  const defaultRpm = Math.round((FAN_PROFILES[1]?.maxRpm ?? 1800) * 0.68)

  const roleForSlot = (id: FanSlotConfig['id']): FanRole => {
    if (caseProfile.blockedSlots[id]) return 'none'
    if (caseLayout === 'vertical-tower') {
      if (id === 'front-low' || id === 'front-mid' || id === 'bottom-front' || id === 'top-rear') return 'in'
      return 'none'
    }
    // Mid-tower padrão: 3× frente IN, traseira OUT, topo traseira OUT
    if (id === 'front-low' || id === 'front-mid' || id === 'front-high') return 'in'
    if (id === 'rear' || id === 'top-rear') return 'out'
    if (id === 'top-front' && coolerMode === 'aio-240-top-out') return 'out'
    return 'none'
  }

  const slots: FanSlotConfig[] = BASE_FAN_SLOTS.map((s) => ({
    ...s,
    role: roleForSlot(s.id),
    rpm: defaultRpm,
  }))

  return {
    caseProfile,
    gpuProfile,
    caseLayout,
    coolerMode,
    gpuExhaustMode,
    gpuFanCount,
    psuAirflowMode,
    slots,
    gpuTdpW: interior.airflow.heat?.gpu_w || gpuProfile.tdpW,
    cpuTdpW: interior.airflow.heat?.cpu_w || interior.parts.cpu.tdp_w || 95,
  }
}
