/**
 * Instrumentação Umami consistente para a vertical de Jogos
 * + formatadores de moeda/data/"atualizado há X".
 */

export const GAME_EVENTS = {
  storeClick: 'jogo-clique-loja',
  buildClick: 'jogo-clique-build',
  alertSave: 'jogo-salvar-alerta',
  buildSelectorChange: 'jogo-seletor-build',
  editorialClick: 'jogo-editorial-card',
} as const

export type GameEventName = (typeof GAME_EVENTS)[keyof typeof GAME_EVENTS]

declare global {
  interface Window {
    umami?: {
      track: (eventName: string, data?: Record<string, string | number | boolean>) => void
    }
  }
}

export function trackGameEvent(
  eventName: GameEventName,
  data?: Record<string, string | number | boolean>,
): void {
  if (typeof window !== 'undefined' && typeof window.umami?.track === 'function') {
    window.umami.track(eventName, data)
  }
}

export function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

export function formatDateBR(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return 'data não confirmada'
  const dateOnly = isoOrDate.length === 10 ? `${isoOrDate}T12:00:00Z` : isoOrDate
  const d = new Date(dateOnly)
  if (Number.isNaN(d.getTime())) return 'data não confirmada'
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

export function formatUpdatedAgo(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return 'atualização não confirmada'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'atualização não confirmada'
  const diffMin = Math.max(0, Math.round((nowMs - d.getTime()) / 60000))
  if (diffMin < 1) return 'agora mesmo'
  if (diffMin < 60) return `há ${diffMin} min`
  const diffH = Math.round(diffMin / 60)
  if (diffH < 24) return `há ${diffH} h`
  const diffD = Math.round(diffH / 24)
  return `há ${diffD} ${diffD === 1 ? 'dia' : 'dias'}`
}
