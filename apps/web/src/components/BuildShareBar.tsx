'use client'

import { useState } from 'react'

export default function BuildShareBar({
  components,
  contactEmail,
  label = 'build',
  slug,
}: {
  components: Record<string, number | undefined>
  contactEmail?: string
  label?: string
  slug?: string
}) {
  const [copied, setCopied] = useState(false)

  function copyLink() {
    const params = new URLSearchParams()
    for (const [k, v] of Object.entries(components)) {
      if (v && v > 0) params.set(k, String(v))
    }
    const url = `${window.location.origin}/resultados?${params.toString()}`
    navigator.clipboard?.writeText(url).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    })
  }

  const mailto = contactEmail
    ? `mailto:${contactEmail}?subject=${encodeURIComponent(`[Rei do FPS] Correção em ${label}`)}`
    : null

  return (
    <div className="flex flex-wrap items-center gap-3 text-xs">
      <button
        type="button"
        onClick={copyLink}
        className="px-3 py-1.5 rounded"
        style={{
          border: '1px solid var(--line)',
          background: 'var(--card)',
          color: copied ? 'var(--fresh)' : 'var(--text)',
          cursor: 'pointer',
        }}
      >
        {copied ? 'Link da build copiado ✓' : 'Copiar link da build'}
      </button>

      {slug && (
        <a
          href={`/build/${slug}/orcamento`}
          className="px-3 py-1.5 rounded font-semibold"
          style={{
            border: '1px solid var(--accent-gold, #C9A24B)',
            color: 'var(--accent-gold, #C9A24B)',
          }}
        >
          Orçamento PDF (loja)
        </a>
      )}

      {mailto && (
        <a
          href={mailto}
          style={{ color: 'var(--dim2)', textDecoration: 'underline' }}
        >
          Encontrou medida ou preço errado? Avisa a gente
        </a>
      )}
    </div>
  )
}
