# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Brazilian PC gamers and hardware buyers comparing pre-curated builds, planning a single-part upgrade (GPU, CPU, RAM, SSD), or assembling a custom PC piece by piece within a fixed BRL budget.

## Product Purpose

Rei do FPS answers one practical question: "Which gaming PC or hardware upgrade gives me the most frames per real (R$ per FPS) today, and will every component physically fit, stay cool, and match my monitor?" Success means transparent, reproducible purchase decisions backed by sourced benchmarks, physical millimeter checks, and zero paid ranking manipulation.

## Positioning

Daily recalculated R$/FPS arena rankings combined with a live 1:100 mm 3D CAD PC case + 2D Navier-Stokes WebGPU airflow/acoustic (CFM, Pa, °C, dBA) wind tunnel, real millimeter clearance checks (GPU length, cooler height, PSU wattage headroom), 6-profile monitor Hz matching, and historical Steam BR game price + build-fit verification. Affiliate commissions never reorder rankings or crown a build.

## Operating Context

Visitors arrive on desktop or mobile from search, hardware communities, or Telegram price alerts to check today's crowned build per budget tier, test whether parts fit inside a specific case, compare GPU/CPU upgrade gains in 1080p/1440p/4K, match a monitor refresh rate, or check Steam BR historical lows against their rig.

## Capabilities and Constraints

- Must preserve 100% of active routes and tools: Home (`/`), Curated Builds (`/#challengers`, `/build/[slug]`, `/melhor-pc-gamer`, `/melhor-pc-gamer/[faixa]`), 3D System Builder (`/montar`), Upgrade Comparator (`/upgrade`), Quick Advisor (`/wizard`, `/meu-pc`), Parts Catalog (`/pecas`), Wind Tunnel & Noise Lab (`/airflow`), PSU Calculator (`/fonte`), GPU vs. GPU (`/vs`), Monitor Matcher (`/monitor`), Methodology & Open CSV Data (`/como-medimos`, `/dados/fps-por-real-2026-q4`, `/sobre`, `/enviar-clipe`), plus feature-flagged Steam BR Games (`/jogos`) and Accounts/Price Alerts (`/conta`, `/minhas-pecas`).
- Never fabricate prices, store names, or benchmark measurements: sample prices must be explicitly labeled as sample (`preço de amostra`); every FPS figure must state its resolution (`1080p`, `1440p`, `4K`) and public anchor+scale confidence band (`±15–20%`).
- Preserve JSON-LD structured data, Umami analytics `data-umami-event` attributes, Amazon Associates / affiliate disclosure, and feature flags (`GAMES_VERTICAL_ENABLED`, `ACCOUNTS_ENABLED`).

## Brand Commitments

- Name: **Rei do FPS** (`reidofps.com.br`), operated by SOX Venture Studio.
- Voice: Direct, technical-yet-plain Brazilian Portuguese (`pt-BR`), honest about uncertainty bands, zero hype or fake urgency.
- Crown symbol (`♛` / SVG crown wordmark) denotes the #1 best R$/FPS build in an arena or tier (challenger must beat the reigning build by ≥5% to take the crown).

## Evidence on Hand

- Real 3D CAD 1:100 mm Three.js + client Navier-Stokes WebGPU airflow/thermal/acoustic solver (`AirflowScene3D`, `HeroGabinete`, `GabineteVivoLive`).
- Public anchor+scale FPS engine calibrated against Tom's Hardware and ComputerBase reference benches across 1080p, 1440p, and 4K.
- Live API catalog of parts, compatibility checks, merchant offers, and Steam BR historical low tracker (`steam_own`).

## Product Principles

1. Estimate honestly, never fake measurements: always pair FPS with resolution, source, and confidence band.
2. Physical reality over spec-sheet hype: verify millimeter clearances, PSU transient headroom, and case airflow alongside price.
3. Editorial independence: store commissions never alter rankings or recommendations.
4. Zero lost capability: every decision tool, simulator, and filter remains immediately reachable and functional.
