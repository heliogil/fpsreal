import { notFound } from 'next/navigation'
import { isAccountsEnabled } from '@/lib/accounts'
import VerifyMagicLinkClient from '@/components/VerifyMagicLinkClient'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Verificar acesso — Rei do FPS',
  robots: { index: false, follow: false },
}

export default async function VerificarMagicLinkPage(props: {
  searchParams: Promise<Record<string, string | undefined>>
}) {
  if (!isAccountsEnabled()) notFound()
  const sp = await props.searchParams
  return <VerifyMagicLinkClient token={sp.token ?? null} />
}
