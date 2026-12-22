export default function FpsValue({
  fps,
  res = '1080p',
  size = 'md',
}: {
  fps: number | null | undefined
  res?: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const fontSize = size === 'lg' ? 28 : size === 'sm' ? 13 : 16
  const badgeSize = size === 'lg' ? 11.5 : 10
  return (
    <span className="mono" style={{ display: 'inline-flex', alignItems: 'baseline', gap: 6 }}>
      <span style={{ fontSize, fontWeight: 600, color: 'var(--strong)' }}>
        {fps !== null && fps !== undefined && Number.isFinite(fps) && fps > 0 ? Math.round(fps) : '—'}
      </span>
      <span style={{ fontSize: badgeSize, color: 'var(--dim)' }}>FPS · {res.toUpperCase()}</span>
    </span>
  )
}
