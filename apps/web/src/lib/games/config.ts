import type { Metadata } from 'next'

/**
 * Governança da vertical de Jogos (Frente 2 de 3).
 *
 * Tudo fica desligado por padrão até o portão da Frente 1 (Banco de Jogos)
 * ser aprovado pelo Hélio:
 *
 *   GAMES_VERTICAL_ENABLED=true|1   → habilita renderização das rotas /jogos/* (preview)
 *   GAMES_INDEXING_ENABLED=true|1   → remove `noindex` e habilita /sitemap-jogos.xml
 *   GAMES_ALLOW_FIXTURES=true|1     → permite fallback explícito para fixtures em preview
 *                                     enquanto a API da Frente 1 não responder
 *
 * Mesmo com `GAMES_VERTICAL_ENABLED=true`, as páginas continuam `noindex, nofollow`
 * enquanto `GAMES_INDEXING_ENABLED` não for explicitamente ligado.
 */
function envFlag(name: string): boolean {
  const v = process.env[name]?.trim().toLowerCase()
  return v === 'true' || v === '1' || v === 'yes'
}

export function isGamesVerticalEnabled(): boolean {
  return envFlag('GAMES_VERTICAL_ENABLED')
}

export function isGamesIndexingEnabled(): boolean {
  return isGamesVerticalEnabled() && envFlag('GAMES_INDEXING_ENABLED')
}

export function isGamesFixturesAllowed(): boolean {
  return envFlag('GAMES_ALLOW_FIXTURES')
}

export function gamesRobots(): Metadata['robots'] {
  if (isGamesIndexingEnabled()) {
    return { index: true, follow: true }
  }
  return { index: false, follow: false }
}

export const SITE_URL = 'https://reidofps.com.br'
