/**
 * Perfis recomendados de monitor por faixa (resolução × taxa de atualização).
 *
 * Estrutura pronta para receber links patrocinados / afiliados (KaBuM!, Terabyte,
 * Mercado Livre, Amazon) assim que a coleta do segmento de monitores rodar.
 * Enquanto `offers` estiver vazio para um perfil, a UI exibe o guia técnico do
 * que procurar na ficha (zero link falso ou preço inventado).
 */
export type MonitorProfileKey =
  | '1080p-144'
  | '1080p-240'
  | '1440p-144'
  | '1440p-240'
  | '4k-60'
  | '4k-144'

export type MonitorAffiliateOffer = {
  name: string
  specs?: string
  price_brl?: number
  store: string
  affiliate_url: string
  direct_url?: string
  /** Ofertas Amazon devem ser sempre link-only (sem preço/imagem/avaliação). */
  link_only?: boolean
}

export type MonitorProfile = {
  key: MonitorProfileKey
  title: string
  resolution: '1080p' | '1440p' | '4k'
  hzRange: string
  idealSize: string
  panelTip: string
  mustHave: string[]
  offers: MonitorAffiliateOffer[]
}

export const MONITOR_PROFILES: Record<MonitorProfileKey, MonitorProfile> = {
  '1080p-144': {
    key: '1080p-144',
    title: '1080p Full HD · 144–165 Hz',
    resolution: '1080p',
    hzRange: '144–165 Hz',
    idealSize: '24" (máx. 24,5" para nitidez em 1080p)',
    panelTip: 'IPS 1ms (GtG) com boa cobertura sRGB',
    mustHave: ['FreeSync / G-Sync Compatible (VRR)', 'DisplayPort 1.2+ ou HDMI 2.0', 'Ajuste de altura (ergonomia)'],
    offers: [],
  },
  '1080p-240': {
    key: '1080p-240',
    title: '1080p Full HD · 240 Hz+ (Competitivo)',
    resolution: '1080p',
    hzRange: '240–360 Hz',
    idealSize: '24" ou 24,5"',
    panelTip: 'Fast IPS ou TN rápido com baixo ghosting',
    mustHave: ['VRR (Adaptive Sync)', 'DisplayPort 1.4', 'Baixo input lag (< 5 ms)'],
    offers: [],
  },
  '1440p-144': {
    key: '1440p-144',
    title: '1440p Quad HD · 144–180 Hz',
    resolution: '1440p',
    hzRange: '144–180 Hz',
    idealSize: '27" (melhor densidade de pixels para 1440p)',
    panelTip: 'Fast IPS ou VA sem black smearing',
    mustHave: ['FreeSync / G-Sync Compatible', 'DisplayPort 1.4', 'Brilho ≥ 300 nits'],
    offers: [],
  },
  '1440p-240': {
    key: '1440p-240',
    title: '1440p Quad HD · 240 Hz (Competitivo + Nitidez)',
    resolution: '1440p',
    hzRange: '240 Hz',
    idealSize: '27"',
    panelTip: 'Fast IPS 240 Hz ou OLED 27" 240 Hz',
    mustHave: ['DisplayPort 1.4 com DSC ou HDMI 2.1', 'VRR ativo', 'Tempo de resposta real baixo'],
    offers: [],
  },
  '4k-60': {
    key: '4k-60',
    title: '4K Ultra HD · 60–100 Hz (Campanha / Trabalho)',
    resolution: '4k',
    hzRange: '60–100 Hz',
    idealSize: '27" ou 32"',
    panelTip: 'IPS 4K com boa fidelidade de cor',
    mustHave: ['VRR (ajuda muito entre 48–60 FPS)', 'HDMI 2.0/2.1 ou DisplayPort 1.4', 'Upscaling (DLSS/FSR) no jogo'],
    offers: [],
  },
  '4k-144': {
    key: '4k-144',
    title: '4K Ultra HD · 144–240 Hz (Topo de linha)',
    resolution: '4k',
    hzRange: '144–240 Hz',
    idealSize: '27" ou 32"',
    panelTip: 'OLED 4K ou Mini-LED IPS 4K',
    mustHave: ['HDMI 2.1 banda cheia / DisplayPort 1.4 DSC', 'VRR (FreeSync Premium Pro / G-Sync)', 'HDR real (OLED ou local dimming)'],
    offers: [],
  },
}
