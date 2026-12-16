'use client'

import { useState } from 'react'

const GAMES: [string, string][] = [
  ['cs2', 'Counter-Strike 2'],
  ['valorant', 'Valorant'],
  ['fortnite', 'Fortnite'],
  ['apex-legends', 'Apex Legends'],
  ['call-of-duty-warzone', 'COD: Warzone'],
  ['gta-v', 'Grand Theft Auto V'],
  ['cyberpunk-2077', 'Cyberpunk 2077'],
  ['elden-ring', 'Elden Ring'],
  ['hogwarts-legacy', 'Hogwarts Legacy'],
  ['rdr2', 'Red Dead Redemption 2'],
  ['league-of-legends', 'League of Legends'],
  ['minecraft', 'Minecraft'],
  ['the-sims-4', 'The Sims 4'],
]

export default function ClipSubmitForm() {
  const [videoUrl, setVideoUrl] = useState('')
  const [gameSlug, setGameSlug] = useState('cs2')
  const [cpuName, setCpuName] = useState('')
  const [gpuName, setGpuName] = useState('')
  const [resolution, setResolution] = useState<'1080p' | '1440p' | '4k'>('1080p')
  const [avgFps, setAvgFps] = useState('')
  const [handle, setHandle] = useState('')
  const [licenseGranted, setLicenseGranted] = useState(false)
  const [website, setWebsite] = useState('') // honeypot
  const [status, setStatus] = useState<'idle' | 'sending' | 'ok' | 'err'>('idle')
  const [errMsg, setErrMsg] = useState('')

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!licenseGranted) return
    setStatus('sending')
    setErrMsg('')
    try {
      const apiBase = process.env.NEXT_PUBLIC_API_BASE || '/api'
      const r = await fetch(`${apiBase}/clips/submit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          video_url: videoUrl.trim(),
          game_slug: gameSlug,
          cpu_name: cpuName.trim(),
          gpu_name: gpuName.trim(),
          resolution,
          avg_fps: avgFps ? Number(avgFps) : undefined,
          handle: handle.trim(),
          license_granted: licenseGranted,
          website: website || undefined,
        }),
      })
      if (!r.ok) {
        setStatus('err')
        setErrMsg('Confira o link (use https://) e os campos obrigatórios.')
        return
      }
      setStatus('ok')
      setVideoUrl('')
      setAvgFps('')
    } catch {
      setStatus('err')
      setErrMsg('Não foi possível enviar agora. Tente novamente em instantes.')
    }
  }

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '9px 11px',
    borderRadius: 8,
    background: 'var(--bg)',
    color: 'var(--text)',
    border: '1px solid var(--line)',
    fontSize: 13.5,
  }

  if (status === 'ok') {
    return (
      <div className="card text-center" style={{ padding: 28 }}>
        <div className="text-lg font-semibold mb-2" style={{ color: 'var(--fresh)' }}>
          Clipe recebido!
        </div>
        <p className="text-sm text-secondary mb-4">
          Obrigado por fortalecer o projeto. Quando seu clipe entrar em algum comparativo ou análise
          do Rei do FPS, colocaremos seu <strong>{handle}</strong> na tela e na descrição.
        </p>
        <button
          type="button"
          onClick={() => setStatus('idle')}
          className="text-xs px-4 py-2 rounded"
          style={{ border: '1px solid var(--line)', cursor: 'pointer' }}
        >
          Enviar outro clipe
        </button>
      </div>
    )
  }

  return (
    <form onSubmit={onSubmit} className="card" style={{ display: 'grid', gap: 14, padding: 20 }}>
      {/* honeypot invisível */}
      <input
        type="text"
        name="website"
        value={website}
        onChange={(e) => setWebsite(e.target.value)}
        tabIndex={-1}
        autoComplete="off"
        style={{ position: 'absolute', left: '-9999px', width: 1, height: 1 }}
        aria-hidden="true"
      />

      <label className="text-xs text-secondary block">
        Link do vídeo (YouTube Não Listado, Google Drive ou Streamable) *
        <input
          type="url"
          required
          value={videoUrl}
          onChange={(e) => setVideoUrl(e.target.value)}
          placeholder="https://www.youtube.com/watch?v=..."
          style={{ ...inputStyle, marginTop: 4 }}
        />
      </label>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="text-xs text-secondary block">
          Jogo *
          <select
            value={gameSlug}
            onChange={(e) => setGameSlug(e.target.value)}
            style={{ ...inputStyle, marginTop: 4 }}
          >
            {GAMES.map(([slug, label]) => (
              <option key={slug} value={slug}>{label}</option>
            ))}
          </select>
        </label>

        <label className="text-xs text-secondary block">
          Resolução *
          <select
            value={resolution}
            onChange={(e) => setResolution(e.target.value as '1080p' | '1440p' | '4k')}
            style={{ ...inputStyle, marginTop: 4 }}
          >
            <option value="1080p">1080p (Full HD)</option>
            <option value="1440p">1440p (Quad HD)</option>
            <option value="4k">4K (UHD)</option>
          </select>
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="text-xs text-secondary block">
          Processador (CPU) *
          <input
            type="text"
            required
            value={cpuName}
            onChange={(e) => setCpuName(e.target.value)}
            placeholder="Ex: Ryzen 5 5600"
            style={{ ...inputStyle, marginTop: 4 }}
          />
        </label>

        <label className="text-xs text-secondary block">
          Placa de vídeo (GPU) *
          <input
            type="text"
            required
            value={gpuName}
            onChange={(e) => setGpuName(e.target.value)}
            placeholder="Ex: RTX 4060 8GB"
            style={{ ...inputStyle, marginTop: 4 }}
          />
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="text-xs text-secondary block">
          FPS médio observado (opcional)
          <input
            type="number"
            min={1}
            max={1000}
            value={avgFps}
            onChange={(e) => setAvgFps(e.target.value)}
            placeholder="Ex: 165"
            style={{ ...inputStyle, marginTop: 4 }}
          />
        </label>

        <label className="text-xs text-secondary block">
          Seu @arroba para crédito *
          <input
            type="text"
            required
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            placeholder="Ex: @seuperfil"
            style={{ ...inputStyle, marginTop: 4 }}
          />
        </label>
      </div>

      <label className="flex items-start gap-2.5 text-xs text-secondary cursor-pointer">
        <input
          type="checkbox"
          required
          checked={licenseGranted}
          onChange={(e) => setLicenseGranted(e.target.checked)}
          style={{ marginTop: 3 }}
        />
        <span>
          Autorizo o <strong>Rei do FPS</strong> a utilizar gratuitamente este clipe (sem música
          protegida) nos vídeos, comparativos e redes do projeto, exibindo crédito ao meu{' '}
          <code>@arroba</code>.
        </span>
      </label>

      {status === 'err' && (
        <div className="text-xs" style={{ color: 'var(--warn)' }}>{errMsg}</div>
      )}

      <button
        type="submit"
        disabled={status === 'sending' || !licenseGranted}
        className="py-2.5 px-5 rounded-lg text-sm font-semibold"
        style={{
          background: 'var(--accent)',
          color: 'var(--accent-ink)',
          cursor: status === 'sending' || !licenseGranted ? 'not-allowed' : 'pointer',
          opacity: status === 'sending' || !licenseGranted ? 0.6 : 1,
        }}
      >
        {status === 'sending' ? 'Enviando…' : 'Enviar clipe para análise'}
      </button>
    </form>
  )
}
