/**
 * Catálogo de perfis de ventoinha (120 mm) populares no Brasil + física simplificada
 * de balanço CFM / pressão estática / ruído (dBA), Water Cooler (AIO) e hotspots térmicos.
 *
 * REGRA DE INTEGRIDADE:
 * - Os valores nominais vêm de fichas públicas dos fabricantes (citadas em `source`).
 * - A curva intermediária por RPM usa leis de afinidade de ventiladores:
 *     CFM(r) ∝ r      |  P(r) ∝ r²      |  dBA(r) ≈ dBA_max + 50·log10(r)
 * - Números derivados de curva, resistência de radiador e ΔT são ESTIMATIVAS comparativas,
 *   nunca medição de laboratório.
 */

export interface FanProfile {
  id: string
  name: string
  brand: string
  sizeMm: 120 | 140
  maxRpm: number
  minRpm: number
  maxCfm: number
  maxPressureMmH2o: number
  maxDba: number
  refPriceBrl: number
  searchQuery: string
  source: string
  highlight?: string
}

export const FAN_PROFILES: ReadonlyArray<FanProfile> = [
  {
    id: 'generic-120',
    name: 'Genérica 120 mm (padrão)',
    brand: 'Genérica',
    sizeMm: 120,
    maxRpm: 1500,
    minRpm: 600,
    maxCfm: 42.0,
    maxPressureMmH2o: 1.1,
    maxDba: 26.5,
    refPriceBrl: 25,
    searchQuery: 'ventoinha 120mm',
    source: 'Referência típica de fan inclusa em gabinetes',
  },
  {
    id: 'arctic-p12-pwm',
    name: 'ARCTIC P12 PWM PST',
    brand: 'ARCTIC',
    sizeMm: 120,
    maxRpm: 1800,
    minRpm: 200,
    maxCfm: 56.3,
    maxPressureMmH2o: 2.2,
    maxDba: 24.5,
    refPriceBrl: 55,
    searchQuery: 'ARCTIC P12 PWM',
    source: 'Ficha oficial ARCTIC (especificação nominal)',
    highlight: 'Melhor CFM/R$ silenciosa',
  },
  {
    id: 'arctic-p12-max',
    name: 'ARCTIC P12 Max',
    brand: 'ARCTIC',
    sizeMm: 120,
    maxRpm: 3300,
    minRpm: 200,
    maxCfm: 81.04,
    maxPressureMmH2o: 4.35,
    maxDba: 36.5,
    refPriceBrl: 85,
    searchQuery: 'ARCTIC P12 Max',
    source: 'Ficha oficial ARCTIC (especificação nominal)',
    highlight: 'Alta pressão estática (ideal p/ radiador)',
  },
  {
    id: 'noctua-a12x25',
    name: 'Noctua NF-A12x25 PWM',
    brand: 'Noctua',
    sizeMm: 120,
    maxRpm: 2000,
    minRpm: 450,
    maxCfm: 60.09,
    maxPressureMmH2o: 2.34,
    maxDba: 22.6,
    refPriceBrl: 230,
    searchQuery: 'Noctua NF-A12x25',
    source: 'Ficha oficial Noctua (especificação nominal)',
    highlight: 'Referência em silêncio',
  },
  {
    id: 'cm-sickleflow-120',
    name: 'Cooler Master SickleFlow 120',
    brand: 'Cooler Master',
    sizeMm: 120,
    maxRpm: 1800,
    minRpm: 650,
    maxCfm: 62.0,
    maxPressureMmH2o: 2.5,
    maxDba: 27.0,
    refPriceBrl: 65,
    searchQuery: 'Cooler Master SickleFlow 120',
    source: 'Ficha oficial Cooler Master (especificação nominal)',
    highlight: 'Fácil de achar no Brasil',
  },
  {
    id: 'deepcool-fk120',
    name: 'DeepCool FK120',
    brand: 'DeepCool',
    sizeMm: 120,
    maxRpm: 1850,
    minRpm: 500,
    maxCfm: 68.99,
    maxPressureMmH2o: 2.19,
    maxDba: 28.0,
    refPriceBrl: 70,
    searchQuery: 'DeepCool FK120',
    source: 'Ficha oficial DeepCool (especificação nominal)',
    highlight: 'Ótimo fluxo geral',
  },
  {
    id: 'deepcool-ft12',
    name: 'DeepCool FT12 (Alta Pressão / AIO)',
    brand: 'DeepCool',
    sizeMm: 120,
    maxRpm: 2150,
    minRpm: 500,
    maxCfm: 75.0,
    maxPressureMmH2o: 4.2,
    maxDba: 32.0,
    refPriceBrl: 110,
    searchQuery: 'DeepCool FT12',
    source: 'Ficha oficial DeepCool FT12 (especificação nominal)',
    highlight: 'Alta pressão estática (radiador DeepCool)',
  },
  {
    id: 'deepcool-fc120',
    name: 'DeepCool FC120 (ARGB Daisy-Chain)',
    brand: 'DeepCool',
    sizeMm: 120,
    maxRpm: 1800,
    minRpm: 500,
    maxCfm: 61.91,
    maxPressureMmH2o: 1.83,
    maxDba: 28.0,
    refPriceBrl: 65,
    searchQuery: 'DeepCool FC120',
    source: 'Ficha oficial DeepCool FC120 (especificação nominal)',
  },
  {
    id: 'rise-energy-120',
    name: 'Rise Mode Energy / Smart 120',
    brand: 'Rise Mode',
    sizeMm: 120,
    maxRpm: 1650,
    minRpm: 700,
    maxCfm: 50.0,
    maxPressureMmH2o: 1.4,
    maxDba: 29.5,
    refPriceBrl: 32,
    searchQuery: 'Rise Mode 120mm',
    source: 'Faixa nominal típica de catálogo nacional',
  },
  {
    id: 'corsair-rx120',
    name: 'Corsair iCUE LINK RX120',
    brand: 'Corsair',
    sizeMm: 120,
    maxRpm: 2100,
    minRpm: 400,
    maxCfm: 74.2,
    maxPressureMmH2o: 4.38,
    maxDba: 36.0,
    refPriceBrl: 180,
    searchQuery: 'Corsair RX120',
    source: 'Ficha oficial Corsair (especificação nominal)',
  },
]

export type FanRole = 'none' | 'in' | 'out'

export type CoolerMode = 'air-tower' | 'aio-240-front-in' | 'aio-240-top-out'
export type GpuExhaustMode = 'right-exhaust' | 'right-intake' | 'standard'
export type PsuAirflowMode = 'isolated' | 'internal-exhaust'

import type { CaseLayout, FanSlotId, GpuFanCount } from '@/lib/hardware-dimensions'

export {
  CASE_PROFILES,
  GPU_PROFILES,
  getCaseProfile,
  getGpuProfile,
  matchGpuProfileByName,
  type CaseLayout,
  type CaseProfile,
  type FanSlotId,
  type GpuFanCount,
  type GpuProfile,
} from '@/lib/hardware-dimensions'

export interface FanSlotConfig {
  id: FanSlotId
  label: string
  role: FanRole
  rpm: number
  /** Coordenadas normalizadas (0..1) na vista lateral (x: esquerda/frente=0 → direita/traseira=1, y: base=0 → topo=1) */
  nx: number
  ny: number
  face: 'front' | 'rear' | 'top' | 'bottom'
}

export interface AirflowPreset {
  id: string
  name: string
  description: string
  dustFilter: boolean
  caseProfileId: string
  caseLayout: CaseLayout
  coolerMode: CoolerMode
  gpuExhaustMode: GpuExhaustMode
  slots: Record<FanSlotId, FanRole>
  defaultRpm: number
}

export const AIRFLOW_PRESETS: ReadonlyArray<AirflowPreset> = [
  {
    id: 'vertical-aio-gpu-right',
    name: 'DeepCool CH170 PLUS (AIO Esq + Topo/Base + GPU Dir)',
    description: 'DeepCool CH170 PLUS vertical compacto (~20 L útil) com AIO 240 intake na esquerda, topo/base e GPU vertical na direita',
    dustFilter: true,
    caseProfileId: 'deepcool-ch170-plus',
    caseLayout: 'vertical-tower',
    coolerMode: 'aio-240-front-in',
    gpuExhaustMode: 'right-exhaust',
    defaultRpm: 1250,
    slots: {
      'front-low': 'in',
      'front-mid': 'in',
      'front-high': 'none',
      rear: 'none',
      'top-rear': 'in',
      'top-front': 'none',
      'bottom-front': 'in',
      'bottom-rear': 'none',
    },
  },
  {
    id: 'balanced-4',
    name: 'Mid-Tower Clássico (3+1)',
    description: '3 frontais entrando + 1 traseira saindo (pressão positiva)',
    dustFilter: true,
    caseProfileId: 'montech-air-903-max',
    caseLayout: 'mid-tower',
    coolerMode: 'air-tower',
    gpuExhaustMode: 'standard',
    defaultRpm: 1200,
    slots: {
      'front-low': 'in',
      'front-mid': 'in',
      'front-high': 'in',
      rear: 'out',
      'top-rear': 'none',
      'top-front': 'none',
      'bottom-front': 'none',
      'bottom-rear': 'none',
    },
  },
  {
    id: 'aio-top-exhaust',
    name: 'Mid-Tower AIO 240 Topo',
    description: '3 entradas frontais frias + radiador 240 mm exaurindo no topo + traseira',
    dustFilter: true,
    caseProfileId: 'montech-air-903-max',
    caseLayout: 'mid-tower',
    coolerMode: 'aio-240-top-out',
    gpuExhaustMode: 'standard',
    defaultRpm: 1250,
    slots: {
      'front-low': 'in',
      'front-mid': 'in',
      'front-high': 'in',
      rear: 'out',
      'top-rear': 'out',
      'top-front': 'out',
      'bottom-front': 'none',
      'bottom-rear': 'none',
    },
  },
  {
    id: 'gpu-focus',
    name: 'Foco GPU (intake baixo + base)',
    description: 'Entrada baixa + base jogando ar frio direto nas fans da GPU',
    dustFilter: true,
    caseProfileId: 'deepcool-ch370',
    caseLayout: 'mid-tower',
    coolerMode: 'air-tower',
    gpuExhaustMode: 'standard',
    defaultRpm: 1300,
    slots: {
      'front-low': 'in',
      'front-mid': 'in',
      'front-high': 'none',
      rear: 'out',
      'top-rear': 'out',
      'top-front': 'none',
      'bottom-front': 'in',
      'bottom-rear': 'none',
    },
  },
  {
    id: 'high-intake-bad',
    name: 'Intake alto (armadilha)',
    description: '1 entrada alta + 2 saídas — GPU recebe pouco ar frio e fica quente',
    dustFilter: true,
    caseProfileId: 'montech-air-903-max',
    caseLayout: 'mid-tower',
    coolerMode: 'air-tower',
    gpuExhaustMode: 'standard',
    defaultRpm: 1200,
    slots: {
      'front-low': 'none',
      'front-mid': 'none',
      'front-high': 'in',
      rear: 'out',
      'top-rear': 'out',
      'top-front': 'none',
      'bottom-front': 'none',
      'bottom-rear': 'none',
    },
  },
]

export const BASE_FAN_SLOTS: ReadonlyArray<Omit<FanSlotConfig, 'role' | 'rpm'>> = [
  { id: 'front-low', label: 'Esquerda / Frente baixa', nx: 0.04, ny: 0.28, face: 'front' },
  { id: 'front-mid', label: 'Esquerda / Frente média', nx: 0.04, ny: 0.54, face: 'front' },
  { id: 'front-high', label: 'Esquerda / Frente alta', nx: 0.04, ny: 0.78, face: 'front' },
  { id: 'bottom-front', label: 'Base frontal (embaixo)', nx: 0.34, ny: 0.18, face: 'bottom' },
  { id: 'bottom-rear', label: 'Base traseira (embaixo)', nx: 0.64, ny: 0.18, face: 'bottom' },
  { id: 'top-front', label: 'Topo frontal (em cima)', nx: 0.42, ny: 0.95, face: 'top' },
  { id: 'top-rear', label: 'Topo traseira (em cima)', nx: 0.72, ny: 0.95, face: 'top' },
  { id: 'rear', label: 'Direita / Traseira', nx: 0.96, ny: 0.68, face: 'rear' },
]

export function getFanProfile(id: string): FanProfile {
  return FAN_PROFILES.find((f) => f.id === id) ?? FAN_PROFILES[0]
}

export interface FanOutput {
  cfm: number
  pressurePa: number
  dba: number
}

export function isRadiatorSlot(slotId: FanSlotId, coolerMode: CoolerMode): boolean {
  if (coolerMode === 'aio-240-front-in') {
    return slotId === 'front-low' || slotId === 'front-mid'
  }
  if (coolerMode === 'aio-240-top-out') {
    return slotId === 'top-front' || slotId === 'top-rear'
  }
  return false
}

/**
 * Estima CFM efetivo, pressão estática (Pa) e ruído (dBA) de uma fan em determinado RPM.
 * Considera perda de carga por filtro de poeira E por aletas de radiador AIO.
 */
export function estimateFanOutput(
  fan: FanProfile,
  rpm: number,
  dustFilter: boolean,
  hasRadiator = false,
): FanOutput {
  const clamped = Math.max(fan.minRpm, Math.min(fan.maxRpm, rpm))
  const r = clamped / fan.maxRpm
  const rawCfm = fan.maxCfm * r
  const mmH2oToPa = 9.80665
  const rawPa = fan.maxPressureMmH2o * mmH2oToPa * r * r

  // Perda por filtro frontal/inferior
  const filterLoss = dustFilter
    ? Math.max(0.10, Math.min(0.30, 0.34 - fan.maxPressureMmH2o * 0.055))
    : 0.03

  // Perda por radiador (27–30 mm FPI denso): fans de alta pressão estática sofrem menos
  const radLoss = hasRadiator
    ? Math.max(0.18, Math.min(0.42, 0.46 - fan.maxPressureMmH2o * 0.068))
    : 0

  const totalLoss = Math.min(0.62, filterLoss + radLoss)
  const cfm = rawCfm * (1 - totalLoss)
  const dba = Math.max(12, fan.maxDba + 50 * Math.log10(Math.max(0.2, r)) + (hasRadiator ? 1.2 : 0))

  return {
    cfm: Number(cfm.toFixed(1)),
    pressurePa: Number(rawPa.toFixed(1)),
    dba: Number(dba.toFixed(1)),
  }
}

export type ThermalStatus = 'seguro' | 'quente' | 'limite'

export interface NoiseSourceEntry {
  id: string
  label: string
  kind: 'fan' | 'gpu' | 'pump'
  slotId?: FanSlotId
  dba: number
  /** Percentual da energia acústica total (escala linear 10^(dBA/10)) */
  sharePct: number
  rpm?: number
}

export interface NoiseReference {
  short: string
  everyday: string
  color: string
  /** Posição normalizada 0..100 na régua 20..48 dBA */
  barPct: number
}

export function getNoiseReference(dba: number): NoiseReference {
  const barPct = Math.max(4, Math.min(100, Math.round(((dba - 20) / (48 - 20)) * 100)))
  if (dba <= 27) {
    return { short: 'Quase inaudível', everyday: 'Quarto à noite (~25 dBA)', color: '#7fd6a3', barPct }
  }
  if (dba <= 32) {
    return { short: 'Silencioso', everyday: 'Biblioteca silenciosa (~30 dBA)', color: '#7fd6a3', barPct }
  }
  if (dba <= 37) {
    return { short: 'Audível', everyday: 'Escritório / ar-condicionado (~35 dBA)', color: '#facc15', barPct }
  }
  if (dba <= 42) {
    return { short: 'Perceptível', everyday: 'Geladeira / conversa baixa (~40 dBA)', color: '#f97316', barPct }
  }
  return { short: 'Barulhento', everyday: 'Audível mesmo de fone aberto (43+ dBA)', color: '#ef4444', barPct }
}

export interface SimulationSummary {
  intakeCfm: number
  exhaustCfm: number
  gpuExhaustAssistCfm: number
  netCfm: number
  pressureBalance: 'positiva' | 'neutra' | 'negativa'
  estimatedPa: number
  totalDba: number
  gpuNoiseDba: number
  pumpNoiseDba: number
  caseFansDba: number
  avgActiveRpm: number
  noiseSources: NoiseSourceEntry[]
  dominantNoiseSource: NoiseSourceEntry | null
  gpuIntakeBias: number
  gpuTempDeltaEst: number
  cpuTempDeltaEst: number
  /** Temperatura estimada em jogo (°C) partindo de bancada aberta (GPU ~66 °C / CPU ~68 °C a 24 °C) */
  gpuTempEstC: number
  cpuTempEstC: number
  gpuStatus: ThermalStatus
  cpuStatus: ThermalStatus
  vrmTempWarning: boolean
  ramHeatWarning: boolean
  psuHeatWattsEst: number
  ramHeatWattsEst: number
  preheatedIntakeC: number
  totalFansCostRef: number
  activeCount: number
  perSlot: Record<FanSlotId, FanOutput>
}

export function evaluateAirflowConfig(
  slots: FanSlotConfig[],
  fan: FanProfile,
  dustFilter: boolean,
  ambientC = 24,
  coolerMode: CoolerMode = 'air-tower',
  gpuExhaustMode: GpuExhaustMode = 'standard',
  gpuTdpW = 160,
  cpuTdpW = 105,
  gpuFanCount: GpuFanCount = 3,
  psuMode: PsuAirflowMode = 'isolated',
  gpuBenchTempC = 64,
): SimulationSummary {
  let intakeCfm = 0
  let exhaustCfm = 0
  let gpuIntakeCfm = 0
  let cpuIntakeCfm = 0
  let activeCount = 0
  let rpmSum = 0
  let caseSoundEnergy = 0
  let soundEnergy = 0
  const rawNoiseSources: Array<{
    id: string
    label: string
    kind: 'fan' | 'gpu' | 'pump'
    slotId?: FanSlotId
    dba: number
    energy: number
    rpm?: number
  }> = []
  const perSlot = {} as Record<FanSlotId, FanOutput>

  for (const s of slots) {
    if (s.role === 'none') {
      perSlot[s.id] = { cfm: 0, pressurePa: 0, dba: 0 }
      continue
    }
    const onRad = isRadiatorSlot(s.id, coolerMode)
    const needsFilter = s.role === 'in' && dustFilter && (s.face === 'front' || s.face === 'bottom')
    const out = estimateFanOutput(fan, s.rpm, needsFilter, onRad)
    perSlot[s.id] = out
    activeCount += 1
    rpmSum += s.rpm
    const fanEnergy = Math.pow(10, out.dba / 10)
    caseSoundEnergy += fanEnergy
    soundEnergy += fanEnergy
    rawNoiseSources.push({
      id: `slot-${s.id}`,
      label: `${s.label}${onRad ? ' (Rad)' : ''}`,
      kind: 'fan',
      slotId: s.id,
      dba: out.dba,
      energy: fanEnergy,
      rpm: s.rpm,
    })

    if (s.role === 'in') {
      intakeCfm += out.cfm
      if (s.id === 'bottom-front' || s.id === 'bottom-rear') {
        gpuIntakeCfm += out.cfm * 1.15
        cpuIntakeCfm += out.cfm * 0.2
      } else if (s.id === 'front-low') {
        gpuIntakeCfm += out.cfm * 1.0
        cpuIntakeCfm += out.cfm * 0.35
      } else if (s.id === 'front-mid') {
        gpuIntakeCfm += out.cfm * 0.65
        cpuIntakeCfm += out.cfm * 0.75
      } else if (s.id === 'front-high') {
        gpuIntakeCfm += out.cfm * 0.18
        cpuIntakeCfm += out.cfm * 1.0
      } else if (s.id === 'top-front' || s.id === 'top-rear') {
        // Intake no topo alimenta VRM/placa-mãe e empurra pressão positiva para baixo/direita
        gpuIntakeCfm += out.cfm * 0.38
        cpuIntakeCfm += out.cfm * 0.85
      } else {
        gpuIntakeCfm += out.cfm * 0.25
        cpuIntakeCfm += out.cfm * 0.55
      }
    } else {
      exhaustCfm += out.cfm
    }
  }

  // Contribuição real das fans da GPU (1, 2 ou 3 fans) conforme a direção escolhida
  const gpuCfmPerFan = 16
  const gpuTotalCfm = gpuFanCount * gpuCfmPerFan
  const gpuExhaustAssistCfm = gpuExhaustMode === 'right-exhaust' ? gpuTotalCfm : gpuExhaustMode === 'standard' ? Math.round(gpuTotalCfm * 0.25) : 0
  const gpuIntakeAssistCfm = gpuExhaustMode === 'right-intake' ? gpuTotalCfm : 0

  const psuExhaustCfm = psuMode === 'internal-exhaust' ? 24 : 0
  const effectiveIntake = intakeCfm + gpuIntakeAssistCfm
  const effectiveExhaust = exhaustCfm + (gpuExhaustMode === 'right-exhaust' ? gpuExhaustAssistCfm : 0) + psuExhaustCfm

  const netCfm = effectiveIntake - effectiveExhaust
  const pressureBalance: SimulationSummary['pressureBalance'] =
    netCfm > 12 ? 'positiva' : netCfm < -12 ? 'negativa' : 'neutra'

  const estimatedPa = Number((netCfm * 0.042).toFixed(1))

  // Bomba de AIO + ruído das fans da GPU (menos fans precisam girar mais rápido -> mais ruído)
  const pumpNoiseDba = coolerMode !== 'air-tower' ? 18.0 : 0
  if (pumpNoiseDba > 0) {
    const pumpEnergy = Math.pow(10, pumpNoiseDba / 10)
    soundEnergy += pumpEnergy
    rawNoiseSources.push({
      id: 'aio-pump',
      label: 'Bomba Water Cooler (AIO)',
      kind: 'pump',
      dba: pumpNoiseDba,
      energy: pumpEnergy,
    })
  }
  const gpuNoiseDba = gpuFanCount === 1 ? 34 : gpuFanCount === 2 ? 29.5 : 26.5
  const gpuEnergy = Math.pow(10, gpuNoiseDba / 10)
  soundEnergy += gpuEnergy
  rawNoiseSources.push({
    id: 'gpu-fans',
    label: `GPU (${gpuFanCount === 1 ? '1 fan' : `${gpuFanCount} fans`})`,
    kind: 'gpu',
    dba: gpuNoiseDba,
    energy: gpuEnergy,
  })

  const totalDba = soundEnergy > 0 ? Number((10 * Math.log10(soundEnergy)).toFixed(1)) : 0
  const caseFansDba = caseSoundEnergy > 0 ? Number((10 * Math.log10(caseSoundEnergy)).toFixed(1)) : 0
  const avgActiveRpm = activeCount > 0 ? Math.round(rpmSum / activeCount) : 0
  const noiseSources: NoiseSourceEntry[] = rawNoiseSources
    .map((src) => ({
      id: src.id,
      label: src.label,
      kind: src.kind,
      slotId: src.slotId,
      dba: src.dba,
      sharePct: soundEnergy > 0 ? Math.round((src.energy / soundEnergy) * 100) : 0,
      rpm: src.rpm,
    }))
    .sort((a, b) => b.dba - a.dba)
  const dominantNoiseSource = noiseSources[0] ?? null
  const gpuIntakeBias = effectiveIntake > 0 ? Math.min(1, (gpuIntakeCfm + gpuIntakeAssistCfm) / Math.max(1, effectiveIntake)) : 0

  const preheatedIntakeC = coolerMode === 'aio-240-front-in' ? Number((4.8 * (cpuTdpW / 105)).toFixed(1)) : 0

  const effectiveFlowGpu = (gpuIntakeCfm + gpuIntakeAssistCfm * 1.2) * 0.72 + effectiveExhaust * 0.32
  const effectiveFlowCpu = cpuIntakeCfm * 0.6 + effectiveExhaust * 0.4
  const gpuLoadScale = gpuTdpW / 200
  const cpuLoadScale = cpuTdpW / 105
  const ambientOffset = (ambientC - 24) * 0.85

  // 1 fan (blower/compacta) esquenta mais que 3 fans (dissipador maior)
  const gpuCoolerFanBonus = gpuFanCount === 3 ? -2.2 : gpuFanCount === 2 ? 0 : 4.2

  let rawGpuDelta =
    ((60 / Math.max(18, effectiveFlowGpu + 18)) * 12 - 6.8) * gpuLoadScale +
    ambientOffset +
    preheatedIntakeC * 0.65 +
    gpuCoolerFanBonus

  if (gpuExhaustMode === 'right-exhaust') {
    rawGpuDelta -= 2.4
  } else if (gpuExhaustMode === 'right-intake') {
    // Puxando ar frio direto da lateral direita: GPU esfria bem, mas joga calor pra dentro da câmara!
    rawGpuDelta -= 3.2
  }

  let rawCpuDelta =
    ((52 / Math.max(18, effectiveFlowCpu + 18)) * 10 - 5.5) * cpuLoadScale +
    ambientOffset +
    (gpuExhaustMode === 'right-intake' ? 2.6 : 0)

  if (coolerMode === 'aio-240-front-in') {
    // Radiador no intake = melhor desempenho térmico da CPU (-5.5 °C vs air tower médio)
    rawCpuDelta -= 5.5
  } else if (coolerMode === 'aio-240-top-out') {
    // Radiador no topo = ótimo, porém pega ar pré-aquecido da GPU (-2.5 °C vs air tower)
    rawCpuDelta -= 2.5
  }

  // Penalidade se a única entrada for alta e topo frontal exaurir (curto-circuito)
  const topExhaustActive = slots.some((s) => s.id === 'top-front' && s.role === 'out')
  const lowIntakeActive = slots.some(
    (s) => (s.id === 'front-low' || s.id === 'bottom-front') && s.role === 'in',
  )
  const shortCircuitPenalty = topExhaustActive && !lowIntakeActive ? 2.5 : 0

  // VRM & RAM warning: com AIO não há fan de torre soprando sobre placa-mãe/RAM DDR5
  const hasUpperFlow = slots.some(
    (s) => (s.id === 'top-front' || s.id === 'top-rear' || s.id === 'rear') && s.role !== 'none',
  )
  const hasFrontMidHigh = slots.some(
    (s) => (s.id === 'front-mid' || s.id === 'front-high' || s.id === 'top-front') && s.role === 'in',
  )
  const vrmTempWarning = coolerMode !== 'air-tower' && !hasUpperFlow
  const ramHeatWarning = coolerMode !== 'air-tower' && !hasFrontMidHigh

  // Calor estimado dissipado pela RAM (~15 W DDR5 sob carga) e perdas da PSU (~12% de eficiência sobre carga total)
  const ramHeatWattsEst = 15
  const systemLoadW = gpuTdpW + cpuTdpW + ramHeatWattsEst + 35
  const psuHeatWattsEst = Math.round(systemLoadW * 0.13)

  // Se houver intake na base traseira em cima da fonte quente, adiciona leve aquecimento residual na GPU
  const bottomRearIn = slots.some((s) => s.id === 'bottom-rear' && s.role === 'in')
  const psuPlumePenalty = bottomRearIn ? 1.2 : 0.4

  const gpuDeltaFinal = Number(Math.max(-14, Math.min(18, rawGpuDelta + shortCircuitPenalty + psuPlumePenalty)).toFixed(1))
  const cpuDeltaFinal = Number(Math.max(-14, Math.min(18, rawCpuDelta)).toFixed(1))

  // Referência transparente de bancada aberta a 24 °C (da ficha da GPU escolhida; CPU 105 W ≈ 68 °C)
  const gpuTempEstC = Math.round(Math.max(44, Math.min(96, gpuBenchTempC + gpuDeltaFinal)))
  const cpuTempEstC = Math.round(Math.max(42, Math.min(98, 68 + cpuDeltaFinal)))

  const gpuStatus: ThermalStatus = gpuTempEstC <= 74 ? 'seguro' : gpuTempEstC <= 82 ? 'quente' : 'limite'
  const cpuStatus: ThermalStatus = cpuTempEstC <= 78 ? 'seguro' : cpuTempEstC <= 88 ? 'quente' : 'limite'

  return {
    intakeCfm: Number(effectiveIntake.toFixed(1)),
    exhaustCfm: Number(effectiveExhaust.toFixed(1)),
    gpuExhaustAssistCfm,
    netCfm: Number(netCfm.toFixed(1)),
    pressureBalance,
    estimatedPa,
    totalDba,
    gpuNoiseDba,
    pumpNoiseDba,
    caseFansDba,
    avgActiveRpm,
    noiseSources,
    dominantNoiseSource,
    gpuIntakeBias: Number(gpuIntakeBias.toFixed(2)),
    gpuTempDeltaEst: gpuDeltaFinal,
    cpuTempDeltaEst: cpuDeltaFinal,
    gpuTempEstC,
    cpuTempEstC,
    gpuStatus,
    cpuStatus,
    vrmTempWarning,
    ramHeatWarning,
    psuHeatWattsEst,
    ramHeatWattsEst,
    preheatedIntakeC,
    totalFansCostRef: activeCount * fan.refPriceBrl,
    activeCount,
    perSlot,
  }
}

export function recommendFansForDeficit(currentFanId: string): ReadonlyArray<FanProfile> {
  const candidates = FAN_PROFILES.filter(
    (f) => f.id !== 'generic-120' && f.id !== currentFanId,
  )
  return [...candidates]
    .sort((a, b) => (b.maxCfm * b.maxPressureMmH2o) / b.refPriceBrl - (a.maxCfm * a.maxPressureMmH2o) / a.refPriceBrl)
    .slice(0, 3)
}
