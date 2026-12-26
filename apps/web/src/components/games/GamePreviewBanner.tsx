import { isGamesIndexingEnabled } from '@/lib/games/config'

interface Props {
  sourceMode?: 'live' | 'fixture'
  editorialPending?: boolean
}

export default function GamePreviewBanner({ sourceMode, editorialPending }: Props) {
  const indexing = isGamesIndexingEnabled()
  if (indexing && sourceMode !== 'fixture' && !editorialPending) return null

  return (
    <div
      className="proof-strip mono"
      style={{
        marginBottom: 20,
        padding: '11px 16px',
        borderRadius: 8,
        border: '1px solid var(--warn-b)',
        background: 'var(--warn-bg)',
        color: 'var(--warn)',
      }}
    >
      {!indexing && <span>PREVIEW · noindex ativo (portão da Frente 1 pendente)</span>}
      {sourceMode === 'fixture' && <span>· dados de fixture (API da Frente 1 ainda não conectada)</span>}
      {editorialPending && <span>· campo editorial (ângulo/veredito) pendente de curadoria</span>}
    </div>
  )
}
