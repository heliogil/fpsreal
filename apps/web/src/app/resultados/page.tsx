import Link from 'next/link'
import { getMockRepository } from '@/lib/repositories'
import { runLiveWizard, getLiveInterior } from '@/lib/live-server'
import GabineteVivo from '@/components/interior/GabineteVivo'
import BuildCard from '@/components/BuildCard'
import BuildShareBar from '@/components/BuildShareBar'
import PriceHistoryChart from '@/components/PriceHistoryChart'
import type { CuratedBuild, GameSlug } from '@/lib/repositories/types'
import { gameLabel, priorityLabel } from '@/lib/labels'

export const dynamic = 'force-dynamic'

interface PageProps {
  searchParams: Promise<Record<string, string | undefined>>
}

const COMPONENT_SLOTS = ['cpu', 'gpu', 'ram', 'motherboard', 'storage', 'psu', 'case', 'cooler'] as const

function parseLocked(sp: Record<string, string | undefined>): Record<string, number> {
  const out: Record<string, number> = {}
  if (sp.locked) {
    for (const pair of sp.locked.split(',')) {
      const [slot, rawId] = pair.split(':')
      const id = Number(rawId)
      if (slot && Number.isInteger(id) && id > 0) out[slot.trim()] = id
    }
  }
  // Também aceita permalink direto gerado por BuildShareBar (?cpu_id=..&gpu_id=..)
  for (const slot of COMPONENT_SLOTS) {
    const raw = sp[`${slot}_id`] ?? sp[slot]
    const id = Number(raw)
    if (raw && Number.isInteger(id) && id > 0 && !(slot in out)) out[slot] = id
  }
  return out
}

function parseResolution(s?: string): '1080p' | '1440p' | '4k' {
  return s === '1440p' || s === '4k' ? s : '1080p'
}
function parseBudget(s?: string): number {
  if (!s) return 5000
  const n = parseInt(s, 10)
  return isFinite(n) && n >= 2000 ? n : 5000
}
function parseGames(s?: string): string[] {
  if (!s) return ['cs2']
  return s.split(',').filter(Boolean)
}

export const metadata = {
  title: 'Resultados — Rei do FPS',
  description: 'A Harpia decreta: as 3 melhores builds gamer para o seu orçamento, jogos e prioridade. Ranking ao vivo por custo/FPS.',
}

export default async function ResultadosPage(props: PageProps) {
  const searchParams = await props.searchParams
  const budget = parseBudget(searchParams.budget)
  const games = parseGames(searchParams.games)
  const resolution = parseResolution(searchParams.resolution)
  const priority = (searchParams.priority as 'fps' | 'budget' | 'quiet' | 'future_proof') || 'budget'
  const lockedComponents = parseLocked(searchParams)
  const contactEmail = process.env.CONTACT_EMAIL?.trim() || undefined

  // Live engine first (real, budget-respecting, deduped, mode-ranked builds).
  // null => transport failure (fall back to mock); [] => honest "nothing fit".
  const liveResult = await runLiveWizard({
    budget_brl: budget,
    games: games as GameSlug[],
    priority,
    resolution,
    session_type: 'new',
    locked_components: lockedComponents,
  })
  const live = liveResult !== null
  let builds: CuratedBuild[] = liveResult ?? []

  // Fallback to mock only if the live engine was unreachable.
  if (!live) {
    const repo = getMockRepository()
    try {
      const results = await repo.builds.runWizard({
        budget_brl: budget,
        games: games as never,
        priority,
        resolution,
        session_type: 'new',
      })
      builds = results.map((r) => r.build)
    } catch {
      builds = []
    }
    if (builds.length === 0) {
      const all = await repo.builds.getAll()
      builds = all.slice(0, 3)
    }
  }

  const variants = ['rei', 'equilibrado', 'arrojado'] as const

  // O gabinete é o ativo mais forte do produto e vivia só na página de detalhe —
  // longe de onde a escolha acontece. Aqui entra em modo compacto, ao lado de
  // cada candidata. Só 1 pedido por build (o interior); as variantes visuais
  // derivam de `interior.parts`, por isso não é preciso buscar os produtos.
  const interiors = await Promise.all(
    builds.map((b) => getLiveInterior(b.components as unknown as Record<string, number>).catch(() => null)),
  )

  return (
    <div>
      <div className="text-center mb-8">
        <h1 className="text-4xl mb-2" style={{ fontFamily: 'var(--font-plex), "IBM Plex Sans", sans-serif' }}>
          A Harpia decreta
        </h1>
        <p className="text-secondary">
          Para {budget.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} ·{' '}
          <span style={{ color: 'var(--text-mono)' }}>{resolution}</span> · prioridade{' '}
          <span style={{ color: 'var(--text-mono)' }}>{priorityLabel(priority)}</span> · jogos:{' '}
          {games.map(gameLabel).join(', ') || '—'}
        </p>
        {live && (
          <p className="text-xs mt-2" style={{ color: 'var(--accent-gold)' }}>
            ● ranking ao vivo por custo/FPS · preços de amostra (demo) até os feeds oficiais
          </p>
        )}
      </div>

      {builds.length === 0 ? (
        <div className="card text-center text-secondary">
          Nenhuma build completa coube nesse orçamento com essa prioridade. Tente subir o orçamento.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {builds.map((b, i) => (
            <div key={b.id} style={{ display: 'grid', gap: 8, alignContent: 'start' }}>
              <BuildCard
                build={b}
                variant={variants[i] ?? 'default'}
                detailHref={live ? null : undefined}
                resolution={resolution}
              />
              {interiors[i] && (
                <>
                  <GabineteVivo interior={interiors[i]!} products={{}} compact />
                  <BuildShareBar
                    components={b.components as unknown as Record<string, number>}
                    contactEmail={contactEmail}
                    label={b.title}
                  />
                  <PriceHistoryChart productId={b.components.gpu_id} />
                  {b.slug && (
                    <Link href={`/build/${b.slug}`}
                      style={{ fontSize: 11, color: 'var(--accent-2)', textAlign: 'center', padding: '2px 0' }}>
                      abrir gabinete em detalhe →
                    </Link>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="text-center mt-10">
        <Link href="/wizard" className="btn-ghost">
          ← Refazer o wizard
        </Link>
      </div>
    </div>
  )
}
