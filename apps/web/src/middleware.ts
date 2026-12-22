import { NextResponse, type NextRequest } from 'next/server'

const API = process.env.PCB_API_INTERNAL || 'http://pcb_api:8100'

/**
 * Regra permanente de SEO: URLs de faixa (/melhor-pc-gamer/ate-XXXX) que já
 * estiveram no sitemap nunca podem virar 404 seco quando uma faixa fica sem
 * build válida — redirecionam com 301 para o hub /melhor-pc-gamer.
 */
export async function middleware(req: NextRequest) {
  const m = /^\/melhor-pc-gamer\/ate-(\d{4,5})\/?$/.exec(req.nextUrl.pathname)
  if (!m) return NextResponse.next()

  const budget = Number(m[1])
  try {
    const r = await fetch(`${API}/melhor/`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(3000),
    })
    if (r.ok) {
      const picks = (await r.json()) as Array<{ budget_brl: number }>
      if (!picks.some((p) => p.budget_brl === budget)) {
        const dest = req.nextUrl.clone()
        dest.pathname = '/melhor-pc-gamer'
        dest.search = ''
        return NextResponse.redirect(dest, 301)
      }
    }
  } catch {
    // API indisponível: deixa a rota resolver normalmente
  }

  return NextResponse.next()
}

export const config = {
  matcher: ['/melhor-pc-gamer/:faixa'],
}
