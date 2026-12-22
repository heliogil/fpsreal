export const dynamic = 'force-static'

const CSV_ROWS = [
  ['tabela', 'faixa', 'build', 'slug', 'composicao', 'preco_brl_2026_12_21', 'fps_medio_4_jogos_1080p', 'custo_por_fps_brl', 'fps_por_1000_brl', 'tipo_fps', 'origem'],
  ['1A_curadas', 'ate R$ 4,5k', 'Rei ate R$ 4,5k', 'rei-r3k', 'Ryzen 5 5600 + RTX 3060 12GB + 16GB DDR4-3600', '3180', '141', '22.52', '44.4', 'estimado_calibrado', 'https://reidofps.com.br/build/rei-r3k'],
  ['1A_curadas', 'ate R$ 7k', 'Rei ate R$ 7k', 'rei-r5k', 'Ryzen 5 5600 + RX 7800 XT + 16GB DDR4-3600', '', '246', '', '', 'estimado_calibrado', 'https://reidofps.com.br/build/rei-r5k'],
  ['1A_curadas', 'ate R$ 11k', 'Rei ate R$ 11k', 'rei-r8k', 'Ryzen 5 7600 + RTX 5070 + 16GB DDR5-6000', '8554', '293', '29.23', '34.2', 'estimado_calibrado', 'https://reidofps.com.br/build/rei-r8k'],
  ['1A_curadas', 'R$ 11k+', 'Rei dos R$ 11k+', 'rei-r12k', 'Ryzen 7 7800X3D + RTX 5070 Ti + 32GB DDR5-6000', '13450', '353', '38.11', '26.2', 'estimado_calibrado', 'https://reidofps.com.br/build/rei-r12k'],
  ['1A_curadas', 'referencia', 'Rei Absoluto', 'rei-absoluto', 'Ryzen 7 9800X3D + RTX 5090 + 32GB DDR5-6000', '53100', '465', '114.30', '8.7', 'estimado_calibrado', 'https://reidofps.com.br/build/rei-absoluto'],
  ['1B_dinamicas_ref', 'ate R$ 7.500', 'Faixa dinamica', 'ate-7500', 'Core i5-14600KF + Radeon RX 7600', '7165', '159', '44.95', '22.2', 'estimado_calibrado', 'https://reidofps.com.br/melhor-pc-gamer/ate-7500'],
  ['1B_dinamicas_ref', 'ate R$ 8.500', 'Faixa dinamica', 'ate-8500', 'Core i5-14600KF + GeForce RTX 5060', '8365', '203', '41.27', '24.2', 'estimado_calibrado', 'https://reidofps.com.br/melhor-pc-gamer/ate-8500'],
  ['1B_dinamicas_ref', 'ate R$ 11.000', 'Faixa dinamica', 'ate-11000', 'Core i5-14600KF + GeForce RTX 5060 Ti 16GB', '10760', '239', '45.00', '22.2', 'estimado_calibrado', 'https://reidofps.com.br/melhor-pc-gamer/ate-11000'],
]

const escapeCell = (v: string) =>
  /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v

export function GET() {
  const csv = '\uFEFF' + CSV_ROWS.map((row) => row.map(escapeCell).join(',')).join('\n') + '\n'
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="fps-por-real-2026-q4.csv"',
      'Cache-Control': 'public, max-age=86400',
    },
  })
}
