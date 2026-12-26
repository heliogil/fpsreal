import type { Metadata, Viewport } from 'next'
import { Syne, Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google'
import './globals.css'
import Script from 'next/script'
import ThemeToggle from '@/components/ThemeToggle'
import AdsRuntime, { ConsentLink } from '@/components/ads/AdsRuntime'
import { adsConfig } from '@/lib/ads'
import { isGamesVerticalEnabled } from '@/lib/games/config'
import { isAccountsEnabled } from '@/lib/accounts'
import { getNavItems } from '@/lib/home-config'

// Analytics próprio (Umami self-hosted na VPS, sem cookies ⇒ sem banner LGPD).
// O script e o envio passam pelo próprio domínio (nginx /u/ → container), por
// isso o CSP 'self' chega. Vazio ⇒ nada é carregado. Lido no build da imagem.
const UMAMI_ID = process.env.UMAMI_WEBSITE_ID?.trim()

// Syne exclusivo no logo; Plus Jakarta Sans para UI/editorial (Oura/Frame.io);
// JetBrains Mono para telemetria tabular (FPS, R$, W, mm, Hz).
const syne = Syne({ subsets: ['latin'], weight: ['800'], variable: '--font-syne', display: 'swap' })
const jakarta = Plus_Jakarta_Sans({ subsets: ['latin'], weight: ['400', '500', '600', '700', '800'], variable: '--font-sans', display: 'swap' })
const jbMono = JetBrains_Mono({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-mono', display: 'swap' })

export const viewport: Viewport = {
  themeColor: '#D4AF5A',
}

export const metadata: Metadata = {
  metadataBase: new URL('https://reidofps.com.br'),
  title: 'Rei do FPS — o melhor R$ por FPS hoje, medido contra o Rei',
  description:
    'Comparador brasileiro de PCs gamer. Com seu orçamento e seus jogos, o melhor R$ por FPS hoje — e cada build medida contra o Rei. A gente não inventa FPS: toda métrica com fonte, data e banda de confiança.',
  manifest: '/manifest.webmanifest',
  other: {
    lomadee: '2324685',
  },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '48x48' },
      { url: '/favicon.svg', type: 'image/svg+xml' },
    ],
    apple: '/apple-touch-icon.png',
  },
}

/** Crown mark — símbolo da marca (o motor Harpia roda nos bastidores). */
function CrownWordmark() {
  return (
    <span
      className="brand"
      style={{ display: 'inline-flex', alignItems: 'center', gap: '.4em', fontWeight: 800, letterSpacing: '.01em', lineHeight: 1, color: 'var(--strong)' }}
    >
      <svg width="1em" height="1em" viewBox="0 0 24 22" style={{ height: '.84em', width: 'auto', flex: 'none' }} aria-hidden="true">
        <path d="M1.6 7.4l4.3 3.9L12 2.3l6.1 9 4.3-3.9-1.7 11.3H3.3z" fill="var(--accent)" />
        <rect x="3.4" y="19.6" width="17.2" height="2.1" rx="1" fill="var(--accent)" />
      </svg>
      <span>REI DO <span style={{ color: 'var(--accent)' }}>FPS</span></span>
    </span>
  )
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // anúncios desligados por padrão: sem ADSENSE_CLIENT no ambiente, nada muda
  const ads = adsConfig()
  const navItems = getNavItems({
    gamesEnabled: isGamesVerticalEnabled(),
    accountsEnabled: isAccountsEnabled(),
  })
  return (
    <html lang="pt-BR" data-theme="dark" className={`${syne.variable} ${jakarta.variable} ${jbMono.variable}`}>
      <body>
        {UMAMI_ID && (
          <Script src="/u/script.js" data-website-id={UMAMI_ID} data-host-url="/u" strategy="afterInteractive" />
        )}
        {ads && <AdsRuntime client={ads.client} />}
        <div style={{ minHeight: '100vh', background: 'var(--grad)', backgroundAttachment: 'fixed' }}>
          <header
            className="site-header"
            style={{
              position: 'sticky', top: 0, zIndex: 40, display: 'flex', alignItems: 'center',
              justifyContent: 'space-between', padding: '16px clamp(16px,4vw,40px)',
              borderBottom: '1px solid var(--line2)',
              background: 'color-mix(in srgb, var(--bg) 82%, transparent)', backdropFilter: 'blur(12px)',
            }}
          >
            <a href="/" style={{ fontSize: 19 }}>
              <CrownWordmark />
            </a>
            <nav className="site-nav" style={{ display: 'flex', gap: 16, alignItems: 'center', fontSize: 13.5, fontWeight: 500, color: 'var(--dim)' }}>
              {navItems.map((item) => (
                <a
                  key={item.href}
                  className={item.badge ? 'navlink navlink-featured' : 'navlink'}
                  href={item.href}
                  style={item.badge ? undefined : { color: 'inherit' }}
                  {...(item.umamiEvent ? { 'data-umami-event': item.umamiEvent } : {})}
                >
                  <span>{item.label}</span>
                  {item.badge && <span className="navlink-badge mono">{item.badge}</span>}
                </a>
              ))}
            </nav>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <ThemeToggle />
              <a
                className="btn"
                href="/wizard"
                style={{ background: 'var(--accent)', color: 'var(--accent-ink)', font: "600 13.5px var(--font-sans), 'Plus Jakarta Sans'", padding: '10px 18px', borderRadius: 8 }}
              >
                Guia rápido
              </a>
            </div>
          </header>

          {children}

          <footer style={{ borderTop: '1px solid var(--line2)', marginTop: 64, padding: 'clamp(28px,4vw,40px) clamp(16px,4vw,40px)' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <a href="/"><CrownWordmark /></a>
              <div style={{ fontSize: 11, lineHeight: 1.6, color: 'var(--dim2)', maxWidth: 460 }}>
                Estimativas anchor+scale calibradas no Tom&apos;s Hardware · preços de amostra até os feeds oficiais das lojas.
                <br />
                🤝 Alguns links são de afiliado — se você comprar por eles, a gente ganha comissão da loja.
                O preço para você <strong style={{ color: 'var(--dim)' }}>não muda</strong>, e isso nunca reordena o ranking.
                <br />
                <strong style={{ color: 'var(--text)' }}>
                  Como participante do Programa de Associados da Amazon, sou remunerado pelas compras qualificadas efetuadas.
                </strong>
                <br />
                <a href="/melhor-pc-gamer" style={{ color: 'inherit', textDecoration: 'underline' }}>PC por orçamento</a>
                {' · '}
                <a href="/airflow" style={{ color: 'inherit', textDecoration: 'underline' }}>Simulador de fluxo de ar</a>
                {' · '}
                <a href="/vs" style={{ color: 'inherit', textDecoration: 'underline' }}>Comparar GPUs</a>
                {' · '}
                <a href="/como-medimos" style={{ color: 'inherit', textDecoration: 'underline' }}>Como medimos o FPS</a>
                {' · '}
                <a href="/sobre" style={{ color: 'inherit', textDecoration: 'underline' }}>Sobre</a>
                {' · '}
                <a href="/dados/fps-por-real-2026-q4" style={{ color: 'inherit', textDecoration: 'underline' }}>Dados</a>
                {' · '}
                <a href="/meu-pc" style={{ color: 'inherit', textDecoration: 'underline' }}>Meu PC atual</a>
                {' · '}
                <a href="/privacidade" style={{ color: 'inherit', textDecoration: 'underline' }}>Privacidade</a>
                {' · '}
                <a href="/termos" style={{ color: 'inherit', textDecoration: 'underline' }}>Termos de uso</a>
                {' · '}
                <a href="/enviar-clipe" style={{ color: 'inherit', textDecoration: 'underline' }}>Enviar clipe da build</a>
                {ads && <>{' · '}<ConsentLink /></>}
              </div>
            </div>
          </footer>
        </div>
      </body>
    </html>
  )
}
