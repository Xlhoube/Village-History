// Motor da Junta — Orquestrador Estratégico de Decisões — Aldeia Viva
// Combina os motores de Produção, Demografia/Emprego e Finanças para
// orientar as prioridades da aldeia e as votações autónomas do Presidente.

import type { DecisionCard, WorldState } from '../types/simulation'
import { canJuntaAffordInvestment, getFinanceHealthReport } from './financeEngine'
import { canSupportNewBusiness, getHousingNeed, getPopulationReport } from './populationEngine'
import { getProductionPriorityService, getSupplyChainReport } from './productionEngine'

export interface JuntaPriority {
  id: string
  area: 'financas' | 'demografia' | 'producao'
  severity: 'alta' | 'media' | 'baixa'
  title: string
  detail: string
}

export interface JuntaStrategicPlan {
  /** Pontuação estratégica global da aldeia (0–100) */
  overallScore: number
  /** Top prioridades acionáveis ordenadas por urgência */
  topPriorities: JuntaPriority[]
  /** Próximo serviço recomendado para desbloquear gargalos produtivos */
  recommendedServiceId: string | null
  /** Indica se a aldeia tem condições financeiras e humanas para expandir agora */
  readyToExpand: boolean
}

export interface ProposalEvaluation {
  recommendation: 'aprovar' | 'recusar' | 'neutro'
  reason: string
}

const ESSENTIAL_BUSINESS_IDS = new Set([
  'srv_quinta',
  'srv_pecuaria',
  'srv_padaria',
  'srv_ervanaria',
  'srv_farmacia',
])

/**
 * Gera o plano estratégico consolidado da Junta cruzando Finanças,
 * Demografia/Emprego e Produção/Cadeias de Abastecimento.
 */
export function getJuntaStrategicPlan(state: WorldState): JuntaStrategicPlan {
  const fin = getFinanceHealthReport(state)
  const pop = getPopulationReport(state)
  const prod = getSupplyChainReport(state)
  const housing = getHousingNeed(state)

  const priorities: JuntaPriority[] = []

  if (fin.juntaStatus === 'critico') {
    priorities.push({
      id: 'prio_junta_cash',
      area: 'financas',
      severity: 'alta',
      title: 'Estabilizar cofres da Junta',
      detail: `Saldo crítico (${Math.round(fin.juntaCash)}€). Suspender gastos não essenciais até recuperar reserva de ${fin.safetyReserve}€.`,
    })
  }

  if (pop.essentialStaffingGaps.length > 0) {
    priorities.push({
      id: 'prio_essential_staff',
      area: 'demografia',
      severity: 'alta',
      title: 'Preencher vagas em serviços essenciais',
      detail: `Serviços sem equipa: ${pop.essentialStaffingGaps.map((g) => g.name).join(', ')}.`,
    })
  }

  if (housing.needsHousing) {
    priorities.push({
      id: 'prio_housing',
      area: 'demografia',
      severity: housing.occupancyPct >= 95 ? 'alta' : 'media',
      title: 'Construir nova habitação',
      detail: `Lotação a ${housing.occupancyPct}% (${housing.freeBeds} vaga(s) livre(s)).`,
    })
  }

  if (prod.recommendedNextServiceId && prod.bottlenecks.length > 0) {
    const topBottleneck = prod.bottlenecks.find((b) => b.suggestedServiceId === prod.recommendedNextServiceId) ?? prod.bottlenecks[0]
    priorities.push({
      id: 'prio_supply_chain',
      area: 'producao',
      severity: topBottleneck.severity,
      title: 'Desbloquear cadeia produtiva',
      detail: topBottleneck.message,
    })
  }

  if (fin.distressedBusinesses.length > 0) {
    priorities.push({
      id: 'prio_distressed_biz',
      area: 'financas',
      severity: 'media',
      title: 'Acompanhar negócios em risco',
      detail: `${fin.distressedBusinesses.length} negócio(s) com caixa negativa ou prejuízo.`,
    })
  }

  const rank: Record<JuntaPriority['severity'], number> = { alta: 0, media: 1, baixa: 2 }
  priorities.sort((a, b) => rank[a.severity] - rank[b.severity])

  const popScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        pop.employmentRatePct * 0.5 +
        (100 - Math.max(0, pop.housingOccupancyPct - 85) * 4) * 0.3 +
        (pop.essentialStaffingGaps.length === 0 ? 20 : 0),
      ),
    ),
  )
  const overallScore = Math.round(fin.healthScore * 0.4 + popScore * 0.3 + prod.selfSufficiencyPct * 0.3)
  const readyToExpand = fin.canApproveNonEssential && pop.essentialStaffingGaps.length === 0

  return {
    overallScore,
    topPriorities: priorities.slice(0, 4),
    recommendedServiceId: prod.recommendedNextServiceId,
    readyToExpand,
  }
}

/**
 * Avalia uma proposta concreta da Junta usando os 3 motores de gestão.
 * Usado pela autonomia do Presidente para decisões mais coerentes.
 */
export function evaluateProposalWithJuntaEngine(
  state: WorldState,
  card: DecisionCard,
): ProposalEvaluation {
  const cost = card.budgetCost ?? 0
  const isEssential = Boolean(
    (card.businessId && ESSENTIAL_BUSINESS_IDS.has(card.businessId)) ||
    card.kind === 'evento_inicial',
  )

  // 1. Regra fiscal: respeitar saldo e reserva de segurança (250€) para não essenciais
  if (cost > 0) {
    const budgetCheck = canJuntaAffordInvestment(state, cost, isEssential)
    if (!budgetCheck.ok) {
      return { recommendation: 'recusar', reason: budgetCheck.reason ?? 'Sem capacidade financeira.' }
    }
  }

  // 2. Habitação: aprovar sempre que a lotação esteja apertada
  if (card.kind === 'nova_casa' || card.kind === 'apartamentos') {
    const housing = getHousingNeed(state)
    if (housing.needsHousing) {
      return {
        recommendation: 'aprovar',
        reason: `Habitação prioritária (${housing.occupancyPct}% ocupada, ${housing.freeBeds} vagas).`,
      }
    }
    return { recommendation: 'neutro', reason: 'Lotação habitacional confortável.' }
  }

  // 3. Novo negócio / serviço: priorizar quem desbloqueia o maior gargalo produtivo
  if (card.kind === 'novo_servico') {
    const priorityServiceId = getProductionPriorityService(state)
    const targetServiceId = card.businessId ?? card.targetId
    if (priorityServiceId && targetServiceId === priorityServiceId) {
      return {
        recommendation: 'aprovar',
        reason: `Resolve o principal gargalo produtivo da aldeia (${priorityServiceId}).`,
      }
    }
    if (!isEssential) {
      const laborCheck = canSupportNewBusiness(state)
      if (!laborCheck.ok) {
        return { recommendation: 'recusar', reason: laborCheck.reason ?? 'Sem mão-de-obra disponível.' }
      }
    }
  }

  return { recommendation: 'neutro', reason: 'Sem restrições críticas dos motores de gestão.' }
}
