// Governo Local — a Junta de Freguesia da aldeia.
// Substitui a antiga "Mão do Destino": já não há intervenções mágicas.
// Os habitantes apresentam pedidos (casa, serviço, obras, subsídio, ajuda,
// festa) e quem observa decide como Junta: aprovar custa orçamento,
// rejeitar é grátis mas tem consequências sociais. Limites anti-abuso:
// uma proposta de cada vez, prazo para responder, orçamento finito com
// dotação mensal, e nunca se força destino pessoal (casamentos, mortes).
import type { GovernmentState, Resident, WorldState } from '../types/simulation'

export const POINTS_TO_EUROS = 250

/** Presidente da Junta; se ainda não houve eleição, preside interinamente
 *  o adulto mais velho (registado para a UI mostrar sempre um rosto). */
export function juntaPresident(state: WorldState): Resident | null {
  const elected = state.residents.find((r) => r.id === state.juntaPresidentId && r.alive && !r.emigrated)
  if (elected) return elected
  const adults = state.residents.filter((r) => r.alive && !r.emigrated && r.age >= 25 && !r.isClergy)
  if (adults.length === 0) return null
  const interim = [...adults].sort((a, b) => b.age - a.age || a.id.localeCompare(b.id))[0]
  state.juntaPresidentId = interim.id
  return interim
}

/** Garante o estado do Governo Local, migrando saves antigos:
 *  cada ponto antigo da Mão do Destino vale 250€ de orçamento inicial. */
export function ensureGovernment(state: WorldState): GovernmentState {
  if (!state.government) {
    const legacyPoints = state.destiny?.points ?? 2
    state.government = {
      budget: 600 + legacyPoints * POINTS_TO_EUROS,
      monthlyGrant: 300,
      lastGrantMonthKey: `${state.clock.year}-${state.clock.month}`,
      totalApproved: state.destiny?.totalInterventions ?? 0,
      totalRejected: 0,
      totalExpired: 0,
      history: [],
    }
  }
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
  const grant = gov.monthlyGrant + pop * 10
  const before = gov.budget
  gov.budget = Math.min(5000, gov.budget + grant)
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
