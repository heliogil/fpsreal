'use client'

import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type {
  CaseLayout,
  CaseProfile,
  CoolerMode,
  FanRole,
  FanSlotConfig,
  FanSlotId,
  GpuExhaustMode,
  GpuFanCount,
  GpuProfile,
  SimulationSummary,
} from '@/lib/fan-profiles'
import { getNoiseReference } from '@/lib/fan-profiles'
import { CASE_X0, CASE_X1, CASE_Y0, CASE_Y1, type FlowFieldResult } from '@/lib/airflow-webgpu'

export interface AirflowCaptureHandle {
  exportPng: (targetWidth: number, targetHeight: number, transparent: boolean) => string | null
  getCanvas: () => HTMLCanvasElement | null
  setCameraView: (view: '3d' | 'side' | 'hero' | 'iso') => void
}

interface AirflowScene3DProps {
  slots: FanSlotConfig[]
  caseProfile: CaseProfile
  gpuProfile?: GpuProfile
  caseLayout: CaseLayout
  coolerMode: CoolerMode
  gpuExhaustMode: GpuExhaustMode
  gpuFanCount: GpuFanCount
  field: FlowFieldResult | null
  solving: boolean
  compact?: boolean
  /** Modo vitrine para a capa da Home: sem barras, rotação suave e scroll livre */
  heroMode?: boolean
  /** Rotação suave automática em órbita */
  autoRotate?: boolean
  /** Fundo transparente (alpha) para sobreposição ou export PNG recortado */
  transparentBg?: boolean
  /** Preenche 100% da altura/largura do container pai (ideal para formatos 16:9, 9:16, 1:1) */
  fillContainer?: boolean
  /** Handle imperativo para exportação PNG HD e gravação de vídeo 60 FPS */
  captureRef?: MutableRefObject<AirflowCaptureHandle | null>
  /** Resumo acústico/térmico para overlay 3D de dBA por fonte */
  noiseSummary?: SimulationSummary
  /** Exibe ondas acústicas + badges de dBA em cada fonte no 3D */
  showNoise?: boolean
  onToggleNoise?: () => void
  /** Toggle de áudio comparativo sintetizado via Web Audio API */
  audioEnabled?: boolean
  onToggleAudio?: () => void
  onCycleSlot?: (id: FanSlotId, next: FanRole) => void
}

/**
 * REGRA DE ESCALA REAL (CAD UNIFORME):
 *   1 unidade Three.js = 100 mm (0,1 m) em TODOS os eixos (X, Y, Z).
 *   Zero escala não-uniforme! Ventoinha 120×120×25 mm, fonte ATX 150×86×140 mm,
 *   radiador 275×27×120 mm, bomba AIO 72×72×52 mm, mangueiras Ø12 mm e GPU
 *   (180/245/315 × 52 × 128 mm) mantêm proporções reais idênticas em qualquer gabinete.
 */
const MM = 0.01

function nextRole(r: FanRole): FanRole {
  return r === 'none' ? 'in' : r === 'in' ? 'out' : 'none'
}

/** Cria a moldura QUADRADA sólida de uma ventoinha 120×120×25 mm com furo circular central Ø112 mm */
function createSquareFanFrameGeometry(sizeMm = 120, depthMm = 25): THREE.ExtrudeGeometry {
  const half = (sizeMm * MM) / 2
  const r = 0.06 // canto levemente arredondado (6 mm)
  const shape = new THREE.Shape()
  shape.moveTo(-half + r, -half)
  shape.lineTo(half - r, -half)
  shape.quadraticCurveTo(half, -half, half, -half + r)
  shape.lineTo(half, half - r)
  shape.quadraticCurveTo(half, half, half - r, half)
  shape.lineTo(-half + r, half)
  shape.quadraticCurveTo(-half, half, -half, half - r)
  shape.lineTo(-half, -half + r)
  shape.quadraticCurveTo(-half, -half, -half + r, -half)

  const hole = new THREE.Path()
  hole.absarc(0, 0, (sizeMm * 0.455) * MM, 0, Math.PI * 2, true)
  shape.holes.push(hole)

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: depthMm * MM,
    bevelEnabled: false,
    curveSegments: 24,
  })
  geo.translate(0, 0, -(depthMm * MM) / 2)
  return geo
}

function heatToColor(t: number, out: THREE.Color): THREE.Color {
  const v = Math.max(0, Math.min(1, t))
  if (v < 0.28) {
    return out.setRGB(0.18 + (v / 0.28) * 0.1, 0.72 + (v / 0.28) * 0.16, 0.98 - (v / 0.28) * 0.25)
  }
  if (v < 0.56) {
    const k = (v - 0.28) / 0.28
    return out.setRGB(0.28 + k * 0.7, 0.88 - k * 0.06, 0.73 - k * 0.58)
  }
  if (v < 0.82) {
    const k = (v - 0.56) / 0.26
    return out.setRGB(0.98, 0.82 - k * 0.38, 0.15 - k * 0.08)
  }
  const k = (v - 0.82) / 0.18
  return out.setRGB(0.98, 0.44 - k * 0.28, 0.07 + k * 0.08)
}

function sampleFieldTemp(field: FlowFieldResult, nx: number, ny: number): number {
  const ci = Math.max(0, Math.min(field.cols - 1, Math.floor(nx * field.cols)))
  const cj = Math.max(0, Math.min(field.rows - 1, Math.floor(ny * field.rows)))
  return field.temp[cj * field.cols + ci] ?? 0
}

interface FanVisual {
  id: FanSlotId
  group: THREE.Group
  frameMat: THREE.MeshStandardMaterial
  ringMat: THREE.MeshStandardMaterial
  rotor: THREE.Group
  rpm: number
  role: FanRole
}

interface ParticleTrack {
  curve: THREE.CatmullRomCurve3
  t: number
  speed: number
}

interface NoiseWaveVisual {
  mesh: THREE.Mesh
  mat: THREE.MeshBasicMaterial
  baseScale: number
  maxScale: number
  speed: number
  phase: number
  baseOpacity: number
}

function dbaToAcousticColor(dba: number, isDominant: boolean): string {
  if (isDominant && dba >= 33) return '#ef4444'
  if (dba >= 35) return '#f97316'
  if (dba >= 30) return '#facc15'
  if (isDominant) return '#c084fc'
  return '#a78bfa'
}

/** Descarta todas as ondas acústicas, sprites e texturas do grupo de ruído sem vazamento de GPU */
function clearNoiseGroup(group: THREE.Group, waves: NoiseWaveVisual[]): void {
  const disposedGeos = new Set<THREE.BufferGeometry>()
  while (group.children.length > 0) {
    const ch = group.children[0]
    group.remove(ch)
    const mesh = ch as THREE.Mesh
    if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
      mesh.geometry.dispose()
      disposedGeos.add(mesh.geometry)
    }
    const mat = mesh.material as THREE.Material | undefined
    if (mat) {
      if ('map' in mat && (mat as THREE.SpriteMaterial).map) {
        ;(mat as THREE.SpriteMaterial).map?.dispose()
      }
      mat.dispose()
    }
  }
  waves.length = 0
}

/** Cria um badge flutuante nítido (Sprite) exibindo dBA de cada fonte acústica no 3D */
function createNoiseBadgeSprite(
  dbaText: string,
  subLabel: string,
  accentColor: string,
  isDominant: boolean,
): THREE.Sprite {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 96
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.clearRect(0, 0, 256, 96)
    const pad = 6
    const r = 18
    const w = 256 - pad * 2
    const h = 96 - pad * 2
    ctx.beginPath()
    ctx.moveTo(pad + r, pad)
    ctx.lineTo(pad + w - r, pad)
    ctx.quadraticCurveTo(pad + w, pad, pad + w, pad + r)
    ctx.lineTo(pad + w, pad + h - r)
    ctx.quadraticCurveTo(pad + w, pad + h, pad + w - r, pad + h)
    ctx.lineTo(pad + r, pad + h)
    ctx.quadraticCurveTo(pad, pad + h, pad, pad + h - r)
    ctx.lineTo(pad, pad + r)
    ctx.quadraticCurveTo(pad, pad, pad + r, pad)
    ctx.closePath()
    ctx.fillStyle = isDominant ? 'rgba(24, 14, 22, 0.92)' : 'rgba(13, 16, 23, 0.88)'
    ctx.fill()
    ctx.lineWidth = isDominant ? 4 : 2.5
    ctx.strokeStyle = accentColor
    ctx.stroke()

    ctx.fillStyle = accentColor
    ctx.font = 'bold 30px ui-monospace, SFMono-Regular, Menlo, monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(isDominant ? `★ ${dbaText}` : dbaText, 128, 36)

    ctx.fillStyle = '#cbd5e1'
    ctx.font = '600 18px system-ui, -apple-system, sans-serif'
    ctx.fillText(subLabel, 128, 68)
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.needsUpdate = true
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  })
  const sprite = new THREE.Sprite(mat)
  sprite.scale.set(1.05, 0.4, 1)
  sprite.renderOrder = 25
  return sprite
}

export default function AirflowScene3D({
  slots,
  caseProfile,
  gpuProfile,
  caseLayout,
  coolerMode,
  gpuExhaustMode,
  gpuFanCount,
  field,
  solving,
  compact = false,
  heroMode = false,
  autoRotate = false,
  transparentBg = false,
  fillContainer = false,
  captureRef,
  noiseSummary,
  showNoise: showNoiseProp,
  onToggleNoise,
  audioEnabled = false,
  onToggleAudio,
  onCycleSlot,
}: AirflowScene3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [paused, setPaused] = useState(false)
  const [showHeatSlice, setShowHeatSlice] = useState(true)
  const [showGlass, setShowGlass] = useState(true)
  const [internalShowNoise, setInternalShowNoise] = useState(false)
  const [camPreset, setCamPreset] = useState<'3d' | 'side'>('3d')
  const [hoveredSlot, setHoveredSlot] = useState<string | null>(null)

  const showNoise = showNoiseProp ?? internalShowNoise
  const toggleNoise = onToggleNoise ?? (() => setInternalShowNoise((v) => !v))

  const pausedRef = useRef(paused)
  pausedRef.current = paused

  const autoRotateRef = useRef(autoRotate || heroMode)
  autoRotateRef.current = autoRotate || heroMode

  const transparentBgRef = useRef(transparentBg)
  transparentBgRef.current = transparentBg

  const slotsRef = useRef(slots)
  slotsRef.current = slots

  const fieldRef = useRef(field)
  fieldRef.current = field

  const onCycleRef = useRef(onCycleSlot)
  onCycleRef.current = onCycleSlot

  // Dimensões reais do gabinete em unidades CAD (1 un = 100 mm)
  const D = caseProfile.depthMm * MM
  const H = caseProfile.heightMm * MM
  const W = caseProfile.widthMm * MM

  const sceneRef = useRef<{
    scene: THREE.Scene
    renderer: THREE.WebGLRenderer
    camera: THREE.PerspectiveCamera
    controls: OrbitControls
    fans: Map<FanSlotId, FanVisual>
    gpuRotors: Array<{ group: THREE.Group; spinDir: 1 | -1 }>
    extraRotors: THREE.Group[]
    flowGroup: THREE.Group
    coolerGroup: THREE.Group
    hotspotGroup: THREE.Group
    noiseGroup: THREE.Group
    noiseWaves: NoiseWaveVisual[]
    gpuExhaustBadge: THREE.Mesh
    glassMesh: THREE.Mesh
    heatPlane: THREE.Mesh
    tracks: ParticleTrack[]
    particleMesh: THREE.InstancedMesh | null
  } | null>(null)

  // 1. Inicializa a cena Three.js em escala real 1:100mm (zero distorção)
  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const xToDomNx = (x: number) => CASE_X0 + (x / D + 0.5) * (CASE_X1 - CASE_X0)
    const yToDomNy = (y: number) => CASE_Y0 + (y / H) * (CASE_Y1 - CASE_Y0)
    const nxToX = (cx: number) => (cx - 0.5) * D
    const nyToY = (cy: number) => cy * H

    // Textura procedural de grade Mesh perfurada (visível nos painéis ativos!)
    const meshCanvas = document.createElement('canvas')
    meshCanvas.width = 64
    meshCanvas.height = 64
    const mctx = meshCanvas.getContext('2d')
    if (mctx) {
      mctx.fillStyle = '#1f2530'
      mctx.fillRect(0, 0, 64, 64)
      mctx.fillStyle = '#07090d'
      for (let my = 4; my < 64; my += 8) {
        for (let mx = 4; mx < 64; mx += 8) {
          mctx.beginPath()
          mctx.arc(mx + (my % 16 === 0 ? 0 : 4), my, 2.5, 0, Math.PI * 2)
          mctx.fill()
        }
      }
    }
    const meshTex = new THREE.CanvasTexture(meshCanvas)
    meshTex.wrapS = THREE.RepeatWrapping
    meshTex.wrapT = THREE.RepeatWrapping
    meshTex.repeat.set(14, 18)

    const width = el.clientWidth || 680
    const height = fillContainer ? el.clientHeight || 420 : compact ? 320 : 460

    const readStageHex = () =>
      typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light'
        ? '#E4ECF5'
        : '#0B1018'

    const scene = new THREE.Scene()
    scene.background = transparentBgRef.current ? null : new THREE.Color(readStageHex())

    const maxDim = Math.max(D, H)
    const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 60)
    camera.position.set(D * 0.55 + 0.65, H * 0.60, maxDim * (heroMode ? 1.92 : 1.98))

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    })
    renderer.setClearColor(0x000000, transparentBgRef.current ? 0 : 1)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(width, height)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.18
    el.innerHTML = ''
    el.appendChild(renderer.domElement)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.set(0, H * 0.49, 0)
    controls.enableDamping = true
    controls.dampingFactor = 0.07
    controls.enablePan = !heroMode
    controls.enableZoom = !heroMode
    controls.autoRotate = false
    controls.minDistance = maxDim * 0.85
    controls.maxDistance = maxDim * 3.2
    controls.maxPolarAngle = Math.PI * 0.62
    controls.update()

    // Pêndulo cinematográfico suave de ±42° (84° total pelo lado do vidro: nunca fecha em placa lateral preta!)
    let userTookControl = false
    let swingPhase = 0.45 // começa no ângulo 3/4 clássico (~+18°)
    const maxSwingRad = (42 * Math.PI) / 180 // ±42° = sempre enxergando o interior, AIO, GPU e fluxo!

    // Na capa, pausa o pêndulo automático no momento em que o usuário arrasta para inspecionar
    const onControlStart = () => {
      if (heroMode) {
        userTookControl = true
      }
    }
    controls.addEventListener('start', onControlStart)

    // Iluminação de estúdio
    scene.add(new THREE.HemisphereLight('#b8d8ff', '#16181f', 0.9))
    const keyLight = new THREE.DirectionalLight('#ffffff', 1.45)
    keyLight.position.set(5, 7, 6)
    scene.add(keyLight)
    const rimBlue = new THREE.DirectionalLight('#38bdf8', 0.6)
    rimBlue.position.set(-6, 3, -3)
    scene.add(rimBlue)
    const rimGold = new THREE.DirectionalLight('#c9a24b', 0.45)
    rimGold.position.set(4, 1.5, -5)
    scene.add(rimGold)

    const steelMat = new THREE.MeshStandardMaterial({ color: '#181b22', metalness: 0.55, roughness: 0.42 })
    const darkMetalMat = new THREE.MeshStandardMaterial({ color: '#11141a', metalness: 0.45, roughness: 0.55 })
    const aluMat = new THREE.MeshStandardMaterial({ color: '#9ca3af', metalness: 0.78, roughness: 0.28 })
    const pcbMat = new THREE.MeshStandardMaterial({ color: '#131922', metalness: 0.2, roughness: 0.65 })
    const accentGoldMat = new THREE.MeshStandardMaterial({
      color: '#c9a24b',
      emissive: '#c9a24b',
      emissiveIntensity: 0.45,
      metalness: 0.6,
      roughness: 0.3,
    })

    const caseGroup = new THREE.Group()
    scene.add(caseGroup)

    const addBox = (
      sx: number,
      sy: number,
      sz: number,
      x: number,
      y: number,
      z: number,
      mat: THREE.Material,
      parent: THREE.Object3D = caseGroup,
    ) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat)
      m.position.set(x, y, z)
      parent.add(m)
      return m
    }

    // Chassi com chapas de espessura real (~6 mm = 0.06)
    const wall = 6 * MM
    addBox(D, wall, W, 0, wall / 2, 0, steelMat) // base
    addBox(D, wall, W, 0, H - wall / 2, 0, steelMat) // topo
    addBox(wall, H, W, D / 2 - wall / 2, H / 2, 0, steelMat) // traseira/direita
    addBox(D, H, wall, 0, H / 2, -W / 2 + wall / 2, darkMetalMat) // bandeja traseira

    // Pés do gabinete (14 mm de altura)
    for (const fx of [-D / 2 + 0.32, D / 2 - 0.32]) {
      for (const fz of [-W / 2 + 0.25, W / 2 - 0.25]) {
        addBox(0.32, 14 * MM, 0.24, fx, -7 * MM, fz, darkMetalMat)
      }
    }

    // Moldura frontal + painéis MESH perfurados ativos (esquerda e direita!)
    addBox(8 * MM, H, 8 * MM, -D / 2 + 4 * MM, H / 2, -W / 2 + 5 * MM, steelMat)
    addBox(8 * MM, H, 8 * MM, -D / 2 + 4 * MM, H / 2, W / 2 - 5 * MM, steelMat)
    const meshPanelMat = new THREE.MeshStandardMaterial({
      map: meshTex,
      color: '#475569',
      metalness: 0.45,
      roughness: 0.55,
      transparent: true,
      opacity: 0.44,
    })
    addBox(3 * MM, H - 0.14, W - 0.16, -D / 2 + 2 * MM, H / 2, 0, meshPanelMat)
    addBox(3 * MM, H * 0.78, W - 0.18, D / 2 - 2 * MM, H * 0.46, 0, meshPanelMat)

    // ── Componentes internos em MILÍMETROS REAIS ──
    const gpuFanColor =
      gpuExhaustMode === 'right-intake' ? '#38bdf8' : gpuExhaustMode === 'right-exhaust' ? '#f97316' : '#64748b'
    const gpuFanMat = new THREE.MeshStandardMaterial({ color: '#0d0f14', roughness: 0.7 })
    const gpuBladeMat = new THREE.MeshStandardMaterial({ color: '#333b49', metalness: 0.45, roughness: 0.4 })
    const gpuRingMat = new THREE.MeshStandardMaterial({ color: gpuFanColor, emissive: gpuFanColor, emissiveIntensity: 1.0 })
    const gpuRotors: Array<{ group: THREE.Group; spinDir: 1 | -1 }> = []
    const useAltSpin = gpuFanCount === 3 && (gpuProfile?.alternateSpinning ?? true)

    const makeGpuRotor = (radius: number, spinDir: 1 | -1 = 1) => {
      const rot = new THREE.Group()
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.28, radius * 0.28, 0.035, 14), gpuBladeMat)
      hub.rotation.x = Math.PI / 2
      rot.add(hub)
      const bGeo = new THREE.BoxGeometry(radius * 0.24, radius * 0.72, 0.018)
      for (let b = 0; b < 7; b++) {
        const piv = new THREE.Group()
        piv.rotation.z = (b / 7) * Math.PI * 2
        const bl = new THREE.Mesh(bGeo, gpuBladeMat)
        bl.position.y = radius * 0.52
        // Pás espelhadas na ventoinha central em Alternate Spinning (WINDFORCE / Axial-tech)
        // para girar no sentido oposto mantendo o fluxo de ar na mesma direção!
        bl.rotation.y = 0.45 * spinDir
        piv.add(bl)
        rot.add(piv)
      }
      gpuRotors.push({ group: rot, spinDir })
      return rot
    }

    // GPU real em mm (usa as dimensões oficiais da GPU escolhida no banco!)
    const gpuThick = (gpuProfile?.thicknessMm ?? 44) * MM
    const gpuWidth = (gpuProfile?.widthMm ?? 118) * MM
    const gpuTargetLenMm = gpuProfile?.lengthMm ?? (gpuFanCount === 1 ? 180 : gpuFanCount === 2 ? 240 : 285)

    if (caseLayout === 'vertical-tower') {
      // Fonte ATX REAL (145 × 86 × 140 mm) no topo-esquerdo acima do AIO 240!
      const psuD = Math.min(145 * MM, D * 0.48)
      const psuH = 86 * MM
      const psuW = Math.min(140 * MM, W - 0.24)
      addBox(psuD, psuH, psuW, -D / 2 + psuD / 2 + 0.08, H - psuH / 2 - 0.08, -0.06, darkMetalMat)
      addBox(psuD - 0.08, 0.025, 0.025, -D / 2 + psuD / 2 + 0.08, H - psuH - 0.08, psuW / 2 - 0.04, accentGoldMat)

      // Placa-mãe mATX/ITX real (210 × 230 mm)
      const mbD = Math.min(205 * MM, D * 0.68)
      const mbH = Math.min(230 * MM, H * 0.56)
      const mbY = H * 0.46
      addBox(mbD, mbH, 3 * MM, -0.05, mbY, -W / 2 + 0.14, pcbMat)

      // 4 pentes de RAM reais (133 × 34 × 7 mm) horizontais acima do socket
      for (let r = 0; r < 4; r++) {
        const ry = mbY + 0.52 + r * 0.095
        addBox(125 * MM, 7 * MM, 34 * MM, 0.0, ry, -W / 2 + 0.30, steelMat)
        addBox(125 * MM, 3 * MM, 6 * MM, 0.0, ry, -W / 2 + 0.48, accentGoldMat)
      }

      // GPU VERTICAL na parede direita em mm reais (folga real de 35 mm = 3,5 cm até a parede direita!)
      const maxGpuH = H - 0.45
      const gpuLen = Math.min(maxGpuH, gpuTargetLenMm * MM)
      const gpuX = D / 2 - gpuThick / 2 - 35 * MM
      const gpuY = gpuLen / 2 + 0.36
      addBox(gpuThick, gpuLen, gpuWidth, gpuX, gpuY, -0.04, steelMat)
      addBox(4 * MM, gpuLen, gpuWidth + 0.02, gpuX - gpuThick / 2 - 0.02, gpuY, -0.04, aluMat)
      addBox(0.035, Math.min(0.85, gpuLen * 0.38), 0.03, gpuX, gpuY + 0.1, gpuWidth / 2 - 0.02, accentGoldMat)

      const fanRadius = 42 * MM // Ø84 mm real de cada uma das 3 fans da GPU
      const fanOffsets =
        gpuFanCount === 1 ? [0] : gpuFanCount === 2 ? [-gpuLen * 0.25, gpuLen * 0.25] : [-gpuLen * 0.32, 0, gpuLen * 0.32]
      fanOffsets.forEach((dy, idx) => {
        // Face direita (saída/entrada) + aro visível na face interna (flow-through) + rotor girando!
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(fanRadius, fanRadius, 0.03, 24), gpuFanMat)
        cyl.rotation.z = Math.PI / 2
        cyl.position.set(gpuX + gpuThick / 2 + 0.01, gpuY + dy, -0.04)
        caseGroup.add(cyl)

        const rOuter = new THREE.Mesh(new THREE.TorusGeometry(fanRadius, 0.024, 10, 24), gpuRingMat)
        rOuter.rotation.y = Math.PI / 2
        rOuter.position.set(gpuX + gpuThick / 2 + 0.025, gpuY + dy, -0.04)
        caseGroup.add(rOuter)

        // Anel discreto também na face esquerda (backplate flow-through) para ver claramente as 3 fans pela lateral!
        const rInner = new THREE.Mesh(new THREE.TorusGeometry(fanRadius * 0.88, 0.018, 8, 24), gpuRingMat)
        rInner.rotation.y = Math.PI / 2
        rInner.position.set(gpuX - gpuThick / 2 - 0.035, gpuY + dy, -0.04)
        caseGroup.add(rInner)

        const spinDir: 1 | -1 = useAltSpin && idx === 1 ? -1 : 1
        const rot = makeGpuRotor(fanRadius * 0.9, spinDir)
        rot.rotation.y = Math.PI / 2
        rot.position.set(gpuX + gpuThick / 2 + 0.03, gpuY + dy, -0.04)
        caseGroup.add(rot)
      })
    } else {
      // Mid-Tower / Micro-ATX / Aquário / Full-Tower
      const shroudH = 92 * MM
      addBox(D - 0.12, shroudH, W - 0.12, 0, shroudH / 2 + wall, 0, darkMetalMat)
      addBox(D - 0.28, 0.025, 0.025, 0, shroudH + wall, W / 2 - 0.08, accentGoldMat)

      const mbD = Math.min(244 * MM, D * 0.64)
      const mbH = Math.min(305 * MM, H - shroudH - 0.45)
      const mbX = D / 2 - mbD / 2 - 0.22
      const mbY = shroudH + mbH / 2 + 0.22
      addBox(mbD, mbH, 3 * MM, mbX, mbY, -W / 2 + 0.14, pcbMat)
      addBox(24 * MM, 90 * MM, 22 * MM, mbX + mbD * 0.38, mbY + mbH * 0.22, -W / 2 + 0.26, aluMat)
      for (let r = 0; r < 2; r++) {
        addBox(7 * MM, 133 * MM, 34 * MM, mbX - mbD * 0.25 + r * 0.14, mbY + mbH * 0.22, -W / 2 + 0.30, steelMat)
        addBox(7 * MM, 133 * MM, 6 * MM, mbX - mbD * 0.25 + r * 0.14, mbY + mbH * 0.22, -W / 2 + 0.48, accentGoldMat)
      }

      const maxGpuLen = D - 0.55
      const gpuLen = Math.min(maxGpuLen, gpuTargetLenMm * MM)
      const gpuX = D / 2 - gpuLen / 2 - 0.22
      const gpuY = shroudH + 0.92
      addBox(gpuLen, gpuThick, gpuWidth, gpuX, gpuY, -0.06, steelMat)
      addBox(gpuLen, 4 * MM, gpuWidth + 0.02, gpuX, gpuY + gpuThick / 2 + 0.02, -0.06, aluMat)
      addBox(Math.min(0.85, gpuLen * 0.38), 0.035, 0.03, gpuX - 0.1, gpuY + 0.06, gpuWidth / 2 - 0.05, accentGoldMat)

      const fanRadius = 42 * MM
      const fanOffsets =
        gpuFanCount === 1 ? [0] : gpuFanCount === 2 ? [-gpuLen * 0.25, gpuLen * 0.25] : [-gpuLen * 0.32, 0, gpuLen * 0.32]
      fanOffsets.forEach((dx, idx) => {
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(fanRadius, fanRadius, 0.025, 24), gpuFanMat)
        cyl.position.set(gpuX + dx, gpuY - gpuThick / 2 - 0.01, -0.06)
        caseGroup.add(cyl)
        const rMesh = new THREE.Mesh(new THREE.TorusGeometry(fanRadius, 0.022, 10, 24), gpuRingMat)
        rMesh.rotation.x = Math.PI / 2
        rMesh.position.set(gpuX + dx, gpuY - gpuThick / 2 - 0.025, -0.06)
        caseGroup.add(rMesh)
        const spinDir: 1 | -1 = useAltSpin && idx === 1 ? -1 : 1
        const rot = makeGpuRotor(fanRadius * 0.9, spinDir)
        rot.rotation.x = Math.PI / 2
        rot.position.set(gpuX + dx, gpuY - gpuThick / 2 - 0.03, -0.06)
        caseGroup.add(rot)
      })
    }

    // Indicador de exaustão/entrada lateral da GPU
    const gpuExhaustBadge = new THREE.Mesh(
      new THREE.PlaneGeometry(0.16, caseLayout === 'vertical-tower' ? Math.min(H * 0.58, 2.8) : 0.72),
      new THREE.MeshBasicMaterial({
        color: gpuExhaustMode === 'right-intake' ? '#38bdf8' : '#f97316',
        transparent: true,
        opacity: gpuExhaustMode === 'standard' ? 0.0 : 0.45,
        side: THREE.DoubleSide,
      }),
    )
    gpuExhaustBadge.rotation.y = Math.PI / 2
    gpuExhaustBadge.position.set(D / 2 - 0.07, caseLayout === 'vertical-tower' ? H * 0.44 : 92 * MM + 0.92, -0.04)
    scene.add(gpuExhaustBadge)

    // Grupos dinâmicos
    const coolerGroup = new THREE.Group()
    scene.add(coolerGroup)
    const hotspotGroup = new THREE.Group()
    scene.add(hotspotGroup)
    const flowGroup = new THREE.Group()
    scene.add(flowGroup)
    const noiseGroup = new THREE.Group()
    noiseGroup.visible = false
    scene.add(noiseGroup)

    // Vidro lateral temperado
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#a8c7dc',
      transparent: true,
      opacity: 0.10,
      roughness: 0.08,
      metalness: 0.1,
      depthWrite: false,
    })
    const glassMesh = new THREE.Mesh(new THREE.PlaneGeometry(D - 0.08, H - 0.08), glassMat)
    glassMesh.position.set(0, H / 2, W / 2)
    scene.add(glassMesh)

    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(D, H, W)),
      new THREE.LineBasicMaterial({ color: '#333a47', transparent: true, opacity: 0.72 }),
    )
    edges.position.set(0, H / 2, 0)
    scene.add(edges)

    // Plano de corte térmico cobrindo o domínio EXPANDIDO (mostra ar entrando de fora e pluma quente saindo!)
    const heatMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.50,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    const domWidth3D = D / (CASE_X1 - CASE_X0)
    const domHeight3D = H / (CASE_Y1 - CASE_Y0)
    const heatPlane = new THREE.Mesh(new THREE.PlaneGeometry(domWidth3D, domHeight3D), heatMat)
    heatPlane.position.set(0, H / 2, -0.02)
    scene.add(heatPlane)

    // ── Ventoinhas 120×120×25 mm REAIS com MOLDURA QUADRADA SÓLIDA ──
    const squareFrameGeo = createSquareFanFrameGeometry(120, 25)
    const fansMap = new Map<FanSlotId, FanVisual>()
    const hitMeshes: THREE.Mesh[] = []

    const fanSize = 120 * MM // 1.20
    const fanDepth = 25 * MM // 0.25
    const radThick = 27 * MM // 0.27
    const psuBottomY = H - 86 * MM - 0.08
    const verticalRadH = Math.min(275 * MM, psuBottomY - 0.28)
    const verticalRadTopY = psuBottomY - 0.01 // encostado na base da Fonte ATX!
    // As 2 fans (240 mm) ficam encaixadas na face INTERNA do radiador (abaixo do tanque superior de 30 mm)
    const verticalFanMidY = verticalRadTopY - 30 * MM - fanSize / 2
    const verticalFanLowY = verticalFanMidY - fanSize - 0.02

    for (const s of slotsRef.current) {
      const fanGroup = new THREE.Group()

      // Posicionamento físico real em mm (quando há radiador AIO, o radiador vai por fora na chapa e as fans por dentro!)
      let fx = nxToX(s.nx)
      let fy = nyToY(s.ny)
      const onFrontAio = coolerMode === 'aio-240-front-in' && (s.id === 'front-low' || s.id === 'front-mid')
      const onTopAio = coolerMode === 'aio-240-top-out' && (s.id === 'top-front' || s.id === 'top-rear')

      if (s.face === 'front') {
        fx = -D / 2 + (onFrontAio ? radThick : 0) + fanDepth / 2 + 0.07
        if (caseLayout === 'vertical-tower') {
          fy =
            s.id === 'front-low'
              ? verticalFanLowY
              : s.id === 'front-mid'
                ? verticalFanMidY
                : H - 0.85
        } else {
          const baseY = 92 * MM + 0.75
          fy = s.id === 'front-low' ? baseY : s.id === 'front-mid' ? baseY + fanSize + 0.04 : baseY + (fanSize + 0.04) * 2
        }
        fanGroup.rotation.y = Math.PI / 2
      } else if (s.face === 'rear') {
        fx = D / 2 - fanDepth / 2 - 0.07
        fy = H - 0.95
        fanGroup.rotation.y = Math.PI / 2
      } else if (s.face === 'top') {
        fy = H - (onTopAio ? radThick : 0) - fanDepth / 2 - 0.07
        fx =
          caseLayout === 'vertical-tower'
            ? s.id === 'top-rear'
              ? D / 2 - 0.78
              : -D / 2 + 0.78
            : s.id === 'top-front'
              ? -0.45
              : 0.82
        fanGroup.rotation.x = Math.PI / 2
      } else if (s.face === 'bottom') {
        fy = caseLayout === 'vertical-tower' ? fanDepth / 2 + 0.07 : 92 * MM + fanDepth / 2 + 0.07
        fx = caseLayout === 'vertical-tower' ? 0.0 : s.id === 'bottom-front' ? -0.55 : 0.72
        fanGroup.rotation.x = Math.PI / 2
      }

      fanGroup.position.set(fx, fy, 0)

      // 1) Moldura quadrada SÓLIDA 120×120×25 mm (barreira física real nos cantos!)
      const frameMat = new THREE.MeshStandardMaterial({
        color: '#1b1f28',
        metalness: 0.35,
        roughness: 0.55,
        transparent: true,
        opacity: 0.96,
      })
      const frameMesh = new THREE.Mesh(squareFrameGeo, frameMat)
      fanGroup.add(frameMesh)

      // 2) Anel interno de status (azul = In, laranja = Out)
      const ringMat = new THREE.MeshStandardMaterial({
        color: '#4b5563',
        emissive: '#000000',
        emissiveIntensity: 0.9,
        metalness: 0.4,
        roughness: 0.3,
        transparent: true,
        opacity: 0.45,
      })
      const ring = new THREE.Mesh(new THREE.TorusGeometry(53 * MM, 2.5 * MM, 10, 28), ringMat)
      fanGroup.add(ring)

      // 3) Rotor com 7 pás proporcionais a Ø110 mm
      const rotor = new THREE.Group()
      const hubMat = new THREE.MeshStandardMaterial({ color: '#272d38', metalness: 0.45, roughness: 0.45 })
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(18 * MM, 18 * MM, 18 * MM, 16), hubMat)
      hub.rotation.x = Math.PI / 2
      rotor.add(hub)

      const bladeGeo = new THREE.BoxGeometry(15 * MM, 38 * MM, 2.5 * MM)
      for (let b = 0; b < 7; b++) {
        const pivot = new THREE.Group()
        pivot.rotation.z = (b / 7) * Math.PI * 2
        const blade = new THREE.Mesh(bladeGeo, hubMat)
        blade.position.y = 32 * MM
        blade.rotation.y = 0.44
        pivot.add(blade)
        rotor.add(pivot)
      }
      fanGroup.add(rotor)

      // Hitbox quadrada 120×120 mm
      const hitMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(fanSize, fanSize),
        new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }),
      )
      hitMesh.userData.slotId = s.id
      fanGroup.add(hitMesh)
      hitMeshes.push(hitMesh)

      scene.add(fanGroup)
      fansMap.set(s.id, { id: s.id, group: fanGroup, frameMat, ringMat, rotor, rpm: s.rpm, role: s.role })
    }

    sceneRef.current = {
      scene,
      renderer,
      camera,
      controls,
      fans: fansMap,
      gpuRotors,
      extraRotors: [],
      flowGroup,
      coolerGroup,
      hotspotGroup,
      noiseGroup,
      noiseWaves: [],
      gpuExhaustBadge,
      glassMesh,
      heatPlane,
      tracks: [],
      particleMesh: null,
    }

    // Raycaster
    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let downX = 0
    let downY = 0

    const getHitSlot = (e: PointerEvent): FanSlotId | null => {
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)
      const hits = raycaster.intersectObjects(hitMeshes, false)
      return (hits[0]?.object?.userData?.slotId as FanSlotId | undefined) ?? null
    }

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX
      downY = e.clientY
    }
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return
      const slotId = getHitSlot(e)
      if (!slotId || !onCycleRef.current) return
      if (caseProfile.blockedSlots[slotId]) return
      const cur = slotsRef.current.find((s) => s.id === slotId)
      if (cur) onCycleRef.current(slotId, nextRole(cur.role))
    }
    const onPointerMove = (e: PointerEvent) => {
      const slotId = getHitSlot(e)
      setHoveredSlot(slotId)
      renderer.domElement.style.cursor = slotId && onCycleRef.current ? 'pointer' : 'grab'
    }

    renderer.domElement.addEventListener('pointerdown', onPointerDown)
    renderer.domElement.addEventListener('pointerup', onPointerUp)
    renderer.domElement.addEventListener('pointermove', onPointerMove)

    const onResize = () => {
      const nw = el.clientWidth || 680
      const nh = fillContainer ? el.clientHeight || 420 : compact ? 320 : 460
      camera.aspect = nw / nh
      camera.updateProjectionMatrix()
      renderer.setSize(nw, nh)
    }
    window.addEventListener('resize', onResize)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null
    ro?.observe(el)

    // Loop de animação
    const dummy = new THREE.Object3D()
    const color = new THREE.Color()
    let raf = 0
    let lastTime = performance.now()

    const animate = (now: number) => {
      raf = requestAnimationFrame(animate)
      const dt = Math.min(0.05, (now - lastTime) / 1000)
      lastTime = now

      if (autoRotateRef.current && !userTookControl && !pausedRef.current) {
        swingPhase += dt * 0.22
        const az = Math.sin(swingPhase) * maxSwingRad
        const dxCam = camera.position.x - controls.target.x
        const dzCam = camera.position.z - controls.target.z
        const horizR = Math.hypot(dxCam, dzCam) || maxDim * 1.65
        camera.position.x = controls.target.x + Math.sin(az) * horizR
        camera.position.z = controls.target.z + Math.cos(az) * horizR
      }

      controls.update()

      const st = sceneRef.current
      const curField = fieldRef.current
      if (st && !pausedRef.current) {
        st.fans.forEach((fv) => {
          if (fv.role !== 'none') {
            const dir = fv.role === 'in' ? 1 : -1
            fv.rotor.rotation.z += dir * (fv.rpm / 220) * dt
          }
        })
        // Gira todos os 1/2/3 rotores da GPU ao vivo (~1600 RPM), respeitando Alternate Spinning na central
        for (const gr of st.gpuRotors) {
          gr.group.rotation.z += gr.spinDir * 7.5 * dt
        }
        // Gira ventoinhas auxiliares (ex.: fan 120 mm da torre Air Cooler — nunca caixa maciça sem pás!)
        for (const er of st.extraRotors) {
          er.rotation.z += 6.8 * dt
        }

        // Pulsa ondas acústicas 3D quando o modo Ruído (dBA) está ativo
        if (st.noiseGroup.visible && st.noiseWaves.length > 0) {
          for (const w of st.noiseWaves) {
            w.phase = (w.phase + dt * w.speed) % 1
            const sc = w.baseScale + w.phase * (w.maxScale - w.baseScale)
            w.mesh.scale.setScalar(sc)
            w.mat.opacity = w.baseOpacity * (1 - w.phase) * (1 - w.phase)
          }
        }

        if (st.particleMesh && st.tracks.length > 0 && curField) {
          for (let i = 0; i < st.tracks.length; i++) {
            const tr = st.tracks[i]
            tr.t = (tr.t + tr.speed * dt) % 1
            const pt = tr.curve.getPointAt(tr.t)
            dummy.position.copy(pt)

            const localT = sampleFieldTemp(curField, xToDomNx(pt.x), yToDomNy(pt.y))
            const visualHeat = Math.min(1, localT * 1.18 + tr.t * 0.12)
            const s = 0.85 + visualHeat * 0.55
            dummy.scale.setScalar(s)
            dummy.updateMatrix()
            st.particleMesh.setMatrixAt(i, dummy.matrix)

            heatToColor(visualHeat, color)
            st.particleMesh.setColorAt(i, color)
          }
          st.particleMesh.instanceMatrix.needsUpdate = true
          if (st.particleMesh.instanceColor) st.particleMesh.instanceColor.needsUpdate = true
        }
      }

      renderer.render(scene, camera)
    }
    raf = requestAnimationFrame(animate)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResize)
      ro?.disconnect()
      controls.removeEventListener('start', onControlStart)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('pointerup', onPointerUp)
      renderer.domElement.removeEventListener('pointermove', onPointerMove)
      if (sceneRef.current) {
        clearNoiseGroup(sceneRef.current.noiseGroup, sceneRef.current.noiseWaves)
      }
      squareFrameGeo.dispose()
      meshTex.dispose()
      controls.dispose()
      renderer.dispose()
      sceneRef.current = null
    }
  }, [compact, heroMode, fillContainer, caseLayout, coolerMode, D, H, W, gpuFanCount, gpuExhaustMode, gpuProfile, caseProfile.blockedSlots])

  // 2. Reconstrói o Cooler 3D em MILÍMETROS REAIS (Torre Air 125×155×95 mm vs AIO 240: bomba 72×72×52 mm + mangueiras Ø12 mm + rad 275×27×120 mm)
  useEffect(() => {
    const st = sceneRef.current
    if (!st) return

    while (st.coolerGroup.children.length > 0) {
      const ch = st.coolerGroup.children[0]
      st.coolerGroup.remove(ch)
      if ((ch as THREE.Mesh).geometry) (ch as THREE.Mesh).geometry.dispose()
    }
    st.extraRotors.length = 0

    st.gpuExhaustBadge.visible = gpuExhaustMode !== 'standard'

    const aluMat = new THREE.MeshStandardMaterial({ color: '#9ca3af', metalness: 0.78, roughness: 0.28 })
    const copperMat = new THREE.MeshStandardMaterial({ color: '#b45309', metalness: 0.8, roughness: 0.25 })
    const darkMat = new THREE.MeshStandardMaterial({ color: '#14171f', metalness: 0.5, roughness: 0.45 })
    const radMat = new THREE.MeshStandardMaterial({ color: '#1b202b', metalness: 0.6, roughness: 0.4 })
    const tubeMat = new THREE.MeshStandardMaterial({ color: '#15181e', roughness: 0.65, metalness: 0.15 })
    const lcdMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      emissive: '#38bdf8',
      emissiveIntensity: 0.35,
      roughness: 0.2,
    })

    const cpuX = caseLayout === 'vertical-tower' ? -0.05 : D / 2 - 1.35
    const cpuY = caseLayout === 'vertical-tower' ? H * 0.44 : H * 0.68
    const moboZ = -W / 2 + 0.16

    if (coolerMode === 'air-tower') {
      // Torre real: 120 mm alt × 90 mm prof × 150 mm saliente (eixo Z)
      const towerW = 90 * MM
      const towerH = 122 * MM
      const towerZ = Math.min(148 * MM, W - 0.42)
      for (let f = 0; f < 10; f++) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(towerW, 2.5 * MM, towerZ * 0.72), aluMat)
        fin.position.set(cpuX, cpuY - towerH / 2 + (f / 9) * towerH, moboZ + towerZ * 0.48)
        st.coolerGroup.add(fin)
      }
      for (const hz of [-0.28, -0.10, 0.08, 0.26]) {
        const pipe = new THREE.Mesh(new THREE.CylinderGeometry(3 * MM, 3 * MM, towerH + 0.1, 10), copperMat)
        pipe.position.set(cpuX, cpuY, moboZ + towerZ * 0.48 + hz)
        st.coolerGroup.add(pipe)
      }
      // REGRA DURA: toda ventoinha 120 mm tem moldura vazada + anel + rotor com 7 pás girando (zero caixa maciça!)
      const towerFanGroup = new THREE.Group()
      towerFanGroup.position.set(cpuX - towerW / 2 - 14 * MM, cpuY, moboZ + towerZ * 0.48)
      towerFanGroup.rotation.y = Math.PI / 2

      const tfFrame = new THREE.Mesh(createSquareFanFrameGeometry(120, 25), darkMat)
      towerFanGroup.add(tfFrame)

      const tfRing = new THREE.Mesh(
        new THREE.TorusGeometry(53 * MM, 2.2 * MM, 10, 28),
        new THREE.MeshStandardMaterial({ color: '#38bdf8', emissive: '#38bdf8', emissiveIntensity: 0.7 }),
      )
      towerFanGroup.add(tfRing)

      const tfRotor = new THREE.Group()
      const tfBladeMat = new THREE.MeshStandardMaterial({ color: '#2b3240', metalness: 0.45, roughness: 0.42 })
      const tfHub = new THREE.Mesh(new THREE.CylinderGeometry(18 * MM, 18 * MM, 18 * MM, 16), tfBladeMat)
      tfHub.rotation.x = Math.PI / 2
      tfRotor.add(tfHub)
      const tfBladeGeo = new THREE.BoxGeometry(15 * MM, 38 * MM, 2.5 * MM)
      for (let b = 0; b < 7; b++) {
        const piv = new THREE.Group()
        piv.rotation.z = (b / 7) * Math.PI * 2
        const bl = new THREE.Mesh(tfBladeGeo, tfBladeMat)
        bl.position.y = 32 * MM
        bl.rotation.y = 0.44
        piv.add(bl)
        tfRotor.add(piv)
      }
      towerFanGroup.add(tfRotor)
      st.extraRotors.push(tfRotor)
      st.coolerGroup.add(towerFanGroup)
    } else {
      // Cabeçote/Bomba AIO DeepCool Mystique/LD240 REAL: bloco retangular vertical 77 × 93 × 62 mm com visor LCD
      const pumpW = 77 * MM
      const pumpH = 93 * MM
      const pumpDepth = 62 * MM
      const pump = new THREE.Mesh(new THREE.BoxGeometry(pumpW, pumpH, pumpDepth), darkMat)
      pump.position.set(cpuX, cpuY, moboZ + pumpDepth / 2)
      st.coolerGroup.add(pump)

      const lcd = new THREE.Mesh(new THREE.PlaneGeometry(54 * MM, 68 * MM), lcdMat)
      lcd.position.set(cpuX, cpuY, moboZ + pumpDepth + 0.006)
      st.coolerGroup.add(lcd)

      const tubeRadius = 6 * MM // Mangueira real Ø12 mm!

      if (coolerMode === 'aio-240-front-in') {
        // Radiador 240 mm DeepCool REAL (282 × 27 × 120 mm) POR FORA encostado na chapa esquerda e na base da Fonte ATX!
        const radThick = 27 * MM
        const radW = 120 * MM
        const psuBottomY = H - 86 * MM - 0.08
        const radH = caseLayout === 'vertical-tower' ? Math.min(282 * MM, psuBottomY - 0.25) : Math.min(282 * MM, H * 0.62)
        const radX = -D / 2 + radThick / 2 + 0.06
        const radTopY = caseLayout === 'vertical-tower' ? psuBottomY - 0.01 : 92 * MM + 0.75 + 2.18
        const radY = radTopY - radH / 2
        const rad = new THREE.Mesh(new THREE.BoxGeometry(radThick, radH, radW), radMat)
        rad.position.set(radX, radY, 0)
        st.coolerGroup.add(rad)

        // 2 mangueiras Ø12 mm mais longas saindo do tanque superior por cima das fans,
        // fazendo arco generoso pela direita do bloco LCD e entrando POR BAIXO do cabeçote da CPU!
        const fittingY = radTopY - 12 * MM
        const fanInnerX = radX + radThick / 2 + 26 * MM
        const pumpBottomY = cpuY - pumpH / 2
        const c1 = new THREE.CatmullRomCurve3([
          new THREE.Vector3(radX + radThick / 2, fittingY, 0.11),
          new THREE.Vector3(fanInnerX + 0.32, fittingY + 0.02, 0.34),
          new THREE.Vector3(cpuX + 0.56, cpuY + 0.18, moboZ + pumpDepth + 0.42),
          new THREE.Vector3(cpuX + 0.42, pumpBottomY - 0.24, moboZ + pumpDepth + 0.24),
          new THREE.Vector3(cpuX + 0.14, pumpBottomY, moboZ + pumpDepth * 0.58),
        ])
        const c2 = new THREE.CatmullRomCurve3([
          new THREE.Vector3(radX + radThick / 2, fittingY - 0.04, -0.09),
          new THREE.Vector3(fanInnerX + 0.26, fittingY - 0.04, 0.20),
          new THREE.Vector3(cpuX + 0.48, cpuY + 0.08, moboZ + pumpDepth + 0.32),
          new THREE.Vector3(cpuX + 0.32, pumpBottomY - 0.28, moboZ + pumpDepth + 0.16),
          new THREE.Vector3(cpuX - 0.06, pumpBottomY, moboZ + pumpDepth * 0.58),
        ])
        st.coolerGroup.add(new THREE.Mesh(new THREE.TubeGeometry(c1, 32, tubeRadius, 10, false), tubeMat))
        st.coolerGroup.add(new THREE.Mesh(new THREE.TubeGeometry(c2, 32, tubeRadius, 10, false), tubeMat))
      } else {
        // Radiador 240 mm REAL no topo POR FORA (encostado no teto, fans presas por baixo dele!)
        const radThick = 27 * MM
        const radLen = Math.min(275 * MM, D - 0.4)
        const radW = 120 * MM
        const radY = H - radThick / 2 - 0.06
        const rad = new THREE.Mesh(new THREE.BoxGeometry(radLen, radThick, radW), radMat)
        rad.position.set(0.18, radY, 0)
        st.coolerGroup.add(rad)

        const c1 = new THREE.CatmullRomCurve3([
          new THREE.Vector3(cpuX - 0.12, cpuY + 0.18, moboZ + pumpDepth * 0.7),
          new THREE.Vector3(cpuX - 0.48, cpuY + 0.55, 0.18),
          new THREE.Vector3(0.18 - radLen / 2 + 0.18, radY - radThick / 2, 0.12),
        ])
        const c2 = new THREE.CatmullRomCurve3([
          new THREE.Vector3(cpuX + 0.06, cpuY + 0.18, moboZ + pumpDepth * 0.7),
          new THREE.Vector3(cpuX - 0.30, cpuY + 0.62, 0.26),
          new THREE.Vector3(0.18 - radLen / 2 + 0.26, radY - radThick / 2, -0.10),
        ])
        st.coolerGroup.add(new THREE.Mesh(new THREE.TubeGeometry(c1, 20, tubeRadius, 10, false), tubeMat))
        st.coolerGroup.add(new THREE.Mesh(new THREE.TubeGeometry(c2, 20, tubeRadius, 10, false), tubeMat))
      }
    }
  }, [coolerMode, gpuExhaustMode, caseLayout, D, H, W])

  // 3. Atualiza cores e visibilidade das fans quando `slots` ou `caseProfile` muda
  useEffect(() => {
    const st = sceneRef.current
    if (!st) return
    for (const s of slots) {
      const fv = st.fans.get(s.id)
      if (!fv) continue
      const isBlocked = Boolean(caseProfile.blockedSlots[s.id])
      fv.group.visible = !isBlocked
      fv.rpm = s.rpm
      fv.role = isBlocked ? 'none' : s.role
      if (!isBlocked && s.role === 'in') {
        fv.frameMat.opacity = 0.96
        fv.ringMat.color.set('#38bdf8')
        fv.ringMat.emissive.set('#0284c7')
        fv.ringMat.emissiveIntensity = 1.35
        fv.ringMat.opacity = 0.95
        fv.rotor.visible = true
      } else if (!isBlocked && s.role === 'out') {
        fv.frameMat.opacity = 0.96
        fv.ringMat.color.set('#f97316')
        fv.ringMat.emissive.set('#ea580c')
        fv.ringMat.emissiveIntensity = 1.35
        fv.ringMat.opacity = 0.95
        fv.rotor.visible = true
      } else {
        fv.frameMat.opacity = 0.22
        fv.ringMat.color.set('#4b5563')
        fv.ringMat.emissive.set('#000000')
        fv.ringMat.emissiveIntensity = 0
        fv.ringMat.opacity = 0.28
        fv.rotor.visible = false
      }
    }
  }, [slots, caseProfile])

  // 4. Atualiza tubos 3D, partículas, corte térmico e halos de hotspot
  useEffect(() => {
    const st = sceneRef.current
    if (!st || !field) return

    const domToX = (nx: number) => ((nx - CASE_X0) / (CASE_X1 - CASE_X0) - 0.5) * D
    const domToY = (ny: number) => ((ny - CASE_Y0) / (CASE_Y1 - CASE_Y0)) * H
    const xToDomNx = (x: number) => CASE_X0 + (x / D + 0.5) * (CASE_X1 - CASE_X0)
    const yToDomNy = (y: number) => CASE_Y0 + (y / H) * (CASE_Y1 - CASE_Y0)

    while (st.flowGroup.children.length > 0) {
      const ch = st.flowGroup.children[0]
      st.flowGroup.remove(ch)
      if ((ch as THREE.Mesh).geometry) (ch as THREE.Mesh).geometry.dispose()
    }
    while (st.hotspotGroup.children.length > 0) {
      const ch = st.hotspotGroup.children[0]
      st.hotspotGroup.remove(ch)
      if ((ch as THREE.Mesh).geometry) (ch as THREE.Mesh).geometry.dispose()
    }
    st.tracks = []
    st.particleMesh = null

    for (const hs of field.hotspots) {
      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(0.18 + hs.intensity * 0.12, 16, 16),
        new THREE.MeshBasicMaterial({
          color: hs.intensity > 0.7 ? '#ef4444' : '#f97316',
          transparent: true,
          opacity: 0.22,
          depthWrite: false,
        }),
      )
      halo.position.set(domToX(hs.nx), domToY(hs.ny), 0.05)
      st.hotspotGroup.add(halo)
    }

    const texCanvas = document.createElement('canvas')
    texCanvas.width = field.cols
    texCanvas.height = field.rows
    const tctx = texCanvas.getContext('2d')
    if (tctx) {
      const img = tctx.createImageData(field.cols, field.rows)
      const cTmp = new THREE.Color()
      for (let j = 0; j < field.rows; j++) {
        for (let i = 0; i < field.cols; i++) {
          const k = j * field.cols + i
          const py = field.rows - 1 - j
          const off = (py * field.cols + i) * 4
          if (field.solid[k]) {
            img.data[off + 3] = 0
            continue
          }
          const t = field.temp[k]
          heatToColor(t, cTmp)
          img.data[off] = Math.round(cTmp.r * 255)
          img.data[off + 1] = Math.round(cTmp.g * 255)
          img.data[off + 2] = Math.round(cTmp.b * 255)
          img.data[off + 3] = t > 0.04 ? Math.min(185, Math.round(t * 215)) : 0
        }
      }
      tctx.putImageData(img, 0, 0)
      const tex = new THREE.CanvasTexture(texCanvas)
      tex.magFilter = THREE.LinearFilter
      tex.minFilter = THREE.LinearFilter
      const hm = st.heatPlane.material as THREE.MeshBasicMaterial
      if (hm.map) hm.map.dispose()
      hm.map = tex
      hm.needsUpdate = true
    }

    const zLanes = [-W * 0.22, 0.0, W * 0.22]
    const tracks: ParticleTrack[] = []
    const tubeMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    })
    const tmpCol = new THREE.Color()

    for (const line of field.streamlines) {
      if (line.length < 4) continue
      for (const zOff of zLanes) {
        const pts: THREE.Vector3[] = []
        const step = Math.max(1, Math.floor(line.length / 18))
        for (let idx = 0; idx < line.length; idx += step) {
          const [nx, ny] = line[idx]
          const zWave = zOff + Math.sin(idx * 0.35 + zOff * 4) * 0.07
          pts.push(new THREE.Vector3(domToX(nx), domToY(ny), zWave))
        }
        if (pts.length < 3) continue
        const curve = new THREE.CatmullRomCurve3(pts)
        const geo = new THREE.TubeGeometry(curve, 24, 0.015, 6, false)

        const posAttr = geo.attributes.position
        const colors = new Float32Array(posAttr.count * 3)
        for (let vIdx = 0; vIdx < posAttr.count; vIdx++) {
          const vx = posAttr.getX(vIdx)
          const vy = posAttr.getY(vIdx)
          const lt = sampleFieldTemp(field, xToDomNx(vx), yToDomNy(vy))
          heatToColor(lt * 1.15, tmpCol)
          colors[vIdx * 3] = tmpCol.r
          colors[vIdx * 3 + 1] = tmpCol.g
          colors[vIdx * 3 + 2] = tmpCol.b
        }
        geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))

        st.flowGroup.add(new THREE.Mesh(geo, tubeMat))

        for (let p = 0; p < 7; p++) {
          tracks.push({
            curve,
            t: (p / 7 + Math.random() * 0.08) % 1,
            speed: 0.28 + Math.random() * 0.16,
          })
        }
      }
    }

    if (tracks.length > 0) {
      const pGeo = new THREE.SphereGeometry(0.044, 8, 8)
      const pMat = new THREE.MeshBasicMaterial({ color: '#ffffff' })
      const inst = new THREE.InstancedMesh(pGeo, pMat, tracks.length)
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      const cInit = new THREE.Color('#38bdf8')
      for (let i = 0; i < tracks.length; i++) inst.setColorAt(i, cInit)
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true
      st.flowGroup.add(inst)
      st.particleMesh = inst
      st.tracks = tracks
    }
  }, [field, D, H, W])

  useEffect(() => {
    const st = sceneRef.current
    if (!st) return
    st.glassMesh.visible = showGlass
    st.heatPlane.visible = showHeatSlice
    st.hotspotGroup.visible = showHeatSlice
  }, [showGlass, showHeatSlice])

  // 5. Reconstrói ondas acústicas e badges de dBA no 3D quando `showNoise` ou `noiseSummary` muda
  useEffect(() => {
    const st = sceneRef.current
    if (!st) return

    clearNoiseGroup(st.noiseGroup, st.noiseWaves)

    if (!showNoise || heroMode || !noiseSummary) {
      st.noiseGroup.visible = false
      return
    }
    st.noiseGroup.visible = true

    const domId = noiseSummary.dominantNoiseSource?.id ?? null
    const sharedRingGeo = new THREE.RingGeometry(0.42, 0.48, 32)

    const addAcousticEmitter = (
      pos: THREE.Vector3,
      quat: THREE.Quaternion | null,
      dba: number,
      subLabel: string,
      isDominant: boolean,
      badgeOffset: THREE.Vector3,
    ) => {
      const accent = dbaToAcousticColor(dba, isDominant)
      const intensity = Math.max(0.15, Math.min(1, (dba - 16) / 24))

      for (let k = 0; k < 2; k++) {
        const ringMat = new THREE.MeshBasicMaterial({
          color: accent,
          transparent: true,
          opacity: 0.45,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
        const ring = new THREE.Mesh(sharedRingGeo, ringMat)
        ring.position.copy(pos)
        if (quat) {
          ring.quaternion.copy(quat)
        }
        st.noiseGroup.add(ring)
        st.noiseWaves.push({
          mesh: ring,
          mat: ringMat,
          baseScale: 0.75,
          maxScale: 1.45 + intensity * 1.15,
          speed: 0.55 + intensity * 0.75,
          phase: k * 0.5,
          baseOpacity: 0.35 + intensity * 0.45,
        })
      }

      const badge = createNoiseBadgeSprite(`${dba.toFixed(1)} dBA`, subLabel, accent, isDominant)
      badge.position.copy(pos).add(badgeOffset)
      st.noiseGroup.add(badge)
    }

    // 5a. Fans ativas de gabinete
    for (const s of slots) {
      if (s.role === 'none' || caseProfile.blockedSlots[s.id]) continue
      const fv = st.fans.get(s.id)
      const out = noiseSummary.perSlot[s.id]
      if (!fv || !out || out.dba <= 0) continue
      const isDom = domId === `slot-${s.id}`
      const offset =
        s.face === 'front'
          ? new THREE.Vector3(0.45, 0, 0.55)
          : s.face === 'rear'
            ? new THREE.Vector3(-0.42, 0, 0.55)
            : s.face === 'top'
              ? new THREE.Vector3(0, -0.36, 0.55)
              : new THREE.Vector3(0, 0.38, 0.55)
      addAcousticEmitter(
        fv.group.position,
        fv.group.quaternion,
        out.dba,
        `${s.rpm} RPM`,
        isDom,
        offset,
      )
    }

    // 5b. GPU
    if (noiseSummary.gpuNoiseDba > 0) {
      const gpuPos =
        caseLayout === 'vertical-tower'
          ? new THREE.Vector3(D / 2 - 0.56, H * 0.44, 0.14)
          : new THREE.Vector3(0.15, 92 * MM + 0.92, 0.18)
      const gpuQuat =
        caseLayout === 'vertical-tower'
          ? new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0))
          : new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0))
      addAcousticEmitter(
        gpuPos,
        gpuQuat,
        noiseSummary.gpuNoiseDba,
        `GPU ${gpuFanCount}F`,
        domId === 'gpu-fans',
        new THREE.Vector3(0, 0.35, 0.62),
      )
    }

    // 5c. Bomba AIO
    if (coolerMode !== 'air-tower' && noiseSummary.pumpNoiseDba > 0) {
      const cpuX = caseLayout === 'vertical-tower' ? -0.05 : D / 2 - 1.35
      const cpuY = caseLayout === 'vertical-tower' ? H * 0.44 : H * 0.68
      const moboZ = -W / 2 + 0.16
      addAcousticEmitter(
        new THREE.Vector3(cpuX, cpuY, moboZ + 0.65),
        null,
        noiseSummary.pumpNoiseDba,
        'Bomba AIO',
        domId === 'aio-pump',
        new THREE.Vector3(0, 0.42, 0.35),
      )
    }

    if (st.noiseWaves.length === 0) {
      sharedRingGeo.dispose()
    }
  }, [showNoise, heroMode, noiseSummary, slots, caseProfile.blockedSlots, caseLayout, coolerMode, gpuFanCount, D, H, W])

  useEffect(() => {
    autoRotateRef.current = autoRotate || heroMode
  }, [autoRotate, heroMode])

  useEffect(() => {
    const applyThemeBg = () => {
      const st = sceneRef.current
      if (!st) return
      const bgHex =
        typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light'
          ? '#E4ECF5'
          : '#0B1018'
      st.scene.background = transparentBg ? null : new THREE.Color(bgHex)
      st.renderer.setClearColor(0x000000, transparentBg ? 0 : 1)
      st.renderer.render(st.scene, st.camera)
    }
    applyThemeBg()
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return
    const obs = new MutationObserver(applyThemeBg)
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => obs.disconnect()
  }, [transparentBg])

  // Expõe handle imperativo para o Estúdio de Captura (/captura/airflow)
  useEffect(() => {
    if (!captureRef) return
    captureRef.current = {
      exportPng: (targetWidth: number, targetHeight: number, transparent: boolean) => {
        const st = sceneRef.current
        if (!st) return null
        const prevSize = new THREE.Vector2()
        st.renderer.getSize(prevSize)
        const prevPR = st.renderer.getPixelRatio()
        const prevAspect = st.camera.aspect
        const prevBg = st.scene.background

        try {
          st.scene.background = transparent ? null : new THREE.Color('#0a0c10')
          st.renderer.setClearColor(0x000000, transparent ? 0 : 1)
          st.renderer.setPixelRatio(1)
          st.renderer.setSize(targetWidth, targetHeight, false)
          st.camera.aspect = targetWidth / targetHeight
          st.camera.updateProjectionMatrix()
          st.renderer.render(st.scene, st.camera)
          return st.renderer.domElement.toDataURL('image/png')
        } finally {
          st.scene.background = prevBg
          st.renderer.setClearColor(0x000000, prevBg ? 1 : 0)
          st.renderer.setPixelRatio(prevPR)
          st.renderer.setSize(prevSize.x, prevSize.y, false)
          st.camera.aspect = prevAspect
          st.camera.updateProjectionMatrix()
          st.renderer.render(st.scene, st.camera)
        }
      },
      getCanvas: () => sceneRef.current?.renderer.domElement ?? null,
      setCameraView: (view) => {
        const st = sceneRef.current
        if (!st) return
        const maxDim = Math.max(D, H)
        if (view === '3d') {
          st.camera.position.set(D * 0.55 + 0.65, H * 0.60, maxDim * 1.98)
          st.controls.target.set(0, H * 0.49, 0)
        } else if (view === 'side') {
          st.camera.position.set(0, H * 0.5, maxDim * 2.05)
          st.controls.target.set(0, H * 0.5, 0)
        } else if (view === 'hero') {
          st.camera.position.set(-D * 0.42, H * 0.58, maxDim * 1.88)
          st.controls.target.set(0, H * 0.48, 0)
        } else {
          st.camera.position.set(D * 0.92, H * 0.88, maxDim * 1.72)
          st.controls.target.set(0, H * 0.46, 0)
        }
        st.controls.update()
      },
    }
    return () => {
      captureRef.current = null
    }
  }, [captureRef, D, H])

  useEffect(() => {
    const st = sceneRef.current
    if (!st) return
    const maxDim = Math.max(D, H)
    if (camPreset === '3d') {
      st.camera.position.set(D * 0.55 + 0.65, H * 0.60, maxDim * (heroMode ? 1.92 : 1.98))
      st.controls.target.set(0, H * 0.49, 0)
    } else {
      st.camera.position.set(0, H * 0.5, maxDim * 2.05)
      st.controls.target.set(0, H * 0.5, 0)
    }
    st.controls.update()
  }, [camPreset, D, H, heroMode])

  if (heroMode) {
    return (
      <div
        className="relative w-full h-full overflow-hidden rounded-2xl"
        style={{ background: transparentBg ? 'transparent' : 'var(--stage-bg, #0B1018)' }}
      >
        <div
          ref={containerRef}
          className="w-full h-full select-none"
          style={{ minHeight: fillContainer ? '100%' : 360 }}
        />
      </div>
    )
  }

  return (
    <div className="relative overflow-hidden rounded-xl border" style={{ borderColor: 'var(--line)', background: 'var(--stage-bg, #0B1018)' }}>
      {!compact && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
          style={{ background: 'var(--bg-1)', borderBottom: '1px solid var(--line)', color: 'var(--text)' }}
        >
          <div className="flex items-center gap-1.5">
            {(['3d', 'side'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setCamPreset(mode)}
                className="rounded px-2 py-0.5 font-semibold uppercase transition"
                style={{
                  background: camPreset === mode ? 'var(--accent-gold, #C9A24B)' : '#1a1e27',
                  color: camPreset === mode ? '#111214' : '#cbd5e1',
                }}
              >
                {mode === '3d' ? '3D' : 'Lateral'}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowHeatSlice((v) => !v)}
              className="rounded px-2 py-0.5 transition"
              style={{
                background: showHeatSlice ? 'rgba(249,115,22,0.2)' : '#1a1e27',
                color: showHeatSlice ? '#fdba74' : '#94a3b8',
              }}
            >
              Hotspots / Calor
            </button>
            {noiseSummary && (
              <button
                type="button"
                onClick={toggleNoise}
                className="rounded px-2 py-0.5 font-medium transition"
                style={{
                  background: showNoise ? 'rgba(168,85,247,0.24)' : '#1a1e27',
                  color: showNoise ? '#e9d5ff' : '#94a3b8',
                  border: showNoise ? '1px solid rgba(192,132,252,0.5)' : '1px solid transparent',
                }}
                title="Mostra o dBA estimado e as ondas acústicas de cada fan, GPU e bomba AIO no 3D"
              >
                Ruído ({noiseSummary.totalDba.toFixed(1)} dBA)
              </button>
            )}
            {onToggleAudio && (
              <button
                type="button"
                onClick={onToggleAudio}
                className="rounded px-2 py-0.5 font-medium transition"
                style={{
                  background: audioEnabled ? 'rgba(16,185,129,0.22)' : '#1a1e27',
                  color: audioEnabled ? '#6ee7b7' : '#94a3b8',
                  border: audioEnabled ? '1px solid rgba(52,211,153,0.45)' : '1px solid transparent',
                }}
                title="Áudio comparativo via Web Audio API (não calibrado em dBA real; use para sentir a diferença entre RPMs e modelos)"
              >
                {audioEnabled ? '🔊 Ouvindo' : '🔇 Ouvir'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowGlass((v) => !v)}
              className="rounded px-2 py-0.5 transition"
              style={{
                background: showGlass ? 'rgba(56,189,248,0.16)' : '#1a1e27',
                color: showGlass ? '#7dd3fc' : '#94a3b8',
              }}
            >
              Vidro
            </button>
            <button
              type="button"
              onClick={() => setPaused((v) => !v)}
              className="rounded px-2 py-0.5"
              style={{ background: '#1a1e27', color: '#cbd5e1' }}
            >
              {paused ? '▶ Retomar' : '❚❚ Pausar'}
            </button>
          </div>
        </div>
      )}

      <div ref={containerRef} className="relative w-full select-none" style={{ minHeight: compact ? 320 : 460 }} />

      {showNoise && !compact && noiseSummary && (() => {
        const ref = getNoiseReference(noiseSummary.totalDba)
        return (
          <div
            className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-xs"
            style={{ background: 'rgba(88, 28, 135, 0.22)', borderTop: '1px solid rgba(192, 132, 252, 0.3)', color: '#e9d5ff' }}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-bold" style={{ color: ref.color }}>
                {noiseSummary.totalDba.toFixed(1)} dBA
              </span>
              <span className="text-[#d8b4fe]">· {ref.everyday}</span>
              {noiseSummary.dominantNoiseSource && (
                <span className="rounded px-1.5 py-0.5 text-xs font-semibold" style={{ background: 'rgba(239,68,68,0.18)', color: '#fca5a5' }}>
                  ★ Maior fonte: {noiseSummary.dominantNoiseSource.label} ({noiseSummary.dominantNoiseSource.dba.toFixed(1)} dBA · {noiseSummary.dominantNoiseSource.sharePct}%)
                </span>
              )}
            </div>
            {audioEnabled && (
              <span className="text-xs text-[#6ee7b7]">
                🔊 Áudio comparativo ativo (não calibrado em dBA real)
              </span>
            )}
          </div>
        )
      })()}

      <div
        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
        style={{ background: 'var(--bg-1)', color: 'var(--dim)', borderTop: '1px solid var(--line)' }}
      >
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full" style={{ background: '#38bdf8' }} /> Frio / Entrada
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full" style={{ background: '#facc15' }} /> Morno
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full" style={{ background: '#ef4444' }} /> Hotspot / Saída
          </span>
          {!compact && (
            <span className="hidden sm:inline text-[#9ca3af]">
              {hoveredSlot ? 'Clique para alternar In / Out / Off' : 'Escala 1:100 mm · Arraste para girar'}
            </span>
          )}
        </div>
        <span className="font-mono">
          {solving
            ? 'calculando…'
            : field
              ? `Navier-Stokes 2D · ${field.cols}×${field.rows} · ${field.avgSpeed} m/s · ${field.elapsedMs} ms`
              : ''}
        </span>
      </div>
    </div>
  )
}
