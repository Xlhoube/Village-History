// Resumo textual de uma série de gráfico (legenda acessível das Estatísticas):
// quem não vê o gráfico fica com início, fim, mínimo, máximo e tendência.

export interface SeriesPoint {
  label: string
}

const fmt = (value: number, unit: string) => `${Math.round(value).toLocaleString('pt-PT')}${unit}`

/** Ex.: «Residentes: de 14 (01/01) para 23 (31/12); mínimo 12, máximo 25; a subir.» */
export function summarizeSeries<T extends SeriesPoint>(data: readonly T[], key: keyof T & string, name: string, unit = ''): string {
  const points = data.filter((d) => typeof d[key] === 'number' && Number.isFinite(d[key] as number))
  if (points.length === 0) return `${name}: ainda sem dados registados.`
  const values = points.map((d) => d[key] as number)
  const first = values[0]
  const last = values[values.length - 1]
  if (points.length === 1) return `${name}: ${fmt(last, unit)} (${points[0].label}).`
  const min = Math.min(...values)
  const max = Math.max(...values)
  const trend = last > first ? 'a subir' : last < first ? 'a descer' : 'estável'
  return (
    `${name}: de ${fmt(first, unit)} (${points[0].label}) para ${fmt(last, unit)} ` +
    `(${points[points.length - 1].label}); mínimo ${fmt(min, unit)}, máximo ${fmt(max, unit)}; ${trend}.`
  )
}
