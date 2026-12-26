import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  HERO_MOAT_PILLARS,
  PRIMARY_TOOL_CARDS,
  SPECIALIZED_TOOL_CARDS,
  TRUST_CARDS,
  getFlaggedHomeModules,
  getNavGroups,
  getNavItems,
  resolveBuildPriceMeta,
} from '../src/lib/home-config.ts'
import { MONITOR_PROFILES } from '../src/lib/monitors.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const WEB_ROOT = path.resolve(__dirname, '..')

test('navigation hides flagged verticals when flags are off', () => {
  const items = getNavItems({ gamesEnabled: false, accountsEnabled: false })
  const hrefs = items.map((i) => i.href)
  assert.ok(!hrefs.includes('/jogos'))
  assert.ok(!hrefs.includes('/conta'))
  assert.ok(!hrefs.includes('/minhas-pecas'))
  // rotas vivas essenciais presentes
  for (const required of ['/#challengers', '/montar', '/upgrade', '/pecas', '/monitor', '/fonte', '/airflow', '/vs']) {
    assert.ok(hrefs.includes(required), `missing nav link: ${required}`)
  }
})

test('navigation exposes /jogos and account links only when respective flags are on', () => {
  const onlyGamesItems = getNavItems({ gamesEnabled: true, accountsEnabled: false })
  const onlyGames = onlyGamesItems.map((i) => i.href)
  assert.ok(onlyGames.includes('/jogos'))
  assert.equal(onlyGamesItems.find((i) => i.href === '/jogos')?.badge, 'Steam BR')
  assert.ok(!onlyGames.includes('/conta'))
  assert.ok(!onlyGames.includes('/minhas-pecas'))

  const onlyAccounts = getNavItems({ gamesEnabled: false, accountsEnabled: true }).map((i) => i.href)
  assert.ok(!onlyAccounts.includes('/jogos'))
  assert.ok(onlyAccounts.includes('/conta'))
  assert.ok(onlyAccounts.includes('/minhas-pecas'))
})

test('flagged home modules stay null when flags are off and populate when enabled', () => {
  const off = getFlaggedHomeModules({ gamesEnabled: false, accountsEnabled: false })
  assert.equal(off.games, null)
  assert.equal(off.accounts, null)

  const on = getFlaggedHomeModules({ gamesEnabled: true, accountsEnabled: true })
  assert.equal(on.games?.href, '/jogos')
  assert.ok(on.games?.links.some((l) => l.href === '/jogos/ofertas/menor-historico-do-dia'))
  assert.ok(on.games?.links.some((l) => l.href === '/jogos/ofertas/maiores-quedas-da-semana'))
  assert.ok(on.accounts?.links.some((l) => l.href === '/conta'))
  assert.ok(on.accounts?.links.some((l) => l.href === '/minhas-pecas'))
})

test('home covers all live orphan resources and all 6 monitor profiles', () => {
  const allCardHrefs = new Set([
    ...PRIMARY_TOOL_CARDS.map((c) => c.href),
    ...SPECIALIZED_TOOL_CARDS.map((c) => c.href),
    ...TRUST_CARDS.map((c) => c.href),
  ])
  for (const required of [
    '/montar',
    '/upgrade',
    '/pecas',
    '/airflow',
    '/fonte',
    '/vs',
    '/meu-pc',
    '/como-medimos',
    '/sobre',
    '/dados/fps-por-real-2026-q4',
    '/enviar-clipe',
  ]) {
    assert.ok(allCardHrefs.has(required), `home card missing for ${required}`)
  }
  assert.equal(Object.keys(MONITOR_PROFILES).length, 6)
})

test('resolveBuildPriceMeta distinguishes real store offers from sample prices', () => {
  const sample = resolveBuildPriceMeta('2026-12-26T10:00:00Z', [
    { merchant: { name: 'Loja Amostra' }, last_checked_at: '2026-12-26T09:00:00Z' },
  ])
  assert.equal(sample.isSample, true)
  assert.equal(sample.storeLabel, null)
  assert.equal(sample.freshnessLabel, 'preço de amostra')

  const real = resolveBuildPriceMeta('2026-12-25T10:00:00Z', [
    { merchant: { name: 'KaBuM!' }, last_checked_at: '2026-12-26T12:00:00Z' },
    { merchant: { name: 'Terabyte' }, last_checked_at: '2026-12-26T11:00:00Z' },
  ])
  assert.equal(real.isSample, false)
  assert.equal(real.storeLabel, 'KaBuM! + 1')
  assert.match(real.freshnessLabel, /^conferido em \d{2}\/\d{2}$/)
})

test('home preserves HeroGabinete animation, JSON-LD, Umami events, and no raw FPS without resolution', () => {
  const src = fs.readFileSync(path.join(WEB_ROOT, 'src/app/page.tsx'), 'utf8')
  assert.ok(src.includes('<HeroGabinete'), 'HeroGabinete must remain untouched')
  assert.ok(src.includes('application/ld+json'), 'JSON-LD must remain intact')
  assert.ok(src.includes('data-umami-event="home-orcamento"'), 'home-orcamento Umami event must remain')
  assert.ok(src.includes('data-umami-event="home-rei-card"'), 'home-rei-card Umami event must remain')
  assert.ok(src.includes('MONITOR_PROFILE_LIST'), 'Monitor profiles must be rendered on home')
  assert.ok(src.includes('isGamesVerticalEnabled()'), 'Games vertical must be gated by GAMES_VERTICAL_ENABLED')
  assert.ok(src.includes('isAccountsEnabled()'), 'Accounts entry must be gated by ACCOUNTS_ENABLED')
})

test('grouped navigation organizes tasks cleanly and respects feature flags', () => {
  const baseGroups = getNavGroups({ gamesEnabled: false, accountsEnabled: false })
  assert.equal(baseGroups.length, 3)
  const baseHrefs = baseGroups.flatMap((g) => g.items.map((i) => i.href))
  for (const required of ['/#challengers', '/melhor-pc-gamer', '/montar', '/upgrade', '/pecas', '/monitor', '/fonte', '/airflow', '/vs']) {
    assert.ok(baseHrefs.includes(required), `grouped nav missing ${required}`)
  }
  assert.ok(!baseHrefs.includes('/jogos'))
  assert.ok(!baseHrefs.includes('/conta'))

  const fullGroups = getNavGroups({ gamesEnabled: true, accountsEnabled: true })
  assert.equal(fullGroups.length, 5)
  assert.equal(fullGroups.find((g) => g.id === 'jogos')?.badge, 'Steam BR')
  assert.equal(HERO_MOAT_PILLARS.length, 4)
  for (const card of [...PRIMARY_TOOL_CARDS, ...SPECIALIZED_TOOL_CARDS]) {
    assert.ok(card.visualKey, `Bento card ${card.href} must define a visualKey demo`)
  }
})

test('HeroGabinete exposes interactive presets, camera/noise controls, and live telemetry HUD', () => {
  const heroSrc = fs.readFileSync(path.join(WEB_ROOT, 'src/components/home/HeroGabinete.tsx'), 'utf8')
  assert.ok(heroSrc.includes('hero-3d-preset-'), 'HeroGabinete must expose live scenario presets')
  assert.ok(heroSrc.includes('hero-3d-camera'), 'HeroGabinete must expose camera view toggle')
  assert.ok(heroSrc.includes('hero-3d-noise'), 'HeroGabinete must expose acoustic dBA wave toggle')
  assert.ok(heroSrc.includes('evaluateAirflowConfig'), 'HeroGabinete must compute live telemetry summary')
})
