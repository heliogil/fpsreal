/**
 * Banco canônico de dimensões oficiais (Volumes + Entradas/Saídas + TDP)
 * para os 15 gabinetes e 15 placas de vídeo mais populares no Brasil.
 *
 * REGRA DE INTEGRIDADE:
 * - Dimensões externas e limites (`maxGpuMm`, `tdpW`) vêm de fichas oficiais dos fabricantes.
 * - `depthMm`/`heightMm`/`widthMm` representam a CÂMARA INTERNA ÚTIL (descontando pés,
 *   chapas externas e painéis frontais) usada no túnel de vento e no 3D em escala 1:100 mm.
 */

export type GpuFanCount = 1 | 2 | 3
export type CaseLayout = 'mid-tower' | 'vertical-tower'
export type FanSlotId =
  | 'front-low'
  | 'front-mid'
  | 'front-high'
  | 'rear'
  | 'top-rear'
  | 'top-front'
  | 'bottom-front'
  | 'bottom-rear'

export interface CaseProfile {
  id: string
  name: string
  brand: string
  layout: CaseLayout
  /** Câmara interna útil em mm (profundidade × altura × largura) */
  depthMm: number
  heightMm: number
  widthMm: number
  /** Dimensões externas oficiais da ficha (para exibição/transparência) */
  extDimsLabel: string
  /** Volume útil aproximado da câmara interna em Litros */
  volumeL: number
  /** Comprimento máximo oficial de GPU em mm */
  maxGpuMm: number
  /** Faces que possuem painel mesh permeável real */
  meshFaces: ReadonlyArray<'front' | 'top' | 'bottom' | 'rear'>
  note: string
  source: string
  /** Slots fisicamente bloqueados neste gabinete com o motivo real */
  blockedSlots: Partial<Record<FanSlotId, string>>
}

export interface GpuProfile {
  id: string
  name: string
  brand: 'AMD' | 'NVIDIA' | 'Intel'
  lengthMm: number
  thicknessMm: number
  widthMm: number
  fanCount: GpuFanCount
  /** Rotação alternada na ventoinha central (WINDFORCE / Axial-tech / Tri Frozr) com pás espelhadas */
  alternateSpinning?: boolean
  tdpW: number
  /** Temperatura típica de referência em bancada aberta a 24 °C (estimativa pública) */
  benchTempC: number
  maxSafeC: number
  source: string
}

export const CASE_PROFILES: ReadonlyArray<CaseProfile> = [
  {
    id: 'deepcool-ch170-plus',
    name: 'DeepCool CH170 PLUS (Vertical mATX)',
    brand: 'DeepCool',
    layout: 'vertical-tower',
    depthMm: 272,
    heightMm: 395,
    widthMm: 188,
    extDimsLabel: '290×424,5×195 mm',
    volumeL: 20,
    maxGpuMm: 328,
    meshFaces: ['front', 'top', 'bottom', 'rear'],
    note: 'Torre vertical mATX super compacta (~20 L útil; 24 L ext.) — GPU máx 342 mm (328 mm c/ fan topo)',
    source: 'Ficha oficial DeepCool CH170 PLUS',
    blockedSlots: {
      'front-high': 'Ocupado pela Fonte ATX',
      'top-front': 'Ocupado pela Fonte ATX',
      rear: 'Ocupado pela GPU vertical',
      'bottom-rear': 'Sem espaço (base 1 fan)',
    },
  },
  {
    id: 'deepcool-ch270',
    name: 'DeepCool CH270 DIGITAL (Vertical mATX)',
    brand: 'DeepCool',
    layout: 'vertical-tower',
    depthMm: 275,
    heightMm: 405,
    widthMm: 215,
    extDimsLabel: '296×486×225 mm',
    volumeL: 24,
    maxGpuMm: 388,
    meshFaces: ['front', 'top', 'bottom', 'rear'],
    note: 'Torre vertical compacta — fonte ATX no topo-esq, AIO 240 esq, GPU vertical na direita',
    source: 'Ficha oficial DeepCool CH270 DIGITAL',
    blockedSlots: {
      'front-high': 'Ocupado pela Fonte ATX',
      'top-front': 'Ocupado pela Fonte ATX',
      rear: 'Ocupado pela GPU vertical',
      'bottom-rear': 'Sem espaço (base 1 fan)',
    },
  },
  {
    id: 'deepcool-ch170',
    name: 'DeepCool CH170 DIGITAL (Vertical Mini-ITX)',
    brand: 'DeepCool',
    layout: 'vertical-tower',
    depthMm: 235,
    heightMm: 350,
    widthMm: 190,
    extDimsLabel: '250×380×200 mm',
    volumeL: 16,
    maxGpuMm: 305,
    meshFaces: ['front', 'top', 'bottom', 'rear'],
    note: 'Ultra-compacto vertical (~16 L) — altíssima densidade térmica',
    source: 'Ficha oficial DeepCool CH170 DIGITAL',
    blockedSlots: {
      'front-high': 'Ocupado pela Fonte',
      'top-front': 'Ocupado pela Fonte',
      rear: 'Ocupado pela GPU vertical',
      'bottom-rear': 'Sem espaço (Mini-ITX)',
    },
  },
  {
    id: 'thermaltake-tower-300',
    name: 'Thermaltake The Tower 300 (Vertical mATX)',
    brand: 'Thermaltake',
    layout: 'vertical-tower',
    depthMm: 310,
    heightMm: 495,
    widthMm: 265,
    extDimsLabel: '342×551×281 mm',
    volumeL: 41,
    maxGpuMm: 400,
    meshFaces: ['front', 'top', 'bottom', 'rear'],
    note: 'Torre vertical espaçosa (~41 L) — suporta AIO grande e GPUs longas',
    source: 'Ficha oficial Thermaltake The Tower 300',
    blockedSlots: {
      'front-high': 'Ocupado pela Fonte',
      'top-front': 'Ocupado pela Fonte',
      rear: 'Ocupado pela GPU vertical',
    },
  },
  {
    id: 'deepcool-ch370',
    name: 'DeepCool CH370 (Micro-ATX Mesh)',
    brand: 'DeepCool',
    layout: 'mid-tower',
    depthMm: 390,
    heightMm: 405,
    widthMm: 210,
    extDimsLabel: '413×431×215 mm',
    volumeL: 33,
    maxGpuMm: 320,
    meshFaces: ['front', 'top', 'rear'],
    note: 'Micro-ATX compacto de alto fluxo (~33 L)',
    source: 'Ficha oficial DeepCool CH370',
    blockedSlots: {
      'bottom-rear': 'Ocupado pela Fonte ATX',
    },
  },
  {
    id: 'cm-q300l',
    name: 'Cooler Master MasterBox Q300L (mATX)',
    brand: 'Cooler Master',
    layout: 'mid-tower',
    depthMm: 370,
    heightMm: 375,
    widthMm: 215,
    extDimsLabel: '387×378×230 mm',
    volumeL: 30,
    maxGpuMm: 360,
    meshFaces: ['front', 'top', 'rear'],
    note: 'Compacto mATX (~30 L) — frente comporta 2×120/140 mm',
    source: 'Ficha oficial Cooler Master Q300L',
    blockedSlots: {
      'front-high': 'Frente suporta até 2×120 mm',
      'bottom-rear': 'Ocupado pela Fonte ATX',
    },
  },
  {
    id: 'pichau-hx300m',
    name: 'Pichau HX300M / Apus (Compacto mATX)',
    brand: 'Pichau',
    layout: 'mid-tower',
    depthMm: 355,
    heightMm: 390,
    widthMm: 200,
    extDimsLabel: '370×410×205 mm',
    volumeL: 28,
    maxGpuMm: 310,
    meshFaces: ['front', 'top', 'rear'],
    note: 'Compacto de entrada muito popular no Brasil (~28 L)',
    source: 'Especificação típica linha Pichau mATX',
    blockedSlots: {
      'front-high': 'Frente 2×120 mm',
      'bottom-rear': 'Ocupado pela Fonte ATX',
    },
  },
  {
    id: 'rise-mode-z3',
    name: 'Rise Mode Wave / Z3 Glass (Compacto)',
    brand: 'Rise Mode',
    layout: 'mid-tower',
    depthMm: 365,
    heightMm: 410,
    widthMm: 200,
    extDimsLabel: '380×425×205 mm',
    volumeL: 30,
    maxGpuMm: 320,
    meshFaces: ['top', 'rear'],
    note: 'Frente mais restritiva — se beneficia muito de fans de alta pressão estática',
    source: 'Especificação típica Rise Mode mid/mATX',
    blockedSlots: {
      'bottom-rear': 'Ocupado pela Fonte ATX',
    },
  },
  {
    id: 'montech-air-903-max',
    name: 'Montech Air 903 MAX (Mid-Tower Mesh)',
    brand: 'Montech',
    layout: 'mid-tower',
    depthMm: 455,
    heightMm: 465,
    widthMm: 230,
    extDimsLabel: '478×493×230 mm',
    volumeL: 49,
    maxGpuMm: 400,
    meshFaces: ['front', 'top', 'rear'],
    note: 'Campeão custo-benefício de airflow no Brasil (~49 L, frente ultra-mesh)',
    source: 'Ficha oficial Montech Air 903 MAX',
    blockedSlots: {
      'bottom-rear': 'Ocupado pela Fonte ATX',
    },
  },
  {
    id: 'corsair-4000d',
    name: 'Corsair 4000D Airflow (Mid-Tower)',
    brand: 'Corsair',
    layout: 'mid-tower',
    depthMm: 435,
    heightMm: 445,
    widthMm: 225,
    extDimsLabel: '453×466×230 mm',
    volumeL: 44,
    maxGpuMm: 360,
    meshFaces: ['front', 'top', 'rear'],
    note: 'Referência global de Mid-Tower equilibrado (~44 L)',
    source: 'Ficha oficial Corsair 4000D Airflow',
    blockedSlots: {
      'bottom-rear': 'Ocupado pela Fonte ATX',
    },
  },
  {
    id: 'nzxt-h5-flow',
    name: 'NZXT H5 Flow 2024 (Mid-Tower)',
    brand: 'NZXT',
    layout: 'mid-tower',
    depthMm: 420,
    heightMm: 440,
    widthMm: 220,
    extDimsLabel: '430×465×225 mm',
    volumeL: 41,
    maxGpuMm: 410,
    meshFaces: ['front', 'top', 'bottom', 'rear'],
    note: 'Mid-Tower compacto com intake inferior dedicado para GPU (~41 L)',
    source: 'Ficha oficial NZXT H5 Flow (2024)',
    blockedSlots: {
      'bottom-rear': 'Ocupado pela Fonte ATX',
    },
  },
  {
    id: 'pichau-gadit-2',
    name: 'Pichau Gadit 2 RGB (Mid-Tower Mesh)',
    brand: 'Pichau',
    layout: 'mid-tower',
    depthMm: 410,
    heightMm: 445,
    widthMm: 210,
    extDimsLabel: '425×460×215 mm',
    volumeL: 38,
    maxGpuMm: 340,
    meshFaces: ['front', 'top', 'rear'],
    note: 'Um dos Mid-Towers mesh mais vendidos no Brasil (~38 L)',
    source: 'Ficha oficial Pichau Gadit 2',
    blockedSlots: {
      'bottom-rear': 'Ocupado pela Fonte ATX',
    },
  },
  {
    id: 'fractal-north',
    name: 'Fractal Design North Mesh (Mid-Tower)',
    brand: 'Fractal Design',
    layout: 'mid-tower',
    depthMm: 430,
    heightMm: 450,
    widthMm: 210,
    extDimsLabel: '447×469×215 mm',
    volumeL: 41,
    maxGpuMm: 355,
    meshFaces: ['front', 'top', 'rear'],
    note: 'Frente em ripas abertas + malha superior (~41 L)',
    source: 'Ficha oficial Fractal Design North',
    blockedSlots: {
      'bottom-rear': 'Ocupado pela Fonte ATX',
    },
  },
  {
    id: 'montech-xr',
    name: 'Montech XR / King 95 (Aquário)',
    brand: 'Montech',
    layout: 'mid-tower',
    depthMm: 430,
    heightMm: 435,
    widthMm: 230,
    extDimsLabel: '435×450×230 mm',
    volumeL: 43,
    maxGpuMm: 420,
    meshFaces: ['top', 'bottom', 'rear'],
    note: 'Estilo aquário panorâmico (~43 L) — entradas pela base e lateral',
    source: 'Ficha oficial Montech XR',
    blockedSlots: {},
  },
  {
    id: 'lian-li-o11-evo',
    name: 'Lian Li O11 Dynamic EVO (Dual-Chamber)',
    brand: 'Lian Li',
    layout: 'mid-tower',
    depthMm: 455,
    heightMm: 445,
    widthMm: 275,
    extDimsLabel: '465×459×285 mm',
    volumeL: 56,
    maxGpuMm: 426,
    meshFaces: ['top', 'bottom', 'rear'],
    note: 'Dual-chamber largo (~56 L) — fonte atrás da placa-mãe libera toda a base',
    source: 'Ficha oficial Lian Li O11D EVO',
    blockedSlots: {},
  },
  {
    id: 'corsair-7000d',
    name: 'Corsair 7000D Airflow (Full-Tower)',
    brand: 'Corsair',
    layout: 'mid-tower',
    depthMm: 535,
    heightMm: 565,
    widthMm: 245,
    extDimsLabel: '550×600×248 mm',
    volumeL: 74,
    maxGpuMm: 450,
    meshFaces: ['front', 'top', 'rear'],
    note: 'Full-Tower gigante (~74 L) — enorme volume interno de ar',
    source: 'Ficha oficial Corsair 7000D Airflow',
    blockedSlots: {
      'bottom-rear': 'Ocupado pela Fonte ATX',
    },
  },
]

export const GPU_PROFILES: ReadonlyArray<GpuProfile> = [
  {
    id: 'rx-9060-xt-3f',
    name: 'AMD Radeon RX 9060 XT (Triple-Fan)',
    brand: 'AMD',
    lengthMm: 285,
    thicknessMm: 44,
    widthMm: 118,
    fanCount: 3,
    alternateSpinning: true,
    tdpW: 160,
    benchTempC: 62,
    maxSafeC: 85,
    source: 'Especificação Gigabyte WINDFORCE / RX 9060 XT 3-fan (160 W, Alternate Spinning)',
  },
  {
    id: 'rx-9070-xt-3f',
    name: 'AMD Radeon RX 9070 XT (Triple-Fan)',
    brand: 'AMD',
    lengthMm: 310,
    thicknessMm: 54,
    widthMm: 132,
    fanCount: 3,
    alternateSpinning: true,
    tdpW: 304,
    benchTempC: 69,
    maxSafeC: 86,
    source: 'Especificação oficial RX 9070 XT (304 W)',
  },
  {
    id: 'rtx-5060-2f',
    name: 'NVIDIA GeForce RTX 5060 (Dual-Fan)',
    brand: 'NVIDIA',
    lengthMm: 242,
    thicknessMm: 42,
    widthMm: 120,
    fanCount: 2,
    tdpW: 145,
    benchTempC: 63,
    maxSafeC: 83,
    source: 'Especificação típica RTX 5060 2-fan (145 W)',
  },
  {
    id: 'rtx-5060-ti-3f',
    name: 'NVIDIA GeForce RTX 5060 Ti (Triple-Fan)',
    brand: 'NVIDIA',
    lengthMm: 288,
    thicknessMm: 46,
    widthMm: 122,
    fanCount: 3,
    alternateSpinning: true,
    tdpW: 180,
    benchTempC: 64,
    maxSafeC: 83,
    source: 'Especificação típica RTX 5060 Ti 3-fan (180 W)',
  },
  {
    id: 'rtx-5070-3f',
    name: 'NVIDIA GeForce RTX 5070 (Triple-Fan)',
    brand: 'NVIDIA',
    lengthMm: 304,
    thicknessMm: 50,
    widthMm: 126,
    fanCount: 3,
    alternateSpinning: true,
    tdpW: 250,
    benchTempC: 67,
    maxSafeC: 83,
    source: 'Especificação típica RTX 5070 3-fan (250 W)',
  },
  {
    id: 'rtx-5070-ti-3f',
    name: 'NVIDIA GeForce RTX 5070 Ti (Triple-Fan)',
    brand: 'NVIDIA',
    lengthMm: 325,
    thicknessMm: 58,
    widthMm: 136,
    fanCount: 3,
    alternateSpinning: true,
    tdpW: 300,
    benchTempC: 68,
    maxSafeC: 83,
    source: 'Especificação típica RTX 5070 Ti 3-fan (300 W)',
  },
  {
    id: 'rtx-5080-3f',
    name: 'NVIDIA GeForce RTX 5080 (Triple-Fan)',
    brand: 'NVIDIA',
    lengthMm: 336,
    thicknessMm: 62,
    widthMm: 140,
    fanCount: 3,
    alternateSpinning: true,
    tdpW: 360,
    benchTempC: 70,
    maxSafeC: 83,
    source: 'Especificação típica RTX 5080 3-fan (360 W)',
  },
  {
    id: 'rtx-4070-super-3f',
    name: 'NVIDIA GeForce RTX 4070 SUPER (Triple-Fan)',
    brand: 'NVIDIA',
    lengthMm: 298,
    thicknessMm: 50,
    widthMm: 125,
    fanCount: 3,
    alternateSpinning: true,
    tdpW: 220,
    benchTempC: 66,
    maxSafeC: 83,
    source: 'Especificação típica RTX 4070 SUPER (220 W)',
  },
  {
    id: 'rtx-4060-2f',
    name: 'NVIDIA GeForce RTX 4060 (Dual-Fan)',
    brand: 'NVIDIA',
    lengthMm: 240,
    thicknessMm: 41,
    widthMm: 118,
    fanCount: 2,
    tdpW: 115,
    benchTempC: 61,
    maxSafeC: 83,
    source: 'Especificação típica RTX 4060 2-fan (115 W)',
  },
  {
    id: 'rtx-4060-1f',
    name: 'NVIDIA GeForce RTX 4060 ITX (Single-Fan)',
    brand: 'NVIDIA',
    lengthMm: 170,
    thicknessMm: 40,
    widthMm: 115,
    fanCount: 1,
    tdpW: 115,
    benchTempC: 68,
    maxSafeC: 83,
    source: 'Especificação típica RTX 4060 ITX (115 W)',
  },
  {
    id: 'rx-7800-xt-3f',
    name: 'AMD Radeon RX 7800 XT (Triple-Fan)',
    brand: 'AMD',
    lengthMm: 302,
    thicknessMm: 50,
    widthMm: 128,
    fanCount: 3,
    alternateSpinning: true,
    tdpW: 263,
    benchTempC: 68,
    maxSafeC: 86,
    source: 'Especificação oficial RX 7800 XT (263 W)',
  },
  {
    id: 'rx-7600-2f',
    name: 'AMD Radeon RX 7600 (Dual-Fan)',
    brand: 'AMD',
    lengthMm: 240,
    thicknessMm: 42,
    widthMm: 118,
    fanCount: 2,
    tdpW: 165,
    benchTempC: 65,
    maxSafeC: 86,
    source: 'Especificação oficial RX 7600 (165 W)',
  },
  {
    id: 'rx-6600-2f',
    name: 'AMD Radeon RX 6600 (Dual-Fan)',
    brand: 'AMD',
    lengthMm: 235,
    thicknessMm: 41,
    widthMm: 116,
    fanCount: 2,
    tdpW: 132,
    benchTempC: 63,
    maxSafeC: 86,
    source: 'Especificação oficial RX 6600 (132 W)',
  },
  {
    id: 'rtx-3060-2f',
    name: 'NVIDIA GeForce RTX 3060 12GB (Dual-Fan)',
    brand: 'NVIDIA',
    lengthMm: 242,
    thicknessMm: 42,
    widthMm: 120,
    fanCount: 2,
    tdpW: 170,
    benchTempC: 66,
    maxSafeC: 83,
    source: 'Especificação oficial RTX 3060 (170 W)',
  },
  {
    id: 'arc-b580-2f',
    name: 'Intel Arc B580 (Dual-Fan)',
    brand: 'Intel',
    lengthMm: 272,
    thicknessMm: 44,
    widthMm: 115,
    fanCount: 2,
    tdpW: 190,
    benchTempC: 65,
    maxSafeC: 85,
    source: 'Especificação oficial Intel Arc B580 (190 W)',
  },
]

export function getCaseProfile(id: string): CaseProfile {
  return CASE_PROFILES.find((c) => c.id === id) ?? CASE_PROFILES[0]
}

export function getGpuProfile(id: string): GpuProfile {
  return GPU_PROFILES.find((g) => g.id === id) ?? GPU_PROFILES[0]
}

export function matchGpuProfileByName(detectedName: string): GpuProfile | null {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  const target = norm(detectedName)
  if (!target) return null
  return (
    GPU_PROFILES.find((g) => {
      const gn = norm(g.name)
      return gn.includes(target) || target.includes(gn)
    }) ?? null
  )
}
