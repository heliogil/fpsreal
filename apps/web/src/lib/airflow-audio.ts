/**
 * Sintetizador acústico comparativo (Web Audio API, 100% client-side, zero assets).
 *
 * REGRA DE INTEGRIDADE:
 * - O navegador não conhece o volume do sistema operacional nem o ganho do fone/caixa.
 * - Portanto, este áudio NÃO é calibrado em dBA absoluto: serve para comparação relativa
 *   em tempo real (ex.: 1000 vs 2000 RPM, fan genérica vs Noctua, GPU 1-fan vs 3-fan).
 */

export interface AirflowAudioParams {
  totalDba: number
  avgRpm: number
  activeFans: number
  hasPump: boolean
  gpuFanCount: 1 | 2 | 3
}

export class AirflowAudioEngine {
  private ctx: AudioContext | null = null
  private masterGain: GainNode | null = null
  private airFilter: BiquadFilterNode | null = null
  private humOsc: OscillatorNode | null = null
  private humFilter: BiquadFilterNode | null = null
  private humGain: GainNode | null = null
  private pumpOsc: OscillatorNode | null = null
  private pumpGain: GainNode | null = null
  private noiseSource: AudioBufferSourceNode | null = null
  private suspendTimer: ReturnType<typeof setTimeout> | null = null
  private running = false

  isRunning(): boolean {
    return this.running
  }

  start(params: AirflowAudioParams): boolean {
    if (typeof window === 'undefined') return false
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return false

    if (this.suspendTimer) {
      clearTimeout(this.suspendTimer)
      this.suspendTimer = null
    }

    if (!this.ctx) {
      this.ctx = new AudioCtx()
      this.buildGraph(this.ctx)
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume()
    }

    this.running = true
    this.update(params)
    return true
  }

  private buildGraph(ctx: AudioContext): void {
    const master = ctx.createGain()
    master.gain.value = 0.0001
    master.connect(ctx.destination)
    this.masterGain = master

    // 1. Ruído rosa (2 segundos em loop suave) para fluxo de ar / turbulência
    const sampleRate = ctx.sampleRate
    const length = sampleRate * 2
    const buffer = ctx.createBuffer(1, length, sampleRate)
    const data = buffer.getChannelData(0)

    let b0 = 0
    let b1 = 0
    let b2 = 0
    let b3 = 0
    let b4 = 0
    let b5 = 0
    let b6 = 0
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1
      b0 = 0.99886 * b0 + white * 0.0555179
      b1 = 0.99332 * b1 + white * 0.0750759
      b2 = 0.96900 * b2 + white * 0.1538520
      b3 = 0.86650 * b3 + white * 0.3104856
      b4 = 0.55000 * b4 + white * 0.5329522
      b5 = -0.7616 * b5 - white * 0.0168980
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.055
      b6 = white * 0.115926
    }

    // Crossfade curto nos extremos para loop sem clique
    const fadeSamples = Math.min(2048, Math.floor(length / 8))
    for (let i = 0; i < fadeSamples; i++) {
      const t = i / fadeSamples
      data[i] = data[i] * t + data[length - fadeSamples + i] * (1 - t)
    }

    const noise = ctx.createBufferSource()
    noise.buffer = buffer
    noise.loop = true

    const airFilter = ctx.createBiquadFilter()
    airFilter.type = 'lowpass'
    airFilter.frequency.value = 520
    airFilter.Q.value = 0.85

    const airGain = ctx.createGain()
    airGain.gain.value = 0.85

    noise.connect(airFilter)
    airFilter.connect(airGain)
    airGain.connect(master)
    noise.start()

    this.noiseSource = noise
    this.airFilter = airFilter

    // 2. Harmônico suave das pás (frequência proporcional ao RPM)
    const humOsc = ctx.createOscillator()
    humOsc.type = 'triangle'
    humOsc.frequency.value = 140

    const humFilter = ctx.createBiquadFilter()
    humFilter.type = 'bandpass'
    humFilter.frequency.value = 180
    humFilter.Q.value = 1.4

    const humGain = ctx.createGain()
    humGain.gain.value = 0.06

    humOsc.connect(humFilter)
    humFilter.connect(humGain)
    humGain.connect(master)
    humOsc.start()

    this.humOsc = humOsc
    this.humFilter = humFilter
    this.humGain = humGain

    // 3. Zumbido sutil de bomba AIO (só entra quando hasPump = true)
    const pumpOsc = ctx.createOscillator()
    pumpOsc.type = 'sine'
    pumpOsc.frequency.value = 245

    const pumpGain = ctx.createGain()
    pumpGain.gain.value = 0

    pumpOsc.connect(pumpGain)
    pumpGain.connect(master)
    pumpOsc.start()

    this.pumpOsc = pumpOsc
    this.pumpGain = pumpGain
  }

  update(params: AirflowAudioParams): void {
    if (!this.running || !this.ctx || !this.masterGain || !this.airFilter || !this.humOsc || !this.humFilter || !this.humGain || !this.pumpGain) {
      return
    }

    const now = this.ctx.currentTime
    // Mapeamento perceptual seguro: +10 dBA ≈ dobra volume percebido, teto em 0.34 para nunca estourar
    const clampedDba = Math.max(18, Math.min(48, params.totalDba))
    const norm = (clampedDba - 18) / (48 - 18) // 0..1
    const targetMaster = 0.02 + Math.pow(norm, 1.85) * 0.32

    // Frequência de corte do vento sobe com RPM e GPU mais compacta (menor fan = som mais agudo)
    const effectiveRpm = params.activeFans > 0 ? params.avgRpm : 950
    const rpmNorm = Math.max(0, Math.min(1, (effectiveRpm - 500) / 2200))
    const gpuPitchBias = params.gpuFanCount === 1 ? 260 : params.gpuFanCount === 2 ? 90 : 0
    const cutoffHz = 260 + rpmNorm * 980 + gpuPitchBias

    // Frequência de passagem de pás (~7 pás) suavizada para não ficar irritante
    const bladeHz = Math.max(75, Math.min(340, (effectiveRpm / 60) * 7))

    this.masterGain.gain.setTargetAtTime(targetMaster, now, 0.08)
    this.airFilter.frequency.setTargetAtTime(cutoffHz, now, 0.1)

    this.humOsc.frequency.setTargetAtTime(bladeHz, now, 0.1)
    this.humFilter.frequency.setTargetAtTime(bladeHz * 1.15, now, 0.1)
    this.humGain.gain.setTargetAtTime(0.035 + rpmNorm * 0.055, now, 0.1)

    this.pumpGain.gain.setTargetAtTime(params.hasPump ? 0.014 : 0.0, now, 0.1)
  }

  stop(): void {
    this.running = false
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime
      this.masterGain.gain.setTargetAtTime(0.0001, now, 0.05)
      if (this.suspendTimer) clearTimeout(this.suspendTimer)
      const ctxRef = this.ctx
      this.suspendTimer = setTimeout(() => {
        this.suspendTimer = null
        if (!this.running && ctxRef.state === 'running') {
          void ctxRef.suspend()
        }
      }, 200)
    }
  }

  dispose(): void {
    this.running = false
    if (this.suspendTimer) {
      clearTimeout(this.suspendTimer)
      this.suspendTimer = null
    }
    try {
      this.noiseSource?.stop()
      this.humOsc?.stop()
      this.pumpOsc?.stop()
    } catch {
      // ignore if already stopped
    }
    if (this.ctx) {
      void this.ctx.close()
    }
    this.ctx = null
    this.masterGain = null
    this.airFilter = null
    this.humOsc = null
    this.humFilter = null
    this.humGain = null
    this.pumpOsc = null
    this.pumpGain = null
    this.noiseSource = null
  }
}
