'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'

/**
 * Motor global leve de motion progressivo ("Instrumento de Precisão"):
 * 1. Scroll-reveal via IntersectionObserver para `[data-reveal]` e `[data-stagger]`
 *    (permanece 100% visível sem JS / SSR; ativa classe `motion-ready` apenas no cliente).
 * 2. Animação de barras de telemetria `[data-bar]` ao entrar na viewport.
 * 3. Spotlight sutil guiado pelo cursor em `.bento-card` (variáveis `--mx` / `--my`).
 * 4. Respeita integralmente `prefers-reduced-motion: reduce`.
 */
export default function ScrollReveal() {
  const pathname = usePathname()

  useEffect(() => {
    if (typeof window === 'undefined') return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const root = document.documentElement

    if (reduced) {
      root.classList.remove('motion-ready')
      document
        .querySelectorAll<HTMLElement>('[data-reveal], [data-stagger], [data-bar]')
        .forEach((el) => el.classList.add('is-visible'))
      return
    }

    root.classList.add('motion-ready')

    const targets = Array.from(
      document.querySelectorAll<HTMLElement>('[data-reveal], [data-stagger], [data-bar]'),
    )

    if (!('IntersectionObserver' in window)) {
      targets.forEach((el) => el.classList.add('is-visible'))
      return
    }

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible')
            io.unobserve(entry.target)
          }
        }
      },
      { rootMargin: '0px 0px -7% 0px', threshold: 0.08 },
    )

    for (const el of targets) {
      const rect = el.getBoundingClientRect()
      if (rect.top < window.innerHeight * 0.92 && rect.bottom > 0) {
        el.classList.add('is-visible')
      } else {
        io.observe(el)
      }
    }

    const onPointerMove = (e: PointerEvent) => {
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('.bento-card')
      if (!target) return
      const r = target.getBoundingClientRect()
      target.style.setProperty('--mx', `${Math.round(e.clientX - r.left)}px`)
      target.style.setProperty('--my', `${Math.round(e.clientY - r.top)}px`)
    }

    document.addEventListener('pointermove', onPointerMove, { passive: true })

    return () => {
      io.disconnect()
      document.removeEventListener('pointermove', onPointerMove)
    }
  }, [pathname])

  return null
}
