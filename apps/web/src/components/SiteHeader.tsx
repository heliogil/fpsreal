'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import ThemeToggle from '@/components/ThemeToggle'
import type { NavGroup } from '@/lib/home-config'

export function CrownWordmark() {
  return (
    <span
      className="brand"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '.44em',
        fontWeight: 800,
        letterSpacing: '-0.025em',
        lineHeight: 1,
        whiteSpace: 'nowrap',
        flexShrink: 0,
        color: 'var(--strong)',
      }}
    >
      <svg
        width="1em"
        height="1em"
        viewBox="0 0 24 22"
        style={{ height: '.82em', width: 'auto', flex: 'none' }}
        aria-hidden="true"
      >
        <path d="M1.6 7.4l4.3 3.9L12 2.3l6.1 9 4.3-3.9-1.7 11.3H3.3z" fill="var(--crown)" />
        <rect x="3.4" y="19.6" width="17.2" height="2.1" rx="1" fill="var(--crown)" />
      </svg>
      <span>Rei do FPS</span>
    </span>
  )
}

/**
 * Menu arquitetural limpo (Taste Skill 2.6 + Impeccable):
 * - Marca isolada à esquerda, tipografia Familjen Grotesk ~15.5px com espaçamento nativo, zero pílulas ou badges gritantes.
 * - As 4–5 rotas de uso frequente ficam a 1 clique direto; um único botão "Ferramentas" abre o índice completo
 *   em faixa horizontal abaixo do cabeçalho (zero perda de rota, zero sobrecarga visual).
 */
export default function SiteHeader({ groups }: { groups: NavGroup[] }) {
  const pathname = usePathname()
  const [trayOpen, setTrayOpen] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)

  const hasGames = groups.some((g) => g.id === 'jogos')
  const hasAccounts = groups.some((g) => g.id === 'conta')

  useEffect(() => {
    setTrayOpen(false)
    setMobileOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!trayOpen && !mobileOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setTrayOpen(false)
        setMobileOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [trayOpen, mobileOpen])

  const directLinks = [
    { href: '/#challengers', label: 'Builds', active: pathname === '/melhor-pc-gamer' || pathname?.startsWith('/build/') },
    { href: '/montar', label: 'Montar 3D', active: pathname === '/montar' },
    { href: '/upgrade', label: 'Upgrade', active: pathname === '/upgrade' },
    { href: '/monitor', label: 'Monitores', active: pathname === '/monitor' },
    ...(hasGames
      ? [{ href: '/jogos', label: 'Jogos', active: Boolean(pathname?.startsWith('/jogos')), umamiEvent: 'nav-jogos' }]
      : []),
  ]

  return (
    <header className="arch-header">
      <div className="arch-header-bar">
        <Link href="/" className="arch-brand-link" aria-label="Rei do FPS — Página inicial">
          <CrownWordmark />
        </Link>

        <nav className="arch-nav" aria-label="Navegação principal">
          {directLinks.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`arch-nav-link ${item.active ? 'is-active' : ''}`}
              {...(item.umamiEvent ? { 'data-umami-event': item.umamiEvent } : {})}
            >
              {item.label}
            </Link>
          ))}

          <button
            type="button"
            className={`arch-nav-link arch-nav-toggle ${trayOpen ? 'is-active' : ''}`}
            aria-expanded={trayOpen}
            aria-controls="arch-tools-tray"
            onClick={() => setTrayOpen((v) => !v)}
          >
            <span>Ferramentas</span>
            <span aria-hidden="true" style={{ fontSize: 13, opacity: 0.7 }}>
              {trayOpen ? '−' : '+'}
            </span>
          </button>
        </nav>

        <div className="arch-actions">
          {hasAccounts && (
            <Link
              href="/minhas-pecas"
              className="arch-account-link"
              data-umami-event="nav-minhas-pecas"
            >
              Meu setup
            </Link>
          )}
          <ThemeToggle />
          <Link href="/wizard" className="ts-cta-btn arch-primary-cta" data-umami-event="header-wizard">
            Escolher meu PC
          </Link>
          <button
            type="button"
            className="arch-mobile-trigger"
            aria-label={mobileOpen ? 'Fechar menu' : 'Abrir menu'}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((v) => !v)}
          >
            {mobileOpen ? 'Fechar' : 'Menu'}
          </button>
        </div>
      </div>

      {/* Faixa arquitetural completa de ferramentas (abre sob a linha do topo, sem balões flutuantes) */}
      {trayOpen && (
        <div id="arch-tools-tray" className="arch-tray" role="region" aria-label="Índice completo de ferramentas">
          <div className="arch-tray-inner">
            {groups.map((group) => (
              <div key={group.id} className="arch-tray-col">
                <div className="arch-tray-heading">{group.label}</div>
                <ul className="arch-tray-list">
                  {group.items.map((item) => (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        className="arch-tray-item"
                        {...(item.umamiEvent ? { 'data-umami-event': item.umamiEvent } : {})}
                        onClick={() => setTrayOpen(false)}
                      >
                        <span className="arch-tray-title">{item.label}</span>
                        {item.description && <span className="arch-tray-desc">{item.description}</span>}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Menu Mobile limpo em tela/sheet com alvos amplos de toque */}
      {mobileOpen && (
        <div
          className="drawer-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Menu principal"
          onClick={() => setMobileOpen(false)}
        >
          <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '18px 22px',
                borderBottom: '1px solid var(--line)',
              }}
            >
              <CrownWordmark />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                style={{
                  fontSize: 14,
                  fontWeight: 600,
                  padding: '8px 14px',
                  borderRadius: 8,
                  border: '1px solid var(--line)',
                  background: 'var(--bg-2)',
                  color: 'var(--strong)',
                  cursor: 'pointer',
                }}
              >
                Fechar
              </button>
            </div>

            <div style={{ overflowY: 'auto', padding: '20px 22px 32px', display: 'grid', gap: 24 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <Link
                  href="/wizard"
                  onClick={() => setMobileOpen(false)}
                  className="ts-cta-btn"
                  style={{ textAlign: 'center', justifyContent: 'center' }}
                >
                  Escolher meu PC
                </Link>
                <Link
                  href="/montar"
                  onClick={() => setMobileOpen(false)}
                  className="ts-secondary-btn"
                  style={{ textAlign: 'center', justifyContent: 'center' }}
                >
                  Montar em 3D
                </Link>
              </div>

              {groups.map((group) => (
                <div key={group.id}>
                  <div
                    style={{
                      fontSize: 13,
                      fontWeight: 700,
                      color: 'var(--dim)',
                      marginBottom: 10,
                      paddingBottom: 6,
                      borderBottom: '1px solid var(--line)',
                    }}
                  >
                    {group.label}
                  </div>
                  <div style={{ display: 'grid', gap: 4 }}>
                    {group.items.map((item) => (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setMobileOpen(false)}
                        {...(item.umamiEvent ? { 'data-umami-event': item.umamiEvent } : {})}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 2,
                          padding: '10px 4px',
                          color: 'var(--strong)',
                          textDecoration: 'none',
                        }}
                      >
                        <span style={{ fontSize: 16, fontWeight: 600 }}>{item.label}</span>
                        {item.description && (
                          <span style={{ fontSize: 13.5, color: 'var(--dim)', lineHeight: 1.4 }}>
                            {item.description}
                          </span>
                        )}
                      </Link>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </header>
  )
}
