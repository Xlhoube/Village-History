// Democracia autónoma da aldeia:
// - Os habitantes debatem e votam pedidos do quotidiano e taxas de imposto.
// - Cada escolha coletiva é avaliada dias depois com base em métricas reais (sucesso, misto ou falha).
// - O Presidente da Junta tem plataforma política e aprovação popular que sobe/desce com as consequências.
// - Eleições multipartidárias e moção de censura (destituição) permitem premiar ou afastar quem governa.

import type {
  AutonomousVoteRecord,
  DecisionCard,
  ElectionCandidateResult,
  ElectionRecord,
  OutcomeBaseline,
  OutcomeVerdict,
  PresidentPlatform,
  PublicOpinion,
  Resident,
  WorldState,
} from '../types/simulation'
import { addMemory } from '../agents/memory'
import { shiftMood } from '../agents/personality'
import { eur } from '../format'
import { addDiaryEntry } from './diary'
import { evaluateProposalWithJuntaEngine } from './juntaEngine'
import { ensureGovernment, juntaPresident, recordElectionWinner, setTaxRate } from './government'
import { clamp, nextInt } from './prng'

const ESSENTIAL_BUSINESSES = new Set(['srv_agua', 'srv_luz', 'srv_saude'])
const TAX_STEPS = [0.05, 0.08, 0.1, 0.12, 0.15]

export const PLATFORM_LABELS: Record<PresidentPlatform, { name: string; short: string; description: string }> = {
  social: {
    name: 'Proteção Social',
    short: 'Social',
    description: 'Prioriza saúde, habitação, apoio social e serviços públicos.',
  },
  empreendedor: {
    name: 'Iniciativa & Comércio',
    short: 'Comércio',
    description: 'Aposta em novos negócios, alojamento e impostos baixos.',
  },
  austeridade: {
    name: 'Contas Certas',
    short: 'Austeridade',
    description: 'Protege o orçamento da Junta e evita despesas arriscadas.',
  },
  comunitario: {
    name: 'Vida Comunitária',
    short: 'Comunitário',
    description: 'Investe na praça, festas, cultura e coesão da aldeia.',
  },
}

const DEFAULT_PROMISES: Record<PresidentPlatform, string> = {
  social: 'garantir casa, saúde e apoio a quem mais precisa',
  empreendedor: 'estimular o comércio local e aliviar impostos',
  austeridade: 'equilibrar as contas da Junta e evitar dívidas',
  comunitario: 'dar mais vida à praça, festas e convívio',
}

function stableHash(str: string): number {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function wallPost(state: WorldState, author: Resident, text: string): void {
  state.wallPosts ??= []
  state.wallPosts.unshift({
    id: `wall_auto_${state.clock.totalTicks}_${author.id}`,
    tick: state.clock.totalTicks,
    residentId: author.id,
    residentName: author.name,
    text,
    mood: Math.round(author.mood),
    likes: 2,
    comments: [],
  })
  state.wallPosts = state.wallPosts.slice(0, 60)
}

function livingAdults(state: WorldState): Resident[] {
  return state.residents.filter((r) => r.alive && !r.emigrated && r.age >= 18)
}

/** Deduz a plataforma política natural de um residente a partir dos seus traços Big Five e situação. */
export function inferPlatformForResident(state: WorldState, r: Resident): PresidentPlatform {
  const ownsService = state.services.some((sv) => sv.ownerId === r.id && !sv.permanentlyClosed)
  const scores: Record<PresidentPlatform, number> = {
    social: r.personality.amabilidade * 1.15 + (r.money < 180 ? 18 : 0) + (r.isClergy ? 12 : 0),
    empreendedor: r.personality.abertura * 0.85 + r.personality.extroversao * 0.55 + (ownsService ? 24 : 0) + (r.money >= 500 ? 14 : 0),
    austeridade: r.personality.conscienciosidade * 1.2 + (r.personality.neuroticismo * 0.25) - (r.money < 100 ? 10 : 0),
    comunitario: r.personality.extroversao * 0.9 + r.personality.amabilidade * 0.55 + r.personality.abertura * 0.35,
  }
  let best: PresidentPlatform = 'comunitario'
  let bestScore = -Infinity
  for (const key of ['social', 'empreendedor', 'austeridade', 'comunitario'] as PresidentPlatform[]) {
    if (scores[key] > bestScore) {
      bestScore = scores[key]
      best = key
    }
  }
  return best
}

/** Coeficiente de Gini (0 = igualdade total, 1 = concentração máxima) sobre adultos vivos. */
export function computeGini(state: WorldState): number {
  const values = livingAdults(state)
    .map((r) => Math.max(0, r.money))
    .sort((a, b) => a - b)
  const n = values.length
  if (n <= 1) return 0
  const total = values.reduce((a, b) => a + b, 0)
  if (total <= 0) return 0
  let weighted = 0
  for (let i = 0; i < n; i++) {
    weighted += (i + 1) * values[i]
  }
  const gini = (2 * weighted) / (n * total) - (n + 1) / n
  return Math.round(clamp(gini, 0, 1) * 1000) / 1000
}

function housingOccupancyPct(state: WorldState): number {
  const houses = state.locations.filter((l) => l.type === 'casa')
  const capacity = houses.reduce((a, h) => a + Math.max(0, h.capacity), 0)
  if (capacity <= 0) return 0
  const occupied = state.residents.filter((r) => r.alive && !r.emigrated).length
  return Math.round((occupied / capacity) * 100)
}

/** Capta as métricas reais da aldeia antes de aplicar uma decisão coletiva. */
export function captureBaseline(state: WorldState, targetId?: string): OutcomeBaseline {
  const gov = ensureGovernment(state)
  const living = state.residents.filter((r) => r.alive && !r.emigrated)
  const avgHappiness = living.length
    ? Math.round(living.reduce((a, r) => a + clamp(50 + r.mood / 2, 0, 100), 0) / living.length)
    : 50
  const avgHealth = living.length
    ? Math.round(living.reduce((a, r) => a + r.needs.saude, 0) / living.length)
    : 50
  const sickCount = living.filter((r) => r.isSick).length
  const openServices = state.services.filter((sv) => sv.isOpen && !sv.permanentlyClosed).length
  const targetService = targetId ? state.services.find((sv) => sv.id === targetId) : undefined
  const targetResident = targetId ? state.residents.find((r) => r.id === targetId) : undefined
  return {
    budget: Math.round(gov.budget * 100) / 100,
    avgHappiness,
    avgHealth,
    sickCount,
    openServices,
    housingOccupancyPct: housingOccupancyPct(state),
    targetServiceCash: targetService ? Math.round(targetService.cash * 100) / 100 : undefined,
    targetResidentMoney: targetResident ? Math.round(targetResident.money * 100) / 100 : undefined,
    gini: computeGini(state),
  }
}

function presidentPlatformOf(state: WorldState): PresidentPlatform {
  const gov = ensureGovernment(state)
  if (gov.presidentPlatform) return gov.presidentPlatform
  const president = juntaPresident(state)
  const platform = president ? inferPlatformForResident(state, president) : 'comunitario'
  gov.presidentPlatform = platform
  return platform
}

function presidentStanceForCard(state: WorldState, card: DecisionCard, platform: PresidentPlatform): 'sim' | 'nao' {
  const gov = ensureGovernment(state)
  const cost = card.budgetCost ?? 0
  const ratio = gov.budget > 0 ? cost / gov.budget : 1
  if (card.businessId && ESSENTIAL_BUSINESSES.has(card.businessId)) return 'sim'
  const engineEval = evaluateProposalWithJuntaEngine(state, card)
  if (engineEval.recommendation === 'aprovar') return 'sim'
  if (engineEval.recommendation === 'recusar') return 'nao'
  switch (card.kind) {
    case 'evento_inicial': {
      const rejectCost = card.rejectBudgetCost ?? 0
      if (platform === 'austeridade') return cost <= rejectCost ? 'sim' : 'nao'
      return 'sim'
    }
    case 'subsidio_servico':
      if (card.publicOpinion && card.publicOpinion.oppose > card.publicOpinion.support) return 'nao'
      return platform === 'austeridade' && ratio > 0.35 ? 'nao' : 'sim'
    case 'nova_casa':
    case 'apartamentos':
      return platform === 'austeridade' && housingOccupancyPct(state) < 82 ? 'nao' : 'sim'
    case 'ajuda_residente':
      return platform === 'social' || platform === 'comunitario' || ratio < 0.2 ? 'sim' : 'nao'
    case 'novo_servico':
    case 'alojamento':
    case 'compra_servico':
      return platform === 'empreendedor' || ratio < 0.55 ? 'sim' : 'nao'
    case 'obras':
    case 'festa':
      if (platform === 'austeridade' && gov.budget < 900) return 'nao'
      return platform === 'comunitario' || gov.budget >= 500 ? 'sim' : 'nao'
    default:
      return ratio < 0.45 ? 'sim' : 'nao'
  }
}

interface CitizenVoteOutcome {
  stance: 'sim' | 'nao' | 'abstencao'
  score: number
  reason: string
}

/** Avalia como um habitante vota individualmente numa proposta. */
export function evaluateCitizenVote(
  state: WorldState,
  voter: Resident,
  card: DecisionCard,
  president: Resident | null,
  presidentStance: 'sim' | 'nao',
  jitter: number,
): CitizenVoteOutcome {
  const gov = ensureGovernment(state)
  const cost = card.budgetCost ?? 0
  const budgetRatio = gov.budget > 0 ? cost / gov.budget : 1
  const occupancy = housingOccupancyPct(state)
  const friendshipWithRequester = card.requesterId
    ? (voter.relationships[card.requesterId]?.friendship ?? 0)
    : 0
  const friendshipWithPresident = president && president.id !== voter.id
    ? (voter.relationships[president.id]?.friendship ?? 0)
    : 0
  const isRequester = voter.id === card.requesterId

  let score = 0
  let reason = 'Avaliei o impacto para a aldeia.'

  if (card.businessId && ESSENTIAL_BUSINESSES.has(card.businessId)) {
    score = 48 + (voter.personality.conscienciosidade - 50) * 0.2
    reason = 'A aldeia precisa deste serviço essencial.'
  } else if (card.kind === 'nova_casa' || card.kind === 'apartamentos') {
    score = occupancy >= 85 ? 35 : occupancy >= 70 ? 14 : -10
    if (budgetRatio > 0.6) score -= (voter.personality.conscienciosidade / 100) * 28
    if (isRequester) score += 25
    reason = occupancy >= 85
      ? 'As casas estão cheias — precisamos de mais espaço.'
      : budgetRatio > 0.6
        ? 'O custo pesa demasiado no orçamento da Junta.'
        : 'Pode ajudar a atrair mais famílias.'
  } else if (card.kind === 'subsidio_servico') {
    const svc = state.services.find((s) => s.id === card.targetId)
    const isConnected = svc && (svc.ownerId === voter.id || svc.employeeIds.includes(voter.id))
    if (card.publicOpinion) {
      const total = Math.max(1, card.publicOpinion.support + card.publicOpinion.oppose)
      const net = (card.publicOpinion.support - card.publicOpinion.oppose) / total
      score = net * 55
    } else {
      score = 5
    }
    if (isConnected) {
      score += 40
      reason = 'O meu trabalho depende deste negócio.'
    } else if (card.publicOpinion && card.publicOpinion.oppose > card.publicOpinion.support) {
      reason = 'Não faz sentido apoiar sem sinais de recuperação.'
    } else {
      reason = 'Vale a pena salvar um serviço útil da aldeia.'
    }
  } else if (card.kind === 'compra_servico') {
    score = 25 + (voter.personality.abertura - 50) * 0.3 + friendshipWithRequester * 0.2
    if (isRequester) score += 25
    reason = 'Reabrir o espaço devolve movimento à aldeia.'
  } else if (card.kind === 'novo_servico' || card.kind === 'alojamento') {
    score = 12 + (voter.personality.abertura - 45) * 0.35 + (voter.personality.extroversao - 45) * 0.2 + friendshipWithRequester * 0.22
    if (budgetRatio > 0.65) score -= (voter.personality.conscienciosidade / 100) * 24
    if (isRequester) score += 30
    reason = budgetRatio > 0.65
      ? 'A ideia é boa, mas o orçamento fica muito apertado.'
      : 'Mais serviços trazem emprego e vida local.'
  } else if (card.kind === 'ajuda_residente') {
    score = (voter.personality.amabilidade - 45) * 0.8 + friendshipWithRequester * 0.35 - (budgetRatio > 0.4 ? 18 : 0)
    if (voter.id === card.targetId) score += 35
    reason = score >= 0
      ? 'Devemos apoiar quem está em dificuldade.'
      : 'A Junta deve ser prudente nos apoios diretos.'
  } else if (card.kind === 'obras' || card.kind === 'festa') {
    const moodBoost = voter.mood < 15 ? 16 : 0
    score = 6 + (voter.personality.extroversao - 45) * 0.4 + (voter.personality.abertura - 50) * 0.25 + moodBoost
    if (gov.budget < 600) score -= (voter.personality.conscienciosidade / 100) * 32
    reason = gov.budget < 600
      ? 'Agora é preferível poupar para prioridades maiores.'
      : card.kind === 'festa'
        ? 'A aldeia merece convívio e animação na praça.'
        : 'Renovar a praça melhora o dia a dia de todos.'
  } else if (card.kind === 'evento_inicial') {
    const costB = card.rejectBudgetCost ?? 0
    const diffCost = costB - cost
    score = (voter.personality.abertura - voter.personality.conscienciosidade) * 0.45 + diffCost * 0.08
    reason = score >= 0
      ? 'Prefiro a opção A para este momento da aldeia.'
      : 'A opção B parece mais sensata para a nossa realidade.'
  }

  // Influência da liderança do Presidente (proporcional à aprovação e amizade).
  if (president && voter.id !== president.id) {
    const approval = gov.presidentApproval ?? 60
    const influence = ((approval - 50) / 100) * 14 + (friendshipWithPresident / 100) * 8
    score += presidentStance === 'sim' ? influence : -influence
  }

  // Orçamento insuficiente trava aprovação em propostas não A/B.
  if (card.kind !== 'evento_inicial' && gov.budget < cost) {
    score -= 35
    reason = 'A Junta não tem verba suficiente neste momento.'
  }

  score = clamp(score + jitter, -100, 100)
  const stance: 'sim' | 'nao' | 'abstencao' = score >= 8 ? 'sim' : score <= -8 ? 'nao' : 'abstencao'
  return { stance, score, reason }
}

/** Pré-visualização determinística da opinião da Assembleia (não muta o PRNG). */
export function computeAssemblyPreview(state: WorldState, card: DecisionCard): PublicOpinion {
  const adults = livingAdults(state)
  const president = juntaPresident(state)
  const platform = presidentPlatformOf(state)
  const presStance = presidentStanceForCard(state, card, platform)
  let support = 0
  let oppose = 0
  let undecided = 0
  const reasons: PublicOpinion['reasons'] = []

  for (const r of adults) {
    const jitter = (stableHash(`${card.id}:${r.id}`) % 17) - 8
    const out = evaluateCitizenVote(state, r, card, president, presStance, jitter)
    if (out.stance === 'sim') support += 1
    else if (out.stance === 'nao') oppose += 1
    else undecided += 1
    if (reasons.length < 4 && out.stance !== 'abstencao') {
      reasons.push({
        residentName: r.firstName,
        stance: out.stance === 'sim' ? 'apoia' : 'opoe-se',
        text: out.reason,
      })
    }
  }
  const decided = support + oppose
  return {
    support,
    oppose,
    undecided,
    supportPct: decided > 0 ? Math.round((support / decided) * 100) : 50,
    reasons,
  }
}

/** Executa a votação autónoma da Assembleia sobre o pedido pendente. */
export function executeAutonomousVote(
  state: WorldState,
  resolver: (s: WorldState, approve: boolean) => { ok: boolean; message: string },
): AutonomousVoteRecord | null {
  const card = state.pendingDecision
  if (!card) return null
  const gov = ensureGovernment(state)
  const adults = livingAdults(state)
  if (adults.length === 0) return null

  const president = juntaPresident(state)
  const platform = presidentPlatformOf(state)
  const presStance = presidentStanceForCard(state, card, platform)

  let votesFor = 0
  let votesAgainst = 0
  let abstentions = 0
  const votedForIds: string[] = []
  const votedAgainstIds: string[] = []
  const voices: { residentName: string; stance: 'sim' | 'nao'; reason: string; mag: number }[] = []

  for (const voter of adults) {
    const out = evaluateCitizenVote(state, voter, card, president, presStance, nextInt(state, -14, 14))
    if (out.stance === 'sim') {
      votesFor += 1
      votedForIds.push(voter.id)
      voices.push({ residentName: voter.firstName, stance: 'sim', reason: out.reason, mag: Math.abs(out.score) })
    } else if (out.stance === 'nao') {
      votesAgainst += 1
      votedAgainstIds.push(voter.id)
      voices.push({ residentName: voter.firstName, stance: 'nao', reason: out.reason, mag: Math.abs(out.score) })
    } else {
      abstentions += 1
    }
  }

  let approved = votesFor > votesAgainst
  if (votesFor === votesAgainst) approved = presStance === 'sim'

  let actualCost = card.budgetCost ?? 0
  let decision: AutonomousVoteRecord['decision'] = approved ? 'aprovado' : 'recusado'
  if (card.kind === 'evento_inicial') {
    const costA = card.budgetCost ?? 0
    const costB = card.rejectBudgetCost ?? 0
    if (approved && gov.budget < costA && gov.budget >= costB) approved = false
    else if (!approved && gov.budget < costB && gov.budget >= costA) approved = true
    decision = approved ? 'opcao_a' : 'opcao_b'
    actualCost = approved ? costA : costB
  } else if (approved && gov.budget < actualCost) {
    approved = false
    decision = 'recusado'
    actualCost = 0
  } else if (approved && card.kind === 'novo_servico' && !ESSENTIAL_BUSINESSES.has(card.targetId ?? '') && gov.budget < actualCost + 250) {
    approved = false
    decision = 'recusado'
    actualCost = 0
  } else if (!approved) {
    actualCost = 0
  }

  const baseline = captureBaseline(state, card.targetId)
  const res = resolver(state, approved)
  if (!res.ok) return null

  const turnoutPct = Math.round(((votesFor + votesAgainst) / Math.max(1, adults.length)) * 100)
  const topVoices = voices
    .sort((a, b) => b.mag - a.mag)
    .slice(0, 3)
    .map(({ residentName, stance, reason }) => ({ residentName, stance, reason }))

  // Pequena reação emocional democrática: maioria sente agência, minoria aceita o resultado.
  const winners = new Set(approved ? votedForIds : votedAgainstIds)
  for (const voter of adults) {
    shiftMood(voter, winners.has(voter.id) ? 2 : -1)
  }

  const evalDays = card.kind === 'festa' || card.kind === 'obras' || card.kind === 'evento_inicial' ? 5 : 10
  const outcomeLabel = decision === 'opcao_a'
    ? 'Opção A escolhida'
    : decision === 'opcao_b'
      ? 'Opção B escolhida'
      : approved
        ? 'Aprovado'
        : 'Recusado'
  const record: AutonomousVoteRecord = {
    id: `vote_${card.id}_${state.clock.totalTicks}`,
    tick: state.clock.totalTicks,
    title: card.title,
    kind: card.kind,
    decision,
    cost: actualCost,
    votesFor,
    votesAgainst,
    abstentions,
    turnoutPct,
    presidentId: president?.id ?? null,
    presidentName: president?.name ?? 'Conselho da Aldeia',
    presidentStance: presStance,
    summary: `${outcomeLabel} pela Assembleia (${votesFor} a favor, ${votesAgainst} contra, ${abstentions} abstenções).`,
    topVoices,
    targetId: card.targetId,
    businessId: card.businessId,
    baseline,
    evaluateAfterTick: state.clock.totalTicks + 24 * evalDays,
  }

  gov.autonomousVotes = [record, ...(gov.autonomousVotes ?? [])].slice(0, 30)

  addDiaryEntry(state, {
    category: 'governo',
    title: `Assembleia decidiu: ${outcomeLabel} — ${card.title}`,
    text: `${record.summary} ${topVoices[0] ? `${topVoices[0].residentName}: «${topVoices[0].reason}»` : ''} Os efeitos serão avaliados pela aldeia daqui a ${evalDays} dias.`,
    residentIds: president ? [president.id] : [],
    locationId: 'praca',
  })
  if (president) {
    wallPost(state, president, `Assembleia encerrada: «${card.title}» — ${outcomeLabel} (${votesFor}×${votesAgainst}). Assumimos o resultado juntos!`)
  }
  return record
}

/** Revisão fiscal autónoma: os habitantes votam subidas ou descidas da taxa de imposto. */
export function stepAutonomousTaxPolicy(state: WorldState): AutonomousVoteRecord | null {
  const gov = ensureGovernment(state)
  if (gov.autonomyMode === false) return null
  if (state.clock.totalTicks - (gov.lastTaxReviewTick ?? -9999) < 24 * 14) return null

  const currentRate = gov.taxRate ?? 0.08
  const idx = TAX_STEPS.reduce((best, r, i) => (Math.abs(r - currentRate) < Math.abs(TAX_STEPS[best] - currentRate) ? i : best), 1)
  let proposedRate: number | null = null
  let motive = ''

  if (gov.budget < 450 && idx < TAX_STEPS.length - 2) {
    proposedRate = TAX_STEPS[idx + 1]
    motive = `Orçamento apertado (${eur(gov.budget)}): reforçar receita local.`
  } else if ((gov.budget > 2200 || ((gov.taxSatisfaction ?? 70) < 48 && gov.budget > 1200)) && idx > 0) {
    proposedRate = TAX_STEPS[idx - 1]
    motive = `Orçamento folgado (${eur(gov.budget)}): aliviar a carga fiscal.`
  }

  if (proposedRate === null) return null
  gov.lastTaxReviewTick = state.clock.totalTicks

  const adults = livingAdults(state)
  if (adults.length === 0) return null
  const president = juntaPresident(state)
  const platform = presidentPlatformOf(state)
  const raising = proposedRate > currentRate
  const presStance: 'sim' | 'nao' = raising
    ? (platform === 'empreendedor' ? 'nao' : 'sim')
    : (platform === 'austeridade' && gov.budget < 1800 ? 'nao' : 'sim')

  let votesFor = 0
  let votesAgainst = 0
  let abstentions = 0
  const voices: { residentName: string; stance: 'sim' | 'nao'; reason: string; mag: number }[] = []

  for (const r of adults) {
    let score = raising
      ? (gov.budget < 300 ? 28 : 10) + (r.personality.conscienciosidade - 50) * 0.45 + (r.personality.amabilidade - 50) * 0.25 - (r.money > 300 ? 14 : 0)
      : 22 + (r.money > 200 ? 14 : 4) - (r.personality.conscienciosidade - 50) * 0.2
    const approval = gov.presidentApproval ?? 60
    const influence = ((approval - 50) / 100) * 10
    score += presStance === 'sim' ? influence : -influence
    score += nextInt(state, -12, 12)
    if (score >= 8) {
      votesFor += 1
      voices.push({
        residentName: r.firstName,
        stance: 'sim',
        reason: raising ? 'Precisamos de proteger as contas da Junta.' : 'As contas permitem baixar os impostos.',
        mag: Math.abs(score),
      })
    } else if (score <= -8) {
      votesAgainst += 1
      voices.push({
        residentName: r.firstName,
        stance: 'nao',
        reason: raising ? 'Os impostos já pesam demasiado no bolso.' : 'Prefiro manter uma reserva segura na Junta.',
        mag: Math.abs(score),
      })
    } else {
      abstentions += 1
    }
  }

  const approved = votesFor > votesAgainst
  const baseline = captureBaseline(state)
  if (approved) setTaxRate(state, proposedRate)

  const title = `Imposto local: ${Math.round(currentRate * 100)}% → ${Math.round(proposedRate * 100)}%`
  const record: AutonomousVoteRecord = {
    id: `vote_tax_${state.clock.totalTicks}`,
    tick: state.clock.totalTicks,
    title,
    kind: 'imposto',
    decision: approved ? 'aprovado' : 'recusado',
    cost: 0,
    votesFor,
    votesAgainst,
    abstentions,
    turnoutPct: Math.round(((votesFor + votesAgainst) / Math.max(1, adults.length)) * 100),
    presidentId: president?.id ?? null,
    presidentName: president?.name ?? 'Conselho da Aldeia',
    presidentStance: presStance,
    summary: approved
      ? `Alteração aprovada (${votesFor}×${votesAgainst}). ${motive}`
      : `Alteração recusada (${votesFor}×${votesAgainst}): taxa mantida nos ${Math.round(currentRate * 100)}%.`,
    topVoices: voices.sort((a, b) => b.mag - a.mag).slice(0, 3).map(({ residentName, stance, reason }) => ({ residentName, stance, reason })),
    baseline,
    evaluateAfterTick: state.clock.totalTicks + 24 * 10,
  }
  gov.autonomousVotes = [record, ...(gov.autonomousVotes ?? [])].slice(0, 30)
  addDiaryEntry(state, {
    category: 'governo',
    title: `Votação fiscal: ${title}`,
    text: record.summary,
    residentIds: president ? [president.id] : [],
    locationId: 'praca',
  })
  return record
}

/** Avalia resultados reais das decisões tomadas e ajusta a aprovação do Presidente. */
export function stepOutcomeEvaluations(state: WorldState): void {
  const gov = ensureGovernment(state)
  const pending = (gov.autonomousVotes ?? []).filter((v) => !v.evaluation && state.clock.totalTicks >= v.evaluateAfterTick)
  if (pending.length === 0) return

  const adults = livingAdults(state)
  const currentPresidentId = juntaPresident(state)?.id ?? null

  for (const rec of pending) {
    const now = captureBaseline(state, rec.targetId)
    let verdict: OutcomeVerdict = 'misto'
    let summary = ''
    const didApprove = rec.decision === 'aprovado' || rec.decision === 'opcao_a'

    if (rec.kind === 'subsidio_servico') {
      const svc = state.services.find((s) => s.id === rec.targetId)
      if (didApprove) {
        if (svc && !svc.permanentlyClosed && !svc.forSale && svc.cash >= 60) {
          verdict = 'sucesso'
          summary = `${svc.name} manteve-se aberto e recuperou caixa (${eur(svc.cash)}).`
        } else if (!svc || svc.permanentlyClosed || svc.forSale || svc.insolvencyDays >= 2 || svc.cash < 30) {
          verdict = 'falha'
          summary = `Apesar do empréstimo, ${svc?.name ?? 'o serviço'} continuou em dificuldades graves.`
        } else {
          summary = `${svc.name} continua aberto, mas ainda com margem estreita (${eur(svc.cash)}).`
        }
      } else {
        if ((svc && !svc.permanentlyClosed && svc.cash >= 60) || (now.avgHappiness >= rec.baseline.avgHappiness - 3 && now.budget >= 400)) {
          verdict = 'sucesso'
          summary = 'A aldeia poupou verba e a comunidade manteve estabilidade.'
        } else if (now.avgHappiness <= rec.baseline.avgHappiness - 5) {
          verdict = 'falha'
          summary = 'A recusa agravou o descontentamento na aldeia.'
        } else {
          summary = 'Impacto equilibrado após recusar o apoio financeiro.'
        }
      }
    } else if (rec.kind === 'nova_casa' || rec.kind === 'apartamentos') {
      if (didApprove) {
        if (now.housingOccupancyPct < rec.baseline.housingOccupancyPct || now.budget >= 350) {
          verdict = 'sucesso'
          summary = `Habitação aliviada (${now.housingOccupancyPct}% ocupação) com contas controladas.`
        } else if (now.budget < 150) {
          verdict = 'falha'
          summary = `A obra deixou a tesouraria da Junta muito frágil (${eur(now.budget)}).`
        } else {
          summary = 'Nova habitação concluída, mas o orçamento ficou curto.'
        }
      } else if (now.housingOccupancyPct >= 95) {
        verdict = 'falha'
        summary = `Sem novas casas, a pressão habitacional subiu para ${now.housingOccupancyPct}%.`
      } else if (now.housingOccupancyPct < 85) {
        verdict = 'sucesso'
        summary = 'Adiar a obra preservou verba sem agravar a lotação.'
      } else {
        summary = 'Pressão habitacional moderada após adiar a licença.'
      }
    } else if (rec.kind === 'novo_servico' || rec.kind === 'alojamento' || rec.kind === 'compra_servico') {
      const svc = rec.businessId
        ? state.services.find((s) => s.id === rec.businessId)
        : rec.targetId
          ? state.services.find((s) => s.id === rec.targetId)
          : undefined
      if (didApprove) {
        if (svc && !svc.permanentlyClosed && (svc.cash >= 50 || svc.totalCustomers > 0)) {
          verdict = 'sucesso'
          summary = `${svc.name} abriu e está a servir a comunidade.`
        } else if (svc && (svc.permanentlyClosed || svc.insolvencyDays >= 2)) {
          verdict = 'falha'
          summary = `${svc.name} não aguentou os primeiros tempos após a abertura.`
        } else {
          summary = 'O novo serviço ainda está a ganhar ritmo na aldeia.'
        }
      } else if (now.avgHappiness < rec.baseline.avgHappiness - 4) {
        verdict = 'falha'
        summary = 'A falta do novo serviço pesou no ânimo dos habitantes.'
      } else {
        summary = 'A aldeia manteve o rumo sem abrir este negócio.'
      }
    } else if (rec.kind === 'ajuda_residente') {
      const target = state.residents.find((r) => r.id === rec.targetId)
      if (didApprove) {
        if (target && target.alive && !target.emigrated && target.money >= 30) {
          verdict = 'sucesso'
          summary = `${target.firstName} estabilizou as suas finanças (${eur(target.money)}).`
        } else if (!target || target.emigrated || target.money < 15) {
          verdict = 'falha'
          summary = 'O apoio não chegou para inverter a fragilidade económica.'
        } else {
          summary = 'A situação melhorou ligeiramente, mas continua sensível.'
        }
      } else if (!target || target.emigrated || target.money < 10) {
        verdict = 'falha'
        summary = 'Sem apoio, a situação agravou-se.'
      } else {
        summary = 'O habitante procurou recuperar por conta própria.'
      }
    } else if (rec.kind === 'imposto') {
      if (now.budget >= 400 && now.avgHappiness >= rec.baseline.avgHappiness - 3) {
        verdict = 'sucesso'
        summary = `Equilíbrio fiscal positivo (${eur(now.budget)} em caixa, bem-estar ${now.avgHappiness}%).`
      } else if (now.avgHappiness < rec.baseline.avgHappiness - 5 || now.budget < 250) {
        verdict = 'falha'
        summary = 'A política fiscal deixou sinais de desgaste na aldeia.'
      } else {
        summary = 'Impacto fiscal moderado até ao momento.'
      }
    } else {
      // obras, festa, evento_inicial
      if (rec.decision !== 'recusado') {
        if (now.avgHappiness >= rec.baseline.avgHappiness && now.budget >= 250) {
          verdict = 'sucesso'
          summary = `O ânimo da aldeia manteve-se sólido (${now.avgHappiness}%) e o saldo é seguro (${eur(now.budget)}).`
        } else if (now.budget < 200 || now.avgHappiness < rec.baseline.avgHappiness - 4) {
          verdict = 'falha'
          summary = `A escolha deixou o orçamento ou o ânimo mais fraco (${eur(now.budget)}, ${now.avgHappiness}%).`
        } else {
          summary = 'Efeito moderado após a iniciativa comunitária.'
        }
      } else if (now.budget >= rec.baseline.budget) {
        verdict = 'sucesso'
        summary = 'A prudência reforçou o orçamento da Junta.'
      } else {
        summary = 'Pouco impacto visível após a recusa.'
      }
    }

    const presidentBackedWinner = didApprove === (rec.presidentStance === 'sim')
    const approvalDelta = verdict === 'sucesso'
      ? (presidentBackedWinner ? 7 : 3)
      : verdict === 'falha'
        ? (presidentBackedWinner ? -11 : -5)
        : 1

    rec.evaluation = {
      tick: state.clock.totalTicks,
      verdict,
      summary,
      approvalDelta,
    }

    // Atualizar aprovação apenas se o presidente em funções for o responsável pelo mandato avaliado.
    if (currentPresidentId && (!rec.presidentId || rec.presidentId === currentPresidentId)) {
      gov.presidentApproval = clamp((gov.presidentApproval ?? 60) + approvalDelta, 5, 98)
      if (verdict === 'sucesso') gov.presidentGoodDecisions = (gov.presidentGoodDecisions ?? 0) + 1
      if (verdict === 'falha') gov.presidentBadDecisions = (gov.presidentBadDecisions ?? 0) + 1
    }

    const memoryText = verdict === 'sucesso'
      ? `A nossa escolha em «${rec.title}» deu bons frutos: ${summary}`
      : verdict === 'falha'
        ? `A escolha em «${rec.title}» falhou — assumimos o erro: ${summary}`
        : `Avaliámos «${rec.title}»: ${summary}`
    const valence = verdict === 'sucesso' ? 6 : verdict === 'falha' ? -6 : 0
    for (const r of adults.slice(0, 3)) {
      addMemory(state, r, { type: 'evento', summary: memoryText, importance: verdict === 'misto' ? 4 : 6, valence, locationId: 'praca' })
    }
    const pres = juntaPresident(state)
    if (pres && verdict !== 'misto') {
      wallPost(state, pres, verdict === 'sucesso'
        ? `Balanço positivo de «${rec.title}»: ${summary} Obrigado à aldeia pela confiança!`
        : `Assumo o balanço difícil de «${rec.title}»: ${summary} Vamos corrigir o rumo.`)
    }
    addDiaryEntry(state, {
      category: 'governo',
      title: `Balanço (${verdict === 'sucesso' ? 'sucesso' : verdict === 'falha' ? 'falha' : 'misto'}): ${rec.title}`,
      text: `${summary} Aprovação do Presidente: ${approvalDelta >= 0 ? '+' : ''}${approvalDelta} pts (atual: ${gov.presidentApproval ?? 60}%).`,
      residentIds: pres ? [pres.id] : [],
      locationId: 'praca',
    })
  }
}

/** Eleição democrática real com 2–4 candidatos, plataformas e responsabilização do incumbente. */
export function runDemocraticElection(
  state: WorldState,
  kind: 'eleicao' | 'eleicao_antecipada' = 'eleicao',
): { winner: Resident; record: ElectionRecord } | null {
  const gov = ensureGovernment(state)
  const adults = livingAdults(state)
  const eligible = adults.filter((r) => r.age >= 25)
  if (eligible.length === 0) return null

  const impeached = new Set(gov.impeachedIds ?? [])
  let pool = eligible.filter((r) => !impeached.has(r.id))
  if (pool.length < 2) pool = eligible

  const campaignIds = state.campaign?.candidateIds ?? []
  const candidates: Resident[] = []
  const addCandidate = (r: Resident | undefined) => {
    if (r && !candidates.some((c) => c.id === r.id) && candidates.length < 4) {
      candidates.push(r)
    }
  }
  for (const id of campaignIds) addCandidate(pool.find((r) => r.id === id))
  const currentPres = state.juntaPresidentId ? pool.find((r) => r.id === state.juntaPresidentId) : undefined
  if (currentPres) addCandidate(currentPres)

  const ranked = [...pool].sort((a, b) =>
    (b.personality.extroversao + b.personality.amabilidade + b.personality.conscienciosidade)
    - (a.personality.extroversao + a.personality.amabilidade + a.personality.conscienciosidade),
  )
  for (const r of ranked) {
    if (candidates.length >= Math.min(3, pool.length)) break
    addCandidate(r)
  }
  if (candidates.length < Math.min(4, pool.length)) {
    for (const r of ranked) {
      if (candidates.length >= Math.min(4, pool.length)) break
      const p = inferPlatformForResident(state, r)
      if (!candidates.some((c) => inferPlatformForResident(state, c) === p)) addCandidate(r)
    }
  }
  if (candidates.length === 0) return null

  const tally = new Map<string, number>()
  const candPlatforms = new Map<string, PresidentPlatform>()
  for (const c of candidates) {
    tally.set(c.id, 0)
    candPlatforms.set(c.id, inferPlatformForResident(state, c))
  }

  const incumbentId = state.juntaPresidentId
  const approval = gov.presidentApproval ?? 60
  for (const voter of adults) {
    const voterPlatform = inferPlatformForResident(state, voter)
    let bestCand = candidates[0]
    let bestScore = -Infinity
    for (const c of candidates) {
      const cPlatform = candPlatforms.get(c.id)!
      const friendship = voter.id === c.id ? 60 : (voter.relationships[c.id]?.friendship ?? 0)
      let score =
        (voterPlatform === cPlatform ? 22 : 0) +
        friendship * 0.45 +
        c.personality.amabilidade * 0.25 +
        c.personality.conscienciosidade * 0.2 +
        nextInt(state, -10, 10)
      if (c.id === incumbentId) score += (approval - 55) * 0.9
      if (score > bestScore) {
        bestScore = score
        bestCand = c
      }
    }
    tally.set(bestCand.id, (tally.get(bestCand.id) ?? 0) + 1)
  }

  const totalVotes = Math.max(1, [...tally.values()].reduce((a, b) => a + b, 0))
  const results: ElectionCandidateResult[] = candidates
    .map((c) => {
      const votes = tally.get(c.id) ?? 0
      const platform = candPlatforms.get(c.id)!
      return {
        residentId: c.id,
        name: c.name,
        platform,
        votes,
        votePct: Math.round((votes / totalVotes) * 100),
        promise: state.campaign?.promises?.[c.id] ?? DEFAULT_PROMISES[platform],
      }
    })
    .sort((a, b) => b.votes - a.votes)

  const winnerResult = results[0]
  const winner = candidates.find((c) => c.id === winnerResult.residentId)!
  const turnoutPct = clamp(72 + nextInt(state, 0, 24), 72, 96)

  recordElectionWinner(state, winner.id)
  gov.presidentPlatform = winnerResult.platform
  gov.presidentApproval = clamp(54 + Math.round((winnerResult.votePct - 45) * 0.4), 50, 76)
  gov.presidentGoodDecisions = 0
  gov.presidentBadDecisions = 0
  gov.impeachedIds = []

  const runnerUp = results[1]
  const summary = kind === 'eleicao_antecipada'
    ? `${winner.name} (${PLATFORM_LABELS[winnerResult.platform].name}) venceu as eleições antecipadas com ${winnerResult.votePct}% dos votos${runnerUp ? `, à frente de ${runnerUp.name} (${runnerUp.votePct}%)` : ''}.`
    : `${winner.name} (${PLATFORM_LABELS[winnerResult.platform].name}) venceu com ${winnerResult.votePct}% dos votos${runnerUp ? `, à frente de ${runnerUp.name} (${runnerUp.votePct}%)` : ''}.`

  const record: ElectionRecord = {
    id: `elec_${state.clock.year}_${state.clock.totalTicks}`,
    tick: state.clock.totalTicks,
    year: state.clock.year,
    kind,
    winnerId: winner.id,
    winnerName: winner.name,
    winnerPlatform: winnerResult.platform,
    turnoutPct,
    totalVoters: totalVotes,
    candidates: results,
    summary,
  }
  gov.electionHistory = [record, ...(gov.electionHistory ?? [])].slice(0, 20)
  return { winner, record }
}

/** Moção de censura (destituição) contra o Presidente eleito. */
export function runImpeachmentMotion(state: WorldState, reason?: string): ElectionRecord | null {
  const gov = ensureGovernment(state)
  const formerId = state.juntaPresidentId
  if (!formerId) return null
  const former = state.residents.find((r) => r.id === formerId && r.alive && !r.emigrated)
  if (!former) return null

  const adults = livingAdults(state)
  if (adults.length === 0) return null

  const approval = gov.presidentApproval ?? 35
  const bad = gov.presidentBadDecisions ?? 0
  let votesToRemove = 0
  let votesToKeep = 0

  for (const r of adults) {
    if (r.id === former.id) {
      votesToKeep += 1
      continue
    }
    const friendship = r.relationships[former.id]?.friendship ?? 0
    const removeScore = (50 - approval) * 1.15 + bad * 8 - friendship * 0.25 + (r.mood < 0 ? 10 : 0) + nextInt(state, -10, 10)
    if (removeScore >= 6) votesToRemove += 1
    else votesToKeep += 1
  }

  gov.lastImpeachmentTick = state.clock.totalTicks
  const turnoutPct = clamp(78 + nextInt(state, 0, 18), 78, 96)
  const removed = votesToRemove > votesToKeep

  if (removed) {
    gov.impeachedIds = [former.id]
    state.juntaPresidentId = null
    gov.presidentElectedYear = null
    shiftMood(former, -16)
    addMemory(state, former, {
      type: 'evento',
      summary: 'Fui destituído(a) da Junta por moção de censura dos habitantes.',
      importance: 10,
      valence: -9,
      locationId: 'praca',
    })
    const record: ElectionRecord = {
      id: `impeach_${state.clock.totalTicks}`,
      tick: state.clock.totalTicks,
      year: state.clock.year,
      kind: 'mocao_censura',
      winnerId: null,
      winnerName: 'Destituição aprovada',
      turnoutPct,
      totalVoters: votesToRemove + votesToKeep,
      candidates: [],
      summary: `${former.name} foi destituído(a) da Junta (${votesToRemove} para destituir × ${votesToKeep} para manter).${reason ? ` ${reason}` : ''}`,
      impeachedPresidentName: former.name,
      votesToRemove,
      votesToKeep,
    }
    gov.electionHistory = [record, ...(gov.electionHistory ?? [])].slice(0, 20)
    addDiaryEntry(state, {
      category: 'governo',
      title: `Destituição na Junta: ${former.firstName} afastado(a)`,
      text: `${record.summary} Foram convocadas eleições antecipadas de imediato.`,
      residentIds: [former.id],
      locationId: 'praca',
      isMilestone: true,
    })
    wallPost(state, former, `Aceito a decisão da aldeia: fui destituído(a) por ${votesToRemove}×${votesToKeep}. Desejo sucesso a quem se seguir.`)

    const early = runDemocraticElection(state, 'eleicao_antecipada')
    if (early) {
      shiftMood(early.winner, 18)
      addMemory(state, early.winner, {
        type: 'evento',
        summary: `Venci as eleições antecipadas em ${state.villageName}!`,
        importance: 10,
        valence: 9,
        locationId: 'praca',
      })
      addDiaryEntry(state, {
        category: 'evento',
        title: `Eleições antecipadas: ${early.winner.firstName} venceu`,
        text: early.record.summary,
        residentIds: [early.winner.id],
        locationId: 'praca',
        isMilestone: true,
      })
    }
    return record
  }

  gov.presidentApproval = clamp(approval + 6, 5, 95)
  const record: ElectionRecord = {
    id: `impeach_${state.clock.totalTicks}`,
    tick: state.clock.totalTicks,
    year: state.clock.year,
    kind: 'mocao_censura',
    winnerId: former.id,
    winnerName: former.name,
    turnoutPct,
    totalVoters: votesToRemove + votesToKeep,
    candidates: [],
    summary: `Moção de censura chumbada: ${former.name} mantém-se em funções (${votesToKeep} para manter × ${votesToRemove} para destituir).`,
    impeachedPresidentName: former.name,
    votesToRemove,
    votesToKeep,
  }
  gov.electionHistory = [record, ...(gov.electionHistory ?? [])].slice(0, 20)
  addDiaryEntry(state, {
    category: 'governo',
    title: `Moção de censura chumbada: ${former.firstName} continua`,
    text: record.summary,
    residentIds: [former.id],
    locationId: 'praca',
  })
  return record
}

/** Verifica diariamente se há descontentamento suficiente para moção de censura. */
export function stepImpeachmentCheck(state: WorldState, newDay: boolean): void {
  if (!newDay) return
  const gov = ensureGovernment(state)
  if (gov.autonomyMode === false) return
  if (!state.juntaPresidentId) return
  if (state.clock.totalTicks - (gov.lastImpeachmentTick ?? -9999) < 24 * 25) return

  const approval = gov.presidentApproval ?? 60
  const bad = gov.presidentBadDecisions ?? 0
  if (approval <= 36 || (bad >= 2 && approval <= 44)) {
    runImpeachmentMotion(state, `Aprovação popular em ${approval}% após ${bad} falha(s) avaliada(s).`)
  }
}
