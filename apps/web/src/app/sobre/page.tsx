import Link from 'next/link'

export const metadata = {
  title: 'Sobre o Rei do FPS — Quem somos e como funciona',
  description:
    'Comparador brasileiro de PCs gamer por custo por FPS, operado pelo SOX Venture Studio. Método aberto, FPS estimado calibrado em fontes públicas e ranking independente.',
}

const H2 = { fontFamily: 'var(--font-plex), "IBM Plex Sans", sans-serif' }

export default function SobrePage() {
  return (
    <article className="max-w-3xl mx-auto space-y-8" style={{ padding: '40px 16px' }}>
      <header className="pb-6 border-b border-border">
        <h1 className="text-4xl mb-2" style={H2}>
          Sobre o Rei do FPS
        </h1>
        <p className="text-secondary">
          Comparador brasileiro de PCs gamer por custo por FPS — com método aberto.
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="text-2xl" style={H2}>
          O que é
        </h2>
        <p>
          O Rei do FPS é um comparador brasileiro de PCs gamer por custo por FPS: ele testa todas
          as combinações de peças do catálogo, confere compatibilidade e fluxo de ar, e mostra,
          para cada faixa de orçamento, a build que entrega mais FPS por real — com o método aberto
          e a margem de erro de cada número.
        </p>
        <p>
          Não somos uma loja e não vendemos PC. Comissão de afiliado não muda o ranking nem a
          escolha do Rei de cada faixa.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-2xl" style={H2}>
          Quem opera
        </h2>
        <p>
          O Rei do FPS é operado pelo <strong>SOX Venture Studio</strong>. O nome, a definição e o
          operador são os mesmos em todas as superfícies oficiais do projeto (site e canal).
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-2xl" style={H2}>
          Como funciona, em resumo
        </h2>
        <ul className="list-disc pl-6 space-y-1.5 text-secondary">
          <li>
            <strong style={{ color: 'var(--text)' }}>FPS estimado, nunca fingido de medido:</strong>{' '}
            não temos bancada própria. Os FPS são estimativas calculadas pela fórmula{' '}
            <span className="num-mono">anchor_scale</span>, calibrada contra testes públicos do
            Tom&apos;s Hardware e da ComputerBase, e cada número sai com banda de confiança (
            <span className="num-mono">±16%</span> a <span className="num-mono">±22%</span> em
            1080p).
          </li>
          <li>
            <strong style={{ color: 'var(--text)' }}>Custo por FPS:</strong> preço total da build ÷
            FPS médio (média geométrica em Valorant, CS2, Fortnite e GTA V, 1080p).
          </li>
          <li>
            <strong style={{ color: 'var(--text)' }}>Escolha automática:</strong> um programa
            compara todas as combinações do catálogo e coroa, por faixa, a build com mais FPS que
            passe em todas as checagens de compatibilidade e no mínimo de fluxo de ar. Empate de
            FPS: ganha a mais barata. O cálculo roda de novo todos os dias.
          </li>
          <li>
            <strong style={{ color: 'var(--text)' }}>Preço com data:</strong> enquanto os preços
            forem valores de amostra, eles aparecem marcados como amostra. Quando os feeds das
            lojas entrarem, cada oferta mostrará quando foi verificada pela última vez.
          </li>
          <li>
            <strong style={{ color: 'var(--text)' }}>Método completo, fontes e changelog:</strong>{' '}
            <Link href="/como-medimos" style={{ color: 'var(--accent)', textDecoration: 'underline' }}>
              Como medimos
            </Link>
            .
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-2xl" style={H2}>
          Dados republicáveis
        </h2>
        <p>
          Imprensa, criadores e sites podem republicar nossos rankings e tabelas de custo por FPS,
          citando a fonte com link para a página dos dados. A edição vigente dos dados é a{' '}
          <Link
            href="/dados/fps-por-real-2026-q4"
            style={{ color: 'var(--accent)', textDecoration: 'underline' }}
          >
            &quot;FPS por real no Brasil&quot; (Q4/2026)
          </Link>
          , sempre com data de coleta e método.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-2xl" style={H2}>
          Contato
        </h2>
        <p className="text-secondary">
          Suporte e contato geral: usar o canal indicado no rodapé do site.
        </p>
      </section>
    </article>
  )
}
