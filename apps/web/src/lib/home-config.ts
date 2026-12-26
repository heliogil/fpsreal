/**
 * Configuração estruturada da Página Inicial e Navegação do Rei do FPS.
 *
 * Mantém em um único módulo puro (testável via node:test):
 * - Navegação principal e itens condicionais atrás de feature flags
 * - Cards de ferramentas e camada de confiança com copy direta e lastreada
 * - Formatação de loja + selo de frescor para preços das builds na home
 */

export interface NavItem {
  href: string
  label: string
  umamiEvent?: string
  badge?: string
}

export interface HomeCardItem {
  href: string
  eyebrow: string
  title: string
  description: string
  cta: string
  umamiEvent: string
}

export interface HomeFlaggedModules {
  games: {
    href: string
    eyebrow: string
    title: string
    description: string
    links: Array<{ href: string; label: string; umamiEvent: string }>
  } | null
  accounts: {
    eyebrow: string
    title: string
    description: string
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

export const PRIMARY_TOOL_CARDS: readonly HomeCardItem[] = [
  {
    href: '/montar',
    eyebrow: 'System Builder 3D',
    title: 'Montar PC peça por peça',
    description:
      'Escolha cada componente, confira folga física de GPU e cooler no gabinete e veja o FPS estimado em 1080p, 1440p e 4K.',
    cta: 'Abrir montador 3D',
    umamiEvent: 'home-tool-montar',
  },
  {
    href: '/upgrade',
    eyebrow: 'Comparador de Upgrade',
    title: 'Quanto FPS ganho trocando uma peça?',
    description:
      'Informe seu PC atual e compare trocar GPU, CPU, RAM ou SSD separadamente, com ganho estimado em FPS (1080p, 1440p e 4K).',
    cta: 'Simular upgrade',
    umamiEvent: 'home-tool-upgrade',
  },
  {
    href: '/pecas',
    eyebrow: 'Catálogo completo',
    title: 'Explorar peças e menor oferta',
    description:
      'Compare GPUs, CPUs, placas-mãe, RAM, SSDs, fontes, gabinetes e coolers pelas specs técnicas e pelo menor preço nas lojas.',
    cta: 'Ver catálogo de peças',
    umamiEvent: 'home-tool-pecas',
  },
] as const

export const SPECIALIZED_TOOL_CARDS: readonly HomeCardItem[] = [
  {
    href: '/airflow',
    eyebrow: 'Túnel de vento 2D · WebGPU',
    title: 'Simulador de Fluxo de Ar',
    description:
      'Teste posições de ventoinha, compare Cenário A vs. B e estime pressão (Pa), vazão (CFM) e ruído (dBA) no navegador.',
    cta: 'Abrir túnel de vento',
    umamiEvent: 'home-tool-airflow',
  },
  {
    href: '/fonte',
    eyebrow: 'Calculadora de PSU',
    title: 'Qual fonte meu PC precisa?',
    description:
      'Calcule o consumo em carga por CPU e GPU e veja a potência recomendada para fontes 80+ Bronze vs. 80+ Gold.',
    cta: 'Calcular fonte',
    umamiEvent: 'home-tool-fonte',
  },
  {
    href: '/vs',
    eyebrow: 'Comparativo direto',
    title: 'GPU vs. GPU jogo a jogo',
    description:
      'Compare placas de vídeo lado a lado usando o mesmo Ryzen 7 9800X3D de referência para isolar a diferença real.',
    cta: 'Comparar GPUs',
    umamiEvent: 'home-tool-vs',
  },
  {
    href: '/meu-pc',
    eyebrow: 'Diagnóstico rápido',
    title: 'Meu PC atual',
    description:
      'Detecte a placa de vídeo direto do navegador e veja sugestões de upgrade com ganho estimado por resolução.',
    cta: 'Analisar meu PC',
    umamiEvent: 'home-tool-meu-pc',
  },
] as const

export const TRUST_CARDS: readonly HomeCardItem[] = [
  {
    href: '/como-medimos',
    eyebrow: 'Metodologia aberta',
    title: 'FPS com fonte e margem de erro',
    description:
      'Usamos anchor+scale calibrado no Tom’s Hardware e ComputerBase, com banda de confiança (±15–20%). Estimativa nunca é vendida como medição.',
    cta: 'Ler como medimos',
    umamiEvent: 'home-trust-como-medimos',
  },
  {
    href: '/sobre',
    eyebrow: 'Independência editorial',
    title: 'Sobre o Rei do FPS',
    description:
      'Operado pelo SOX Venture Studio. Não somos loja e comissão de afiliado nunca reordena o ranking nem escolhe o Rei.',
    cta: 'Quem opera o projeto',
    umamiEvent: 'home-trust-sobre',
  },
  {
    href: '/dados/fps-por-real-2026-q4',
    eyebrow: 'Dados abertos · CSV',
    title: 'Estudo FPS por Real (Q4 2026)',
    description:
      'Tabelas abertas e republicáveis de custo por FPS por faixa no Brasil, com composição das builds e CSV para download.',
    cta: 'Abrir dados e CSV',
    umamiEvent: 'home-trust-dados',
  },
  {
    href: '/enviar-clipe',
    eyebrow: 'Comunidade',
    title: 'Envie um clipe da sua build',
    description:
      'Tem um clipe de 15–30s rodando algum jogo do catálogo? Envie para aparecer nos comparativos com crédito ao seu @arroba.',
    cta: 'Enviar clipe',
    umamiEvent: 'home-trust-clipe',
  },
] as const

export function getNavItems(flags: {
  gamesEnabled: boolean
  accountsEnabled: boolean
}): NavItem[] {
  const items: NavItem[] = [
    { href: '/#challengers', label: 'Builds' },
    { href: '/montar', label: 'Montar PC' },
    { href: '/upgrade', label: 'Upgrade' },
    { href: '/pecas', label: 'Peças' },
    { href: '/monitor', label: 'Monitor' },
    { href: '/fonte', label: 'Fonte' },
    { href: '/airflow', label: 'Fluxo de ar' },
    { href: '/vs', label: 'GPU vs GPU' },
  ]
  if (flags.gamesEnabled) {
    items.push({ href: '/jogos', label: 'Jogos', umamiEvent: 'nav-jogos', badge: 'Steam BR' })
  }
  if (flags.accountsEnabled) {
    items.push({ href: '/minhas-pecas', label: 'Minhas peças', umamiEvent: 'nav-minhas-pecas' })
    items.push({ href: '/conta', label: 'Conta', umamiEvent: 'nav-conta' })
  }
  return items
}

export function getFlaggedHomeModules(flags: {
  gamesEnabled: boolean
  accountsEnabled: boolean
}): HomeFlaggedModules {
  return {
    games: flags.gamesEnabled
      ? {
          href: '/jogos',
          eyebrow: 'Vertical de Jogos · Steam BR',
          title: 'Ofertas medidas contra o histórico — e contra o seu PC',
          description:
            'Veja o menor preço histórico na Steam BR, o desconto real contra a referência do banco, o preço verdadeiro com DLCs essenciais e se o jogo roda nas builds do Rei.',
          links: [
            { href: '/jogos', label: 'Explorar jogos em oferta', umamiEvent: 'home-jogos-hub' },
            {
              href: '/jogos/ofertas/menor-historico-do-dia',
              label: 'Menor na nossa base hoje',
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
          eyebrow: 'Conta & Alertas de Queda',
          title: 'Salve sua build e monitore o preço-alvo das peças',
          description:
            'Entre sem senha (Google ou link mágico), guarde seu PC atual e receba alertas quando a GPU, CPU ou memória cair abaixo do valor que você definiu.',
          links: [
            { href: '/conta', label: 'Minha conta e build salva', umamiEvent: 'home-conta' },
            { href: '/minhas-pecas', label: 'Minhas peças e alertas', umamiEvent: 'home-minhas-pecas' },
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

/**
 * Resolve nome da loja e selo de frescor para o card de build na home.
 * Nunca inventa loja ou data: se não houver oferta real, declara "preço de amostra".
 */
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
  const storeLabel =
    stores.length === 1 ? stores[0] : `${stores[0]} + ${stores.length - 1}`

  const latestChecked = realOffers
    .map((o) => o.last_checked_at)
    .filter((v): v is string => Boolean(v))
    .sort()
    .at(-1)

  const shortDate = formatDateBrShort(latestChecked ?? crownedOrUpdatedAt)
  return {
    storeLabel,
    freshnessLabel: shortDate ? `conferido em ${shortDate}` : 'oferta ativa',
    isSample: false,
  }
}
