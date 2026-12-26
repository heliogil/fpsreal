import type { Metadata, Viewport } from 'next'
import Link from 'next/link'
import { Bricolage_Grotesque, Familjen_Grotesk, JetBrains_Mono } from 'next/font/google'
import './globals.css'
import Script from 'next/script'
import AdsRuntime, { ConsentLink } from '@/components/ads/AdsRuntime'
import SiteHeader, { CrownWordmark } from '@/components/SiteHeader'
import ScrollReveal from '@/components/ui/ScrollReveal'
import { adsConfig } from '@/lib/ads'
import { isGamesVerticalEnabled } from '@/lib/games/config'
import { isAccountsEnabled } from '@/lib/accounts'
import { getNavGroups } from '@/lib/home-config'

const UMAMI_ID = process.env.UMAMI_WEBSITE_ID?.trim()

// Taste Skill 2.6 + Impeccable typography:
// Bricolage Grotesque para títulos e marca (caráter óptico editorial forte);
// Familjen Grotesk para leitura fluida, menus e controles;
// JetBrains Mono exclusivamente para números e unidades tabulares (R$, FPS, mm, W, dBA, Hz).
const bricolage = Bricolage_Grotesque({
  subsets: ['latin'],
  weight: ['600', '700', '800'],
  variable: '--font-disp',
  display: 'swap',
})
const familjen = Familjen_Grotesk({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
})
const jbMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-mono',
  display: 'swap',
})

export const viewport: Viewport = {
  themeColor: '#111317',
}

export const metadata: Metadata = {
  metadataBase: new URL('https://reidofps.com.br'),
  title: 'Rei do FPS — o melhor R$ por FPS hoje, medido contra o Rei',
  description:
    'Comparador brasileiro de PCs gamer. Com seu orçamento e seus jogos, o melhor R$ por FPS hoje — e cada build medida contra o Rei. Toda métrica com fonte, data e banda de confiança.',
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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const ads = adsConfig()
  const gamesEnabled = isGamesVerticalEnabled()
  const accountsEnabled = isAccountsEnabled()
  const navGroups = getNavGroups({
    gamesEnabled,
    accountsEnabled,
  })

  return (
    <html
      lang="pt-BR"
      data-theme="dark"
      className={`${bricolage.variable} ${familjen.variable} ${jbMono.variable}`}
    >
      <body>
        {UMAMI_ID && (
          <Script src="/u/script.js" data-website-id={UMAMI_ID} data-host-url="/u" strategy="afterInteractive" />
        )}
        {ads && <AdsRuntime client={ads.client} />}
        <ScrollReveal />
        <div style={{ minHeight: '100vh', background: 'var(--bg-0)' }}>
          <SiteHeader groups={navGroups} />

          {children}

          <footer className="site-footer-v3">
            <div className="site-footer-grid">
              <div style={{ maxWidth: 400 }}>
                <Link href="/" style={{ fontSize: 19, textDecoration: 'none' }}>
                  <CrownWordmark />
                </Link>
                <p style={{ fontSize: 14, lineHeight: 1.6, color: 'var(--dim)', margin: '14px 0 12px' }}>
                  Ranking diário de R$ por FPS, gabinete em escala CAD 1:100 mm, túnel de vento no navegador e margem de erro aberta (±15–20%).
                </p>
                <p style={{ fontSize: 12.5, lineHeight: 1.6, color: 'var(--dim2)', margin: 0 }}>
                  Alguns links são de afiliado: o preço para você <strong style={{ color: 'var(--text)' }}>não muda</strong> e comissão nunca altera o ranking. Como participante do Programa de Associados da Amazon, sou remunerado pelas compras qualificadas efetuadas.
                </p>
              </div>

              <div>
                <div className="footer-col-heading">Comprar e Montar</div>
                <ul className="footer-link-list">
                  <li><Link href="/#challengers">O Rei de cada faixa</Link></li>
                  <li><Link href="/melhor-pc-gamer">Melhor PC por orçamento</Link></li>
                  <li><Link href="/wizard">Escolher pelos meus jogos</Link></li>
                  <li><Link href="/montar">Montador 3D peça por peça</Link></li>
                  <li><Link href="/pecas">Catálogo de peças e ofertas</Link></li>
                  {gamesEnabled && <li><Link href="/jogos">Promoções de Jogos (Steam BR)</Link></li>}
                </ul>
              </div>

              <div>
                <div className="footer-col-heading">Laboratório e Upgrade</div>
                <ul className="footer-link-list">
                  <li><Link href="/upgrade">Comparador de Upgrade</Link></li>
                  <li><Link href="/airflow">Túnel de vento e ruído (dBA)</Link></li>
                  <li><Link href="/monitor">Calculadora de Monitores</Link></li>
                  <li><Link href="/vs">GPU vs. GPU jogo a jogo</Link></li>
                  <li><Link href="/fonte">Calculadora de Fonte (PSU)</Link></li>
                  <li><Link href="/meu-pc">Detectar meu PC atual</Link></li>
                  {accountsEnabled && <li><Link href="/minhas-pecas">Minhas peças e alertas</Link></li>}
                </ul>
              </div>

              <div>
                <div className="footer-col-heading">Metodologia e Dados</div>
                <ul className="footer-link-list">
                  <li><Link href="/como-medimos">Como medimos o FPS</Link></li>
                  <li><Link href="/dados/fps-por-real-2026-q4">Estudo FPS por Real (CSV)</Link></li>
                  <li><Link href="/enviar-clipe">Enviar clipe da sua build</Link></li>
                  <li><Link href="/sobre">Sobre o projeto</Link></li>
                  <li><Link href="/privacidade">Privacidade</Link></li>
                  <li><Link href="/termos">Termos de uso</Link></li>
                  {ads && <li><ConsentLink /></li>}
                </ul>
              </div>
            </div>
          </footer>
        </div>
      </body>
    </html>
  )
}
