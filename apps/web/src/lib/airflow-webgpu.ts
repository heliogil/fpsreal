/**
 * Motor de túnel de vento 2D com DOMÍNIO EXPANDIDO (ar ambiente externo em volta do gabinete)
 * e PAINÉIS MESH POROSOS ATIVOS (ar é sugado de fora através do mesh e sai em pluma quente para fora).
 *
 * Física: Navier-Stokes incompressível (Stable Fluids / Chorin) + Confinamento de Vorticidade
 * + Meio poroso nos painéis Mesh/Radiador + Empuxo térmico de Boussinesq + Regime estacionário de Newton.
 *
 * Mapeamento de coordenadas do domínio expandido (0..1):
 *   O gabinete ocupa a caixa interna:
 *     x ∈ [CASE_X0, CASE_X1]  (0.18 .. 0.82)
 *     y ∈ [CASE_Y0, CASE_Y1]  (0.16 .. 0.84)
 *   Tudo fora dessa caixa é AR AMBIENTE EXTERNO (aberto, p = 0 nas bordas do túnel).
 */

import type { CaseLayout, CoolerMode, FanSlotConfig, GpuExhaustMode, GpuFanCount, PsuAirflowMode } from '@/lib/fan-profiles'

export const CASE_X0 = 0.18
export const CASE_X1 = 0.82
export const CASE_Y0 = 0.16
export const CASE_Y1 = 0.84

/** Converte coordenada interna do gabinete (0..1) → coordenada do domínio expandido do túnel (0..1) */
export function caseToDomainX(cx: number): number {
  return CASE_X0 + cx * (CASE_X1 - CASE_X0)
}
export function caseToDomainY(cy: number): number {
  return CASE_Y0 + cy * (CASE_Y1 - CASE_Y0)
}

export interface HotspotInfo {
  id: string
  label: string
  /** Coordenadas no domínio expandido (0..1) */
  nx: number
  ny: number
  intensity: number
}

export interface FlowFieldResult {
  backend: 'navier-stokes-2d'
  cols: number
  rows: number
  elapsedMs: number
  ux: Float32Array
  uy: Float32Array
  temp: Float32Array
  tempC: Float32Array
  solid: Uint8Array
  streamlines: Array<Array<[number, number]>>
  hotspots: HotspotInfo[]
  avgSpeed: number
  gpuIntakeAirC: number
  maxAirTempC: number
  vorticityScore: number
}

interface ObstacleBox {
  x0: number
  y0: number
  x1: number
  y1: number
}

const RHO_AIR = 1.2
const CP_AIR = 1005
const RHO_CP = RHO_AIR * CP_AIR
const BETA_BUOYANCY = 9.81 / 298
const FAN_AREA_M2 = Math.PI * 0.056 * 0.056
const CFM_TO_M3S = 0.000471947

function getInternalObstacles(caseLayout: CaseLayout, coolerMode: CoolerMode): ObstacleBox[] {
  if (caseLayout === 'vertical-tower') {
    const obs: ObstacleBox[] = [{ x0: 0.0, y0: 0.76, x1: 0.52, y1: 1.0 }]
    if (coolerMode === 'aio-240-front-in') {
      obs.push({ x0: 0.0, y0: 0.69, x1: 0.12, y1: 0.77 })
    }
    if (coolerMode === 'air-tower') {
      obs.push({ x0: 0.36, y0: 0.36, x1: 0.58, y1: 0.58 })
    } else {
      obs.push({ x0: 0.40, y0: 0.38, x1: 0.52, y1: 0.50 })
    }
    return obs
  }

  // No mid-tower, o corpo da GPU NÃO tem bloco sólido bloqueando nenhuma de suas 1/2/3 fans:
  // toda a extensão do dissipador é modelada como meio poroso térmico, e CADA fan individual
  // da GPU (posicionada exatamente pela mesma geometria CAD 1:100 mm do 3D) recebe seu próprio
  // stencil ativo de velocidade e sementes de streamlines.
  const obs: ObstacleBox[] = [{ x0: 0.0, y0: 0.0, x1: 1.0, y1: 0.14 }]
  if (coolerMode === 'air-tower') {
    obs.push({ x0: 0.56, y0: 0.58, x1: 0.78, y1: 0.82 })
  } else {
    obs.push({ x0: 0.62, y0: 0.64, x1: 0.72, y1: 0.74 })
  }
  return obs
}

export interface GpuFanPoint {
  index: number
  /** Coordenada normalizada dentro do gabinete (0..1) */
  cx: number
  cy: number
  /** Coordenada no domínio expandido (0..1) */
  domNx: number
  domNy: number
}

/**
 * Calcula a geometria exata (escala 1:100 mm idêntica ao AirflowScene3D.tsx) da GPU
 * e a posição individual (cx, cy) de CADA uma de suas 1, 2 ou 3 ventoinhas.
 */
export function computeGpuFanGeometry(
  caseLayout: CaseLayout,
  caseD: number,
  caseH: number,
  gpuFanCount: GpuFanCount,
  gpuLengthMm?: number,
): {
  bodyBox: ObstacleBox
  fans: GpuFanPoint[]
} {
  const targetLenM =
    (gpuLengthMm && gpuLengthMm > 0
      ? gpuLengthMm
      : gpuFanCount === 1
        ? 180
        : gpuFanCount === 2
          ? 240
          : 285) / 1000

  if (caseLayout === 'vertical-tower') {
    const gpuLenM = Math.min(caseH - 0.045, targetLenM)
    const gpuThickM = 0.044
    const gpuCx = Math.max(0.55, Math.min(0.95, (caseD - 0.035 - gpuThickM * 0.5) / caseD))
    const gpuCy = Math.max(0.18, Math.min(0.78, (gpuLenM * 0.5 + 0.036) / caseH))
    const halfCy = Math.min(0.42, (gpuLenM / caseH) * 0.5)
    const offsets =
      gpuFanCount === 1 ? [0] : gpuFanCount === 2 ? [-halfCy * 0.5, halfCy * 0.5] : [-halfCy * 0.64, 0, halfCy * 0.64]

    return {
      bodyBox: {
        x0: Math.max(0.55, gpuCx - 0.08),
        x1: Math.min(0.98, gpuCx + 0.08),
        y0: Math.max(0.06, gpuCy - halfCy),
        y1: Math.min(0.92, gpuCy + halfCy),
      },
      fans: offsets.map((dy, index) => {
        const cy = Math.max(0.10, Math.min(0.88, gpuCy + dy))
        return {
          index,
          cx: gpuCx,
          cy,
          domNx: caseToDomainX(gpuCx),
          domNy: caseToDomainY(cy),
        }
      }),
    }
  }

  // Mid-Tower / Micro-ATX / Aquário / Full-Tower (idêntico ao AirflowScene3D.tsx)
  const shroudH = 0.092
  const gpuLenM = Math.min(caseD - 0.055, targetLenM)
  const gpuX3d = caseD * 0.5 - gpuLenM * 0.5 - 0.022
  const gpuCx = Math.max(0.24, Math.min(0.86, gpuX3d / caseD + 0.5))
  const gpuCy = Math.max(0.24, Math.min(0.56, (shroudH + 0.092) / caseH))
  const halfCx = Math.min(0.42, (gpuLenM / caseD) * 0.5)
  const offsets =
    gpuFanCount === 1 ? [0] : gpuFanCount === 2 ? [-halfCx * 0.5, halfCx * 0.5] : [-halfCx * 0.64, 0, halfCx * 0.64]

  return {
    bodyBox: {
      x0: Math.max(0.08, gpuCx - halfCx),
      x1: Math.min(0.96, gpuCx + halfCx),
      y0: Math.max(0.18, gpuCy - 0.045),
      y1: Math.min(0.62, gpuCy + 0.045),
    },
    fans: offsets.map((dx, index) => {
      const cx = Math.max(0.12, Math.min(0.92, gpuCx + dx))
      return {
        index,
        cx,
        cy: gpuCy,
        domNx: caseToDomainX(cx),
        domNy: caseToDomainY(gpuCy),
      }
    }),
  }
}

/**
 * Calcula a posição normalizada (cx, cy ∈ 0..1) de CADA ventoinha do gabinete
 * usando a mesma geometria CAD 1:100 mm do AirflowScene3D.tsx, garantindo alinhamento
 * milimétrico entre cada rotor 3D (frente, traseira, topo, base) e o fluxo CFD.
 */
export function computeCaseFanPosition(
  slot: Pick<FanSlotConfig, 'id' | 'face' | 'nx' | 'ny'>,
  caseLayout: CaseLayout,
  caseD: number,
  caseH: number,
): { cx: number; cy: number } {
  const D = caseD * 10
  const H = caseH * 10
  const fanSize = 1.2 // 120 mm
  const clamp01 = (v: number, lo = 0.04, hi = 0.96) => Math.max(lo, Math.min(hi, v))

  if (slot.face === 'front') {
    if (caseLayout === 'vertical-tower') {
      const psuBottomY = H - 0.86 - 0.08
      const verticalRadTopY = psuBottomY - 0.01
      const verticalFanMidY = verticalRadTopY - 0.30 - fanSize / 2
      const verticalFanLowY = verticalFanMidY - fanSize - 0.02
      const fy =
        slot.id === 'front-low'
          ? verticalFanLowY
          : slot.id === 'front-mid'
            ? verticalFanMidY
            : H - 0.85
      return { cx: 0.04, cy: clamp01(fy / H, 0.08, 0.92) }
    }
    const baseY = 0.92 + 0.75
    const fy =
      slot.id === 'front-low'
        ? baseY
        : slot.id === 'front-mid'
          ? baseY + fanSize + 0.04
          : baseY + (fanSize + 0.04) * 2
    return { cx: 0.04, cy: clamp01(fy / H, 0.08, 0.92) }
  }

  if (slot.face === 'rear') {
    const fy = H - 0.95
    return { cx: 0.96, cy: clamp01(fy / H, 0.12, 0.92) }
  }

  if (slot.face === 'top') {
    const fx =
      caseLayout === 'vertical-tower'
        ? slot.id === 'top-rear'
          ? D / 2 - 0.78
          : -D / 2 + 0.78
        : slot.id === 'top-front'
          ? -0.45
          : 0.82
    return { cx: clamp01(fx / D + 0.5, 0.12, 0.88), cy: 0.96 }
  }

  if (slot.face === 'bottom') {
    const fx =
      caseLayout === 'vertical-tower' ? 0.0 : slot.id === 'bottom-front' ? -0.55 : 0.72
    return { cx: clamp01(fx / D + 0.5, 0.12, 0.88), cy: 0.06 }
  }

  return { cx: slot.nx, cy: slot.ny }
}

function bilerp(arr: Float32Array, cols: number, rows: number, x: number, y: number): number {
  const cx = Math.max(0.5, Math.min(cols - 1.5, x))
  const cy = Math.max(0.5, Math.min(rows - 1.5, y))
  const i0 = Math.floor(cx)
  const j0 = Math.floor(cy)
  const sx = cx - i0
  const sy = cy - j0
  const k00 = j0 * cols + i0
  const v00 = arr[k00]
  const v10 = arr[k00 + 1]
  const v01 = arr[k00 + cols]
  const v11 = arr[k00 + cols + 1]
  return (v00 * (1 - sx) + v10 * sx) * (1 - sy) + (v01 * (1 - sx) + v11 * sx) * sy
}

export async function solveAirflowClient(
  slots: FanSlotConfig[],
  cfmBySlot: Record<string, { cfm: number }>,
  cols = 68,
  rows = 58,
  coolerMode: CoolerMode = 'air-tower',
  gpuExhaustMode: GpuExhaustMode = 'standard',
  ambientC = 24,
  caseLayout: CaseLayout = 'mid-tower',
  gpuTdpW = 220,
  cpuTdpW = 105,
  caseDimsMm?: { depthMm: number; heightMm: number; widthMm: number },
  gpuFanCount: GpuFanCount = 3,
  psuMode: PsuAirflowMode = 'isolated',
  alternateSpinning: boolean = gpuFanCount === 3,
  gpuLengthMm?: number,
): Promise<FlowFieldResult> {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now()

  const caseD = caseDimsMm ? caseDimsMm.depthMm / 1000 : caseLayout === 'vertical-tower' ? 0.275 : 0.453
  const caseH = caseDimsMm ? caseDimsMm.heightMm / 1000 : caseLayout === 'vertical-tower' ? 0.405 : 0.466
  const caseW = caseDimsMm ? caseDimsMm.widthMm / 1000 : 0.215
  const gpuGeom = computeGpuFanGeometry(caseLayout, caseD, caseH, gpuFanCount, gpuLengthMm)

  // Dimensões totais do túnel de vento (incluindo ar ambiente ao redor do gabinete!)
  const domD = caseD / (CASE_X1 - CASE_X0)
  const domH = caseH / (CASE_Y1 - CASE_Y0)

  const N = cols * rows
  const dx = domD / cols
  const dy = domH / rows
  const cellVol = dx * dy * caseW

  const solid = new Uint8Array(N)
  const openVent = new Uint8Array(N)
  const porousDrag = new Float32Array(N) // 0 = livre, 0.15..0.38 = painel mesh/radiador permeável!

  const internalObs = getInternalObstacles(caseLayout, coolerMode)

  const cI0 = Math.round(CASE_X0 * cols)
  const cI1 = Math.round(CASE_X1 * cols)
  const cJ0 = Math.round(CASE_Y0 * rows)
  const cJ1 = Math.round(CASE_Y1 * rows)

  for (let j = 0; j < rows; j++) {
    const ny = (j + 0.5) / rows
    for (let i = 0; i < cols; i++) {
      const nx = (i + 0.5) / cols
      const k = j * cols + i

      // Borda externa do túnel de vento = ar ambiente aberto (p = 0)
      if (i === 0 || i === cols - 1 || j === 0 || j === rows - 1) {
        openVent[k] = 1
      }

      // Obstáculos internos (convertidos de 0..1 interno → domínio expandido)
      if (nx >= CASE_X0 && nx <= CASE_X1 && ny >= CASE_Y0 && ny <= CASE_Y1) {
        const cx = (nx - CASE_X0) / (CASE_X1 - CASE_X0)
        const cy = (ny - CASE_Y0) / (CASE_Y1 - CASE_Y0)
        for (const b of internalObs) {
          if (cx >= b.x0 && cx <= b.x1 && cy >= b.y0 && cy <= b.y1) {
            solid[k] = 1
            break
          }
        }
        // Dissipador de aletas da GPU horizontal (mid-tower): meio poroso permeável na extensão real da GPU
        if (
          caseLayout !== 'vertical-tower' &&
          !solid[k] &&
          cx >= gpuGeom.bodyBox.x0 &&
          cx <= gpuGeom.bodyBox.x1 &&
          cy >= gpuGeom.bodyBox.y0 &&
          cy <= gpuGeom.bodyBox.y1
        ) {
          porousDrag[k] = 0.18
        }
      }

      // Paredes do gabinete: PAINÉIS MESH PERMEÁVEIS vs. CHAPA FECHADA!
      const inYWall = j >= cJ0 && j <= cJ1
      const inXWall = i >= cI0 && i <= cI1

      // Parede esquerda (frente/radiador): mesh permeável (no vertical abaixo da PSU; no mid-tower toda a frente acima do shroud!)
      if (i === cI0 && inYWall && !solid[k]) {
        const cy = (ny - CASE_Y0) / (CASE_Y1 - CASE_Y0)
        const isMeshFront = caseLayout === 'vertical-tower' ? cy > 0.08 && cy < 0.72 : cy > 0.16 && cy < 0.90
        if (isMeshFront) porousDrag[k] = coolerMode === 'aio-240-front-in' ? 0.30 : 0.16
        else solid[k] = 1
      }
      // Parede direita (traseira / mesh GPU): mesh permeável na área da GPU/traseira
      if (i === cI1 && inYWall && !solid[k]) {
        const cy = (ny - CASE_Y0) / (CASE_Y1 - CASE_Y0)
        if (cy > 0.10 && cy < 0.88) porousDrag[k] = 0.14
        else solid[k] = 1
      }
      // Teto: mesh permeável onde cabem fans (livre da PSU no vertical)
      if (j === cJ1 && inXWall && !solid[k]) {
        const cx = (nx - CASE_X0) / (CASE_X1 - CASE_X0)
        const isMeshTop = caseLayout === 'vertical-tower' ? cx > 0.54 && cx < 0.94 : cx > 0.16 && cx < 0.88
        if (isMeshTop) porousDrag[k] = coolerMode === 'aio-240-top-out' ? 0.28 : 0.15
        else solid[k] = 1
      }
      // Piso (base): mesh permeável no vertical (fan de piso) ou frente do mid-tower
      if (j === cJ0 && inXWall && !solid[k]) {
        const cx = (nx - CASE_X0) / (CASE_X1 - CASE_X0)
        const isMeshBot = caseLayout === 'vertical-tower' ? cx > 0.20 && cx < 0.78 : cx > 0.18 && cx < 0.54
        if (isMeshBot) porousDrag[k] = 0.16
        else solid[k] = 1
      }
    }
  }

  // Stencils das fans (agora cruzando o painel mesh: puxam ar de fora para dentro ou empurram para fora!)
  interface FanStencil {
    cells: number[]
    vx: number
    vy: number
    isIntake: boolean
    domNx: number
    domNy: number
    face: FanSlotConfig['face']
  }
  const fanStencils: FanStencil[] = []

  for (const s of slots) {
    if (s.role === 'none') continue
    const cfm = cfmBySlot[s.id]?.cfm ?? 0
    if (cfm <= 0) continue

    const vMag = Math.min(4.2, (cfm * CFM_TO_M3S) / FAN_AREA_M2)
    let dirX = 0
    let dirY = 0
    if (s.face === 'front') dirX = s.role === 'in' ? 1 : -1
    else if (s.face === 'rear') dirX = s.role === 'in' ? -1 : 1
    else if (s.face === 'bottom') dirY = s.role === 'in' ? 1 : -1
    else if (s.face === 'top') dirY = s.role === 'in' ? -1 : 1

    const pos = computeCaseFanPosition(s, caseLayout, caseD, caseH)
    const domNx = caseToDomainX(pos.cx)
    const domNy = caseToDomainY(pos.cy)
    // Ancora o stencil da fan exatamente sobre a parede real do gabinete (cruzando 2 células para dentro e 2 para fora),
    // garantindo que TODA fan ativa (frente, traseira, topo ou base) gere jato/sucção real atravessando o mesh.
    const ci =
      s.face === 'front'
        ? cI0
        : s.face === 'rear'
          ? cI1
          : Math.max(1, Math.min(cols - 2, Math.floor(domNx * cols)))
    const cj =
      s.face === 'bottom'
        ? cJ0
        : s.face === 'top'
          ? cJ1
          : Math.max(1, Math.min(rows - 2, Math.floor(domNy * rows)))
    const cells: number[] = []
    const radI = s.face === 'front' || s.face === 'rear' ? 2 : 3
    const radJ = s.face === 'front' || s.face === 'rear' ? 3 : 2

    for (let dj = -radJ; dj <= radJ; dj++) {
      for (let di = -radI; di <= radI; di++) {
        const ii = Math.max(1, Math.min(cols - 2, ci + di))
        const jj = Math.max(1, Math.min(rows - 2, cj + dj))
        const k = jj * cols + ii
        // REGRA DURA: toda ventoinha ativa abre passagem limpa na parede/mesh — sem solid=1 e sem duplo arrasto
        // (a perda por filtro/radiador já foi descontada no CFM calculado em evaluateAirflowConfig).
        const onCaseWall =
          (s.face === 'front' && Math.abs(ii - cI0) <= 2) ||
          (s.face === 'rear' && Math.abs(ii - cI1) <= 2) ||
          (s.face === 'bottom' && Math.abs(jj - cJ0) <= 2) ||
          (s.face === 'top' && Math.abs(jj - cJ1) <= 2)
        if (onCaseWall) {
          solid[k] = 0
          porousDrag[k] = 0
        }
        if (!solid[k]) cells.push(k)
      }
    }

    fanStencils.push({
      cells,
      vx: dirX * vMag,
      vy: dirY * vMag,
      isIntake: s.role === 'in',
      domNx,
      domNy,
      face: s.face,
    })
  }

  // Stencils individuais marcados para CADA fan da GPU (1, 2 ou 3) na sua coordenada CAD exata!
  const altSpinBonus = gpuFanCount === 3 && alternateSpinning ? 1.04 : 1.0
  const gpuJetSpeed = (1.35 + gpuFanCount * 0.42) * altSpinBonus
  interface GpuFanStencil {
    fan: GpuFanPoint
    cells: number[]
    vx: number
    vy: number
  }
  const gpuFanStencils: GpuFanStencil[] = []

  for (const gf of gpuGeom.fans) {
    const ci =
      gpuExhaustMode === 'right-exhaust' || gpuExhaustMode === 'right-intake'
        ? cI1
        : Math.max(1, Math.min(cols - 2, Math.floor(gf.domNx * cols)))
    const cj = Math.max(1, Math.min(rows - 2, Math.floor(gf.domNy * rows)))
    const cells: number[] = []

    if (gpuExhaustMode === 'right-exhaust' || gpuExhaustMode === 'right-intake') {
      const signX = gpuExhaustMode === 'right-exhaust' ? 1 : -1
      for (let dj = -2; dj <= 2; dj++) {
        for (let di = -3; di <= 2; di++) {
          const ii = Math.max(1, Math.min(cols - 2, ci + di))
          const jj = Math.max(1, Math.min(rows - 2, cj + dj))
          const k = jj * cols + ii
          if (Math.abs(ii - cI1) <= 2) {
            solid[k] = 0
            porousDrag[k] = 0
          }
          if (!solid[k]) cells.push(k)
        }
      }
      gpuFanStencils.push({ fan: gf, cells, vx: signX * gpuJetSpeed, vy: 0.12 })
    } else {
      // Mid-tower (GPU horizontal): cada fan individual (1ª, 2ª, 3ª) suga ar de baixo e expele para cima/trás
      // sem nunca ficar bloqueada por solid=1 ou duplo arrasto!
      for (let dj = -2; dj <= 3; dj++) {
        for (let di = -2; di <= 2; di++) {
          const ii = Math.max(1, Math.min(cols - 2, ci + di))
          const jj = Math.max(1, Math.min(rows - 2, cj + dj))
          const k = jj * cols + ii
          solid[k] = 0
          porousDrag[k] = 0
          cells.push(k)
        }
      }
      // Fans mais à frente têm mais componente vertical (flow-through); fans traseiras empurram mais para a exaustão traseira
      const rearBias = gf.index === gpuGeom.fans.length - 1 ? 0.42 : 0.24
      gpuFanStencils.push({
        fan: gf,
        cells,
        vx: gpuJetSpeed * rearBias,
        vy: gpuJetSpeed * 0.72,
      })
    }
  }

  let ux = new Float32Array(N)
  let uy = new Float32Array(N)
  let uxNext = new Float32Array(N)
  let uyNext = new Float32Array(N)
  let tempC = new Float32Array(N).fill(ambientC)
  let tempNext = new Float32Array(N).fill(ambientC)
  const div = new Float32Array(N)
  const p = new Float32Array(N)
  const curl = new Float32Array(N)

  for (const fs of fanStencils) {
    for (const k of fs.cells) {
      ux[k] = fs.vx
      uy[k] = fs.vy
    }
  }

  const dt = 0.0052
  const steps = 68

  const enforceBoundaries = () => {
    for (const fs of fanStencils) {
      for (const k of fs.cells) {
        ux[k] = fs.vx
        uy[k] = fs.vy
      }
    }

    if (psuMode === 'internal-exhaust') {
      const cyPsu = caseLayout === 'vertical-tower' ? 0.73 : 0.16
      const jPsu = Math.floor(caseToDomainY(cyPsu) * rows)
      const iStart = Math.floor(caseToDomainX(caseLayout === 'vertical-tower' ? 0.16 : 0.56) * cols)
      const iEnd = Math.floor(caseToDomainX(caseLayout === 'vertical-tower' ? 0.48 : 0.92) * cols)
      for (let i = iStart; i <= iEnd; i++) {
        const k = jPsu * cols + i
        if (!solid[k]) {
          uy[k] = uy[k] * 0.5 + (caseLayout === 'vertical-tower' ? 1.15 : -1.15) * 0.5
        }
      }
    }

    // Aplica o vetor físico individual de CADA fan marcada da GPU (1ª, 2ª, 3ª) no seu posicionamento exato
    for (const gfs of gpuFanStencils) {
      for (const k of gfs.cells) {
        if (!solid[k]) {
          ux[k] = ux[k] * 0.35 + gfs.vx * 0.65
          uy[k] = uy[k] * 0.35 + gfs.vy * 0.65
        }
      }
    }
  }

  for (let step = 0; step < steps; step++) {
    enforceBoundaries()

    for (let k = 0; k < N; k++) {
      if (solid[k]) {
        ux[k] = 0
        uy[k] = 0
        continue
      }
      // Resistência porosa real nos painéis mesh/radiador!
      if (porousDrag[k] > 0) {
        const damp = 1 - porousDrag[k] * 0.35
        ux[k] *= damp
        uy[k] *= damp
      }
      const dT = Math.max(0, tempC[k] - ambientC)
      uy[k] += BETA_BUOYANCY * dT * dt * 2.2
    }

    // Advecção semi-Lagrangiana
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i
        if (solid[k]) {
          uxNext[k] = 0
          uyNext[k] = 0
          continue
        }
        const bx = i - (ux[k] * dt) / dx
        const by = j - (uy[k] * dt) / dy
        uxNext[k] = bilerp(ux, cols, rows, bx, by) * 0.992
        uyNext[k] = bilerp(uy, cols, rows, bx, by) * 0.992
      }
    }
    ;[ux, uxNext] = [uxNext, ux]
    ;[uy, uyNext] = [uyNext, uy]

    enforceBoundaries()

    // Vorticidade
    for (let j = 1; j < rows - 1; j++) {
      for (let i = 1; i < cols - 1; i++) {
        const k = j * cols + i
        if (solid[k]) { curl[k] = 0; continue }
        curl[k] = (uy[k + 1] - uy[k - 1]) / (2 * dx) - (ux[k + cols] - ux[k - cols]) / (2 * dy)
      }
    }
    const epsVort = 0.009
    for (let j = 1; j < rows - 1; j++) {
      for (let i = 1; i < cols - 1; i++) {
        const k = j * cols + i
        if (solid[k]) continue
        const gx = (Math.abs(curl[k + 1]) - Math.abs(curl[k - 1])) / (2 * dx)
        const gy = (Math.abs(curl[k + cols]) - Math.abs(curl[k - cols])) / (2 * dy)
        const mag = Math.hypot(gx, gy) + 1e-6
        ux[k] += epsVort * (gy / mag) * curl[k] * dt
        uy[k] -= epsVort * (gx / mag) * curl[k] * dt
      }
    }

    // Projeção de pressão incompressível (∇²p = ∇·u)
    const invDx2 = 1 / (dx * dx)
    const invDy2 = 1 / (dy * dy)
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i
        if (solid[k] || openVent[k]) {
          div[k] = 0
          p[k] = 0
          continue
        }
        const uE = i + 1 < cols && !solid[k + 1] ? ux[k + 1] : 0
        const uW = i > 0 && !solid[k - 1] ? ux[k - 1] : 0
        const vN = j + 1 < rows && !solid[k + cols] ? uy[k + cols] : 0
        const vS = j > 0 && !solid[k - cols] ? uy[k - cols] : 0
        div[k] = (uE - uW) / (2 * dx) + (vN - vS) / (2 * dy)
      }
    }

    const omega = 1.55
    for (let it = 0; it < 32; it++) {
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const k = j * cols + i
          if (solid[k] || openVent[k]) continue
          let num = -div[k]
          let den = 0
          if (i + 1 < cols && !solid[k + 1]) { num += p[k + 1] * invDx2; den += invDx2 }
          if (i > 0 && !solid[k - 1]) { num += p[k - 1] * invDx2; den += invDx2 }
          if (j + 1 < rows && !solid[k + cols]) { num += p[k + cols] * invDy2; den += invDy2 }
          if (j > 0 && !solid[k - cols]) { num += p[k - cols] * invDy2; den += invDy2 }
          if (den > 0) p[k] = p[k] + omega * (num / den - p[k])
        }
      }
    }

    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i
        if (solid[k]) continue
        const pE = i + 1 < cols && !solid[k + 1] ? p[k + 1] : p[k]
        const pW = i > 0 && !solid[k - 1] ? p[k - 1] : p[k]
        const pN = j + 1 < rows && !solid[k + cols] ? p[k + cols] : p[k]
        const pS = j > 0 && !solid[k - cols] ? p[k - cols] : p[k]
        ux[k] -= (pE - pW) / (2 * dx)
        uy[k] -= (pN - pS) / (2 * dy)
      }
    }
  }

  // ── Regime Estacionário Térmico (Newton + Advecção no domínio expandido) ──
  const surfaceTargetC = new Float32Array(N)
  const surfaceTransfer = new Float32Array(N)

  const markHotSurfaceCase = (
    cx0: number,
    cy0: number,
    cx1: number,
    cy1: number,
    deltaSurfaceC: number,
    transferRate: number,
  ) => {
    const x0 = caseToDomainX(cx0)
    const x1 = caseToDomainX(cx1)
    const y0 = caseToDomainY(cy0)
    const y1 = caseToDomainY(cy1)
    for (let j = 0; j < rows; j++) {
      const ny = (j + 0.5) / rows
      if (ny < y0 || ny > y1) continue
      for (let i = 0; i < cols; i++) {
        const nx = (i + 0.5) / cols
        if (nx < x0 || nx > x1) continue
        const k = j * cols + i
        if (solid[k]) continue
        const target = ambientC + deltaSurfaceC
        if (target > surfaceTargetC[k]) {
          surfaceTargetC[k] = target
          surfaceTransfer[k] = Math.max(surfaceTransfer[k], transferRate)
        }
      }
    }
  }

  const gpuScale = gpuTdpW / 220
  const cpuScale = cpuTdpW / 105

  if (caseLayout === 'vertical-tower') {
    markHotSurfaceCase(0.68, 0.14, 0.96, 0.78, 24 * gpuScale, 0.38)
    markHotSurfaceCase(0.02, 0.68, 0.54, 0.76, 15, 0.24)
    markHotSurfaceCase(0.50, 0.72, 0.58, 0.96, 15, 0.24)
    markHotSurfaceCase(0.35, 0.54, 0.60, 0.66, 14, 0.20)
    if (coolerMode === 'air-tower') {
      markHotSurfaceCase(0.32, 0.34, 0.62, 0.62, 20 * cpuScale, 0.30)
    } else {
      markHotSurfaceCase(0.36, 0.38, 0.58, 0.54, 13, 0.18)
      if (coolerMode === 'aio-240-front-in') {
        markHotSurfaceCase(0.02, 0.14, 0.16, 0.66, 9.5 * cpuScale, 0.30)
      } else {
        markHotSurfaceCase(0.28, 0.84, 0.78, 0.96, 17 * cpuScale, 0.28)
      }
    }
  } else {
    markHotSurfaceCase(0.25, 0.43, 0.88, 0.54, 24 * gpuScale, 0.34)
    if (gpuExhaustMode === 'right-exhaust') {
      markHotSurfaceCase(0.74, 0.32, 0.96, 0.52, 22 * gpuScale, 0.32)
    }
    markHotSurfaceCase(0.50, 0.14, 0.95, 0.22, 14, 0.22)
    markHotSurfaceCase(0.46, 0.58, 0.58, 0.80, 14, 0.20)
    if (coolerMode === 'air-tower') {
      markHotSurfaceCase(0.52, 0.56, 0.84, 0.85, 21 * cpuScale, 0.30)
    } else {
      markHotSurfaceCase(0.68, 0.66, 0.88, 0.85, 14, 0.18)
      if (coolerMode === 'aio-240-front-in') {
        markHotSurfaceCase(0.02, 0.22, 0.18, 0.62, 9.5 * cpuScale, 0.30)
      } else {
        markHotSurfaceCase(0.35, 0.84, 0.82, 0.96, 17 * cpuScale, 0.28)
      }
    }
  }

  const dtT = 0.009
  for (let tStep = 0; tStep < 95; tStep++) {
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i
        if (solid[k] || openVent[k]) {
          tempNext[k] = ambientC
          continue
        }
        const bx = i - (ux[k] * dtT) / dx
        const by = j - (uy[k] * dtT) / dy
        let tAdv = bilerp(tempC, cols, rows, bx, by)

        let sumT = tAdv * 6
        let wt = 6
        if (i + 1 < cols && !solid[k + 1]) { sumT += tempC[k + 1]; wt++ }
        if (i > 0 && !solid[k - 1]) { sumT += tempC[k - 1]; wt++ }
        if (j + 1 < rows && !solid[k + cols]) { sumT += tempC[k + cols]; wt++ }
        if (j > 0 && !solid[k - cols]) { sumT += tempC[k - cols]; wt++ }
        tAdv = sumT / wt

        if (surfaceTargetC[k] > 0) {
          const spd = Math.hypot(ux[k], uy[k])
          const residenceFactor = 1 / (1 + spd * 0.45)
          const alpha = Math.min(0.65, surfaceTransfer[k] * (0.55 + residenceFactor * 0.85))
          tAdv = tAdv + alpha * (surfaceTargetC[k] - tAdv)
        }

        const wallLoss = (tAdv - ambientC) * 0.012
        tempNext[k] = Math.max(ambientC, Math.min(ambientC + 28, tAdv - wallLoss))
      }
    }
    ;[tempC, tempNext] = [tempNext, tempC]
  }

  // Telemetria física (medida DENTRO do gabinete)
  let speedSum = 0
  let fluidCount = 0
  let maxAirTempC = ambientC
  let gpuIntakeSum = 0
  let gpuIntakeCnt = 0
  let vortSum = 0

  const temp = new Float32Array(N)
  for (let j = 0; j < rows; j++) {
    const ny = (j + 0.5) / rows
    for (let i = 0; i < cols; i++) {
      const nx = (i + 0.5) / cols
      const k = j * cols + i
      if (solid[k]) continue
      temp[k] = Math.max(0, Math.min(1, (tempC[k] - ambientC) / 18))

      if (nx >= CASE_X0 && nx <= CASE_X1 && ny >= CASE_Y0 && ny <= CASE_Y1) {
        const cx = (nx - CASE_X0) / (CASE_X1 - CASE_X0)
        const cy = (ny - CASE_Y0) / (CASE_Y1 - CASE_Y0)
        speedSum += Math.hypot(ux[k], uy[k])
        vortSum += Math.abs(curl[k])
        fluidCount++
        if (tempC[k] > maxAirTempC) maxAirTempC = tempC[k]
        const inGpuZone =
          caseLayout === 'vertical-tower'
            ? cx > 0.54 && cx < 0.72 && cy > 0.16 && cy < 0.76
            : cx > 0.28 && cx < 0.82 && cy > 0.22 && cy < 0.36
        if (inGpuZone) {
          gpuIntakeSum += tempC[k]
          gpuIntakeCnt++
        }
      }
    }
  }

  const gpuIntakeAirC = gpuIntakeCnt > 0 ? Number((gpuIntakeSum / gpuIntakeCnt).toFixed(1)) : ambientC
  const avgSpeed = fluidCount > 0 ? Number((speedSum / fluidCount).toFixed(2)) : 0
  const vorticityScore = fluidCount > 0 ? Math.min(100, Math.round((vortSum / fluidCount) * 4.5)) : 0

  const mkHs = (id: string, label: string, cx: number, cy: number, intensity: number): HotspotInfo => ({
    id,
    label,
    nx: caseToDomainX(cx),
    ny: caseToDomainY(cy),
    intensity,
  })

  const hotspots: HotspotInfo[] =
    caseLayout === 'vertical-tower'
      ? [
          mkHs('gpu-vert', 'GPU Triple-Fan Vertical', 0.84, 0.44, 1.0),
          mkHs('vrm', 'CPU / VRM', 0.46, 0.48, coolerMode === 'air-tower' ? 0.82 : 0.48),
          mkHs('ram-pmic', 'Memórias RAM (15 W)', 0.48, 0.60, 0.48),
          mkHs('psu-top', 'Fonte ATX (~50 W)', 0.28, 0.75, 0.60),
        ]
      : [
          mkHs('gpu-die', 'GPU Core / Backplate', gpuExhaustMode === 'right-exhaust' ? 0.72 : 0.58, 0.46, 1.0),
          mkHs('vrm', coolerMode === 'air-tower' ? 'CPU Torre + VRM' : 'VRM', 0.76, 0.74, coolerMode === 'air-tower' ? 0.85 : 0.48),
          mkHs('ram-pmic', 'Memórias RAM (15 W)', 0.52, 0.68, coolerMode === 'air-tower' ? 0.34 : 0.52),
          mkHs('psu-shroud', 'Fonte / PSU (~50 W)', 0.78, 0.16, 0.56),
        ]
  if (coolerMode === 'aio-240-front-in') {
    hotspots.push(mkHs('aio-rad-front', 'Radiador AIO 240', 0.10, 0.42, 0.62))
  } else if (coolerMode === 'aio-240-top-out') {
    hotspots.push(mkHs('aio-rad-top', 'Radiador AIO 240 (topo)', 0.57, 0.90, 0.75))
  }

  // Streamlines bidirecionais:
  // 1) Para frente (+1) a partir de TODA fan de entrada (puxando ar externo através do mesh).
  // 2) Para trás (-1, invertida ao final para manter o sentido físico do fluxo) a partir de TODA fan
  //    de saída, garantindo que exaustores traseiros/topo sempre mostrem sua captação real e pluma externa,
  //    inclusive em configurações de pressão negativa ou quando outro exaustor fica mais próximo da frente.
  const streamlines: Array<Array<[number, number]>> = []
  const traceLine = (sx: number, sy: number, maxSteps = 120, dirSign: 1 | -1 = 1) => {
    let x = sx
    let y = sy
    const line: Array<[number, number]> = [[x, y]]
    for (let st = 0; st < maxSteps; st++) {
      const ci = Math.max(0, Math.min(cols - 1, Math.floor(x * cols)))
      const cj = Math.max(0, Math.min(rows - 1, Math.floor(y * rows)))
      if (solid[cj * cols + ci]) break
      const u1 = bilerp(ux, cols, rows, x * cols - 0.5, y * rows - 0.5) * dirSign
      const v1 = bilerp(uy, cols, rows, x * cols - 0.5, y * rows - 0.5) * dirSign
      const spd1 = Math.hypot(u1, v1)
      if (spd1 < 0.015) break
      const ds = 0.013
      const mx = Math.max(0.01, Math.min(0.99, x + (u1 / spd1) * ds * 0.5))
      const my = Math.max(0.01, Math.min(0.99, y + (v1 / spd1) * ds * 0.5))
      const u2 = bilerp(ux, cols, rows, mx * cols - 0.5, my * rows - 0.5) * dirSign
      const v2 = bilerp(uy, cols, rows, mx * cols - 0.5, my * rows - 0.5) * dirSign
      const spd2 = Math.hypot(u2, v2)
      if (spd2 < 0.015) break
      x += (u2 / spd2) * ds
      y += (v2 / spd2) * ds
      if (x <= 0.015 || x >= 0.985 || y <= 0.015 || y >= 0.985) {
        line.push([x, y])
        break
      }
      line.push([x, y])
    }
    if (line.length > 4) {
      if (dirSign === -1) line.reverse()
      streamlines.push(line)
    }
  }

  for (const fs of fanStencils) {
    if (fs.isIntake) {
      const offsets = [-0.036, -0.012, 0.012, 0.036]
      for (const off of offsets) {
        let sx = fs.domNx
        let sy = fs.domNy
        if (fs.face === 'front') { sx = CASE_X0 - 0.09; sy = fs.domNy + off }
        else if (fs.face === 'rear') { sx = CASE_X1 + 0.09; sy = fs.domNy + off }
        else if (fs.face === 'bottom') { sx = fs.domNx + off; sy = CASE_Y0 - 0.09 }
        else if (fs.face === 'top') { sx = fs.domNx + off; sy = CASE_Y1 + 0.09 }
        traceLine(sx, sy, 130, 1)
      }
    } else {
      // Exaustores: semeia logo fora da parede de exaustão e integra para trás (-1)
      // para capturar a corrente real que entra no rotor e sai em pluma quente.
      const offsets = [-0.028, 0, 0.028]
      for (const off of offsets) {
        let sx = fs.domNx
        let sy = fs.domNy
        if (fs.face === 'rear') { sx = CASE_X1 + 0.07; sy = fs.domNy + off }
        else if (fs.face === 'top') { sx = fs.domNx + off; sy = CASE_Y1 + 0.07 }
        else if (fs.face === 'front') { sx = CASE_X0 - 0.07; sy = fs.domNy + off }
        else if (fs.face === 'bottom') { sx = fs.domNx + off; sy = CASE_Y0 - 0.07 }
        traceLine(sx, sy, 110, -1)
      }
    }
  }

  // Streamlines individuais para CADA fan marcada da GPU (1ª, 2ª, 3ª) no seu posicionamento exato!
  for (const gfs of gpuFanStencils) {
    if (gpuExhaustMode === 'right-intake' || gpuExhaustMode === 'right-exhaust') {
      for (const off of [-0.018, 0.018]) {
        const sx = gpuExhaustMode === 'right-intake' ? CASE_X1 + 0.08 : caseToDomainX(0.68)
        const sy = gfs.fan.domNy + off
        traceLine(sx, sy, 95, 1)
      }
    } else {
      // Mid-tower (GPU horizontal): cada fan da GPU (1ª, 2ª, 3ª) suga ar de baixo e expele para cima/trás
      for (const off of [-0.016, 0.016]) {
        const sx = gfs.fan.domNx + off
        const sy = Math.max(CASE_Y0 + 0.06, gfs.fan.domNy - 0.045)
        traceLine(sx, sy, 100, 1)
      }
    }
  }

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now()
  return {
    backend: 'navier-stokes-2d',
    cols,
    rows,
    elapsedMs: Math.round(t1 - t0),
    ux,
    uy,
    temp,
    tempC,
    solid,
    streamlines,
    hotspots,
    avgSpeed,
    gpuIntakeAirC,
    maxAirTempC: Number(maxAirTempC.toFixed(1)),
    vorticityScore,
  }
}
