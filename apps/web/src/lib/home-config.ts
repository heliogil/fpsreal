/**
 * Configuração estruturada da Página Inicial e Navegação do Rei do FPS.
 *
 * Mantém em um único módulo puro (testável via node:test):
 * - Navegação principal (plana e agrupada por tarefa) e itens condicionais atrás de feature flags
 * - Ferramentas e camada de confiança com copy direta e lastreada
 * - Formatação de loja + selo de frescor para preços das builds na home
 */

export interface NavItem {
  href: string
  label: string
  umamiEvent?: string
  badge?: string
  description?: string
}

export interface NavGroup {
  id: string
  label: string
  href?: string
  badge?: string
  umamiEvent?: string
  items: NavItem[]
}

export type HomeVisualKey =
  | 'builder-3d'
  | 'upgrade-delta'
  | 'catalog-offers'
  | 'airflow-cfd'
  | 'psu-headroom'
  | 'gpu-vs-gpu'
  | 'gpu-detect'
  | 'trust-method'
  | 'trust-editorial'
  | 'trust-csv'
  | 'trust-community'

export interface HomeCardItem {
  href: string
  eyebrow: string
  title: string
  description: string
  cta: string
  umamiEvent: string
  visualKey?: HomeVisualKey
  metricBadge?: string
}

export interface HomeFlaggedModules {
  games: {
    href: string
    eyebrow: string
    title: string
    description: string
    highlights: string[]
    links: Array<{ href: string; label: string; umamiEvent: string }>
  } | null
  accounts: {
    eyebrow: string
    title: string
    description: string
    highlights: string[]
    links: Array<{ href: string; label: string; umamiEvent: string }>
  } | null
}

export interface OfferLike {
  price_brl?: number
  last_checked_at?: string | null
  merchant?: { name?: string | null } | null
}

export interface BuildPriceMeta {
  storeLabel: string | null
  freshnessLabel: string
  isSample: boolean
}

export const HERO_MOAT_PILLARS = [
  {
    code: 'R$/FPS',
    title: 'Ranking imune a loja',
    detail: 'Recalculado todo dia; comissão nunca muda o Rei.',
    href: '/#challengers',
  },
  {
    code: '1:100 mm',
    title: 'Folga física real em CAD',
    detail: 'Comprimento da GPU, altura do cooler e fonte conferidos.',
    href: '/montar',
  },
  {
    code: 'CFM · dBA',
    title: 'Túnel de vento no navegador',
    detail: 'Fluxo de ar, pressão, temperatura e ruído simulados.',
    href: '/airflow',
  },
  {
    code: '±15–20%',
    title: 'Margem de erro declarada',
    detail: 'Modelo público calibrado no Tom’s Hardware.',
    href: '/como-medimos',
  },
] as const

export const PRIMARY_TOOL_CARDS: readonly HomeCardItem[] = [
  {
    href: '/montar',
    eyebrow: '8 slots · CAD + Watts',
    title: 'Montar PC peça por peça em 3D',
    description:
      'Escolha cada componente, confira folga física de GPU e cooler no gabinete em milímetros e acompanhe consumo e FPS em 1080p, 1440p e 4K.',
    cta: 'Abrir montador 3D',
    umamiEvent: 'home-tool-montar',
    visualKey: 'builder-3d',
    metricBadge: '8 peças · mm + W',
  },
  {
    href: '/upgrade',
    eyebrow: 'R$ por +1 FPS',
    title: 'Quanto FPS ganho trocando uma peça?',
    description:
      'Informe seu PC atual e compare trocar GPU, CPU, RAM ou SSD separadamente, com ganho em %, FPS por resolução e custo por frame ganho.',
    cta: 'Simular upgrade',
    umamiEvent: 'home-tool-upgrade',
    visualKey: 'upgrade-delta',
    metricBadge: 'R$ / +1 FPS',
  },
  {
    href: '/pecas',
    eyebrow: '8 categorias',
    title: 'Catálogo de peças e menor oferta',
    description:
      'Compare GPUs, CPUs, placas-mãe, RAM, SSDs, fontes, gabinetes e coolers pelas especificações técnicas e pelo menor preço verificado.',
    cta: 'Explorar catálogo',
    umamiEvent: 'home-tool-pecas',
    visualKey: 'catalog-offers',
    metricBadge: '8 categorias',
  },
] as const

export const SPECIALIZED_TOOL_CARDS: readonly HomeCardItem[] = [
  {
    href: '/airflow',
    eyebrow: 'CFM · Pa · dBA',
    title: 'Simulador de fluxo de ar e ruído',
    description:
      'Teste posições de ventoinha, compare cenários lado a lado e estime pressão, vazão, temperatura e ruído no navegador.',
    cta: 'Abrir túnel de vento',
    umamiEvent: 'home-tool-airflow',
    visualKey: 'airflow-cfd',
    metricBadge: 'CFM · Pa · dBA',
  },
  {
    href: '/vs',
    eyebrow: '1080p · 1440p · 4K',
    title: 'GPU vs. GPU jogo a jogo',
    description:
      'Compare placas de vídeo lado a lado na mesma bancada Ryzen 7 9800X3D de referência para isolar a diferença real.',
    cta: 'Comparar placas',
    umamiEvent: 'home-tool-vs',
    visualKey: 'gpu-vs-gpu',
    metricBadge: '1080p · 1440p · 4K',
  },
  {
    href: '/fonte',
    eyebrow: 'Watts + Folga',
    title: 'Qual fonte meu PC precisa?',
    description:
      'Calcule o consumo em carga por CPU e GPU com margem segura de pico para fontes 80+ Bronze e 80+ Gold.',
    cta: 'Calcular fonte',
    umamiEvent: 'home-tool-fonte',
    visualKey: 'psu-headroom',
    metricBadge: 'Watts + Folga',
  },
  {
    href: '/meu-pc',
    eyebrow: 'WebGL · 1 clique',
    title: 'Detectar meu PC atual',
    description:
      'Identifique a placa de vídeo direto pelo navegador sem instalar nada e receba rotas de upgrade compatíveis.',
    cta: 'Detectar placa',
    umamiEvent: 'home-tool-meu-pc',
    visualKey: 'gpu-detect',
    metricBadge: 'Detecção WebGL',
  },
] as const

export const TRUST_CARDS: readonly HomeCardItem[] = [
  {
    href: '/como-medimos',
    eyebrow: 'Metodologia aberta',
    title: 'FPS com fonte e margem de erro',
    description:
      'Modelo público calibrado no Tom’s Hardware e ComputerBase com banda de ±15–20%. Estimativa nunca é vendida como medição.',
    cta: 'Ler metodologia',
    umamiEvent: 'home-trust-como-medimos',
    visualKey: 'trust-method',
    metricBadge: '±15–20%',
  },
  {
    href: '/dados/fps-por-real-2026-q4',
    eyebrow: 'Dados abertos',
    title: 'Estudo FPS por Real (Q4 2026)',
    description:
      'Tabelas abertas e republicáveis de custo por FPS por faixa no Brasil, com composição completa e CSV para download.',
    cta: 'Baixar dados e CSV',
    umamiEvent: 'home-trust-dados',
    visualKey: 'trust-csv',
    metricBadge: 'CSV aberto',
  },
  {
    href: '/sobre',
    eyebrow: 'Independência',
    title: 'Sobre o Rei do FPS',
    description:
      'Operado pelo SOX Venture Studio. Não somos loja e comissão de afiliado nunca reordena o ranking nem escolhe o Rei.',
    cta: 'Conhecer o projeto',
    umamiEvent: 'home-trust-sobre',
    visualKey: 'trust-editorial',
    metricBadge: 'Ranking isento',
  },
  {
    href: '/enviar-clipe',
    eyebrow: 'Comunidade',
    title: 'Envie um clipe da sua build',
    description:
      'Grave 15 a 30 segundos rodando um jogo do catálogo para aparecer nos comparativos com crédito ao seu perfil.',
    cta: 'Enviar clipe',
    umamiEvent: 'home-trust-clipe',
    visualKey: 'trust-community',
    metricBadge: '15–30s',
  },
] as const

export function getNavItems(flags: {
  gamesEnabled: boolean
  accountsEnabled: boolean
}): NavItem[] {
  const items: NavItem[] = [
    { href: '/#challengers', label: 'Builds', description: 'O Rei de cada faixa de investimento hoje' },
    { href: '/montar', label: 'Montar PC', description: 'Montador 3D peça por peça com folga em mm' },
    { href: '/upgrade', label: 'Upgrade', description: 'Ganho em % e R$/+1 FPS sobre o seu PC atual' },
    { href: '/pecas', label: 'Peças', description: 'Catálogo técnico e menor oferta nas lojas' },
    { href: '/monitor', label: 'Monitores', description: 'Qual resolução e Hz casam com o seu FPS' },
    { href: '/fonte', label: 'Fonte', description: 'Consumo em watts e potência recomendada' },
    { href: '/airflow', label: 'Fluxo de ar', description: 'Túnel de vento 3D, CFM, Pa e ruído em dBA' },
    { href: '/vs', label: 'GPU vs GPU', description: 'Comparativo direto jogo a jogo na mesma bancada' },
  ]
  if (flags.gamesEnabled) {
    items.push({
      href: '/jogos',
      label: 'Jogos',
      umamiEvent: 'nav-jogos',
      badge: 'Steam BR',
      description: 'Menor preço histórico e compatibilidade com as builds do Rei',
    })
  }
  if (flags.accountsEnabled) {
    items.push({
      href: '/minhas-pecas',
      label: 'Minhas peças',
      umamiEvent: 'nav-minhas-pecas',
      description: 'Alertas de queda de preço para as peças do seu plano',
    })
    items.push({
      href: '/conta',
      label: 'Conta',
      umamiEvent: 'nav-conta',
      description: 'Build salva e acesso sem senha',
    })
  }
  return items
}

export function getNavGroups(flags: {
  gamesEnabled: boolean
  accountsEnabled: boolean
}): NavGroup[] {
  const groups: NavGroup[] = [
    {
      id: 'comprar',
      label: 'Builds & Peças',
      href: '/#challengers',
      items: [
        {
          href: '/#challengers',
          label: 'O Rei de cada faixa',
          description: 'Ranking diário do melhor R$/FPS por patamar',
        },
        {
          href: '/melhor-pc-gamer',
          label: 'Melhor PC por orçamento',
          description: 'Faixas de R$ 4 mil a R$ 20 mil com ficha completa',
        },
        {
          href: '/pecas',
          label: 'Catálogo de peças',
          description: 'GPUs, CPUs, placas-mãe, RAM, SSDs, fontes e gabinetes',
        },
      ],
    },
    {
      id: 'montar-upgrade',
      label: 'Montar & Upgrade',
      href: '/montar',
      items: [
        {
          href: '/montar',
          label: 'Montador 3D peça por peça',
          description: 'Gabinete vivo, compatibilidade e watts em tempo real',
        },
        {
          href: '/upgrade',
          label: 'Comparador de Upgrade',
          description: 'Quanto FPS você ganha trocando GPU, CPU, RAM ou SSD',
        },
        {
          href: '/meu-pc',
          label: 'Detectar meu PC atual',
          description: 'Diagnóstico WebGL instantâneo direto no navegador',
        },
        {
          href: '/wizard',
          label: 'Guia por jogos e orçamento',
          description: 'Responda 3 perguntas e receba a build ideal',
        },
      ],
    },
    {
      id: 'simuladores',
      label: 'Laboratório & Telas',
      href: '/airflow',
      items: [
        {
          href: '/airflow',
          label: 'Túnel de vento e ruído',
          description: 'Simule ventoinhas, pressão (Pa), °C e ruído em dBA',
        },
        {
          href: '/monitor',
          label: 'Calculadora de Monitores',
          description: 'Os 6 perfis de Hz e resolução para não desperdiçar GPU',
        },
        {
          href: '/vs',
          label: 'GPU vs. GPU',
          description: 'Duelo lado a lado isolado com Ryzen 7 9800X3D',
        },
        {
          href: '/fonte',
          label: 'Calculadora de Fonte (PSU)',
          description: 'Potência segura com margem para picos transitórios',
        },
      ],
    },
  ]

  if (flags.gamesEnabled) {
    groups.push({
      id: 'jogos',
      label: 'Jogos',
      href: '/jogos',
      badge: 'Steam BR',
      umamiEvent: 'nav-jogos',
      items: [
        {
          href: '/jogos',
          label: 'Promoções Steam BR',
          umamiEvent: 'nav-jogos',
          description: 'Desconto real vs. histórico e preço verdadeiro com DLCs',
        },
        {
          href: '/jogos/ofertas/menor-historico-do-dia',
          label: 'Menor preço na base hoje',
          description: 'Jogos empatados ou abaixo do piso histórico registrado',
        },
        {
          href: '/jogos/ofertas/maiores-quedas-da-semana',
          label: 'Maiores quedas reais',
          description: 'Descontos medidos contra o histórico, não contra preço cheio',
        },
      ],
    })
  }

  if (flags.accountsEnabled) {
    groups.push({
      id: 'conta',
      label: 'Minha Conta',
      href: '/minhas-pecas',
      items: [
        {
          href: '/minhas-pecas',
          label: 'Minhas peças e alertas',
          umamiEvent: 'nav-minhas-pecas',
          description: 'Monitore preço-alvo no catálogo e Radar Telegram',
        },
        {
          href: '/conta',
          label: 'Build salva e login',
          umamiEvent: 'nav-conta',
          description: 'Acesso rápido por Google ou link mágico sem senha',
        },
      ],
    })
  }

  return groups
}

export function getFlaggedHomeModules(flags: {
  gamesEnabled: boolean
  accountsEnabled: boolean
}): HomeFlaggedModules {
  return {
    games: flags.gamesEnabled
      ? {
          href: '/jogos',
          eyebrow: 'Steam BR',
          title: 'Jogos em oferta medidos contra o histórico e contra o seu PC',
          description:
            'Conferimos o menor preço histórico na nossa base, o preço verdadeiro com DLCs essenciais e se o jogo roda nas builds coroadas.',
          highlights: [
            'Piso histórico verificado',
            'Preço real com DLCs essenciais',
            'Compatibilidade com as builds do Rei',
          ],
          links: [
            { href: '/jogos', label: 'Ver jogos em oferta', umamiEvent: 'home-jogos-hub' },
            {
              href: '/jogos/ofertas/menor-historico-do-dia',
              label: 'Menor preço histórico hoje',
              umamiEvent: 'home-jogos-atl',
            },
            {
              href: '/jogos/ofertas/maiores-quedas-da-semana',
              label: 'Maiores quedas da semana',
              umamiEvent: 'home-jogos-drops',
            },
          ],
        }
      : null,
    accounts: flags.accountsEnabled
      ? {
          eyebrow: 'Alertas de preço',
          title: 'Salve sua build e receba aviso quando a peça cair',
          description:
            'Entre sem senha por Google ou link mágico, guarde seu setup atual e monitore o preço-alvo de GPU, CPU ou memória.',
          highlights: [
            'Acesso sem senha',
            'Alertas cruzados com Radar Telegram',
            'Veredicto automático nos jogos',
          ],
          links: [
            { href: '/conta', label: 'Salvar minha build', umamiEvent: 'home-conta' },
            { href: '/minhas-pecas', label: 'Configurar alertas de preço', umamiEvent: 'home-minhas-pecas' },
          ],
        }
      : null,
  }
}

function isSampleMerchant(name: string | null | undefined): boolean {
  if (!name) return true
  const low = name.trim().toLowerCase()
  return low.length === 0 || low.includes('amostra') || low.includes('demo')
}

function formatDateBrShort(iso: string | null | undefined): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
}

export function resolveBuildPriceMeta(
  crownedOrUpdatedAt: string | null | undefined,
  offers: Array<OfferLike | null | undefined>,
): BuildPriceMeta {
  const realOffers = offers.filter(
    (o): o is OfferLike => Boolean(o && o.merchant?.name && !isSampleMerchant(o.merchant.name)),
  )

  if (realOffers.length === 0) {
    return {
      storeLabel: null,
      freshnessLabel: 'preço de amostra',
      isSample: true,
    }
  }

  const stores = [...new Set(realOffers.map((o) => o.merchant!.name!.trim()))]
  const latestChecked = realOffers
    .map((o) => o.last_checked_at)
    .filter((v): v is string => Boolean(v))
    .sort()
    .at(-1)

  const shortDate = formatDateBrShort(latestChecked ?? crownedOrUpdatedAt)
  return {
    storeLabel: stores.length === 1 ? stores[0] : `${stores[0]} + ${stores.length - 1}`,
    freshnessLabel: shortDate ? `conferido em ${shortDate}` : 'oferta ativa',
    isSample: false,
  }
}
