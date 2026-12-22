/** Formatação pt-PT: decimais com vírgula, milhares com ponto/espaço. */
export function eur(n: number): string {
  return `${n.toLocaleString('pt-PT', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}€`
}
export function num(n: number, digits = 1): string {
  return n.toLocaleString('pt-PT', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}
