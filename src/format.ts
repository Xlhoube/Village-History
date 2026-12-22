/** Formatação pt-PT: decimais com vírgula, milhares agrupados.
 *  Dinheiro nunca se mostra como float cru (1234.56€): passa sempre
 *  por eur() — arredonda a cêntimos, -0 vira 0, inteiro sem decimais. */
export function eur(n: number): string {
  const cents = Math.round((Number.isFinite(n) ? n : 0) * 100) / 100
  const value = cents === 0 ? 0 : cents // evita "-0€"
  return `${value.toLocaleString('pt-PT', { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })}€`
}
export function num(n: number, digits = 1): string {
  return n.toLocaleString('pt-PT', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}
