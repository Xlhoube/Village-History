// Governo Local — a Junta de Freguesia da aldeia.
// Substitui a antiga "Mão do Destino": já não há intervenções mágicas.
// Os habitantes apresentam pedidos (casa, serviço, obras, subsídio, ajuda,
// festa) e quem observa decide como Junta: aprovar custa orçamento,
// rejeitar é grátis mas tem consequências sociais. Limites anti-abuso:
// uma proposta de cada vez, prazo para responder, orçamento finito com
// dotação diária, e nunca se força destino pessoal (casamentos, mortes).
import type { DecisionCard, GovernmentRequest, GovernmentRequestStatus, GovernmentState, Resident, Service, TaxReport, WorldState } from '../types/simulation'
import { shiftMood } from '../agents/personality'
import { addDiaryEntry } from './diary'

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
/** Subsídio do Governo (legislativo) para a Junta de Freguesia:
 *  transferência de instalação na fundação (incluída no orçamento
 *  inicial de 2.400€ das aldeias de colonos), transferência mensal
 *  por habitante e prémio por cumprir o objetivo inicial em 7 dias.
 *  Tudo registado no livro de caixa — nunca é dinheiro mágico. */
export const LEGISLATIVE_SUBSIDY_FOUNDING_GRANT = 900
export const LEGISLATIVE_SUBSIDY_MONTHLY_BASE = 100
export const LEGISLATIVE_SUBSIDY_PER_RESIDENT = 2
export const LEGISLATIVE_OBJECTIVE_BONUS = 300
export function legislativeSubsidyMonthly(population: number): number {
  return LEGISLATIVE_SUBSIDY_MONTHLY_BASE + Math.max(0, population) * LEGISLATIVE_SUBSIDY_PER_RESIDENT
}
/** Pagamentos recorrentes são diários: os valores mensais de referência
 *  são divididos por 30, sem inflacionar o total do mês. */
export const FINANCE_DAYS_PER_MONTH = 30
export const dailyAmount = (monthly: number) => Math.round((monthly / FINANCE_DAYS_PER_MONTH) * 100) / 100
export function legislativeSubsidyDaily(population: number): number {
  return dailyAmount(legislativeSubsidyMonthly(population))
}
export const financeDayKey = (state: WorldState) => `${state.clock.year}-${state.clock.month}-${state.clock.day}`
const financeMonthKey = (state: WorldState) => `${state.clock.year}-${state.clock.month}`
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
 *  o adulto mais velho. Interino e eleito são registos SEPARADOS:
 *  WorldState.juntaPresidentId só guarda quem ganhou uma eleição;
 *  o interino vive em government.interimPresidentId. Carimbar o interino
 *  como eleito (bug antigo) cancelava a primeira eleição para sempre. */
export const PRESIDENT_LABEL = 'Presidente da Junta'
export const PRESIDENT_INTERIM_LABEL = 'Presidente interino da Junta'

/** Ano do próximo 12 de outubro (eleições): este ano se ainda vem aí,
 *  senão o seguinte. É a primeira eleição de uma aldeia nova. */
export function nextOctoberElectionYear(clock: { year: number; month: number; day: number }): number {
  return clock.month < 10 || (clock.month === 10 && clock.day <= 12) ? clock.year : clock.year + 1
}

/** Eleito válido (ganhou eleição, vivo e na aldeia), ou null. */
export function electedPresidentIdOf(state: WorldState): string | null {
  const elected = state.residents.find((r) => r.id === state.juntaPresidentId && r.alive && !r.emigrated)
  return elected?.id ?? null
}

/** Interino: adulto mais velho elegível, enquanto não há eleito válido. */
export function interimPresidentIdOf(state: WorldState): string | null {
  if (electedPresidentIdOf(state)) return null
  const adults = state.residents.filter((r) => r.alive && !r.emigrated && r.age >= 25 && !r.isClergy)
  if (adults.length === 0) return null
  return [...adults].sort((a, b) => b.age - a.age || a.id.localeCompare(b.id))[0].id
}

/** Id de quem preside agora (eleito ou interino), sem mutar o estado.
 *  Fonte única para lista, ficha, mapa e Governo mostrarem a mesma pessoa. */
export function juntaPresidentIdOf(state: WorldState): string | null {
  return electedPresidentIdOf(state) ?? interimPresidentIdOf(state)
}

export function isJuntaPresident(state: WorldState, residentId: string): boolean {
  return juntaPresidentIdOf(state) === residentId
}

/** Verdadeiro se quem preside é interino (ainda sem eleição ganha). */
export function isInterimPresident(state: WorldState, residentId?: string): boolean {
  const interim = interimPresidentIdOf(state)
  return interim !== null && (residentId === undefined || interim === residentId)
}

/** Etiqueta certa para quem preside: eleito vs interino. */
export function presidentLabelOf(state: WorldState): string {
  return isInterimPresident(state) ? PRESIDENT_INTERIM_LABEL : PRESIDENT_LABEL
}

/** Quem preside agora. Regista o interino no sítio dele — nunca em
 *  juntaPresidentId, que fica reservado ao eleito. */
export function juntaPresident(state: WorldState): Resident | null {
  const id = juntaPresidentIdOf(state)
  if (state.government) state.government.interimPresidentId = interimPresidentIdOf(state)
  return id ? state.residents.find((r) => r.id === id) ?? null : null
}

/** Eleição devida? 12 de outubro do ano marcado — ou qualquer dia
 *  depois, se a data passou sem eleição (sucessão/atraso não se perde). */
export function electionDue(state: WorldState): boolean {
  const gov = state.government
  if (!gov?.nextElectionYear) return false
  const { year, month, day } = state.clock
  if (year > gov.nextElectionYear) return true
  return year === gov.nextElectionYear && (month > 10 || (month === 10 && day >= 12))
}

/** Regista o vencedor de uma eleição: eleito a sério, interino sai,
 *  próxima eleição daqui a 4 anos (12 de outubro). */
export function recordElectionWinner(state: WorldState, winnerId: string): void {
  const gov = ensureGovernment(state) // antes: a migração não pode apagar o vencedor
  state.juntaPresidentId = winnerId
  gov.presidentElectedYear = state.clock.year
  gov.interimPresidentId = null
  gov.nextElectionYear = state.clock.year + 4
}

/**
 * Sucessão diária: se o eleito morreu/emigrou (ou o interino deixou de
 * o ser), o adulto mais velho assume interinamente já hoje e marca-se
 * eleição para o próximo outubro. Sem isto, um presidente emigrado
 * ficava "eleito" para sempre e nunca havia nova eleição.
 */
export function stepGovernmentSuccession(state: WorldState, newDay: boolean): void {
  if (!newDay) return
  const gov = ensureGovernment(state)
  const electedId = state.juntaPresidentId
  if (electedId && !electedPresidentIdOf(state)) {
    const former = state.residents.find((r) => r.id === electedId)
    state.juntaPresidentId = null
    gov.presidentElectedYear = null
    gov.nextElectionYear = nextOctoberElectionYear(state.clock)
    const interim = juntaPresident(state)
    addDiaryEntry(state, {
      category: 'governo',
      title: interim ? `Sucessão na Junta: ${interim.firstName} preside interinamente` : 'Junta sem presidente',
      text: `${former?.name ?? 'O presidente eleito'} já não pode presidir (${former && !former.alive ? 'faleceu' : 'emigrou'}). ${interim ? `${interim.name}, o adulto mais velho, assume interinamente até às eleições de 12 de outubro de ${gov.nextElectionYear}.` : `Não há adulto elegível; eleições a 12 de outubro de ${gov.nextElectionYear}.`}`,
      residentIds: interim ? [interim.id] : [],
      locationId: 'praca',
      isMilestone: true,
    })
    return
  }
  // Interino registado pode ter morrido/emigrado/envelhecido a ordem:
  // refrescar o registo todos os dias (o cálculo já é diário e puro).
  gov.interimPresidentId = interimPresidentIdOf(state)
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
  // Presidente: separar interino de eleito. Saves antigos carimbavam o
  // interino em juntaPresidentId sem eleição nenhuma — só conta como
  // eleito quem tem registo de vitória eleitoral no diário/eventos.
  if (gov.presidentElectedYear === undefined) {
    const stamped = state.juntaPresidentId
    const electionEntry = stamped
      ? (state.diary ?? []).find((d) => d.title.startsWith('Eleições para a Junta:') && d.residentIds?.includes(stamped))
      : undefined
    const electionEvent = stamped
      ? (state.activeEvents ?? []).find((e) => e.type === 'eleicoes_junta' && e.electedPresidentId === stamped)
      : undefined
    if (stamped && (electionEntry || electionEvent)) {
      gov.presidentElectedYear = electionEntry?.year ?? state.clock.year
      gov.nextElectionYear = gov.presidentElectedYear + 4
      gov.interimPresidentId = null
    } else {
      if (stamped) gov.interimPresidentId = stamped
      state.juntaPresidentId = null
      gov.presidentElectedYear = null
      gov.nextElectionYear = nextOctoberElectionYear(state.clock)
    }
  }
  gov.nextElectionYear ??= nextOctoberElectionYear(state.clock)
  gov.proposalCooldowns ??= {}
  gov.ledger ??= []
  gov.loans ??= []
  // Subsídio legislativo: saves antigos não recebem instalação
  // retroativa (o orçamento inicial já a incluía nas aldeias de
  // colonos); a transferência mensal começa no mês seguinte.
  gov.legislativeSubsidy ??= {
    foundingGrant: state.villageProfile?.founding ? LEGISLATIVE_SUBSIDY_FOUNDING_GRANT : 0,
    totalReceived: state.villageProfile?.founding ? LEGISLATIVE_SUBSIDY_FOUNDING_GRANT : 0,
    lastMonthKey: `${state.clock.year}-${state.clock.month}`,
  }
  gov.lastPublicServicesMonthKey ??= `${state.clock.year}-${state.clock.month}`
  // Migração mensal -> diária: se o mês corrente já foi pago pelo sistema
  // antigo, o diário começa amanhã; não há cobrança dupla nem retroativa.
  const todayKey = financeDayKey(state)
  const monthKeyNow = financeMonthKey(state)
  gov.lastGrantDayKey ??= gov.lastGrantMonthKey === monthKeyNow ? todayKey : ''
  gov.lastTaxDayKey ??= gov.lastTaxMonthKey === monthKeyNow ? todayKey : ''
  gov.lastPublicServicesDayKey ??= gov.lastPublicServicesMonthKey === monthKeyNow ? todayKey : ''
  if (gov.legislativeSubsidy) gov.legislativeSubsidy.lastDayKey ??= gov.legislativeSubsidy.lastMonthKey === monthKeyNow ? todayKey : ''
  // Lista de pedidos: saves antigos reconstroem-na do histórico —
  // expirado sem resposta fica «a aguardar», nunca se perde.
  if (!gov.requests) {
    gov.requests = (gov.history ?? []).map((h, i) => ({
      id: `req_old_${h.tick}_${i}`, title: h.title, cost: h.cost,
      status: h.outcome === 'aprovada' ? 'aprovado' as const : h.outcome === 'rejeitada' ? 'recusado' as const : 'aguardar' as const,
      tick: h.tick, updatedTick: h.tick,
      note: h.outcome === 'expirada' ? 'Sem resposta — a aguardar nova apresentação' : undefined,
    }))
  }
  // Pedidos antigos sem tipo/custo (reconstruídos do histórico):
  // inferir pelo título para poderem ser respondidos na lista.
  for (const r of gov.requests ?? []) {
    if ((r.status === 'aguardar' || r.status === 'por_aprovar') && !r.kind) {
      const inferred = inferGovernmentRequest(r.title)
      if (inferred) { r.kind = inferred.kind; if (!r.cost) r.cost = inferred.cost }
    }
  }
  if (state.pendingDecision) registerGovernmentRequest(state, state.pendingDecision)
  gov.autonomyMode ??= true
  gov.presidentApproval ??= 60
  gov.presidentGoodDecisions ??= 0
  gov.presidentBadDecisions ??= 0
  gov.impeachedIds ??= []
  gov.autonomousVotes ??= []
  gov.electionHistory ??= []
  juntaPresident(state)
  return state.government
}

/** Entrada de subsídio legislativo: respeita o teto do orçamento,
 *  regista no livro de caixa e acumula no total recebido. */
export function payLegislativeSubsidy(state: WorldState, amount: number, label: string): number {
  const gov = ensureGovernment(state)
  const paid = round2(Math.min(amount, Math.max(0, BUDGET_CAP - gov.budget)))
  if (paid <= 0) return 0
  gov.budget = round2(gov.budget + paid)
  gov.legislativeSubsidy!.totalReceived = round2(gov.legislativeSubsidy!.totalReceived + paid)
  recordLedger(state, label, paid)
  return paid
}

/** Instalação da fundação: os 900€ já estão dentro dos 2.400€ do
 *  orçamento inicial — aqui só ficam registados no livro de caixa. */
export function recordFoundingLegislativeSubsidy(state: WorldState): void {
  const gov = ensureGovernment(state)
  const label = 'Subsídio legislativo de instalação (fundação)'
  if ((gov.ledger ?? []).some((l) => l.label === label)) return
  gov.legislativeSubsidy!.foundingGrant = LEGISLATIVE_SUBSIDY_FOUNDING_GRANT
  if (gov.legislativeSubsidy!.totalReceived < LEGISLATIVE_SUBSIDY_FOUNDING_GRANT) {
    gov.legislativeSubsidy!.totalReceived = LEGISLATIVE_SUBSIDY_FOUNDING_GRANT
  }
  recordLedger(state, label, LEGISLATIVE_SUBSIDY_FOUNDING_GRANT)
}

/** Dotação diária da Junta + subsídio legislativo diário do Governo,
 *  com teto para não acumular sem fim. Devolve o total que entrou. */
export function stepGovernmentBudget(state: WorldState): number {
  const gov = ensureGovernment(state)
  const key = financeDayKey(state)
  if (gov.lastGrantDayKey === key) return 0
  gov.lastGrantDayKey = key
  gov.lastGrantMonthKey = financeMonthKey(state)
  const pop = state.residents.filter((r) => r.alive && !r.emigrated).length
  const grant = dailyAmount(gov.monthlyGrant + pop * 5)
  const before = gov.budget
  gov.budget = round2(Math.min(BUDGET_CAP, gov.budget + grant))
  recordLedger(state, 'Dotação diária', gov.budget - before)
  gov.legislativeSubsidy!.lastDayKey = key
  gov.legislativeSubsidy!.lastMonthKey = financeMonthKey(state)
  payLegislativeSubsidy(
    state, legislativeSubsidyDaily(pop), 'Subsídio legislativo diário do Governo',
  )
  return round2(gov.budget - before)
}

/** Regista uma entrada (+) ou saída (−) no livro de caixa da Junta. */
export function recordLedger(state: WorldState, label: string, amount: number): void {
  if (!amount) return
  const gov = ensureGovernment(state)
  gov.ledger = [{ tick: state.clock.totalTicks, label, amount: round2(amount) }, ...(gov.ledger ?? [])].slice(0, 240)
}

function trimRequests(gov: GovernmentState): void {
  const all = gov.requests ?? []
  const active = all.filter((r) => r.status === 'por_aprovar' || r.status === 'aguardar')
  const done = all.filter((r) => r.status === 'aprovado' || r.status === 'recusado')
    .sort((a, b) => b.updatedTick - a.updatedTick).slice(0, 30)
  gov.requests = [...active, ...done].sort((a, b) => b.updatedTick - a.updatedTick)
}

/** Tipo e custo típicos de um pedido antigo, inferidos do título. */
export function inferGovernmentRequest(title: string): { kind: import('../types/simulation').ProposalKind; cost: number } | null {
  const t = title.toLowerCase()
  if (t.includes('nova casa') || t.includes('nova moradia')) return { kind: 'nova_casa', cost: 900 }
  if (t.includes('apartamento')) return { kind: 'apartamentos', cost: 1800 }
  if (t.includes('alojamento') || t.includes('pensão') || t.includes('pensao')) return { kind: 'alojamento', cost: 800 }
  if (t.includes('festa')) return { kind: 'festa', cost: 180 }
  if (t.includes('obras')) return { kind: 'obras', cost: 350 }
  if (t.includes('construir') || t.includes('abrir')) return { kind: 'novo_servico', cost: 400 }
  return null
}

/** Regista (ou reativa) um pedido na lista do Governo: «por aprovar».
 *  Um pedido igual que estava «a aguardar» volta a «por aprovar»
 *  na mesma linha — não se duplica nem se perde. */
export function registerGovernmentRequest(state: WorldState, card: DecisionCard): GovernmentRequest {
  const gov = state.government!
  gov.requests ??= []
  const same = gov.requests.find((r) => r.id === card.id)
    ?? gov.requests.find((r) => r.status === 'aguardar' && r.kind === card.kind
      && (r.businessId ?? '') === (card.businessId ?? '')
      && (r.targetId ?? '') === (card.targetId ?? ''))
    ?? gov.requests.find((r) => r.status === 'aguardar' && !r.kind && r.title === card.title)
  if (same) {
    same.id = card.id; same.title = card.title; same.requesterName = card.requesterName; same.requesterId = card.requesterId; same.card = { ...card }
    same.kind = card.kind; same.businessId = card.businessId; same.targetId = card.targetId
    same.cost = card.budgetCost ?? 0; same.status = 'por_aprovar'; same.note = undefined; same.noticeSnoozedTick = undefined
    same.updatedTick = state.clock.totalTicks
    trimRequests(gov)
    return same
  }
  const req: GovernmentRequest = {
    id: card.id, title: card.title, requesterName: card.requesterName, requesterId: card.requesterId, kind: card.kind, card: { ...card },
    businessId: card.businessId, targetId: card.targetId, cost: card.budgetCost ?? 0,
    status: 'por_aprovar', tick: card.tick, updatedTick: state.clock.totalTicks,
  }
  gov.requests.unshift(req)
  trimRequests(gov)
  return req
}

/** Muda o estado de um pedido na lista (aprovado/aguardar/recusado). */
export function setGovernmentRequestStatus(
  state: WorldState, card: DecisionCard, status: GovernmentRequestStatus, note?: string,
): void {
  const req = registerGovernmentRequest(state, card)
  req.status = status
  req.note = note
  req.updatedTick = state.clock.totalTicks
  trimRequests(state.government!)
}

export function recordGovernmentOutcome(
  state: WorldState,
  title: string,
  outcome: 'aprovada' | 'rejeitada' | 'expirada',
  cost: number,
  card?: DecisionCard,
): void {
  const gov = ensureGovernment(state)
  gov.history.unshift({ tick: state.clock.totalTicks, title, outcome, cost })
  gov.history = gov.history.slice(0, 20)
  if (outcome === 'aprovada') gov.totalApproved += 1
  else if (outcome === 'rejeitada') gov.totalRejected += 1
  else gov.totalExpired += 1
  if (card) {
    // Expirado/sem orçamento não desaparece: fica «a aguardar».
    setGovernmentRequestStatus(state, card,
      outcome === 'aprovada' ? 'aprovado' : outcome === 'rejeitada' ? 'recusado' : 'aguardar',
      outcome === 'expirada' ? 'Sem resposta — a aguardar nova apresentação' : undefined)
  }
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
    const amount = round2(Math.min(TAX_RESIDENT_CAP / FINANCE_DAYS_PER_MONTH, ((r.money - TAX_RESIDENT_ALLOWANCE) * rate) / FINANCE_DAYS_PER_MONTH, Math.max(0, r.money - TAX_RESIDENT_FLOOR)))
    if (amount > 0) residents.push({ amount, apply: (f) => { const paid = round2(amount * f); r.money = round2(r.money - paid); return paid } })
    else exempt += 1
  }
  const services: TaxLine[] = []
  for (const sv of state.services) {
    if (sv.permanentlyClosed || EXEMPT_SERVICE_TYPES.has(sv.type) || sv.cash <= TAX_SERVICE_ALLOWANCE) continue
    const amount = round2(Math.min(TAX_SERVICE_CAP / FINANCE_DAYS_PER_MONTH, ((sv.cash - TAX_SERVICE_ALLOWANCE) * rate) / FINANCE_DAYS_PER_MONTH, Math.max(0, sv.cash - TAX_SERVICE_FLOOR)))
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

/** Ativa ou desativa a autonomia total dos habitantes na governação da Junta. */
export function setAutonomyMode(state: WorldState, enabled: boolean): { ok: boolean; message: string } {
  const gov = ensureGovernment(state)
  gov.autonomyMode = enabled
  return {
    ok: true,
    message: enabled
      ? 'Autonomia total ativada: os habitantes debatem e votam pedidos e impostos por conta própria.'
      : 'Modo manual ativado: podes deliberar diretamente sobre os pedidos da Junta.',
  }
}

/** Cobrança mensal do imposto local. Devolve o relatório, ou null se já cobrado este mês. */
export function collectLocalTaxes(state: WorldState): TaxReport | null {
  const gov = ensureGovernment(state)
  const key = financeMonthKey(state)
  const dayKey = financeDayKey(state)
  if (gov.lastTaxDayKey === dayKey) return null
  gov.lastTaxDayKey = dayKey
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
  gov.taxSatisfaction = Math.min(95, Math.max(5, Math.round((gov.taxSatisfaction ?? target) * 0.98 + target * 0.02)))
  const moodDelta = state.clock.day === 1 ? (rate <= 0.08 ? 1 : rate <= 0.1 ? 0 : rate <= 0.12 ? -2 : -4) : 0
  if (moodDelta !== 0) {
    for (const r of state.residents) if (r.alive && !r.emigrated && !isResidentTaxExempt(r)) shiftMood(r, moodDelta)
  }
  const report: TaxReport = {
    monthKey: key, dayKey, rate, residentTax, serviceTax, total,
    taxpayers: factor > 0 ? residents.length : 0, servicesTaxed: factor > 0 ? services.length : 0, exempt,
    budgetAfter: gov.budget, satisfaction: gov.taxSatisfaction,
  }
  recordLedger(state, `Imposto local (${Math.round(rate * 100)}%)`, total)
  gov.lastTaxReport = report
  gov.taxHistory = [report, ...(gov.taxHistory ?? [])].slice(0, 90)
  return report
}

/** Água e luz são cobradas diariamente a cada casa/edifício e geridas
 *  por quem administra cada rede. Saúde e educação são grátis para os
 *  habitantes: a Junta paga-as diariamente com impostos. Os valores
 *  mensais abaixo são a referência; o pagamento é mensal/30 por dia. */
export const UTILITY_MONTHLY_TARIFF: Record<string, number> = { agua: 20, luz: 28 }
export const UTILITY_BUILDING_TARIFF: Record<string, number> = { agua: 30, luz: 42 }
export const PUBLIC_MONTHLY_FUNDING: Record<string, number> = { srv_saude: 260, srv_escola: 220 }
export const UTILITY_DAILY_TARIFF: Record<string, number> = { agua: dailyAmount(20), luz: dailyAmount(28) }
export const UTILITY_BUILDING_DAILY_TARIFF: Record<string, number> = { agua: dailyAmount(30), luz: dailyAmount(42) }
export const PUBLIC_DAILY_FUNDING: Record<string, number> = { srv_saude: dailyAmount(260), srv_escola: dailyAmount(220) }
/** 25% do lucro diário de cada rede reverte para a Junta (nasceu com
 *  subsídio). Sem lucro, sem transferência; o que o teto/caixa impedir
 *  fica em dívida para o dia seguinte, não desaparece. */
export const UTILITY_PROFIT_SHARE_RATE = 0.25
export interface PublicServicesReport {
  monthKey: string; dayKey: string
  waterBilled: number; powerBilled: number; households: number
  buildings: number; waterFromBuildings: number; powerFromBuildings: number
  healthFunded: number; educationFunded: number
  waterProfit: number; powerProfit: number
  waterProfitShare: number; powerProfitShare: number
  arrears: number
}

export function recordUtilityExpense(state: WorldState, service: Service, amount: number): void {
  const isUtility = service.type === 'agua' || service.type === 'luz'
  const isPublic = service.id in PUBLIC_MONTHLY_FUNDING
  if ((!isUtility && !isPublic) || amount <= 0) return
  const dayKey = financeDayKey(state)
  const monthKey = financeMonthKey(state)
  service.utilityAccounts ??= { monthKey, dayKey, revenue: 0, expenses: 0 }
  if (isPublic && service.utilityAccounts.dayKey !== dayKey) {
    service.utilityAccounts = { monthKey, dayKey, revenue: 0, expenses: 0 }
  }
  service.utilityAccounts.expenses = round2(service.utilityAccounts.expenses + amount)
}

export function serviceDailyAccount(service: Service): { revenue: number; expenses: number; result: number } {
  const revenue = service.utilityAccounts?.revenue ?? 0
  const expenses = service.utilityAccounts?.expenses ?? 0
  return { revenue, expenses, result: round2(revenue - expenses) }
}
/** Compatibilidade de leitura; a conta corrente passou a ser diária. */
export const serviceMonthlyAccount = serviceDailyAccount

function settleUtilityProfitShare(state: WorldState, service: Service, currentDayKey: string): { profit: number; share: number } {
  const accounts = service.utilityAccounts
  if (!accounts || accounts.dayKey === currentDayKey) return { profit: 0, share: 0 }
  const profit = round2(accounts.revenue - accounts.expenses)
  const gov = ensureGovernment(state)
  const due = round2((service.utilityShareDue ?? 0) + Math.max(0, profit) * UTILITY_PROFIT_SHARE_RATE)
  const share = round2(Math.min(due, Math.max(0, service.cash), Math.max(0, BUDGET_CAP - gov.budget)))
  service.utilityShareDue = round2(due - share)
  if (share > 0) {
    service.cash = round2(service.cash - share)
    gov.budget = round2(gov.budget + share)
    recordLedger(state, service.type === 'agua'
      ? `Parte da Junta no lucro diário da água (${Math.round(UTILITY_PROFIT_SHARE_RATE * 100)}%)`
      : `Parte da Junta no lucro diário da luz (${Math.round(UTILITY_PROFIT_SHARE_RATE * 100)}%)`, share)
  }
  service.utilityAccounts = {
    monthKey: financeMonthKey(state), dayKey: currentDayKey, revenue: 0, expenses: 0,
    lastMonthKey: accounts.monthKey, lastDayKey: accounts.dayKey, lastProfit: profit, lastShare: share,
  }
  return { profit, share }
}

export function utilityConnections(state: WorldState, service: Service): { households: number; buildings: number; expectedMonthly: number; expectedDaily: number; arrears: number } {
  const homes = new Set<string>()
  for (const r of state.residents) {
    if (r.alive && !r.emigrated && r.age >= 18 && r.homeId) homes.add(r.homeId)
  }
  const buildings = state.services.filter((x) => x.id !== service.id && !x.permanentlyClosed).length
  const expectedDaily = round2(homes.size * (UTILITY_DAILY_TARIFF[service.type] ?? 0)
    + buildings * (UTILITY_BUILDING_DAILY_TARIFF[service.type] ?? 0))
  const arrears = round2(Object.values(service.utilityArrears ?? {}).reduce((a, b) => a + b, 0))
  return { households: homes.size, buildings, expectedMonthly: round2(expectedDaily * FINANCE_DAYS_PER_MONTH), expectedDaily, arrears }
}

export function stepPublicServicesEconomy(state: WorldState): PublicServicesReport | null {
  const gov = ensureGovernment(state)
  const monthKey = financeMonthKey(state)
  const dayKey = financeDayKey(state)
  gov.lastPublicServicesDayKey = dayKey
  gov.lastPublicServicesMonthKey = monthKey
  const report: PublicServicesReport = { monthKey, dayKey, waterBilled: 0, powerBilled: 0, households: 0, buildings: 0, waterFromBuildings: 0, powerFromBuildings: 0, healthFunded: 0, educationFunded: 0, waterProfit: 0, powerProfit: 0, waterProfitShare: 0, powerProfitShare: 0, arrears: 0 }
  let didSomething = false

  for (const service of state.services) {
    const funding = PUBLIC_DAILY_FUNDING[service.id]
    if (!funding || service.permanentlyClosed) continue
    if (!service.publicFundedDayKey && service.publicFundedMonthKey === monthKey) {
      service.publicFundedDayKey = dayKey // já pago este mês pelo sistema antigo
      continue
    }
    if (service.publicFundedDayKey === dayKey) continue
    service.publicFundedDayKey = dayKey
    service.publicFundedMonthKey = monthKey
    service.serviceFee = 0
    const due = round2((service.publicFundingDue ?? 0) + funding)
    const paid = round2(Math.min(due, Math.max(0, gov.budget)))
    service.publicFundingDue = round2(due - paid)
    didSomething = true
    if (paid > 0) {
      const label = service.id === 'srv_saude' ? 'Saúde gratuita diária (impostos)' : 'Educação gratuita diária (impostos)'
      gov.budget = round2(gov.budget - paid)
      service.cash = round2(service.cash + paid)
      recordLedger(state, label, -paid)
      if (!service.utilityAccounts || service.utilityAccounts.dayKey !== dayKey) {
        service.utilityAccounts = { monthKey, dayKey, revenue: 0, expenses: 0 }
      }
      service.utilityAccounts.revenue = round2(service.utilityAccounts.revenue + paid)
    }
    if (service.id === 'srv_saude') report.healthFunded = paid
    else report.educationFunded = paid
  }

  const payerByHome = new Map<string, Resident>()
  for (const r of state.residents) {
    if (!r.alive || r.emigrated || r.age < 18 || !r.homeId) continue
    const cur = payerByHome.get(r.homeId)
    if (!cur || r.money > cur.money) payerByHome.set(r.homeId, r)
  }
  report.households = payerByHome.size
  report.buildings = state.services.filter((x) => !x.permanentlyClosed).length

  const dueUtilities = state.services.filter((service) => {
    if (!UTILITY_DAILY_TARIFF[service.type] || service.permanentlyClosed) return false
    if (!service.utilityBilledDayKey && service.utilityBilledMonthKey === monthKey) {
      service.utilityBilledDayKey = dayKey
      return false
    }
    return service.utilityBilledDayKey !== dayKey
  })
  for (const service of dueUtilities) {
    const settled = settleUtilityProfitShare(state, service, dayKey)
    if (service.type === 'agua') { report.waterProfit = settled.profit; report.waterProfitShare = settled.share }
    else { report.powerProfit = settled.profit; report.powerProfitShare = settled.share }
  }

  for (const service of dueUtilities) {
    const tariff = UTILITY_DAILY_TARIFF[service.type]
    service.utilityBilledDayKey = dayKey
    service.utilityBilledMonthKey = monthKey
    service.serviceFee = tariff
    didSomething = true
    service.utilityArrears ??= {}
    let billed = 0
    let fromBuildings = 0
    let connectionsPaid = 0
    for (const [homeId, payer] of payerByHome) {
      const due = round2((service.utilityArrears[homeId] ?? 0) + tariff)
      const paid = round2(Math.min(due, Math.max(0, payer.money - 40)))
      payer.money = round2(payer.money - paid)
      service.utilityArrears[homeId] = round2(due - paid)
      billed = round2(billed + paid)
      if (paid > 0) connectionsPaid += 1
    }
    const buildingTariff = UTILITY_BUILDING_DAILY_TARIFF[service.type] ?? tariff
    for (const building of state.services) {
      if (building.id === service.id || building.permanentlyClosed) continue
      const due = round2((service.utilityArrears[building.id] ?? 0) + buildingTariff)
      const paid = round2(Math.min(due, Math.max(0, building.cash - 50)))
      service.utilityArrears[building.id] = round2(due - paid)
      if (paid > 0) {
        building.cash = round2(building.cash - paid)
        building.dailyExpenses = round2(building.dailyExpenses + paid)
        recordUtilityExpense(state, building, paid)
        billed = round2(billed + paid)
        fromBuildings = round2(fromBuildings + paid)
        connectionsPaid += 1
      }
    }
    service.cash = round2(service.cash + billed)
    service.dailyRevenue = round2(service.dailyRevenue + billed)
    service.totalCustomers += connectionsPaid
    service.utilityAccounts ??= { monthKey, dayKey, revenue: 0, expenses: 0 }
    if (service.utilityAccounts.dayKey !== dayKey) {
      service.utilityAccounts = { ...service.utilityAccounts, monthKey, dayKey, revenue: 0, expenses: 0 }
    }
    service.utilityAccounts.revenue = round2(service.utilityAccounts.revenue + billed)
    report.arrears = round2(report.arrears + Object.values(service.utilityArrears).reduce((a, b) => a + b, 0))
    if (service.type === 'agua') { report.waterBilled = billed; report.waterFromBuildings = fromBuildings }
    else { report.powerBilled = billed; report.powerFromBuildings = fromBuildings }
  }
  return didSomething ? report : null
}
