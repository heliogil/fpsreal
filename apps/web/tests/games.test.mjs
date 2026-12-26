import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, resolve } from 'node:path'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\.[a-zA-Z0-9]+$/.test(specifier) &&
      context.parentURL
    ) {
      const parentDir = dirname(fileURLToPath(context.parentURL))
      const candidate = resolve(parentDir, `${specifier}.ts`)
      if (existsSync(candidate)) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true }
      }
    }
    return nextResolve(specifier, context)
  },
})

import test from 'node:test'
import assert from 'node:assert/strict'

const {
  isGamesVerticalEnabled,
  isGamesIndexingEnabled,
  gamesRobots,
} = await import('../src/lib/games/config.ts')
const {
  CROWNED_BUILD_MAP,
  computeBuildFit,
  computeRealHistoricalDiscountPct,
  computeTruePrice,
  filterAuthorizedOffers,
  isAllTimeLow,
} = await import('../src/lib/games/verdict.ts')
const {
  buildGameJsonLd,
  buildGameSeoTitle,
} = await import('../src/lib/games/seo.ts')
const {
  getAllTimeLowToday,
  getBiggestDropsVsHistory,
  getExpiringWithin48h,
  getGamesByGenre,
  getGamesByPriceRange,
  getPromoGamesForBuild,
} = await import('../src/lib/games/editorial.ts')
const { PREVIEW_GAMES_FIXTURES } = await import('../src/lib/games/fixtures.ts')

test('feature flags default to disabled and noindex', () => {
  delete process.env.GAMES_VERTICAL_ENABLED
  delete process.env.GAMES_INDEXING_ENABLED
  assert.equal(isGamesVerticalEnabled(), false)
  assert.equal(isGamesIndexingEnabled(), false)
  assert.deepEqual(gamesRobots(), { index: false, follow: false })
})

test('preview mode enables vertical while keeping noindex without indexing flag', () => {
  process.env.GAMES_VERTICAL_ENABLED = 'true'
  delete process.env.GAMES_INDEXING_ENABLED
  assert.equal(isGamesVerticalEnabled(), true)
  assert.equal(isGamesIndexingEnabled(), false)
  assert.deepEqual(gamesRobots(), { index: false, follow: false })

  process.env.GAMES_INDEXING_ENABLED = 'true'
  assert.equal(isGamesIndexingEnabled(), true)
  assert.deepEqual(gamesRobots(), { index: true, follow: true })

  delete process.env.GAMES_VERTICAL_ENABLED
  delete process.env.GAMES_INDEXING_ENABLED
})

test('isAllTimeLow matches equal or below historical low', () => {
  assert.equal(isAllTimeLow(89.95, 89.95), true)
  assert.equal(isAllTimeLow(79.90, 89.95), true)
  assert.equal(isAllTimeLow(99.90, 89.95), false)
})

test('computeTruePrice includes only essential DLCs and excludes cosmetics', () => {
  const result = computeTruePrice(89.95, [
    { id: 'dlc1', name: 'Expansao', price_brl: 50, regular_price_brl: 80, classification: 'essencial', summary: null },
    { id: 'dlc2', name: 'Skin Pack', price_brl: 25, regular_price_brl: 25, classification: 'cosmetico', summary: null },
  ])
  assert.equal(result.true_price_brl, 139.95)
  assert.equal(result.essential_dlcs_total_brl, 50)
  assert.equal(result.essential_count, 1)
  assert.equal(result.cosmetic_count, 1)
})

test('computeRealHistoricalDiscountPct measures against historical ref, not MSRP', () => {
  assert.equal(computeRealHistoricalDiscountPct(100, 125), 20)
  assert.equal(computeRealHistoricalDiscountPct(150, 125), 0)
  assert.equal(computeRealHistoricalDiscountPct(100, null), 0)
})

test('filterAuthorizedOffers strictly rejects keyshops and unauthorized stores', () => {
  const offers = filterAuthorizedOffers([
    {
      store_id: 'keyshop-x',
      store_name: 'Keyshop X',
      price_brl: 49.9,
      regular_price_brl: 199.9,
      url: 'https://example.invalid/keyshop',
      is_affiliate: true,
      authorized: true,
      is_keyshop: true,
      checked_at: '2026-12-25T10:00:00Z',
    },
    {
      store_id: 'unauth-y',
      store_name: 'Unauth Y',
      price_brl: 59.9,
      regular_price_brl: 199.9,
      url: 'https://example.invalid/unauth',
      is_affiliate: false,
      authorized: false,
      is_keyshop: false,
      checked_at: '2026-12-25T10:00:00Z',
    },
    {
      store_id: 'nuuvem',
      store_name: 'Nuuvem',
      price_brl: 84.9,
      regular_price_brl: 199.9,
      url: 'https://example.invalid/nuuvem',
      is_affiliate: true,
      authorized: true,
      is_keyshop: false,
      checked_at: '2026-12-25T10:00:00Z',
    },
  ])
  assert.equal(offers.length, 1)
  assert.equal(offers[0].store_id, 'nuuvem')
})

test('computeBuildFit returns correct verdict and hides numeric FPS without sourced benchmark', () => {
  const game = PREVIEW_GAMES_FIXTURES[0]
  const fitR3k = computeBuildFit(game, 'rei-r3k', CROWNED_BUILD_MAP['rei-r3k'])
  assert.equal(fitR3k.verdict, 'minimo')
  assert.equal(fitR3k.benchmark, null)

  const fitR12k = computeBuildFit(game, 'rei-r12k', CROWNED_BUILD_MAP['rei-r12k'])
  assert.equal(fitR12k.verdict, 'sobra')
  assert.equal(fitR12k.benchmark, null)
})

test('SEO title and truthful Product/Offer JSON-LD', () => {
  const game = PREVIEW_GAMES_FIXTURES[0]
  assert.equal(buildGameSeoTitle(game), 'Cyberpunk 2077 menor preço histórico — Rei do FPS')
  const jsonLd = buildGameJsonLd(game)
  assert.equal(jsonLd['@type'], 'Product')
  assert.equal(jsonLd.offers.priceCurrency, 'BRL')
  assert.equal(jsonLd.offers.price, '89.95')
  assert.equal('aggregateRating' in jsonLd, false)
})

test('editorial cuts filter accurately', () => {
  assert.equal(getAllTimeLowToday(PREVIEW_GAMES_FIXTURES).length, 2)
  assert.equal(getBiggestDropsVsHistory(PREVIEW_GAMES_FIXTURES).length, 3)
  assert.equal(getExpiringWithin48h(PREVIEW_GAMES_FIXTURES).length, 2)
  assert.equal(getGamesByGenre(PREVIEW_GAMES_FIXTURES, 'rpg').length, 1)
  assert.equal(getGamesByPriceRange(PREVIEW_GAMES_FIXTURES, 60).length, 1)
  assert.ok(getPromoGamesForBuild(PREVIEW_GAMES_FIXTURES, 'rei-r5k').length >= 2)
})
