// Governo Local — a Junta de Freguesia da aldeia.
// Substitui a antiga "Mão do Destino": já não há intervenções mágicas.
// Os habitantes apresentam pedidos (casa, serviço, obras, subsídio, ajuda,
// festa) e quem observa decide como Junta: aprovar custa orçamento,
// rejeitar é grátis mas tem consequências sociais. Limites anti-abuso:
// uma proposta de cada vez, prazo para responder, orçamento finito com
// dotação mensal, e nunca se força destino pessoal (casamentos, mortes).
import type { GovernmentState, Resident, TaxReport, WorldState } from '../types/simulation'
import { shiftMood } from '../agents/personality'

export const POINTS_TO_EUROS = 250
export const TAX_RATE_MIN = 0.05
export const TAX_RATE_MAX = 0.15
export const TAX_RATE_DEFAULT = 0.08
/** Mínimo isento: só o excedente acima disto é tributado. */
export const TAX_RESIDENT_ALLOWANCE = 900
export const TAX_SERVICE_ALLOWANCE = 900
const TAX_RESIDENT_CAP = 70
const TAX_SERVICE_CAP = 90
const TAX_RESIDENT_FLOOR = 350
const TAX_SERVICE_FLOOR = 400
export const BUDGET_CAP = 5000
const EXEMPT_SERVICE_TYPES = new Set(['escola', 'centro_saude', 'igreja', 'agua', 'luz'])

const round2 = (n: number) => Math.round(n * 100) / 100
export function clampTaxRate(rate: number): number {
  if (!Number.isFinite(rate)) return TAX_RATE_DEFAULT
  return Math.min(TAX_RATE_MAX, Math.max(TAX_RATE_MIN, Math.round(rate * 100) / 100))
}
/** Satisfação alvo com a taxa: 5% agrada, 15% pesa. */
export function taxSatisfactionTarget(rate: number): number {
  return Math.round(78 - (clampTaxRate(rate) - TAX_RATE_MIN) * 260)
}

/** Presidente da Junta; se ainda não houve eleição, preside interinamente
 *  o adulto mais velho (registado para a UI mostrar sempre um rosto). */
export const PRESIDENT_LABEL = 'Presidente da Junta'

/** Id do presidente, sem mutar o estado: eleito válido, ou interino
 *  (adulto mais velho) enquanto não houve eleição. Fonte única para
 *  lista, ficha, mapa e Governo mostrarem sempre a mesma pessoa. */
export function juntaPresidentIdOf(state: WorldState): string | null {
  const elected = state.residents.find((r) => r.id === state.juntaPresidentId && r.alive && !r.emigrated)
  if (elected) return elected.id
  const adults = state.residents.filter((r) => r.alive && !r.emigrated && r.age >= 25 && !r.isClergy)
  if (adults.length === 0) return null
  return [...adults].sort((a, b) => b.age - a.age || a.id.localeCompare(b.id))[0].id
}

export function isJuntaPresident(state: WorldState, residentId: string): boolean {
  return juntaPresidentIdOf(state) === residentId
}

export function juntaPresident(state: WorldState): Resident | null {
  const id = juntaPresidentIdOf(state)
  if (!id) return null
  state.juntaPresidentId = id
  return state.residents.find((r) => r.id === id) ?? null
}

/** Garante o estado do Governo Local, migrando saves antigos:
 *  cada ponto antigo da Mão do Destino vale 250€ de orçamento inicial. */
export function ensureGovernment(state: WorldState): GovernmentState {
  if (!state.government) {
    const legacyPoints = state.destiny?.points ?? 2
    state.government = {
      budget: 600 + legacyPoints * POINTS_TO_EUROS,
      monthlyGrant: 120,
      lastGrantMonthKey: `${state.clock.year}-${state.clock.month}`,
      totalApproved: state.destiny?.totalInterventions ?? 0,
      totalRejected: 0,
      totalExpired: 0,
      history: [],
      taxRate: TAX_RATE_DEFAULT,
      lastTaxMonthKey: `${state.clock.year}-${state.clock.month}`,
      totalTaxCollected: 0,
      taxSatisfaction: taxSatisfactionTarget(TAX_RATE_DEFAULT),
      lastTaxReport: null,
      taxHistory: [],
    }
  }
  // Migração: saves anteriores ao imposto local ganham taxa moderada,
  // sem cobrança retroativa (primeira cobrança no mês seguinte).
  const gov = state.government
  gov.taxRate = clampTaxRate(gov.taxRate ?? TAX_RATE_DEFAULT)
  gov.lastTaxMonthKey ??= `${state.clock.year}-${state.clock.month}`
  gov.totalTaxCollected ??= 0
  gov.taxSatisfaction ??= taxSatisfactionTarget(gov.taxRate)
  gov.lastTaxReport ??= null
  gov.taxHistory ??= []
  // A dotação antiga (300€) é substituída em parte pelo imposto local.
  if (gov.monthlyGrant === 300) gov.monthlyGrant = 120
  juntaPresident(state)
  return state.government
}

/** Dotação mensal da Junta (impostos/feiras), com tecto para não acumular sem fim. */
export function stepGovernmentBudget(state: WorldState): number {
  const gov = ensureGovernment(state)
  const key = `${state.clock.year}-${state.clock.month}`
  if (gov.lastGrantMonthKey === key) return 0
  gov.lastGrantMonthKey = key
  const pop = state.residents.filter((r) => r.alive && !r.emigrated).length
  const grant = gov.monthlyGrant + pop * 5
  const before = gov.budget
  gov.budget = Math.min(BUDGET_CAP, gov.budget + grant)
  return gov.budget - before
}

export function recordGovernmentOutcome(
  state: WorldState,
  title: string,
  outcome: 'aprovada' | 'rejeitada' | 'expirada',
  cost: number,
): void {
  const gov = ensureGovernment(state)
  gov.history.unshift({ tick: state.clock.totalTicks, title, outcome, cost })
  gov.history = gov.history.slice(0, 20)
  if (outcome === 'aprovada') gov.totalApproved += 1
  else if (outcome === 'rejeitada') gov.totalRejected += 1
  else gov.totalExpired += 1
}

/** Quem está isento: crianças/jovens, reformados (65+) e baixos rendimentos. */
export function isResidentTaxExempt(r: Resident): boolean {
  return !r.alive || r.emigrated || r.age < 18 || r.age >= 65 || r.lifeStage === 'idoso' || r.money <= TAX_RESIDENT_ALLOWANCE
}

interface TaxLine { apply: (factor: number) => number; amount: number }
function taxLines(state: WorldState, rateOverride?: number): { residents: TaxLine[]; services: TaxLine[]; exempt: number } {
  const rate = clampTaxRate(rateOverride ?? ensureGovernment(state).taxRate ?? TAX_RATE_DEFAULT)
  const residents: TaxLine[] = []
  let exempt = 0
  for (const r of state.residents) {
    if (!r.alive || r.emigrated) continue
    if (isResidentTaxExempt(r)) { exempt += 1; continue }
    const amount = round2(Math.min(TAX_RESIDENT_CAP, (r.money - TAX_RESIDENT_ALLOWANCE) * rate, Math.max(0, r.money - TAX_RESIDENT_FLOOR)))
    if (amount > 0) residents.push({ amount, apply: (f) => { const paid = round2(amount * f); r.money = round2(r.money - paid); return paid } })
    else exempt += 1
  }
  const services: TaxLine[] = []
  for (const sv of state.services) {
    if (sv.permanentlyClosed || EXEMPT_SERVICE_TYPES.has(sv.type) || sv.cash <= TAX_SERVICE_ALLOWANCE) continue
    const amount = round2(Math.min(TAX_SERVICE_CAP, (sv.cash - TAX_SERVICE_ALLOWANCE) * rate, Math.max(0, sv.cash - TAX_SERVICE_FLOOR)))
    if (amount > 0) services.push({ amount, apply: (f) => { const paid = round2(amount * f); sv.cash = round2(sv.cash - paid); sv.dailyExpenses = round2(sv.dailyExpenses + paid); return paid } })
  }
  return { residents, services, exempt }
}

/** Estimativa transparente da próxima cobrança (para o modal da Junta). */
export function estimateLocalTaxes(state: WorldState, rateOverride?: number): { total: number; residentTax: number; serviceTax: number; taxpayers: number; servicesTaxed: number; exempt: number; cappedByBudget: boolean } {
  const { residents, services, exempt } = taxLines(state, rateOverride)
  const grossR = residents.reduce((a, l) => a + l.amount, 0)
  const grossS = services.reduce((a, l) => a + l.amount, 0)
  // Reconcilia com a cobrança real: orçamento no teto cobra só o que cabe.
  const headroom = Math.max(0, BUDGET_CAP - ensureGovernment(state).budget)
  const gross = grossR + grossS
  const factor = gross > 0 ? Math.min(1, headroom / gross) : 0
  const residentTax = round2(grossR * factor)
  const serviceTax = round2(grossS * factor)
  return {
    total: round2(residentTax + serviceTax), residentTax, serviceTax,
    taxpayers: factor > 0 ? residents.length : 0,
    servicesTaxed: factor > 0 ? services.length : 0,
    exempt, cappedByBudget: factor < 1,
  }
}

/** Altera a taxa (5–15%). Subir custa popularidade; descer ganha-a. */
export function setTaxRate(state: WorldState, rate: number): { ok: boolean; message: string } {
  const gov = ensureGovernment(state)
  const next = clampTaxRate(rate)
  const prev = gov.taxRate ?? TAX_RATE_DEFAULT
  if (next === prev) return { ok: true, message: `Taxa de imposto local mantida nos ${Math.round(next * 100)}%.` }
  gov.taxRate = next
  const deltaPoints = Math.round((next - prev) * 100)
  gov.taxSatisfaction = Math.min(95, Math.max(5, Math.round((gov.taxSatisfaction ?? 70) - deltaPoints * 3)))
  for (const r of state.residents) {
    if (r.alive && !r.emigrated && !isResidentTaxExempt(r)) shiftMood(r, deltaPoints > 0 ? -Math.min(6, deltaPoints * 1.5) : Math.min(4, -deltaPoints))
  }
  return {
    ok: true,
    message: deltaPoints > 0
      ? `Imposto local sobe para ${Math.round(next * 100)}% — mais orçamento para obras e pedidos, mas a aldeia resmunga.`
      : `Imposto local desce para ${Math.round(next * 100)}% — a aldeia agradece, o orçamento aperta.`,
  }
}

/** Cobrança mensal do imposto local. Devolve o relatório, ou null se já cobrado este mês. */
export function collectLocalTaxes(state: WorldState): TaxReport | null {
  const gov = ensureGovernment(state)
  const key = `${state.clock.year}-${state.clock.month}`
  if (gov.lastTaxMonthKey === key) return null
  gov.lastTaxMonthKey = key
  const rate = gov.taxRate ?? TAX_RATE_DEFAULT
  const { residents, services, exempt } = taxLines(state)
  const gross = residents.reduce((a, l) => a + l.amount, 0) + services.reduce((a, l) => a + l.amount, 0)
  // Se o orçamento está no tecto, cobra-se só o que cabe (proporcional).
  const headroom = Math.max(0, BUDGET_CAP - gov.budget)
  const factor = gross > 0 ? Math.min(1, headroom / gross) : 0
  const residentTax = round2(residents.reduce((a, l) => a + l.apply(factor), 0))
  const serviceTax = round2(services.reduce((a, l) => a + l.apply(factor), 0))
  const total = round2(residentTax + serviceTax)
  gov.budget = round2(Math.min(BUDGET_CAP, gov.budget + total))
  gov.totalTaxCollected = round2((gov.totalTaxCollected ?? 0) + total)
  // Satisfação converge para o alvo da taxa; aprovar pedidos também ajuda.
  const target = taxSatisfactionTarget(rate)
  gov.taxSatisfaction = Math.min(95, Math.max(5, Math.round((gov.taxSatisfaction ?? target) * 0.65 + target * 0.35)))
  const moodDelta = rate <= 0.08 ? 1 : rate <= 0.1 ? 0 : rate <= 0.12 ? -2 : -4
  if (moodDelta !== 0) {
    for (const r of state.residents) if (r.alive && !r.emigrated && !isResidentTaxExempt(r)) shiftMood(r, moodDelta)
  }
  const report: TaxReport = {
    monthKey: key, rate, residentTax, serviceTax, total,
    taxpayers: factor > 0 ? residents.length : 0, servicesTaxed: factor > 0 ? services.length : 0, exempt,
    budgetAfter: gov.budget, satisfaction: gov.taxSatisfaction,
  }
  gov.lastTaxReport = report
  gov.taxHistory = [report, ...(gov.taxHistory ?? [])].slice(0, 12)
  return report
}
