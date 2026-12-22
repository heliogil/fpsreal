/** Human-readable labels for slugs/keys shown in the UI. Single source. */

export const GAME_LABELS: Record<string, string> = {
  'cs2': 'Counter-Strike 2',
  'valorant': 'Valorant',
  'fortnite': 'Fortnite',
  'apex-legends': 'Apex Legends',
  'gta-v': 'GTA V',
  'hogwarts-legacy': 'Hogwarts Legacy',
  'cyberpunk-2077': 'Cyberpunk 2077',
  'rdr2': 'Red Dead Redemption 2',
  'elden-ring': 'Elden Ring',
  'league-of-legends': 'League of Legends',
  'minecraft': 'Minecraft',
  'the-sims-4': 'The Sims 4',
  'call-of-duty-warzone': 'Warzone',
}

export function gameLabel(slug: string): string {
  return GAME_LABELS[slug] ?? slug
}

export const PRIORITY_LABELS: Record<string, string> = {
  budget: 'Melhor custo',
  fps: 'Máximo FPS',
  quiet: 'Silencioso',
  future_proof: 'Durar muito',
}

export function priorityLabel(key: string): string {
  return PRIORITY_LABELS[key] ?? key
}

export const RESOLUTIONS = ['1080p', '1440p', '4k'] as const
export type ResolutionKey = (typeof RESOLUTIONS)[number]
export const RESOLUTION_LABELS: Record<ResolutionKey, string> = {
  '1080p': '1080p',
  '1440p': '1440p',
  '4k': '4K',
}
/** Rough FPS multiplier vs 1080p, for the wizard's live estimate card. */
export const RESOLUTION_FPS_MULT: Record<ResolutionKey, number> = {
  '1080p': 1,
  '1440p': 0.68,
  '4k': 0.42,
}

/** Resumo curto de specs reais para exibir como subtexto nos cards de peças. */
export function partSpecsSummary(
  slot: string,
  specs?: Record<string, unknown> | null,
): string {
  if (!specs) return ''
  const s = (k: string): string => {
    const v = specs[k]
    return v === undefined || v === null ? '' : String(v).trim()
  }
  const n = (k: string): number => {
    const v = Number(specs[k])
    return Number.isFinite(v) && v > 0 ? v : 0
  }
  const parts: string[] = []
  switch (slot) {
    case 'cpu': {
      const sock = s('socket')
      if (sock) parts.push(sock)
      const c = n('cores'), t = n('threads')
      if (c && t) parts.push(`${c}c/${t}t`)
      else if (c) parts.push(`${c} núcleos`)
      const w = n('tdp_w')
      if (w) parts.push(`${w}W`)
      break
    }
    case 'gpu': {
      const vram = n('vram_gb')
      if (vram) parts.push(`${vram}GB VRAM`)
      const w = n('tdp_w')
      if (w) parts.push(`${w}W`)
      const len = n('length_mm')
      if (len) parts.push(`${Math.round(len)}mm`)
      break
    }
    case 'ram': {
      const cap = n('capacity_gb')
      if (cap) parts.push(`${cap}GB`)
      const layout = s('layout')
      if (layout) parts.push(layout)
      const type = s('type')
      if (type) parts.push(type)
      const spd = n('speed_mts')
      if (spd) parts.push(`${spd} MT/s`)
      break
    }
    case 'motherboard': {
      const sock = s('socket')
      if (sock) parts.push(sock)
      const ff = s('form_factor')
      if (ff) parts.push(ff)
      const rt = s('ram_type')
      if (rt) parts.push(rt)
      break
    }
    case 'storage': {
      const cap = n('capacity_gb')
      if (cap) parts.push(cap >= 1000 ? `${cap / 1000} TB` : `${cap} GB`)
      const iface = s('interface')
      if (iface) parts.push(iface)
      break
    }
    case 'psu': {
      const w = n('wattage_w') || n('watts')
      if (w) parts.push(`${w}W`)
      const eff = s('efficiency') || s('rating')
      if (eff) parts.push(eff)
      if (specs['modular'] === true || String(specs['modular']).toLowerCase() === 'full') parts.push('Full Modular')
      else if (String(specs['modular']).toLowerCase() === 'semi') parts.push('Semi Modular')
      break
    }
    case 'case': {
      const ff = s('max_mobo') || s('form_factor')
      if (ff) parts.push(ff)
      const gpu = n('max_gpu_length_mm') || n('max_gpu_mm')
      if (gpu) parts.push(`GPU até ${Math.round(gpu)}mm`)
      const af = s('airflow_class')
      if (af === 'high') parts.push('alto fluxo de ar')
      else if (af === 'medium') parts.push('fluxo médio')
      break
    }
    case 'cooler': {
      const ct = s('cooler_type')
      if (ct.startsWith('aio')) {
        const rad = n('radiator_mm')
        parts.push(rad ? `Water cooler ${Math.round(rad)}mm` : 'Water cooler AIO')
      } else {
        const h = n('height_mm')
        if (h) parts.push(`altura ${Math.round(h)}mm`)
      }
      const tdp = n('tdp_rating_w')
      if (tdp) parts.push(`até ${tdp}W`)
      break
    }
    default:
      break
  }
  return parts.join(' · ')
}
