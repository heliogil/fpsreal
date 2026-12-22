import Link from 'next/link'

export const metadata = {
  title: 'FPS por real no Brasil — 1ª edição (dezembro de 2026) · Rei do FPS',
  description:
    'Dados abertos e republicáveis de custo por FPS por faixa no Brasil (coleta de 21/12/2026). Builds curadas, tabela de GPUs de referência, gráfico e CSV.',
}

const H2 = { fontFamily: 'var(--font-plex), "IBM Plex Sans", sans-serif' }

const TABLE_1A = [
  {
    faixa: 'até R$ 4,5k',
    build: 'Rei até R$ 4,5k',
    slug: 'rei-r3k',
    composicao: 'Ryzen 5 5600 + RTX 3060 12GB + 16GB DDR4-3600',
    preco: 'R$ 3.180',
    fps: 141,
    cpf: 22.52,
    cpfLabel: 'R$ 22,52',
    fpsPer1k: '44,4',
    lacuna: false,
  },
  {
    faixa: 'até R$ 7k',
    build: 'Rei até R$ 7k',
    slug: 'rei-r5k',
    composicao: 'Ryzen 5 5600 + RX 7800 XT + 16GB DDR4-3600',
    preco: 'preço em atualização',
    fps: 246,
    cpf: null,
    cpfLabel: 'indisponível',
    fpsPer1k: '—',
    lacuna: true,
  },
  {
    faixa: 'até R$ 11k',
    build: 'Rei até R$ 11k',
    slug: 'rei-r8k',
    composicao: 'Ryzen 5 7600 + RTX 5070 + 16GB DDR5-6000',
    preco: 'R$ 8.554',
    fps: 293,
    cpf: 29.23,
    cpfLabel: 'R$ 29,23',
    fpsPer1k: '34,2',
    lacuna: false,
  },
  {
    faixa: 'R$ 11k+',
    build: 'Rei dos R$ 11k+',
    slug: 'rei-r12k',
    composicao: 'Ryzen 7 7800X3D + RTX 5070 Ti + 32GB DDR5-6000',
    preco: 'R$ 13.450',
    fps: 353,
    cpf: 38.11,
    cpfLabel: 'R$ 38,11',
    fpsPer1k: '26,2',
    lacuna: false,
  },
  {
    faixa: 'referência',
    build: 'Rei Absoluto',
    slug: 'rei-absoluto',
    composicao: 'Ryzen 7 9800X3D + RTX 5090 + 32GB DDR5-6000',
    preco: 'R$ 53.100',
    fps: 465,
    cpf: 114.3,
    cpfLabel: 'R$ 114,30',
    fpsPer1k: '8,7',
    lacuna: false,
  },
] as const

const TABLE_1B = [
  {
    teto: 'até R$ 7.500',
    composicao: 'Core i5-14600KF + Radeon RX 7600',
    preco: 'R$ 7.165',
    fps: 159,
    cpf: 'R$ 44,95',
    href: '/melhor-pc-gamer/ate-7500',
  },
  {
    teto: 'até R$ 8.500',
    composicao: 'Core i5-14600KF + GeForce RTX 5060',
    preco: 'R$ 8.365',
    fps: 203,
    cpf: 'R$ 41,27',
    href: '/melhor-pc-gamer/ate-8500',
  },
  {
    teto: 'até R$ 11.000',
    composicao: 'Core i5-14600KF + GeForce RTX 5060 Ti 16GB',
    preco: 'R$ 10.760',
    fps: 239,
    cpf: 'R$ 45,00',
    href: '/melhor-pc-gamer/ate-11000',
  },
] as const

const TABLE_2 = [
  { gpu: 'GeForce RTX 3060 12GB', ref: 'rei-r3k (Ryzen 5 5600)', precoGpu: 'não exposto na página', fps: 141, cpf: 'R$ 22,52', fpsPer1k: '44,4' },
  { gpu: 'Radeon RX 7800 XT', ref: 'rei-r5k (Ryzen 5 5600)', precoGpu: 'não exposto na página', fps: 246, cpf: 'indisponível', fpsPer1k: '—' },
  { gpu: 'GeForce RTX 5070', ref: 'rei-r8k (Ryzen 5 7600)', precoGpu: 'não exposto na página', fps: 293, cpf: 'R$ 29,23', fpsPer1k: '34,2' },
  { gpu: 'GeForce RTX 5070 Ti', ref: 'rei-r12k (Ryzen 7 7800X3D)', precoGpu: 'R$ 10.600 — KaBuM! (21/12/2026)', fps: 353, cpf: 'R$ 38,11', fpsPer1k: '26,2' },
  { gpu: 'GeForce RTX 5090', ref: 'rei-absoluto (Ryzen 7 9800X3D)', precoGpu: 'não exposto na página', fps: 465, cpf: 'R$ 114,30', fpsPer1k: '8,7' },
  { gpu: 'Radeon RX 7600', ref: 'faixa até R$ 7.500 (Core i5-14600KF)', precoGpu: 'não exposto na página', fps: 159, cpf: 'R$ 44,95', fpsPer1k: '22,2' },
  { gpu: 'GeForce RTX 5060', ref: 'faixa até R$ 8.500 (Core i5-14600KF)', precoGpu: 'não exposto na página', fps: 203, cpf: 'R$ 41,27', fpsPer1k: '24,2' },
  { gpu: 'GeForce RTX 5060 Ti 16GB', ref: 'faixa até R$ 11.000 (Core i5-14600KF)', precoGpu: 'não exposto na página', fps: 239, cpf: 'R$ 45,00', fpsPer1k: '22,2' },
] as const

const CHART_ROWS = TABLE_1A.filter((r) => !r.lacuna && r.cpf !== null)
const MAX_CPF = Math.max(...CHART_ROWS.map((r) => r.cpf as number))

export default function DadosQ42026Page() {
  return (
    <article className="max-w-4xl mx-auto space-y-10" style={{ padding: '40px 16px' }}>
      <header className="pb-6 border-b border-border space-y-2">
        <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
          Dados abertos · Q4/2026
        </div>
        <h1 className="text-4xl" style={H2}>
          FPS por real no Brasil — 1ª edição
        </h1>
        <p className="text-secondary text-base">
          Edição: <strong>dezembro de 2026</strong> · Data de coleta:{' '}
          <span className="num-mono">21/12/2026</span> · Recorte canônico: builds curadas.
        </p>
        <div className="pt-2 flex flex-wrap gap-3 text-sm">
          <a
            href="/dados/fps-por-real-2026-q4/dados.csv"
            download="fps-por-real-2026-q4.csv"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '8px 14px',
              borderRadius: 8,
              background: 'var(--accent)',
              color: 'var(--accent-ink)',
              fontWeight: 600,
            }}
          >
            Baixar CSV
          </a>
          <Link
            href="/como-medimos"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              padding: '8px 14px',
              borderRadius: 8,
              border: '1px solid var(--line)',
              color: 'var(--text)',
            }}
          >
            Ver método completo
          </Link>
        </div>
      </header>

      {/* Gráfico SVG com crédito embutido (exclui lacuna rei-r5k) */}
      <section className="space-y-3">
        <h2 className="text-2xl" style={H2}>
          Custo por FPS por faixa (builds curadas — menor é melhor)
        </h2>
        <div
          style={{
            background: 'var(--card)',
            border: '1px solid var(--line)',
            borderRadius: 12,
            padding: '20px',
          }}
        >
          <svg
            viewBox="0 0 720 260"
            role="img"
            aria-label="Gráfico de barras de custo por FPS por faixa, edição dezembro de 2026. Rei até R$ 4,5k: R$ 22,52; Rei até R$ 11k: R$ 29,23; Rei dos R$ 11k+: R$ 38,11; Rei Absoluto: R$ 114,30."
            style={{ width: '100%', height: 'auto', display: 'block' }}
          >
            {CHART_ROWS.map((r, idx) => {
              const y = 24 + idx * 48
              const barW = Math.max(8, Math.round(((r.cpf as number) / MAX_CPF) * 390))
              const isBest = idx === 0
              return (
                <g key={r.slug}>
                  <text x="8" y={y + 18} fill="currentColor" fontSize="13" fontWeight="600" style={{ color: 'var(--text)' }}>
                    {r.build}
                  </text>
                  <text x="8" y={y + 34} fill="currentColor" fontSize="11" style={{ color: 'var(--dim2)' }}>
                    {r.faixa} · {r.fps} FPS
                  </text>
                  <rect
                    x="185"
                    y={y + 8}
                    width={barW}
                    height="24"
                    rx="5"
                    fill={isBest ? 'var(--accent)' : 'var(--panel2)'}
                    stroke={isBest ? 'var(--accent)' : 'var(--line)'}
                    strokeWidth="1"
                  />
                  <text
                    x={195 + barW}
                    y={y + 25}
                    fill="currentColor"
                    fontSize="13"
                    fontWeight="600"
                    style={{ color: isBest ? 'var(--accent)' : 'var(--strong)', fontFamily: 'var(--font-mono), monospace' }}
                  >
                    {r.cpfLabel}/FPS
                  </text>
                </g>
              )
            })}
            <line x1="8" y1="224" x2="712" y2="224" stroke="var(--line2)" strokeWidth="1" />
            <text x="8" y="246" fill="currentColor" fontSize="11" style={{ color: 'var(--dim2)' }}>
              Fonte: Rei do FPS (reidofps.com.br), dados de 21/12/2026 · FPS estimado calibrado (1080p) · Faixa até R$ 7k (rei-r5k) omitida por preço em atualização.
            </text>
          </svg>
        </div>
      </section>

      {/* Tabela 1A — Canônica */}
      <section className="space-y-3">
        <h2 className="text-2xl" style={H2}>
          Tabela 1A — Builds curadas por faixa (recorte canônico)
        </h2>
        <p className="text-sm text-secondary">
          Preços = totais exibidos nas páginas das builds na coleta de 21/12/2026. &quot;FPS por
          R$ 1.000&quot; = 1.000 ÷ custo por FPS, calculado desta tabela.
        </p>
        <div className="overflow-x-auto" style={{ border: '1px solid var(--line)', borderRadius: 10 }}>
          <table className="w-full text-sm text-left border-collapse">
            <thead>
              <tr style={{ background: 'var(--card)', borderBottom: '1px solid var(--line)' }}>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Faixa</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Build campeã</th>
                <th className="py-2.5 px-3 font-semibold">CPU + GPU + RAM</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Preço (21/12/2026)</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">FPS médio</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Custo/FPS</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">FPS / R$ 1.000</th>
              </tr>
            </thead>
            <tbody>
              {TABLE_1A.map((r) => (
                <tr key={r.slug} style={{ borderBottom: '1px solid var(--line2)' }}>
                  <td className="py-2.5 px-3 whitespace-nowrap">{r.faixa}</td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <Link href={`/build/${r.slug}`} style={{ color: 'var(--accent)', textDecoration: 'underline' }}>
                      {r.build}
                    </Link>
                    <span className="block text-xs text-secondary num-mono">{r.slug}</span>
                  </td>
                  <td className="py-2.5 px-3 text-secondary">{r.composicao}</td>
                  <td className="py-2.5 px-3 whitespace-nowrap num-mono">{r.preco}</td>
                  <td className="py-2.5 px-3 whitespace-nowrap num-mono">{r.fps}</td>
                  <td
                    className="py-2.5 px-3 whitespace-nowrap num-mono"
                    style={r.lacuna ? { color: 'var(--dim2)' } : { fontWeight: 600, color: 'var(--strong)' }}
                  >
                    {r.cpfLabel}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap num-mono">{r.fpsPer1k}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Tabela 1B — Referência secundária do motor dinâmico */}
      <section className="space-y-3">
        <h2 className="text-2xl" style={H2}>
          Tabela 1B — Faixas dinâmicas do hub (referência secundária)
        </h2>
        <p className="text-sm text-secondary">
          Referência do motor dinâmico (<Link href="/melhor-pc-gamer" style={{ color: 'var(--accent)', textDecoration: 'underline' }}>/melhor-pc-gamer</Link>),
          lido em 21/12/2026. <strong>Não é o recorte canônico</strong> — as campeãs oficiais desta
          edição são as da Tabela 1A.
        </p>
        <div className="overflow-x-auto" style={{ border: '1px solid var(--line)', borderRadius: 10 }}>
          <table className="w-full text-sm text-left border-collapse">
            <thead>
              <tr style={{ background: 'var(--card)', borderBottom: '1px solid var(--line)' }}>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Teto</th>
                <th className="py-2.5 px-3 font-semibold">Build campeã (CPU + GPU)</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Preço total</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">FPS médio</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Custo/FPS</th>
              </tr>
            </thead>
            <tbody>
              {TABLE_1B.map((r) => (
                <tr key={r.href} style={{ borderBottom: '1px solid var(--line2)' }}>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <Link href={r.href} style={{ color: 'var(--accent)', textDecoration: 'underline' }}>
                      {r.teto}
                    </Link>
                  </td>
                  <td className="py-2.5 px-3 text-secondary">{r.composicao}</td>
                  <td className="py-2.5 px-3 whitespace-nowrap num-mono">{r.preco}</td>
                  <td className="py-2.5 px-3 whitespace-nowrap num-mono">{r.fps}</td>
                  <td className="py-2.5 px-3 whitespace-nowrap num-mono">{r.cpf}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Tabela 2 — GPUs por build de referência */}
      <section className="space-y-3">
        <h2 className="text-2xl" style={H2}>
          Tabela 2 — GPUs por custo/FPS da build de referência
        </h2>
        <p className="text-sm text-secondary">
          O site publica FPS e custo/FPS por build (CPU + GPU), não por GPU isolada. Abaixo, o
          desempenho da build de referência de cada placa na coleta de 21/12/2026 (CPU de referência
          da calibração: Ryzen 7 9800X3D, Tom&apos;s Hardware; tipo: estimado calibrado).
        </p>
        <div className="overflow-x-auto" style={{ border: '1px solid var(--line)', borderRadius: 10 }}>
          <table className="w-full text-sm text-left border-collapse">
            <thead>
              <tr style={{ background: 'var(--card)', borderBottom: '1px solid var(--line)' }}>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">GPU</th>
                <th className="py-2.5 px-3 font-semibold">Build de referência</th>
                <th className="py-2.5 px-3 font-semibold">Preço individual da GPU</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">FPS (build)</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Custo/FPS (build)</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">FPS / R$ 1.000</th>
              </tr>
            </thead>
            <tbody>
              {TABLE_2.map((r) => (
                <tr key={r.gpu} style={{ borderBottom: '1px solid var(--line2)' }}>
                  <td className="py-2.5 px-3 whitespace-nowrap font-medium">{r.gpu}</td>
                  <td className="py-2.5 px-3 text-secondary">{r.ref}</td>
                  <td className="py-2.5 px-3 text-secondary">{r.precoGpu}</td>
                  <td className="py-2.5 px-3 whitespace-nowrap num-mono">{r.fps}</td>
                  <td className="py-2.5 px-3 whitespace-nowrap num-mono">{r.cpf}</td>
                  <td className="py-2.5 px-3 whitespace-nowrap num-mono">{r.fpsPer1k}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Parágrafo de método + nota de crédito copiável */}
      <section
        className="space-y-3"
        style={{
          background: 'var(--card)',
          border: '1px solid var(--line)',
          borderRadius: 12,
          padding: '18px 20px',
        }}
      >
        <h2 className="text-xl" style={H2}>
          Método e nota de crédito (copiável)
        </h2>
        <p className="text-sm leading-relaxed text-secondary">
          Os números desta edição são do Rei do FPS (reidofps.com.br), coletados em 21/12/2026. O
          FPS de cada build é uma estimativa calibrada — não uma medição em bancada: a fórmula{' '}
          <span className="num-mono">anchor_scale</span> é calibrada contra o{' '}
          <a
            href="https://www.tomshardware.com/reviews/gpu-hierarchy,4388.html"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: 'var(--accent)', textDecoration: 'underline' }}
          >
            GPU Benchmarks Hierarchy 2026 do Tom&apos;s Hardware
          </a>{' '}
          (bancada Ryzen 7 9800X3D) e o{' '}
          <a
            href="https://www.computerbase.de/artikel/gaming/valorant-unreal-engine-5-benchmark-test.93727/"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: 'var(--accent)', textDecoration: 'underline' }}
          >
            teste de Valorant em Unreal Engine 5 da ComputerBase
          </a>
          . Custo por FPS = preço total da build ÷ FPS médio (média geométrica de Valorant, CS2,
          Fortnite e GTA V em 1080p), com banda de confiança de ±16% a ±22%. Os preços são os
          preços reais das ofertas exibidas no site na data de coleta (21/12/2026) — preço de build
          muda com o mercado, por isso a data faz parte do número.
        </p>
        <p className="text-sm">
          <strong style={{ color: 'var(--strong)' }}>Crédito obrigatório em republicações:</strong>{' '}
          <span className="num-mono">
            Fonte: Rei do FPS (reidofps.com.br), dados de 21/12/2026.
          </span>
        </p>
      </section>
    </article>
  )
}
