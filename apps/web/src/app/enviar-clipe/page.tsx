import ClipSubmitForm from '@/components/ClipSubmitForm'

export const metadata = {
  title: 'Enviar clipe da sua build — Rei do FPS',
  description:
    'Mande um clipe curto (15–30s) do seu PC rodando um jogo para aparecer nos comparativos do Rei do FPS com crédito ao seu @arroba.',
}

export default function EnviarClipePage() {
  return (
    <div className="max-w-2xl mx-auto py-10 px-4">
      <div className="text-center mb-8">
        <h1
          className="text-3xl md:text-4xl mb-2"
          style={{ fontFamily: 'var(--font-plex), "IBM Plex Sans", sans-serif' }}
        >
          Envie um clipe da sua build
        </h1>
        <p className="text-sm text-secondary">
          Tem um clipe de 15–30s rodando algum jogo do catálogo (sem música protegida e, de
          preferência, com contador de FPS na tela)? Envie o link abaixo para aparecer nos nossos
          vídeos e análises com seu <strong>@arroba</strong> na tela.
        </p>
      </div>

      <ClipSubmitForm />
    </div>
  )
}
