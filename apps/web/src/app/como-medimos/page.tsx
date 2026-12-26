import Link from 'next/link'
import { contactEmail } from '@/lib/contact'

// Lê CONTACT_EMAIL em tempo de execução (ver lib/contact.ts).
export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Como medimos — Rei do FPS',
  description:
    'Transparência de método: custo por FPS por faixa, versão e changelog, o que estimamos (FPS), fontes primárias linkadas e o que não fazemos.',
}

const H2_STYLE = { fontFamily: 'var(--font-plex), "IBM Plex Sans", sans-serif' }

const CURATED_ROWS = [
  {
    faixa: 'até R$ 4,5k',
    build: 'Rei até R$ 4,5k',
    slug: 'rei-r3k',
    composicao: 'Ryzen 5 5600 + GeForce RTX 3060 12GB + 16GB DDR4-3600',
    preco: 'R$ 3.180 (amostra)',
    fps: '141 (4 jogos)',
    cpf: 'R$ 22,52/FPS',
    lacuna: false,
  },
  {
    faixa: 'até R$ 7k',
    build: 'Rei até R$ 7k',
    slug: 'rei-r5k',
    composicao: 'Ryzen 5 5600 + Radeon RX 7800 XT + 16GB DDR4-3600',
    preco: 'preço em atualização',
    fps: '246 (4 jogos)',
    cpf: 'indisponível nesta edição',
    lacuna: true,
  },
  {
    faixa: 'até R$ 11k',
    build: 'Rei até R$ 11k',
    slug: 'rei-r8k',
    composicao: 'Ryzen 5 7600 + GeForce RTX 5070 + 16GB DDR5-6000',
    preco: 'R$ 8.554 (amostra)',
    fps: '293 (4 jogos)',
    cpf: 'R$ 29,23/FPS',
    lacuna: false,
  },
  {
    faixa: 'R$ 11k+',
    build: 'Rei dos R$ 11k+',
    slug: 'rei-r12k',
    composicao: 'Ryzen 7 7800X3D + GeForce RTX 5070 Ti + 32GB DDR5-6000',
    preco: 'R$ 13.450 (amostra, com itens já linkados a lojas)',
    fps: '353 (4 jogos)',
    cpf: 'R$ 38,11/FPS',
    lacuna: false,
  },
] as const

export default function ComoMedimosPage() {
  const contact = contactEmail()
  return (
    <article className="max-w-4xl mx-auto space-y-10" style={{ padding: '40px 16px' }}>
      <header className="text-center pb-6 border-b border-border">
        <h1 className="text-4xl mb-3" style={H2_STYLE}>
          Como medimos
        </h1>
        <p className="text-secondary text-lg">
          Transparência total — porque R$ por FPS sem método é chute.
        </p>
      </header>

      {/* §1.1 TL;DR com número-âncora */}
      <section
        aria-label="Resumo do método"
        style={{
          background: 'var(--card)',
          border: '1px solid var(--accent-dim)',
          borderRadius: 12,
          padding: '18px 20px',
        }}
      >
        <p className="text-sm leading-relaxed">
          <strong style={{ color: 'var(--strong)' }}>O número desta edição (dezembro de 2026):</strong>{' '}
          a build de melhor custo por FPS do Rei do FPS hoje é o{' '}
          <Link href="/build/rei-r3k" style={{ color: 'var(--accent)' }}>
            Rei até R$ 4,5k
          </Link>{' '}
          (Ryzen 5 5600 + GeForce RTX 3060 12GB):{' '}
          <strong className="num-mono" style={{ color: 'var(--accent)' }}>
            R$ 22,52 por FPS
          </strong>{' '}
          — R$ 3.180 de build para 141 FPS médios em 1080p. Custo por FPS é o preço total da build
          dividido pelo FPS médio (média geométrica) em Valorant, CS2, Fortnite e GTA V. Os FPS são
          estimativas calibradas em testes públicos (não medimos em bancada própria) e os preços são
          valores de amostra até entrarem os feeds das lojas — método completo, fontes e margens
          nesta página.
        </p>
      </section>

      {/* §1.2 Versão, data e changelog */}
      <section className="space-y-3">
        <h2 className="text-2xl" style={H2_STYLE}>
          Versão do método e desta página
        </h2>
        <p className="text-sm text-secondary">
          <strong style={{ color: 'var(--text)' }}>Versão do método:</strong>{' '}
          <span className="num-mono">v1.1</span> ·{' '}
          <strong style={{ color: 'var(--text)' }}>Última atualização desta página:</strong>{' '}
          <span className="num-mono">26/12/2026</span> ·{' '}
          <strong style={{ color: 'var(--text)' }}>Edição dos dados:</strong> dezembro de 2026
          (recalculada diariamente; os valores exibidos são os do dia do acesso).
        </p>
        <div>
          <h3 className="text-sm font-semibold mb-1.5" style={{ color: 'var(--strong)' }}>
            Changelog
          </h3>
          <ul className="list-disc pl-6 space-y-1 text-sm text-secondary">
            <li>
              <strong className="num-mono">ago/2026</strong> — Calibração do{' '}
              <span className="num-mono">anchor_scale</span> contra o GPU Benchmarks Hierarchy 2026
              do Tom&apos;s Hardware (bancada Ryzen 7 9800X3D, média de 11 jogos em 1080p Ultra) e o
              teste de Valorant em Unreal Engine 5 da ComputerBase.
            </li>
            <li>
              <strong className="num-mono">21/12/2026</strong> — Página passa a exibir versão, data e
              changelog; tabela-resumo de custo por FPS por faixa publicada nesta página; fontes
              primárias linkadas inline.
            </li>
            <li>
              <strong className="num-mono">26/12/2026 (v1.1)</strong> — Estreia do{' '}
              <strong>dataset próprio de calibração multibancada de CPUs</strong>: como nenhuma
              bancada pública única testa todos os processadores populares juntos, passamos a
              normalizar cada CPU pela mesma âncora (Ryzen 7 9800X3D) dentro da própria bancada
              (Tom&apos;s Hardware, ComputerBase, TechSpot/Hardware Unboxed e PCGH) e calibrar a
              equivalência entre bancadas pelas CPUs em comum (tolerância de ±5%). Cada fator ganha
              um grau de confiança — <strong>A</strong> (medição direta contra a âncora),{' '}
              <strong>B</strong> (uma ponte de equivalência ou índice ancorado) e{' '}
              <strong>C</strong> (duas pontes, apenas referência) — e a regra é dura:{' '}
              <strong>processador grau C nunca coroa</strong>. Entram calibrados (A/B) os modelos
              Ryzen 5 5500, Ryzen 7 5700X, Ryzen 7 9700X, Core i5-12400F, Core i5-12600KF e Core
              i5-14400F.
            </li>
          </ul>
        </div>
        <p className="text-xs text-secondary">
          Regra permanente: nenhum número muda sem registro aqui. Mudou o método, a base de jogos ou
          a fonte de calibração, entra uma linha nova no changelog com a data.
        </p>
      </section>

      <section>
        <h2 className="text-2xl mb-3" style={H2_STYLE}>
          1. Preços: o que é real hoje
        </h2>
        <p>
          <strong style={{ color: 'var(--text-mono)' }}>Ainda não temos preço de loja.</strong>{' '}
          Os valores que aparecem no site estão marcados como{' '}
          <span className="num-mono">amostra</span>: servem para mostrar o custo por FPS de
          cada build, não são oferta de venda.
        </p>
        <p className="mt-3">
          Os preços reais vão entrar pelos feeds oficiais dos programas de afiliado das
          lojas — sem raspar site de ninguém. Quando entrarem, cada oferta mostra quando foi
          verificada pela última vez: até 24h é fresca, de 24h a 72h ganha aviso, e passou
          de 72h sem confirmação ela some. Nada de preço fantasma.
        </p>
      </section>

      <section>
        <h2 className="text-2xl mb-3" style={H2_STYLE}>
          2. O que estimamos
        </h2>
        <p>
          <strong style={{ color: 'var(--text-mono)' }}>FPS.</strong> Não temos
          bancada e não rodamos benchmark em casa. A fórmula é{' '}
          <span className="num-mono">anchor_scale</span>:
        </p>
        <p className="num-mono text-sm mt-2 mb-2">
          FPS ≈ o menor entre o limite da placa e o limite do processador
        </p>
        <ul className="list-disc pl-6 mt-2 space-y-1 text-secondary">
          <li>
            <strong>GPU:</strong> calibrada em ago/2026 contra o{' '}
            <a
              href="https://www.tomshardware.com/reviews/gpu-hierarchy,4388.html"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: 'var(--accent)', textDecoration: 'underline' }}
            >
              GPU Benchmarks Hierarchy 2026 do Tom&apos;s Hardware
            </a>{' '}
            — mesma bancada (Ryzen 7 9800X3D) para todas as placas, média de 11 jogos em 1080p
            Ultra.
          </li>
          <li>
            <strong>Jogo:</strong> 6 dos 13 jogos calibrados com medição real — 5 nos gráficos
            por jogo do mesmo{' '}
            <a
              href="https://www.tomshardware.com/reviews/gpu-hierarchy,4388.html"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: 'var(--accent)', textDecoration: 'underline' }}
            >
              Tom&apos;s Hardware
            </a>{' '}
            e o Valorant no{' '}
            <a
              href="https://www.computerbase.de/artikel/gaming/valorant-unreal-engine-5-benchmark-test.93727/"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: 'var(--accent)', textDecoration: 'underline' }}
            >
              teste da ComputerBase já com a Unreal Engine 5
            </a>{' '}
            (16 placas, mesma bancada). Os outros 7 ainda usam um fator estimado, e isso vem marcado
            na fonte de cada número.
          </li>
          <li>
            <strong>CPU:</strong> 11 dos 12 processadores do catálogo calibrados no nosso{' '}
            <strong>dataset multibancada</strong> ancorado no Ryzen 7 9800X3D (
            <a
              href="https://www.tomshardware.com/reviews/cpu-hierarchy,4312.html"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: 'var(--accent)', textDecoration: 'underline' }}
            >
              Tom&apos;s Hardware
            </a>
            ,{' '}
            <a
              href="https://www.computerbase.de/artikel/prozessoren/cpu-test-amd-intel-50-200-euro.92391/seite-2"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: 'var(--accent)', textDecoration: 'underline' }}
            >
              ComputerBase
            </a>{' '}
            e{' '}
            <a
              href="https://www.techspot.com/review/3079-amd-ryzen-am4-5600x-5700x-5800xt-revisit/"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: 'var(--accent)', textDecoration: 'underline' }}
            >
              TechSpot/Hardware Unboxed
            </a>
            , com equivalência medida entre bancadas e graus A/B; grau C não coroa). O único
            restante sem medição pública nas bancadas auditadas segue fora da coroação.
          </li>
        </ul>
        <p className="mt-3">
          <strong>Custo por FPS:</strong> preço total ÷ FPS médio em Valorant, CS2, Fortnite e
          GTA V em 1080p. A média é <strong>geométrica</strong>: cada jogo pesa igual, mesmo os
          eSports que passam das centenas de FPS (é a mesma média que o Tom&apos;s Hardware usa).
        </p>
        <p className="mt-3">
          <strong>Gargalo:</strong> o limite da placa é o desempenho dela no jogo e na
          resolução escolhidos. O limite do processador é o FPS que ele entrega com a placa
          mais rápida do catálogo (é assim que a tabela de CPUs do Tom&apos;s Hardware mede).
          Numa placa de entrada quem limita é a placa — trocar o processador quase não muda o
          número; numa placa topo de linha, o processador passa a pesar.
        </p>
        <p className="mt-3">
          Cada número sai com <strong>banda de confiança</strong>: hoje entre{' '}
          <span className="num-mono">±16%</span> e <span className="num-mono">±22%</span> em
          1080p, mais larga em 1440p e 4K. Quanto mais calibrado o par CPU + GPU + jogo, mais
          estreita a banda. A borda de baixo foi conferida contra o &quot;1% Low&quot; real
          publicado pelo Tom&apos;s Hardware.
        </p>
      </section>

      {/* §1.3 Tabela copiável de custo por FPS por faixa */}
      <section className="space-y-3">
        <h2 className="text-2xl" style={H2_STYLE}>
          Custo por FPS por faixa — tabela-resumo (edição de dezembro de 2026)
        </h2>
        <p className="text-sm text-secondary">
          Builds curadas do Rei (uma por faixa). FPS médio = média geométrica em Valorant, CS2,
          Fortnite e GTA V, 1080p, estimativa calibrada. Preço = total da build, valor de amostra
          (ver seção de preços). Banda de confiança em 1080p: <span className="num-mono">±16%</span>{' '}
          a <span className="num-mono">±22%</span>, conforme o par CPU + GPU.
        </p>
        <div className="overflow-x-auto" style={{ border: '1px solid var(--line)', borderRadius: 10 }}>
          <table className="w-full text-sm text-left border-collapse">
            <thead>
              <tr style={{ background: 'var(--card)', borderBottom: '1px solid var(--line)' }}>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Faixa</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Build campeã</th>
                <th className="py-2.5 px-3 font-semibold">Composição (CPU + GPU + RAM)</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Preço total (status)</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">FPS médio (base)</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Custo por FPS</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Banda (1080p)</th>
              </tr>
            </thead>
            <tbody>
              {CURATED_ROWS.map((row) => (
                <tr key={row.slug} style={{ borderBottom: '1px solid var(--line2)' }}>
                  <td className="py-2.5 px-3 whitespace-nowrap">{row.faixa}</td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <Link href={`/build/${row.slug}`} style={{ color: 'var(--accent)', textDecoration: 'underline' }}>
                      {row.build}
                    </Link>
                    <span className="block text-xs text-secondary num-mono">{row.slug}</span>
                  </td>
                  <td className="py-2.5 px-3 text-secondary">{row.composicao}</td>
                  <td className="py-2.5 px-3 whitespace-nowrap num-mono">{row.preco}</td>
                  <td className="py-2.5 px-3 whitespace-nowrap num-mono">{row.fps}</td>
                  <td
                    className="py-2.5 px-3 whitespace-nowrap num-mono"
                    style={row.lacuna ? { color: 'var(--dim2)' } : { fontWeight: 600, color: 'var(--strong)' }}
                  >
                    {row.cpf}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap num-mono">±16–22%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-secondary">
          CPU de referência da calibração: Ryzen 7 9800X3D (bancada Tom&apos;s Hardware) · Edição:
          dez/2026 (lido em 21/12/2026).{' '}
          <strong style={{ color: 'var(--text)' }}>Linha de referência (fora das faixas):</strong>{' '}
          <Link href="/build/rei-absoluto" style={{ color: 'var(--accent)', textDecoration: 'underline' }}>
            Rei Absoluto
          </Link>{' '}
          — Ryzen 7 9800X3D + GeForce RTX 5090 + 32GB DDR5-6000: R$ 53.100 (amostra), 465 FPS
          médios, <span className="num-mono">R$ 114,30/FPS</span>. É o teto de desempenho, não uma
          recomendação de custo-benefício. Veja a edição republicável em{' '}
          <Link href="/dados/fps-por-real-2026-q4" style={{ color: 'var(--accent)', textDecoration: 'underline' }}>
            Dados — FPS por real no Brasil (dez/2026)
          </Link>
          .
        </p>
      </section>

      {/* §1.5 Base por build consolidada */}
      <section className="space-y-3">
        <h2 className="text-2xl" style={H2_STYLE}>
          Base de jogos por build
        </h2>
        <p>
          Todas as builds curadas exibem FPS nos mesmos 13 jogos (preset alto, 1080p): Valorant,
          Counter-Strike 2, Fortnite, GTA V, Apex Legends, Cyberpunk 2077, Elden Ring, Hogwarts
          Legacy, League of Legends, Minecraft, Red Dead Redemption 2, The Sims 4 e Warzone.
        </p>
        <p>
          O custo por FPS usa só 4 deles — <strong>Valorant, CS2, Fortnite e GTA V</strong> — em
          média geométrica (cada jogo pesa igual).
        </p>
        <p className="text-secondary">
          Da calibração de 13 jogos: 6 têm medição real nas fontes primárias (5 nos gráficos por
          jogo do Tom&apos;s Hardware + Valorant na ComputerBase) e 7 usam fator estimado, marcado
          na fonte de cada número. Dos 12 processadores do catálogo, 11 têm fator calibrado (grau A
          ou B) no dataset multibancada ancorado no Ryzen 7 9800X3D, e 1 segue sem medição fora da
          coroação.
        </p>
        <div className="overflow-x-auto" style={{ border: '1px solid var(--line)', borderRadius: 10 }}>
          <table className="w-full text-sm text-left border-collapse">
            <thead>
              <tr style={{ background: 'var(--card)', borderBottom: '1px solid var(--line)' }}>
                <th className="py-2 px-3 font-semibold">Build</th>
                <th className="py-2 px-3 font-semibold whitespace-nowrap">Jogos exibidos</th>
                <th className="py-2 px-3 font-semibold">Jogos no custo/FPS</th>
                <th className="py-2 px-3 font-semibold">Medição real × fator estimado</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="py-2 px-3 num-mono text-xs">
                  rei-r3k · rei-r5k · rei-r8k · rei-r12k · rei-absoluto
                </td>
                <td className="py-2 px-3 num-mono whitespace-nowrap">13</td>
                <td className="py-2 px-3">4 (Valorant, CS2, Fortnite, GTA V)</td>
                <td className="py-2 px-3 text-secondary">
                  6 medidos × 7 estimados (regra global de calibração; marcação jogo a jogo fica na
                  fonte de cada número)
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* §1.6 H2s em forma de pergunta */}
      <section className="space-y-2">
        <h2 className="text-2xl" style={H2_STYLE}>
          Como o Rei do FPS calcula custo por FPS?
        </h2>
        <p>
          Custo por FPS = preço total da build ÷ FPS médio. O FPS médio é a média geométrica em
          Valorant, CS2, Fortnite e GTA V (1080p), estimada pela fórmula{' '}
          <span className="num-mono">anchor_scale</span> calibrada em testes públicos. Quanto menor
          o R$/FPS, mais quadro por real a build entrega.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-2xl" style={H2_STYLE}>
          Os FPS do Rei do FPS são medidos ou estimados?
        </h2>
        <p>
          Estimados — e rotulados como estimativa em cada número. Não temos bancada própria:
          calibramos contra medições públicas do Tom&apos;s Hardware e da ComputerBase, com banda de
          confiança de <span className="num-mono">±16%</span> a{' '}
          <span className="num-mono">±22%</span> em 1080p. Nunca dizemos &quot;testamos&quot;
          quando estimamos.
        </p>
      </section>

      <section>
        <h2 className="text-2xl mb-3" style={H2_STYLE}>
          3. O que não fazemos
        </h2>
        <ul className="list-disc pl-6 space-y-1 text-secondary">
          <li>Não temos bancada de testes própria.</li>
          <li>Não usamos API paga de FPS de terceiros (ainda).</li>
          <li>Não inventamos número quando não há referência — a peça fica &quot;em análise&quot;.</li>
          <li>Não dizemos &quot;testamos&quot; quando na verdade estimamos.</li>
          <li>Não deixamos comissão de afiliado mexer no ranking.</li>
          <li>Anúncios e conteúdo patrocinado aparecem sempre marcados e nunca mudam o ranking nem a escolha do Rei.</li>
        </ul>
      </section>

      <section>
        <h2 className="text-2xl mb-3" style={H2_STYLE}>
          4. Airflow
        </h2>
        <p>
          Modelo de zonas — o gabinete é dividido em zonas (entrada, GPU, CPU, saída) e o
          score <span className="num-mono">0–100</span> vem de fluxo de ar estimado, não
          medido. <span style={{ color: 'var(--accent-orange)' }}>apertado</span> e{' '}
          <span style={{ color: 'var(--accent-red)' }}>crítico</span> são sinais, não
          sentença: o gabinete pode ficar bem com ventoinhas extras.
        </p>
        <p className="mt-3">
          Quando a ficha de cada ventoinha existe, o fluxo é a soma delas, uma a uma. Entrar
          muito mais ar do que sai rende menos: acima de <span className="num-mono">3×</span> a
          saída, o ar a mais conta só metade, porque boa parte escapa pelas frestas sem passar
          pelas peças. É uma regra nossa, não uma medição.
        </p>
      </section>

      <section>
        <h2 className="text-2xl mb-3" style={H2_STYLE}>
          5. Como o Rei de cada faixa é escolhido
        </h2>
        <p>
          Não é escolha à mão. Um programa testa <strong>todas</strong> as combinações de peças do
          catálogo e coroa, em cada faixa (até R$ 4,5k, até R$ 7k, até R$ 11k e R$ 11k+), a build com{' '}
          <strong>mais FPS médio em 1080p</strong> que caiba no teto. Para entrar ela tem de:
        </p>
        <ul className="list-disc pl-6 space-y-1 text-secondary mt-2">
          <li>passar em todas as checagens de compatibilidade da página, sem nenhum aviso;</li>
          <li>ter fluxo de ar de pelo menos <span className="num-mono">70</span> no mesmo modelo do visualizador;</li>
          <li>usar só processadores com FPS calibrado em fonte pública (sem palpite);</li>
          <li>em empate de FPS, ganha a mais barata.</li>
        </ul>
        <p className="mt-2">
          O cálculo roda de novo todos os dias com os preços do momento — se uma peça baixar, o Rei
          pode mudar. Se nenhuma build passar numa faixa, o Rei anterior fica. O custo por FPS
          continua a ser a régua que compara as faixas entre si.
        </p>
      </section>

      <footer className="pt-6 border-t border-border text-sm text-secondary">
        <p>
          A Harpia observa.{' '}
          {contact ? (
            <>
              Achou um número que parece errado?{' '}
              <a href={`mailto:${contact}`} style={{ color: 'var(--accent-gold)' }}>
                Avisa a gente
              </a>
              .
            </>
          ) : (
            <>Ainda em calibração — com tráfego real, a ideia é abrir envio de FPS medido por quem joga.</>
          )}
        </p>
      </footer>
    </article>
  )
}