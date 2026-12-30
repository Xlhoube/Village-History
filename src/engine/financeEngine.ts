// Motor Económico e Fiscal — Aldeia Viva
// Centraliza o diagnóstico financeiro da Junta, liquidez da aldeia,
// risco de falência de negócios, carteira de empréstimos e lotaria.

import type { WorldState } from '../types/simulation'

/** Reserva mínima de segurança nos cofres da Junta antes de aprovar investimentos não essenciais. */
export const JUNTA_SAFETY_RESERVE = 250

export type FiscalStatus = 'saudavel' | 'atencao' | 'critico'

export interface FinanceAlert {
  id: string
  severity: 'alta' | 'media' | 'baixa'
  message: string
}

export interface DistressedBusiness {
  serviceId: string
  name: string
  cash: number
  reason: string
}

export interface FinanceHealthReport {
  juntaCash: number
  safetyReserve: number
  juntaStatus: FiscalStatus
  canApproveNonEssential: boolean
  residentsTotalCash: number
  avgResidentCash: number
  servicesTotalCash: number
  totalMoneySupply: number
  activeBusinessesCount: number
  distressedBusinesses: DistressedBusiness[]
  activeLoansCount: number
  defaultedLoansCount: number
  totalLoansOutstanding: number
  lotteryNetContribution: number
  lotteryJackpot: number
  /** Pontuação composta de saúde económica (0–100) */
  healthScore: number
  alerts: FinanceAlert[]
}

const PUBLIC_SERVICE_TYPES = new Set(['escola', 'centro_saude', 'igreja', 'agua', 'luz'])

/**
 * Avalia a saúde económica e fiscal global da aldeia (Junta, habitantes,
 * negócios, empréstimos e lotaria).
 */
export function getFinanceHealthReport(state: WorldState): FinanceHealthReport {
  const gov = state.government
  const juntaCash = Math.round((gov?.budget ?? 0) * 100) / 100
  const juntaStatus: FiscalStatus =
    juntaCash < 80 ? 'critico' : juntaCash < JUNTA_SAFETY_RESERVE ? 'atencao' : 'saudavel'
  const canApproveNonEssential = juntaCash >= JUNTA_SAFETY_RESERVE

  const living = state.residents.filter((r) => r.alive && !r.emigrated)
  const residentsTotalCash = Math.round(living.reduce((a, r) => a + r.money, 0) * 100) / 100
  const avgResidentCash = living.length > 0 ? Math.round((residentsTotalCash / living.length) * 100) / 100 : 0

  const activeServices = state.services.filter((s) => !s.permanentlyClosed)
  const servicesTotalCash = Math.round(activeServices.reduce((a, s) => a + s.cash, 0) * 100) / 100
  const totalMoneySupply = Math.round((juntaCash + residentsTotalCash + servicesTotalCash) * 100) / 100

  const businesses = activeServices.filter((s) => !PUBLIC_SERVICE_TYPES.has(s.type))
  const distressedBusinesses: DistressedBusiness[] = []
  for (const b of businesses) {
    if (b.cash < 0) {
      distressedBusinesses.push({
        serviceId: b.id,
        name: b.name,
        cash: Math.round(b.cash),
        reason: `Caixa negativa (${Math.round(b.cash)}€)`,
      })
    } else if (b.cash < 40 && (b.dailyRevenue ?? 0) < (b.dailyExpenses ?? 0)) {
      distressedBusinesses.push({
        serviceId: b.id,
        name: b.name,
        cash: Math.round(b.cash),
        reason: `Caixa baixa (${Math.round(b.cash)}€) com prejuízo diário`,
      })
    }
  }

  const loans = gov?.loans ?? []
  const activeLoans = loans.filter((l) => l.status === 'ativo')
  const defaultedLoans = loans.filter((l) => l.status === 'incumprimento')
  const totalLoansOutstanding = Math.round(
    activeLoans.reduce((a, l) => a + l.outstanding, 0) * 100,
  ) / 100

  const lottery = state.lottery
  const lotteryNetContribution = Math.round(
    ((lottery?.totalRevenue ?? 0) - (lottery?.totalPrizesPaid ?? 0)) * 100,
  ) / 100
  const lotteryJackpot = Math.round((lottery?.jackpot ?? 0) * 100) / 100

  const alerts: FinanceAlert[] = []
  if (juntaStatus === 'critico') {
    alerts.push({
      id: 'junta_critical',
      severity: 'alta',
      message: `Cofres da Junta em nível crítico (${Math.round(juntaCash)}€): novos gastos não essenciais suspensos.`,
    })
  } else if (juntaStatus === 'atencao') {
    alerts.push({
      id: 'junta_below_reserve',
      severity: 'media',
      message: `Cofres abaixo da reserva de segurança (${Math.round(juntaCash)}€ / ${JUNTA_SAFETY_RESERVE}€).`,
    })
  }
  if (distressedBusinesses.length > 0) {
    alerts.push({
      id: 'distressed_businesses',
      severity: distressedBusinesses.length >= 2 ? 'alta' : 'media',
      message: `${distressedBusinesses.length} negócio(s) em risco financeiro: ${distressedBusinesses.slice(0, 3).map((b) => b.name).join(', ')}.`,
    })
  }
  if (defaultedLoans.length > 0) {
    alerts.push({
      id: 'defaulted_loans',
      severity: 'media',
      message: `${defaultedLoans.length} empréstimo(s) em incumprimento na carteira da Junta.`,
    })
  }
  if (living.length > 0 && avgResidentCash < 25) {
    alerts.push({
      id: 'low_resident_liquidity',
      severity: 'media',
      message: `Poder de compra baixo: média de apenas ${Math.round(avgResidentCash)}€ por habitante.`,
    })
  }

  // Pontuação composta (0–100)
  let score = 100
  if (juntaStatus === 'critico') score -= 35
  else if (juntaStatus === 'atencao') score -= 15
  score -= Math.min(25, distressedBusinesses.length * 10)
  score -= Math.min(15, defaultedLoans.length * 5)
  if (living.length > 0 && avgResidentCash < 25) score -= 15
  const healthScore = Math.max(0, Math.min(100, score))

  return {
    juntaCash,
    safetyReserve: JUNTA_SAFETY_RESERVE,
    juntaStatus,
    canApproveNonEssential,
    residentsTotalCash,
    avgResidentCash,
    servicesTotalCash,
    totalMoneySupply,
    activeBusinessesCount: businesses.length,
    distressedBusinesses,
    activeLoansCount: activeLoans.length,
    defaultedLoansCount: defaultedLoans.length,
    totalLoansOutstanding,
    lotteryNetContribution,
    lotteryJackpot,
    healthScore,
    alerts,
  }
}

/**
 * Valida se a Junta pode financiar um investimento respeitando a reserva
 * de segurança (250€) para despesas não essenciais.
 */
export function canJuntaAffordInvestment(
  state: WorldState,
  cost: number,
  isEssential = false,
): { ok: boolean; reason?: string } {
  const budget = state.government?.budget ?? 0
  if (budget < cost) {
    return { ok: false, reason: `Saldo insuficiente na Junta (${Math.round(budget)}€ < ${Math.round(cost)}€).` }
  }
  if (!isEssential && budget - cost < JUNTA_SAFETY_RESERVE) {
    return {
      ok: false,
      reason: `Investimento deixaria os cofres abaixo da reserva de segurança (${JUNTA_SAFETY_RESERVE}€).`,
    }
  }
  return { ok: true }
}
