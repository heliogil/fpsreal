import { cached } from '../server-cache'
import { isGamesFixturesAllowed } from './config'
import { PREVIEW_GAMES_FIXTURES } from './fixtures'
import type { GameRecord } from './types'

const API = process.env.PCB_API_INTERNAL || 'http://pcb_api:8100'

async function fetchGamesApi<T>(path: string): Promise<T | null> {
  return cached<T>(`GET ${path}`, async () => {
    try {
      const r = await fetch(`${API}${path}`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(3000),
      })
      if (!r.ok) return null
      return (await r.json()) as T
    } catch {
      return null
    }
  })
}

/**
 * Busca todos os jogos publicados pelo Banco de Jogos (Frente 1).
 * Quando a API da Frente 1 ainda não estiver disponível, retorna fixtures
 * APENAS se `GAMES_ALLOW_FIXTURES=true` (preview explícito).
 */
export async function getAllGames(): Promise<GameRecord[]> {
  const live = await fetchGamesApi<GameRecord[]>('/games/')
  if (Array.isArray(live)) {
    return live.map((g) => ({ ...g, source_mode: 'live' }))
  }
  if (isGamesFixturesAllowed()) {
    return PREVIEW_GAMES_FIXTURES
  }
  return []
}

export async function getGameBySlug(slug: string): Promise<GameRecord | null> {
  const live = await fetchGamesApi<GameRecord>(`/games/${encodeURIComponent(slug)}`)
  if (live) {
    return { ...live, source_mode: 'live' }
  }
  if (isGamesFixturesAllowed()) {
    return PREVIEW_GAMES_FIXTURES.find((g) => g.slug === slug) ?? null
  }
  return null
}
