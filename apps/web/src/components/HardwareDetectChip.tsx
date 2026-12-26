'use client'

import { useEffect, useState } from 'react'
import { detectGpu } from '@/lib/gpu-detect'

export type GpuApplyResult = boolean | string | void

interface HardwareDetectChipProps {
  /**
   * Chamado quando o usuário clica em "Usar minha GPU".
   * Retorne `true` se aplicou, `false` se o modelo não existe no catálogo,
   * ou uma string com feedback específico para exibir ao usuário.
   */
  onUseGpu: (detectedName: string) => GpuApplyResult
  labelPrefix?: string
  className?: string
}

/**
 * Chip discreto de auto-detecção de GPU via WebGL (100% client-side, zero envio ao servidor).
 * Nunca afirma "Aplicada" se o modelo detectado não estiver no catálogo da página.
 */
export default function HardwareDetectChip({
  onUseGpu,
  labelPrefix = 'Detectamos neste navegador:',
  className = '',
}: HardwareDetectChipProps) {
  const [model, setModel] = useState<string | null>(null)
  const [status, setStatus] = useState<'idle' | 'applied' | 'missing'>('idle')
  const [feedback, setFeedback] = useState<string | null>(null)

  useEffect(() => {
    const res = detectGpu()
    if (res.model) setModel(res.model)
  }, [])

  if (!model) return null

  const handleClick = () => {
    const res = onUseGpu(model)
    if (res === false) {
      setStatus('missing')
      setFeedback(`${model} ainda não está no catálogo desta página — escolha a equivalente mais próxima.`)
    } else if (typeof res === 'string') {
      setStatus('missing')
      setFeedback(res)
    } else {
      setStatus('applied')
      setFeedback(null)
    }
  }

  return (
    <div
      className={`inline-flex flex-wrap items-center gap-2 rounded-lg border px-3 py-1.5 text-xs ${className}`}
      style={{
        borderColor:
          status === 'applied'
            ? 'var(--fresh-b)'
            : status === 'missing'
              ? 'var(--warn-b)'
              : 'var(--accent-dim)',
        background:
          status === 'applied'
            ? 'var(--fresh-bg)'
            : status === 'missing'
              ? 'var(--warn-bg)'
              : 'var(--accent-soft)',
        color: 'var(--text)',
      }}
      title="Leitura aproximada via WebGL UNMASKED_RENDERER_WEBGL — nenhum dado sai do seu navegador."
    >
      <span style={{ color: 'var(--dim)' }}>
        {labelPrefix}{' '}
        <strong style={{ color: 'var(--strong)' }}>{model}</strong>
      </span>
      <button
        type="button"
        onClick={handleClick}
        className="rounded px-2.5 py-1 font-semibold transition hover:opacity-90"
        style={{
          cursor: 'pointer',
          background:
            status === 'applied'
              ? 'var(--fresh)'
              : status === 'missing'
                ? 'var(--warn)'
                : 'var(--accent)',
          color: 'var(--accent-ink)',
        }}
      >
        {status === 'applied' ? 'Aplicada ✓' : status === 'missing' ? 'Escolher equivalente' : 'Usar minha GPU'}
      </button>
      {feedback && (
        <span style={{ color: 'var(--warn)', fontWeight: 500 }}>
          {feedback}
        </span>
      )}
    </div>
  )
}
