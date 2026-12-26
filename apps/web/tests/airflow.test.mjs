import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CASE_X0,
  CASE_X1,
  CASE_Y0,
  CASE_Y1,
  caseToDomainX,
  caseToDomainY,
  computeCaseFanPosition,
  computeGpuFanGeometry,
  solveAirflowClient,
} from '../src/lib/airflow-webgpu.ts'

const BASE_SLOTS = [
  { id: 'front-low', label: 'Frente baixa', nx: 0.04, ny: 0.28, face: 'front' },
  { id: 'front-mid', label: 'Frente média', nx: 0.04, ny: 0.54, face: 'front' },
  { id: 'front-high', label: 'Frente alta', nx: 0.04, ny: 0.78, face: 'front' },
  { id: 'bottom-front', label: 'Base frontal', nx: 0.34, ny: 0.18, face: 'bottom' },
  { id: 'bottom-rear', label: 'Base traseira', nx: 0.64, ny: 0.18, face: 'bottom' },
  { id: 'top-front', label: 'Topo frontal', nx: 0.42, ny: 0.95, face: 'top' },
  { id: 'top-rear', label: 'Topo traseira', nx: 0.72, ny: 0.95, face: 'top' },
  { id: 'rear', label: 'Traseira', nx: 0.96, ny: 0.68, face: 'rear' },
]

test('mid-tower with 3 front intake + 2 top AIO out + 1 rear out pushes flow through rear exhaust and GPU flow-through', async () => {
  const slots = BASE_SLOTS.map((s) => {
    let role = 'none'
    if (s.id === 'front-low' || s.id === 'front-mid' || s.id === 'front-high') role = 'in'
    else if (s.id === 'top-front' || s.id === 'top-rear' || s.id === 'rear') role = 'out'
    return { ...s, role, rpm: 1250 }
  })
  const cfmBySlot = Object.fromEntries(slots.map((s) => [s.id, { cfm: s.role === 'none' ? 0 : 38 }]))

  const field = await solveAirflowClient(
    slots,
    cfmBySlot,
    68,
    58,
    'aio-240-top-out',
    'standard',
    24,
    'mid-tower',
    220,
    105,
    { depthMm: 453, heightMm: 466, widthMm: 215 },
    3,
    'isolated',
    true,
  )

  // 1. Rear exhaust fan must actively push air outward across CASE_X1 at its exact CAD height (H - 0.95)
  const rearPos = computeCaseFanPosition({ id: 'rear', face: 'rear', nx: 0.96, ny: 0.68 }, 'mid-tower', 0.453, 0.466)
  const rearI = Math.round(CASE_X1 * field.cols)
  const rearJ = Math.floor(caseToDomainY(rearPos.cy) * field.rows)
  const rearUx = field.ux[rearJ * field.cols + rearI]
  assert.ok(rearUx > 0.5, `expected strong positive rear exhaust ux > 0.5 m/s at cy=${rearPos.cy.toFixed(3)}, got ${rearUx}`)

  // 2. Streamlines must visibly pass through and exit the rear exhaust at its exact CAD height
  const rearYDom = caseToDomainY(rearPos.cy)
  const rearExitingLines = field.streamlines.filter((line) =>
    line.some(([x, y]) => x >= CASE_X1 && Math.abs(y - rearYDom) < 0.06),
  )
  assert.ok(rearExitingLines.length >= 2, `expected >= 2 streamlines exiting rear exhaust at exact CAD Y, got ${rearExitingLines.length}`)

  // 3. GPU flow-through front zone must NOT be a solid sink (cells at cx=0.38, cy=0.40 must be fluid)
  const gpuFrontI = Math.floor(caseToDomainX(0.38) * field.cols)
  const gpuFrontJ = Math.floor(caseToDomainY(0.40) * field.rows)
  assert.equal(field.solid[gpuFrontJ * field.cols + gpuFrontI], 0, 'front GPU flow-through zone must be porous fluid, not solid')

  // 4. Lower-front intake streamlines must NOT vanish dead inside the GPU underside
  const lowerFrontY = caseToDomainY(0.28)
  const lowerFrontLines = field.streamlines.filter((line) => line[0][0] < CASE_X0 && Math.abs(line[0][1] - lowerFrontY) < 0.05)
  assert.ok(lowerFrontLines.length >= 2, 'lower front intake must emit streamlines')
  const avgLen = lowerFrontLines.reduce((acc, l) => acc + l.length, 0) / lowerFrontLines.length
  assert.ok(avgLen >= 25, `lower front streamlines died too early (avg steps ${avgLen}) — GPU still acting as sink`)
})

test('negative pressure build (0 intakes, only rear + top exhausts) still renders real exhaust streamlines', async () => {
  const slots = BASE_SLOTS.map((s) => ({
    ...s,
    role: s.id === 'rear' || s.id === 'top-rear' ? 'out' : 'none',
    rpm: 1300,
  }))
  const cfmBySlot = Object.fromEntries(slots.map((s) => [s.id, { cfm: s.role === 'none' ? 0 : 40 }]))

  const field = await solveAirflowClient(slots, cfmBySlot, 68, 58, 'air-tower', 'standard', 24, 'mid-tower')
  assert.ok(field.streamlines.length >= 4, `expected exhaust streamlines in 0-intake negative pressure build, got ${field.streamlines.length}`)
  const exitingTopOrRear = field.streamlines.filter((l) => {
    const last = l[l.length - 1]
    return last[0] > CASE_X1 || last[1] > CASE_Y1 || last[0] < CASE_X0 || last[1] < CASE_Y0
  })
  assert.ok(exitingTopOrRear.length >= 4, 'exhaust streamlines must carry flow out of the case')
})

test('every individual GPU fan (1st, 2nd, 3rd) has its own open stencil, upward velocity, and streamlines', async () => {
  for (const gpuFanCount of [2, 3]) {
    const gpuLenMm = gpuFanCount === 2 ? 240 : 305
    const slots = BASE_SLOTS.map((s) => ({
      ...s,
      role: s.id === 'front-low' || s.id === 'front-mid' || s.id === 'front-high' ? 'in' : s.id === 'rear' || s.id === 'top-rear' ? 'out' : 'none',
      rpm: 1250,
    }))
    const cfmBySlot = Object.fromEntries(slots.map((s) => [s.id, { cfm: s.role === 'none' ? 0 : 38 }]))
    const field = await solveAirflowClient(
      slots,
      cfmBySlot,
      68,
      58,
      'aio-240-top-out',
      'standard',
      24,
      'mid-tower',
      220,
      105,
      { depthMm: 453, heightMm: 466, widthMm: 215 },
      gpuFanCount,
      'isolated',
      gpuFanCount === 3,
      gpuLenMm,
    )

    const geom = computeGpuFanGeometry('mid-tower', 0.453, 0.466, gpuFanCount, gpuLenMm)
    assert.equal(geom.fans.length, gpuFanCount)

    for (const gf of geom.fans) {
      const i = Math.floor(gf.domNx * field.cols)
      const j = Math.floor(gf.domNy * field.rows)
      assert.equal(field.solid[j * field.cols + i], 0, `GPU ${gpuFanCount}F fan #${gf.index + 1} must not be blocked by solid`)
      const uy = field.uy[j * field.cols + i]
      assert.ok(uy > 0.35, `GPU ${gpuFanCount}F fan #${gf.index + 1} must actively push air upward (uy=${uy})`)
      const hits = field.streamlines.filter((line) =>
        line.some(([x, y]) => Math.abs(x - gf.domNx) < 0.045 && Math.abs(y - gf.domNy) < 0.06),
      )
      assert.ok(hits.length >= 2, `GPU ${gpuFanCount}F fan #${gf.index + 1} must have >= 2 active streamlines passing through it (got ${hits.length})`)
    }
  }
})
