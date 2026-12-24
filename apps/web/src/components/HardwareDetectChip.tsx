'use client'

import { useEffect, useState } from 'react'
import { detectGpu } from '@/lib/gpu-detect'

interface HardwareDetectChipProps {
  /** Chamado quando o usuário clica em "Usar minha GPU" */
  onUseGpu: (detectedName: string) => void
  labelPrefix?: string
  className?: string
}

/**
 * Chip discreto de auto-detecção de GPU via WebGL (100% client-side, zero envio ao servidor).
 * Exibe aviso honesto de que a leitura é aproximada e só é aplicada quando o usuário clica.
 */
export default function HardwareDetectChip({
  onUseGpu,
  labelPrefix = 'Detectamos neste navegador:',
  className = '',
}: HardwareDetectChipProps) {
  const [model, setModel] = useState<string | null>(null)
  const [applied, setApplied] = useState(false)

  useEffect(() => {
    const res = detectGpu()
    if (res.model) setModel(res.model)
  }, [])

  if (!model) return null

  return (
    <div
      className={`inline-flex flex-wrap items-center gap-2 rounded-lg border px-3 py-1.5 text-xs ${className}`}
      style={{
        borderColor: applied ? 'var(--fresh, #7BA86A)' : 'var(--accent-gold, #C9A24B)',
        background: 'rgba(201, 162, 75, 0.08)',
        color: 'var(--text, #e8e6e1)',
      }}
      title="Leitura aproximada via WebGL UNMASKED_RENDERER_WEBGL — nenhum dado sai do seu navegador."
    >
      <span style={{ color: 'var(--dim, #a7a5a0)' }}>
        {labelPrefix}{' '}
        <strong style={{ color: 'var(--strong, #fff)' }}>{model}</strong>
      </span>
      <button
        type="button"
        onClick={() => {
          onUseGpu(model)
          setApplied(true)
        }}
        className="rounded px-2 py-0.5 font-semibold transition hover:opacity-90"
        style={{
          background: applied ? 'var(--fresh, #7BA86A)' : 'var(--accent-gold, #C9A24B)',
          color: '#111214',
        }}
      >
        {applied ? 'Aplicada ✓' : 'Usar minha GPU'}
      </button>
    </div>
  )
}
