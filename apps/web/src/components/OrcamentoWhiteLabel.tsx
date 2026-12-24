'use client'

import { useEffect, useState } from 'react'

interface OrcamentoItem {
  category: string
  name: string
  priceBrl: number | null
}

interface OrcamentoWhiteLabelProps {
  buildTitle: string
  buildSlug: string
  totalPriceBrl: number
  fpsSummary: string
  items: OrcamentoItem[]
  airflowSummary?: string
}

interface ShopProfile {
  shopName: string
  whatsapp: string
  instagram: string
  notes: string
  laborFeeBrl: number
  logoDataUrl: string | null
}

const STORAGE_KEY = 'reidofps_whitelabel_profile'

const DEFAULT_PROFILE: ShopProfile = {
  shopName: 'Minha Assistência / Consultoria',
  whatsapp: '',
  instagram: '',
  notes: 'Orçamento válido por 3 dias. Sujeito à disponibilidade de estoque.',
  laborFeeBrl: 0,
  logoDataUrl: null,
}

function brl(n: number): string {
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
}

/**
 * Orçamento B2B White-Label 100% client-side (dados e logo ficam apenas no localStorage do navegador).
 * Zero envio de PII ao servidor. Pronto para salvar em PDF via Impressão (A4).
 */
export default function OrcamentoWhiteLabel({
  buildTitle,
  buildSlug,
  totalPriceBrl,
  fpsSummary,
  items,
  airflowSummary,
}: OrcamentoWhiteLabelProps) {
  const [profile, setProfile] = useState<ShopProfile>(DEFAULT_PROFILE)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) setProfile({ ...DEFAULT_PROFILE, ...(JSON.parse(raw) as Partial<ShopProfile>) })
    } catch {
      /* ignore */
    } finally {
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    if (!loaded) return
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(profile))
    } catch {
      /* ignore quota */
    }
  }, [profile, loaded])

  function onLogoUpload(file: File | null) {
    if (!file) return
    if (file.size > 1_200_000) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setProfile((p) => ({ ...p, logoDataUrl: reader.result as string }))
      }
    }
    reader.readAsDataURL(file)
  }

  const grandTotal = totalPriceBrl + (Number.isFinite(profile.laborFeeBrl) ? profile.laborFeeBrl : 0)

  return (
    <div className="space-y-6">
      {/* Controles (escondidos na impressão / PDF) */}
      <div className="print:hidden rounded-xl border p-4 space-y-4" style={{ borderColor: 'var(--border, #2b2d33)', background: 'var(--elevated, #15171c)' }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs uppercase tracking-wider font-semibold" style={{ color: 'var(--accent-gold, #C9A24B)' }}>
              Modo B2B · Ficha White-Label
            </div>
            <p className="text-xs text-secondary">
              Seus dados e logotipo ficam salvos apenas neste navegador (não enviamos para o servidor).
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-lg px-4 py-2 text-sm font-semibold"
            style={{ background: 'var(--accent-gold, #C9A24B)', color: '#111214' }}
          >
            Salvar PDF / Imprimir A4
          </button>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <label className="space-y-1">
            <span className="text-secondary">Nome da loja / técnico</span>
            <input
              value={profile.shopName}
              onChange={(e) => setProfile((p) => ({ ...p, shopName: e.target.value }))}
              className="w-full rounded border px-2.5 py-1.5"
              style={{ background: '#0e1013', borderColor: '#2d3139', color: '#fff' }}
            />
          </label>
          <label className="space-y-1">
            <span className="text-secondary">WhatsApp</span>
            <input
              value={profile.whatsapp}
              onChange={(e) => setProfile((p) => ({ ...p, whatsapp: e.target.value }))}
              placeholder="(11) 99999-9999"
              className="w-full rounded border px-2.5 py-1.5"
              style={{ background: '#0e1013', borderColor: '#2d3139', color: '#fff' }}
            />
          </label>
          <label className="space-y-1">
            <span className="text-secondary">Instagram / Site</span>
            <input
              value={profile.instagram}
              onChange={(e) => setProfile((p) => ({ ...p, instagram: e.target.value }))}
              placeholder="@sualoja"
              className="w-full rounded border px-2.5 py-1.5"
              style={{ background: '#0e1013', borderColor: '#2d3139', color: '#fff' }}
            />
          </label>
          <label className="space-y-1">
            <span className="text-secondary">Mão de obra / montagem (R$)</span>
            <input
              type="number"
              min={0}
              value={profile.laborFeeBrl}
              onChange={(e) => setProfile((p) => ({ ...p, laborFeeBrl: Math.max(0, Number(e.target.value) || 0) }))}
              className="w-full rounded border px-2.5 py-1.5 font-mono"
              style={{ background: '#0e1013', borderColor: '#2d3139', color: '#fff' }}
            />
          </label>
        </div>

        <div className="grid sm:grid-cols-[1fr_2fr] gap-3 text-xs">
          <label className="space-y-1">
            <span className="text-secondary">Logo (PNG/JPG até 1,2 MB)</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => onLogoUpload(e.target.files?.[0] ?? null)}
              className="block w-full text-xs text-secondary"
            />
          </label>
          <label className="space-y-1">
            <span className="text-secondary">Observações / garantia</span>
            <input
              value={profile.notes}
              onChange={(e) => setProfile((p) => ({ ...p, notes: e.target.value }))}
              className="w-full rounded border px-2.5 py-1.5"
              style={{ background: '#0e1013', borderColor: '#2d3139', color: '#fff' }}
            />
          </label>
        </div>
      </div>

      {/* Folha A4 imprimível */}
      <article
        className="mx-auto max-w-[820px] rounded-xl border bg-white p-8 text-neutral-900 shadow-lg print:border-0 print:shadow-none print:p-4"
        style={{ borderColor: '#e5e7eb' }}
      >
        <header className="flex items-start justify-between border-b border-neutral-200 pb-5 mb-6">
          <div className="flex items-center gap-4">
            {profile.logoDataUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={profile.logoDataUrl} alt="Logo" className="h-14 w-14 object-contain rounded" />
            )}
            <div>
              <h2 className="text-xl font-bold text-neutral-900">{profile.shopName}</h2>
              <div className="text-xs text-neutral-600 space-x-3">
                {profile.whatsapp && <span>WhatsApp: {profile.whatsapp}</span>}
                {profile.instagram && <span>{profile.instagram}</span>}
              </div>
            </div>
          </div>
          <div className="text-right text-xs text-neutral-500">
            <div className="font-semibold text-neutral-800 uppercase">Proposta de PC Gamer</div>
            <div>Ref: {buildSlug}</div>
            <div>{new Date().toLocaleDateString('pt-BR')}</div>
          </div>
        </header>

        <section className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-lg bg-neutral-100 p-4">
          <div>
            <div className="text-xs uppercase text-neutral-500">Configuração</div>
            <div className="text-lg font-bold">{buildTitle}</div>
            {fpsSummary && <div className="text-xs text-neutral-700 mt-1">{fpsSummary}</div>}
          </div>
          <div className="text-right">
            <div className="text-xs uppercase text-neutral-500">Total estimado</div>
            <div className="text-2xl font-bold font-mono">{brl(grandTotal)}</div>
          </div>
        </section>

        <table className="w-full text-sm border-collapse mb-6">
          <thead>
            <tr className="border-b border-neutral-300 text-left text-xs uppercase text-neutral-500">
              <th className="py-2 pr-3">Categoria</th>
              <th className="py-2 pr-3">Componente</th>
              <th className="py-2 text-right">Preço ref.</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={`${it.category}-${i}`} className="border-b border-neutral-100">
                <td className="py-2.5 pr-3 text-xs uppercase text-neutral-500">{it.category}</td>
                <td className="py-2.5 pr-3 font-medium">{it.name}</td>
                <td className="py-2.5 text-right font-mono">{it.priceBrl != null ? brl(it.priceBrl) : '—'}</td>
              </tr>
            ))}
            {profile.laborFeeBrl > 0 && (
              <tr className="border-b border-neutral-200 bg-neutral-50">
                <td className="py-2.5 pr-3 text-xs uppercase text-neutral-500">Serviço</td>
                <td className="py-2.5 pr-3 font-medium">Montagem, cable management e testes</td>
                <td className="py-2.5 text-right font-mono">{brl(profile.laborFeeBrl)}</td>
              </tr>
            )}
          </tbody>
        </table>

        {airflowSummary && (
          <div className="mb-4 text-xs text-neutral-700 rounded border border-neutral-200 p-3">
            <strong>Resumo térmico / fluxo de ar (estimativa):</strong> {airflowSummary}
          </div>
        )}

        <footer className="border-t border-neutral-200 pt-4 text-xs text-neutral-600 space-y-1">
          <p>{profile.notes}</p>
          <p className="text-[11px] text-neutral-400">
            Valores de FPS e fluxo de ar são estimativas técnicas geradas via motor Rei do FPS (não são medições de laboratório).
          </p>
        </footer>
      </article>
    </div>
  )
}
