// Governo Local: pedidos dos habitantes à Junta de Freguesia.
// Um pedido de cada vez, com prazo, custo do orçamento e consequências.
// Aprovar gasta orçamento (finito, dotação diária); rejeitar é grátis mas
// desanima quem pediu; deixar expirar também fica registado.
import type { DecisionCard, GovernmentRequest, Resident, WorldState } from '../types/simulation'
import { addDiaryEntry } from './diary'
import { chance, pickOne } from './prng'
import { triggerEvent } from './events'
import { shiftMood } from '../agents/personality'
import { addMemory } from '../agents/memory'
import { collectLocalTaxes, ensureGovernment, juntaPresident, presidentLabelOf, inferGovernmentRequest, recordGovernmentOutcome, recordLedger, registerGovernmentRequest, stepGovernmentBudget, stepGovernmentSuccession, stepPublicServicesEconomy } from './government'
import { APARTMENT_CAPACITY, APARTMENT_COST, APARTMENT_FLOORS, APARTMENT_UNITS, apartmentCandidate, buildApartments, buildNewHouse, NEW_BUSINESSES, nextBusinessAvailable, openNextBusiness } from './evolution'
import { findAvailableHouseSlot, housingLotsExhausted } from '../world/locations'
import { eur } from '../format'
import { demonymOf } from './biomes'
import { buildOrExpandLodging, lodgingCapacity, lodgingOccupied, lodgingPressure } from './lodging'
import { detectVillageProblems } from './problems'
import { foundingNeed } from './founding'
import { bestBuyerCandidate, closeAndListForSale, publicOpinionOnSubsidy, recordSubsidyOutcome, subsidyEligibility, transferServiceSale, PUBLIC_SERVICES, SUBSIDY_MAX_IN_WINDOW } from './subsidy'
import { activeLoanFor, createJuntaLoan, isEssentialBusiness, loanDailyPayment, loanTermsText, settleLoanOnSale, stepLoanRepayments, LOAN_DAYS } from './loans'
import { applyEarlyChoice, checkEarlyObjective, ensureEarlyGame, isEarlyGame, nextEarlyChoiceCard } from './earlyGame'
import { computeAssemblyPreview, executeAutonomousVote, inferPlatformForResident, stepAutonomousTaxPolicy, stepImpeachmentCheck, stepOutcomeEvaluations } from './autonomy'

const PROPOSAL_COOLDOWN_TICKS = 24 * 7 // uma deliberação por semana simulada
const PROPOSAL_DEADLINE_TICKS = 24 * 5 // 5 dias para responder
/** Tipo rejeitado não volta a bloquear a fila durante um mês;
 *  essencial de fundação (água/luz/saúde) volta mais cedo, mas não já. */
export const REJECTED_KIND_COOLDOWN_TICKS = 24 * 30
export const EXPIRED_KIND_COOLDOWN_TICKS = 24 * 14
export const ESSENTIAL_REJECTED_COOLDOWN_TICKS = 24 * 7
const ESSENTIAL_BUSINESSES = ['srv_agua', 'srv_luz', 'srv_saude']

/** Chave de cooldown: por tipo, refinada onde o alvo distingue pedidos
 *  (rejeitar a gelataria não bloqueia a farmácia nem outro subsídio). */
export function proposalCooldownKey(card: Pick<DecisionCard, 'kind' | 'businessId' | 'targetId'>): string {
  if (card.kind === 'novo_servico' && card.businessId) return `novo_servico:${card.businessId}`
  if (['subsidio_servico', 'compra_servico', 'ajuda_residente'].includes(card.kind) && card.targetId) {
    return `${card.kind}:${card.targetId}`
  }
  return card.kind
}

export function setProposalCooldown(state: WorldState, card: DecisionCard, ticks: number): void {
  const gov = ensureGovernment(state)
  gov.proposalCooldowns ??= {}
  gov.proposalCooldowns[proposalCooldownKey(card)] = state.clock.totalTicks + ticks
}

export function proposalOnCooldown(state: WorldState, key: string): boolean {
  return state.clock.totalTicks < (ensureGovernment(state).proposalCooldowns?.[key] ?? -Infinity)
}

function rejectedCooldownTicks(card: DecisionCard): number {
  return card.businessId && ESSENTIAL_BUSINESSES.includes(card.businessId)
    ? ESSENTIAL_REJECTED_COOLDOWN_TICKS
    : REJECTED_KIND_COOLDOWN_TICKS
}

function postToWall(state: WorldState, author: Resident, text: string): void {
  state.wallPosts ??= []
  state.wallPosts.unshift({
    id: `wall_gov_${state.clock.totalTicks}_${author.id}`,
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

function presentProposal(state: WorldState, card: DecisionCard): void {
  card.voteTick ??= state.clock.totalTicks + (card.kind === 'evento_inicial' ? 30 : 36)
  if (!card.publicOpinion) {
    card.publicOpinion = computeAssemblyPreview(state, card)
  }
  state.pendingDecision = card
  registerGovernmentRequest(state, card) // entra na lista: por aprovar
  const president = juntaPresident(state)
  addDiaryEntry(state, {
    category: 'governo',
    title: `Pedido à Junta: ${card.title}`,
    text: card.kind === 'evento_inicial'
      ? `${card.requesterName ?? 'Um habitante'} trouxe um assunto do arranque${president ? ` a ${president.name}, ${presidentLabelOf(state).toLowerCase()}` : ''}. Opção A: ${eur(card.budgetCost ?? 0)} · Opção B: ${eur(card.rejectBudgetCost ?? 0)} do orçamento. Prazo de resposta: 2 dias.`
      : `${card.requesterName ?? 'Um habitante'} apresentou o pedido${president ? ` a ${president.name}, ${presidentLabelOf(state).toLowerCase()}` : ''}. Custo estimado: ${eur(card.budgetCost ?? 0)} do orçamento. Prazo de resposta: 5 dias.`,
    residentIds: card.requesterId ? [card.requesterId] : [],
    locationId: 'praca',
  })
  const requester = state.residents.find((r) => r.id === card.requesterId)
  if (requester) postToWall(state, requester, `Entreguei um pedido à Junta: ${card.title}. Agora é esperar pela deliberação 🏛️`)
}


/** Diagnóstico com números de um serviço em dificuldades (não é aleatório:
 *  o pedido só nasce com caixa < 60€ ou dias de insolvência acumulados). */
export function subsidyDiagnosis(state: WorldState, s: import('../types/simulation').Service): { facts: string[]; motive: string } {
  const days = s.recentDays ?? []
  const n = days.length
  const rev = days.reduce((a, d) => a + d.revenue, 0)
  const exp = days.reduce((a, d) => a + d.expenses, 0)
  const cust = days.reduce((a, d) => a + d.customers, 0)
  const facts: string[] = [
    `Caixa atual: ${eur(s.cash)}${s.cash < 60 ? ' (abaixo dos 60€ que disparam o pedido)' : ''}.`,
    s.insolvencyDays > 0
      ? `Dias de insolvência acumulados: ${s.insolvencyDays} (caixa a zero e sem receita nesses dias).`
      : 'Sem dias de insolvência acumulados — a caixa está baixa, mas ainda entra receita.',
  ]
  if (n > 0) {
    facts.push(`Últimos ${n} dia(s): receita ${eur(rev)} (${eur(rev / n)}/dia), despesas ${eur(exp)} (${eur(exp / n)}/dia), saldo ${eur(rev - exp)}.`)
    facts.push(`Clientes: ${cust} em ${n} dia(s) (${(cust / n).toFixed(1).replace('.', ',')}/dia; ${s.totalCustomers} no total).`)
  } else {
    facts.push(`Hoje: receita ${eur(s.dailyRevenue)}, despesas ${eur(s.dailyExpenses)}, ${s.todayCustomerIds.length} cliente(s) (${s.totalCustomers} no total). Sem histórico de dias fechados ainda.`)
  }
  const fees = state.services.filter((x) => !x.permanentlyClosed && !['escola','centro_saude','igreja','agua','luz'].includes(x.type)).map((x) => x.serviceFee).sort((a,b)=>a-b)
  const medianFee = fees.length ? fees[Math.floor(fees.length/2)] : s.serviceFee
  facts.push(`Preço médio cobrado: ${eur(s.serviceFee)} (mediana dos serviços da aldeia: ${eur(medianFee)}).`)
  const emptyStock = Object.values(s.stock ?? {}).filter((i) => i.quantity <= 0).map((i) => i.name)
  if (emptyStock.length) facts.push(`Stock esgotado: ${emptyStock.join(', ')}.`)
  if (!s.isOpen && s.closedReason && s.closedReason !== 'Fora de horário') facts.push(`Estado agora: fechado — ${s.closedReason}.`)
  const staff = (s.ownerId ? 1 : 0) + s.employeeIds.length
  facts.push(`Equipa: ${staff} pessoa(s)${s.ownerId ? '' : ' e sem dono responsável'}.`)

  const avgCust = n > 0 ? cust / n : s.todayCustomerIds.length
  let motive: string
  if (emptyStock.length && avgCust < 3) motive = `Motivo provável: falta de stock (${emptyStock.join(', ')}) a afastar clientes — só ${avgCust.toFixed(1).replace('.', ',')} clientes/dia.`
  else if (n > 0 && exp > rev && avgCust >= 3) motive = `Motivo provável: custos acima da receita (${eur(exp/n)}/dia de despesas contra ${eur(rev/n)}/dia de receita), apesar de haver clientes.`
  else if (avgCust < 2) motive = `Motivo provável: poucos clientes (${avgCust.toFixed(1).replace('.', ',')}/dia) para cobrir os custos fixos diários.`
  else if (s.serviceFee > medianFee * 1.3) motive = `Motivo provável: preços acima da aldeia (${eur(s.serviceFee)} contra mediana de ${eur(medianFee)}) podem estar a afastar clientes.`
  else if (n > 0 && exp > rev) motive = `Motivo provável: despesas (${eur(exp/n)}/dia) acima da receita (${eur(rev/n)}/dia) nos últimos dias.`
  else motive = 'Motivo provável: uma quebra temporária de caixa — a receita recente não mostra colapso, mas a tesouraria ficou sem margem.'
  return { facts, motive }
}

export function stepDecisions(state: WorldState, newDay: boolean): void {
  const gov = ensureGovernment(state)
  if (!gov.presidentPlatform) {
    const pres = juntaPresident(state)
    if (pres) gov.presidentPlatform = inferPlatformForResident(state, pres)
  }
  ensureEarlyGame(state)
  checkEarlyObjective(state)
  stepGovernmentSuccession(state, newDay) // sucessão diária do presidente
  if (newDay) {
    const grant = stepGovernmentBudget(state)
    if (grant > 0 && state.clock.day === 1) {
      addDiaryEntry(state, {
        category: 'governo',
        title: 'Dotação e subsídio legislativo diários da Junta',
        text: `Entraram ${eur(grant)} no orçamento da Junta de ${state.villageName}: dotação diária e subsídio legislativo do Governo (base + por habitante), registados em separado no livro de caixa (saldo: ${eur(ensureGovernment(state).budget)}).`,
        locationId: 'praca',
      })
    }
    const tax = collectLocalTaxes(state)
    if (tax && state.clock.day === 1) {
      addDiaryEntry(state, {
        category: 'governo',
        title: `Imposto local diário cobrado (${Math.round(tax.rate * 100)}%)`,
        text: tax.total > 0 ? `A Junta cobrou ${eur(tax.total)} de imposto local: ${eur(tax.residentTax)} de ${tax.taxpayers} ${demonymOf(state)} e ${eur(tax.serviceTax)} de ${tax.servicesTaxed} serviços. ${tax.exempt} ${demonymOf(state)} isentos (crianças, reformados e baixos rendimentos). Orçamento: ${eur(tax.budgetAfter)} para pedidos e obras. Satisfação com o imposto: ${tax.satisfaction}%.` : `Imposto local diário sem cobrança hoje: o orçamento da Junta já está no teto (${eur(tax.budgetAfter)}), por isso ninguém pagou. ${tax.exempt} ${demonymOf(state)} isentos. Satisfação fiscal: ${tax.satisfaction}%.`,
        locationId: 'praca',
      })
    }
    // Prestações dos empréstimos da Junta a negócios (reembolso diário).
    const loans = stepLoanRepayments(state)
    for (const loan of loans.defaulted) {
      const svc = state.services.find((x) => x.id === loan.serviceId)
      if (svc && !svc.permanentlyClosed) {
        closeAndListForSale(state, svc, `Incumprimento grave do empréstimo da Junta: ${loan.missedPayments} prestações em falta e ${eur(loan.outstanding)} ainda em dívida.`)
      }
    }
    const pub = stepPublicServicesEconomy(state)
    if (pub && state.clock.day === 1 && (pub.waterBilled > 0 || pub.powerBilled > 0 || pub.healthFunded > 0 || pub.educationFunded > 0 || pub.waterProfitShare > 0 || pub.powerProfitShare > 0)) {
      const shareText = pub.waterProfitShare > 0 || pub.powerProfitShare > 0
        ? ` Do lucro do dia anterior das redes (água ${eur(pub.waterProfit)}, luz ${eur(pub.powerProfit)}), a parte da Junta foi ${eur(pub.waterProfitShare + pub.powerProfitShare)}, por as redes terem nascido com subsídio.`
        : ''
      addDiaryEntry(state, {
        category: 'governo',
        title: 'Água, luz, saúde e educação (pagamento diário)',
        text: `Faturas diárias de hoje de ${pub.households} casa(s) e dos edifícios que consomem (água ${eur(pub.waterFromBuildings)} e luz ${eur(pub.powerFromBuildings)} vindos de edifícios): água ${eur(pub.waterBilled)} e luz ${eur(pub.powerBilled)} no total, pagas a quem gere cada rede.${shareText} Saúde (${eur(pub.healthFunded)}) e educação (${eur(pub.educationFunded)}) são grátis para os habitantes e foram pagas pela Junta com os impostos.`,
        locationId: 'praca',
      })
    }
    stepOutcomeEvaluations(state)
    stepAutonomousTaxPolicy(state)
    stepImpeachmentCheck(state, newDay)
  }
  if (state.pendingDecision && state.clock.totalTicks > state.pendingDecision.expiresTick) {
    const card = state.pendingDecision
    state.pendingDecision = null
    state.lastDecisionTick = state.clock.totalTicks
    setProposalCooldown(state, card, card.businessId && ESSENTIAL_BUSINESSES.includes(card.businessId) ? ESSENTIAL_REJECTED_COOLDOWN_TICKS : EXPIRED_KIND_COOLDOWN_TICKS)
    recordGovernmentOutcome(state, card.title, 'expirada', 0, card)
    if (card.kind === 'subsidio_servico') {
      const s = state.services.find((x) => x.id === card.targetId)
      if (s && !s.permanentlyClosed) {
        recordSubsidyOutcome(state, s, 'expirado')
        if (card.publicOpinion && card.publicOpinion.oppose > card.publicOpinion.support) {
          closeAndListForSale(state, s, `O pedido de empréstimo expirou e a consulta pública era maioritariamente contra (${card.publicOpinion.oppose} contra, ${card.publicOpinion.support} a favor).`)
        }
      }
    }
    const requester = state.residents.find((r) => r.id === card.requesterId)
    if (requester) {
      shiftMood(requester, card.kind === 'evento_inicial' ? -2 : -8)
      addMemory(state, requester, { type: 'evento', summary: `O meu pedido à Junta («${card.title}») ficou sem resposta.`, importance: 6, valence: -5, locationId: 'praca' })
      postToWall(state, requester, `O meu pedido à Junta ficou sem resposta… «${card.title}» fica a aguardar na lista da Junta.`)
    }
    addDiaryEntry(state, {
      category: 'governo',
      title: `Pedido a aguardar: ${card.title}`,
      text: 'A Junta não deliberou a tempo. O pedido não se perde: fica na lista do Governo Local a aguardar e volta a ser apresentado.',
      residentIds: card.requesterId ? [card.requesterId] : [],
      locationId: 'praca',
    })
  }
  // Pedido impagável não bloqueia a fila: se o orçamento já não chega
  // (caiu depois da apresentação, ou save antigo), o pedido é retirado
  // sem cooldown de tipo — volta quando houver verba — e pedidos mais
  // baratos podem nascer já hoje.
  if (state.pendingDecision && newDay && ensureGovernment(state).budget < (state.pendingDecision.budgetCost ?? 0)) {
    const card = state.pendingDecision
    state.pendingDecision = null
    recordGovernmentOutcome(state, card.title, 'expirada', 0, card)
    addDiaryEntry(state, {
      category: 'governo',
      title: `Pedido a aguardar por falta de orçamento: ${card.title}`,
      text: `O pedido custava ${eur(card.budgetCost ?? 0)} e a Junta só tem ${eur(ensureGovernment(state).budget)}; foi retirado para não bloquear outros pedidos e volta a ser apresentado quando houver verba.`,
      residentIds: card.requesterId ? [card.requesterId] : [],
      locationId: 'praca',
    })
  }
  if (
    state.pendingDecision &&
    gov.autonomyMode !== false &&
    state.clock.totalTicks >= (state.pendingDecision.voteTick ?? state.pendingDecision.tick + 36)
  ) {
    executeAutonomousVote(state, resolveDecision)
  }
  if (state.pendingDecision) return
  // Pedido «a aguardar» (sem resposta ou reconstruído de save antigo)
  // volta a ser apresentado com aviso, como os negócios — não fica
  // esquecido só na lista. Espera 2 dias após expirar para não
  // reaparecer no mesmo instante; sem orçamento fica na lista,
  // onde pode ser recusado, e volta quando houver verba.
  if (representWaitingRequest(state)) return
  // Fundação viva: os serviços mínimos (água/luz/saúde) não esperam uma
  // semana entre deliberações nem pelo virar do dia — o primeiro pedido
  // nasce nas primeiras horas e os seguintes em dias seguidos. Os outros
  // pedidos de fundação têm cadência de 2 dias; aldeias clássicas mantêm
  // a deliberação semanal. O relógio não acelera: muda só a cadência.
  const fNeed = foundingNeed(state)
  const essential = fNeed && ESSENTIAL_BUSINESSES.includes(fNeed.businessId)
  if (!newDay && !fNeed) return
  // Arranque guiado (primeiros 14 dias): uma decisão por dia, para o
  // jogador ter sempre algo a deliberar sem acelerar o relógio.
  const cooldown = essential || isEarlyGame(state) ? 24 : fNeed ? 24 * 2 : PROPOSAL_COOLDOWN_TICKS
  if (state.clock.totalTicks - (state.lastDecisionTick ?? -9999) < cooldown) return

  const living = state.residents.filter((r) => r.alive && !r.emigrated)
  const adults = living.filter((r) => r.age >= 18)
  if (adults.length === 0) return
  const base = {
    id: `gov_${state.clock.totalTicks}`,
    tick: state.clock.totalTicks,
    expiresTick: state.clock.totalTicks + PROPOSAL_DEADLINE_TICKS,
    cost: 1,
  }
  let card: DecisionCard | null = null

  // Impagável ou em cooldown de tipo rejeitado: salta-se este pedido e
  // tenta-se o seguinte, em vez de bloquear a fila dias/semanas.
  const budget = ensureGovernment(state).budget
  const canPropose = (key: string, cost: number) => budget >= cost && !proposalOnCooldown(state, key)

  // Pedido de fundação (serviço essencial em falta por necessidade).
  const foundingCard = (): DecisionCard | null => {
    const need = foundingNeed(state)
    if (!need || !canPropose(`novo_servico:${need.businessId}`, 400)) return null
    const founder = living.find((r) => r.age >= 18 && r.age <= 60 && !r.workplaceServiceId && !r.isClergy
      && !state.services.some((sv) => sv.ownerId === r.id && !sv.permanentlyClosed))
    const b = NEW_BUSINESSES.find((x) => x.id === need.businessId)
    if (!founder || !b) return null
    const essential = isEssentialBusiness(b.id)
    return {
      ...base, kind: 'novo_servico', targetId: founder.id, requesterId: founder.id, requesterName: founder.name,
      budgetCost: 400, businessId: b.id,
      title: `Construir ${b.name}`,
      body: essential
        ? `${founder.name} pede à Junta licença e apoio para construir ${b.name}: ${need.reason}. É serviço essencial, por isso o apoio é a fundo perdido, pago pelos impostos. É o próximo marco da fundação de ${state.villageName}.`
        : `${founder.name} pede à Junta licença e um ${loanTermsText(400)} para construir ${b.name}: ${need.reason}. Negócio não recebe subsídio a fundo perdido — reembolsa a Junta todos os meses. É o próximo marco da fundação de ${state.villageName}.`,
      approveLabel: essential ? 'Autorizar a construção' : 'Autorizar e emprestar', rejectLabel: 'Adiar',
      facts: [`População: ${living.length} habitantes; serviços existentes: ${state.services.filter((x) => !x.permanentlyClosed).length}.`, `Fundador: ${founder.name}, ${founder.age} anos, com ${eur(founder.money)} próprios.`, essential ? 'Serviço essencial: apoio a fundo perdido (impostos), sem reembolso.' : `Empréstimo sem juros: ${LOAN_DAYS} prestações diárias de ${eur(loanDailyPayment(400))}; 90 dias de prestações em falta encerram o negócio e põem-no à venda.`, `Orçamento da Junta: ${eur(ensureGovernment(state).budget)}.`],
      consequence: essential
        ? `${b.name} nasce no mapa com ${founder.firstName} ao leme. Custa ${eur(400)} do orçamento, a fundo perdido.`
        : `${b.name} nasce no mapa com ${founder.firstName} ao leme e uma dívida de ${eur(400)} à Junta, paga em prestações diárias de ${eur(loanDailyPayment(400))}.`,
      rejectConsequence: `A aldeia continua sem ${b.name} — a necessidade fica e o pedido volta após o período de espera.`,
    }
  }

  // 0a) Essenciais de fundação (água/luz/saúde) ANTES de casa,
  // alojamento ou qualquer outro pedido: sem água não há aldeia.
  if (essential) card = foundingCard()

  // 0) Negócio que esgotou apoios e continua inviável: encerra e vende-se.
  for (const s of state.services) {
    if (s.permanentlyClosed || PUBLIC_SERVICES.includes(s.type)) continue
    const elig = subsidyEligibility(state, s)
    if (!elig.eligible && elig.approvedInWindow >= SUBSIDY_MAX_IN_WINDOW && (s.cash < 60 || s.insolvencyDays > 0)) {
      closeAndListForSale(state, s, elig.reason)
    }
  }
  // 0b) Leilão/proposta de compra de serviço encerrado à venda.
  const forSale = state.services.find((s) => s.forSale && state.clock.totalTicks - (s.forSale.lastProposalTick ?? 0) >= 24 * 14)
  if (!card && forSale && canPropose(`compra_servico:${forSale.id}`, 0)) {
    const cand = bestBuyerCandidate(state, forSale)
    if (cand) {
      forSale.forSale!.lastProposalTick = state.clock.totalTicks
      card = {
        ...base, kind: 'compra_servico', targetId: forSale.id, requesterId: cand.buyer.id, requesterName: cand.buyer.name, budgetCost: 0,
        title: `Proposta de compra: ${forSale.name}`,
        body: `${cand.buyer.name} propõe à Junta adquirir ${forSale.name}, encerrado e à venda por ${eur(forSale.forSale!.price)}, e reabri-lo com nova gestão. Atributos do candidato (competência, formação, rigor, meios): ${cand.score} pontos${cand.previousScore ? `, contra ${cand.previousScore} do anterior dono` : ''}.`,
        approveLabel: 'Autorizar a venda', rejectLabel: 'Recusar a proposta',
        facts: [`Preço de venda: ${eur(forSale.forSale!.price)} (metade ao anterior dono, metade à Junta; orçamento não gasta).`, `Candidato: ${cand.buyer.name}, ${cand.buyer.age} anos, com ${eur(cand.buyer.money)} próprios.`, `Motivo do encerramento: ${forSale.forSale!.reason}`],
        consequence: `${forSale.name} reabre com ${cand.buyer.firstName} ao leme; a Junta recebe metade do preço.`,
        rejectConsequence: `${forSale.name} continua encerrado e à venda; nova proposta só daqui a pelo menos 14 dias.`,
      }
    }
  }

  // 1) Nova casa: pressão habitacional
  const houses = state.locations.filter((l) => l.type === 'casa')
  const capacity = houses.reduce((a, h) => a + h.capacity, 0)
  const crowded = houses.some((h) => (h.residentIds?.length ?? 0) >= h.capacity)
  const slot = findAvailableHouseSlot(state.locations, state.villageProfile?.layoutSeed)
  if (!card && slot && canPropose('nova_casa', 900) && (living.length > capacity * 0.7 || crowded)) {
    const requester = pickOne(state, adults.filter((r) => r.age >= 22 && r.age <= 60))
    card = {
      ...base, kind: 'nova_casa', targetId: requester.id, requesterId: requester.id, requesterName: requester.name, budgetCost: 900,
      title: 'Licença e apoio para uma nova casa',
      body: `${requester.name} pede autorização e apoio da Junta para construir uma nova moradia — as casas atuais estão cheias (${living.length} ${demonymOf(state)} para ${capacity} lugares).`,
      approveLabel: 'Autorizar a construção', rejectLabel: 'Recusar por agora',
      facts: [`Habitantes: ${living.length} para ${capacity} lugares nas ${houses.length} casas (${Math.round(living.length/Math.max(1,capacity)*100)}% de ocupação).`, crowded ? 'Há pelo menos uma casa completamente cheia.' : 'A ocupação passou dos 70% — a pressão vai crescer.', `Orçamento da Junta: ${eur(ensureGovernment(state).budget)}.`],
      consequence: 'Nasce uma casa nova no mapa e uma família ganha espaço. Custa 900€ do orçamento.',
      rejectConsequence: 'As casas continuam cheias: casais novos têm dificuldade em sair de casa dos pais e a pressão habitacional volta a gerar pedido.',
    }
  }
  // 1a) Lotes de habitação TODOS esgotados: densificar — demolir a
  // moradia mais antiga e erguer apartamentos para vários agregados.
  // Havendo um lote livre, o pedido é sempre moradia nova (1), nunca prédio.
  if (!card && housingLotsExhausted(state.locations, state.villageProfile?.layoutSeed) && canPropose('apartamentos', APARTMENT_COST) && (living.length > capacity * 0.7 || crowded)) {
    const target = apartmentCandidate(state)
    const requester = pickOne(state, adults.filter((r) => r.age >= 22 && r.age <= 60)) ?? pickOne(state, adults)
    if (target && requester) {
      const isTipLot = target.id.startsWith('lote_apartamentos')
      const moradores = (target.residentIds ?? [])
        .map((id) => state.residents.find((r) => r.id === id)?.name)
        .filter(Boolean) as string[]
      card = isTipLot ? {
        ...base, kind: 'apartamentos', targetId: target.id, requesterId: requester.id, requesterName: requester.name, budgetCost: APARTMENT_COST,
        title: `Apartamentos no ${target.name}`,
        body: `${requester.name} traz à Junta o problema do espaço: todos os lotes destinados a habitação estão esgotados e as casas atuais estão cheias (${living.length} ${demonymOf(state)} para ${capacity} lugares). A proposta é erguer no ${target.name} um prédio de ${APARTMENT_FLOORS} pisos com ${APARTMENT_UNITS} frações para vários agregados — nas pontas da aldeia, para não tapar as vistas.`,
        approveLabel: 'Autorizar o prédio', rejectLabel: 'Recusar por agora',
        facts: [
          `Lotes destinados a habitação: todos ocupados, nenhum livre. Habitantes: ${living.length} para ${capacity} lugares (${Math.round(living.length / Math.max(1, capacity) * 100)}% de ocupação).`,
          `Sítio: ${target.name}, lote reservado a apartamentos — nenhuma casa é demolida e ninguém é deslocado.`,
          `Prédio com ${APARTMENT_UNITS} frações e capacidade ${APARTMENT_CAPACITY}. Orçamento da Junta: ${eur(ensureGovernment(state).budget)}.`,
        ],
        consequence: `Nasce um prédio de apartamentos numa ponta da aldeia, com lugar para vários agregados. Custa ${eur(APARTMENT_COST)} do orçamento.`,
        rejectConsequence: 'Com os lotes esgotados e sem prédio, as casas continuam cheias: casais novos não têm onde morar, colonos esperam e a pressão habitacional volta a gerar pedido.',
      } : {
        ...base, kind: 'apartamentos', targetId: target.id, requesterId: requester.id, requesterName: requester.name, budgetCost: APARTMENT_COST,
        title: `Apartamentos no lugar de ${target.name}`,
        body: `${requester.name} traz à Junta o problema do espaço: todos os lotes destinados a habitação estão esgotados e as casas atuais estão cheias (${living.length} ${demonymOf(state)} para ${capacity} lugares). A proposta é demolir ${target.name}${target.builtYear ? `, a moradia mais antiga da aldeia (${target.builtYear})` : ''}, e erguer no mesmo lote um prédio de ${APARTMENT_FLOORS} pisos com ${APARTMENT_UNITS} frações para vários agregados.`,
        approveLabel: 'Autorizar demolição e prédio', rejectLabel: 'Recusar por agora',
        facts: [
          `Lotes destinados a habitação: todos ocupados, nenhum livre. Habitantes: ${living.length} para ${capacity} lugares (${Math.round(living.length / Math.max(1, capacity) * 100)}% de ocupação).`,
          `Casa a demolir: ${target.name}${target.builtYear ? ` (${target.builtYear})` : ''}, capacidade ${target.capacity} → prédio com ${APARTMENT_UNITS} frações e capacidade ${Math.max(APARTMENT_CAPACITY, target.capacity + 12)}.`,
          moradores.length
            ? `Moradores atuais realojados numa fração do prédio, sem sair do lugar: ${moradores.join(', ')}.`
            : 'A casa está desabitada — ninguém é deslocado.',
          `O nome e a história de ${target.name} ficam registados no edifício e no diário. Orçamento da Junta: ${eur(ensureGovernment(state).budget)}.`,
        ],
        consequence: `Nasce um prédio de apartamentos no mapa, com lugar para vários agregados e os antigos moradores realojados. Custa ${eur(APARTMENT_COST)} do orçamento.`,
        rejectConsequence: 'Com os lotes esgotados e sem prédio, as casas continuam cheias: casais novos não têm onde morar, colonos esperam e a pressão habitacional volta a gerar pedido.',
      }
    }
  }
  // 1a2) Fundação: o serviço que falta aos colonos (mercado, padaria…)
  // vem antes do alojamento de visitantes — primeiro quem cá vive.
  if (!card && !essential && fNeed) card = foundingCard()

  // 1b) Alojamento: visitantes/turistas sem cama (problema detetado nos dados)
  // Com um serviço de fundação à espera de orçamento, a Junta poupa
  // para ele em vez de o gastar numa pensão.
  if (!card && !fNeed) {
    const lp = lodgingPressure(state)
    const problem = (state.villageProblems ?? []).find((p) => p.kind === 'alojamento' && p.severity >= 2)
      ?? detectVillageProblems(state).find((p) => p.kind === 'alojamento' && p.severity >= 2)
    if (problem && lp.pressured) {
      const existing = state.services.find((x) => (x.lodgingRooms ?? 0) > 0 && !x.permanentlyClosed)
      const turismoGrad = adults.find((r) => !r.workplaceServiceId && (r.education?.completedAreas ?? []).includes('turismo'))
      const requester = (existing?.ownerId ? adults.find((r) => r.id === existing.ownerId) : undefined)
        ?? turismoGrad
        ?? adults.find((r) => !r.workplaceServiceId && !r.isClergy)
        ?? pickOne(state, adults)
      const cost = existing ? 450 : 800
      if (canPropose('alojamento', cost)) card = {
        ...base, kind: 'alojamento', targetId: existing?.id ?? requester.id, requesterId: requester.id, requesterName: requester.name, budgetCost: cost,
        title: existing ? `Ampliar o alojamento: ${existing.name}` : 'Construir alojamento para visitantes (Pensão Maré Alta)',
        body: `${requester.name} traz à Junta um problema que os números mostram: ${problem.detail} Sem camas, os turistas reclamam no mural, gastam menos e partem mais cedo.`,
        approveLabel: existing ? 'Autorizar e emprestar' : 'Autorizar e emprestar', rejectLabel: 'Recusar por agora',
        consequence: existing
          ? `${existing.name} ganha +4 quartos (${lodgingOccupied(state)}/${lodgingCapacity(state)} ocupados hoje) e os visitantes passam a pagar dormida na aldeia. É um ${loanTermsText(cost)} — alojamento é negócio, não subsídio.`
          : `Abre a Pensão Maré Alta com 6 quartos, gerida por ${requester.firstName} (ofício de turismo/hotelaria): visitantes pagam dormida e ficam mais tempo. É um ${loanTermsText(cost)} — alojamento é negócio, não subsídio.`,
        facts: [`Visitantes agora: ${state.visitors?.length ?? 0}; quartos: ${lodgingOccupied(state)}/${lodgingCapacity(state)} ocupados.`, problem.detail, `Orçamento da Junta: ${eur(ensureGovernment(state).budget)}.`],
        rejectConsequence: 'Visitantes continuam sem cama: reclamam, gastam menos, partem mais cedo e a pressão volta a gerar pedido.',
      }
    }
  }
  // 1c) Fundação por colonos: serviço não-essencial em falta
  // (os essenciais já foram tentados antes de casa/alojamento).
  if (!card && !essential) card = foundingCard()
  // 2) Novo serviço/empresa — um formando desbloqueia o ofício da sua área
  if (!card) {
    const qualified = living
      .filter((r) =>
        r.age >= 18 && r.age <= 55 && !r.isClergy && !r.workplaceServiceId && r.money >= 150
        && !state.services.some((sv) => sv.ownerId === r.id && !sv.permanentlyClosed) &&
        (r.education?.completedAreas ?? []).some((a) => nextBusinessAvailable(state, a)))
      // Quem acabou de se formar e está à procura de colocação propõe primeiro.
      .sort((a, b) =>
        Number(/à procura/.test(b.profession)) - Number(/à procura/.test(a.profession)) || a.age - b.age)[0]
    const founder = qualified ??
      living.find((r) => r.age >= 22 && r.age <= 55 && !r.isClergy && !r.workplaceServiceId && r.money >= 400
        && !state.services.some((sv) => sv.ownerId === r.id && !sv.permanentlyClosed))
    const biz = founder
      ? (founder.education?.completedAreas ?? []).map((a) => nextBusinessAvailable(state, a)).find(Boolean) ??
        nextBusinessAvailable(state)
      : null
    if (biz && founder && canPropose(`novo_servico:${biz.id}`, 700) && living.length >= (qualified ? 12 : 16)) {
      const formed = (founder.education?.completedAreas ?? []).includes(biz.area)
      const essentialBiz = isEssentialBusiness(biz.id)
      card = {
        ...base, kind: 'novo_servico', targetId: founder.id, requesterId: founder.id, requesterName: founder.name, budgetCost: 700, businessId: biz.id,
        title: `Autorização para abrir: ${biz.name}`,
        body: essentialBiz
          ? `${founder.name} quer abrir ${biz.name} — serviço essencial (saúde/educação), por isso pede licença e apoio a fundo perdido da Junta, pago pelos impostos.`
          : formed
            ? `${founder.name} concluiu a formação na área e quer abrir ${biz.name} — um ofício novo para a aldeia. Pede licença e um ${loanTermsText(700)} para construir/abrir o negócio: subsídio a fundo perdido é só para serviços essenciais.`
            : `${founder.name} quer abrir ${biz.name} e pede licença e um ${loanTermsText(700)}. Um negócio novo traz emprego e vida à aldeia, mas reembolsa a Junta todos os meses.`,
        approveLabel: essentialBiz ? 'Autorizar a abertura' : 'Autorizar e emprestar', rejectLabel: 'Recusar por agora',
        facts: [`Fundador: ${founder.name}, ${founder.age} anos, com ${eur(founder.money)} próprios${formed ? ' e formação concluída na área' : ''}.`, `População atual: ${living.length} habitantes; serviços existentes: ${state.services.filter(x=>!x.permanentlyClosed).length}.`, essentialBiz ? 'Serviço essencial: apoio a fundo perdido (impostos), sem reembolso.' : `Empréstimo sem juros: ${LOAN_DAYS} prestações diárias de ${eur(loanDailyPayment(700))}; 90 dias de prestações em falta encerram o negócio e põem-no à venda.`, `Orçamento da Junta: ${eur(ensureGovernment(state).budget)}.`],
        consequence: essentialBiz
          ? `${biz.name} abre portas com ${founder.firstName} ao leme. Custa 700€ do orçamento, a fundo perdido.`
          : `${biz.name} abre portas com ${founder.firstName} ao leme e uma dívida de 700€ à Junta, paga em prestações diárias de ${eur(loanDailyPayment(700))}.`,
        rejectConsequence: `${founder.firstName} continua sem colocação${formed ? ' apesar da formação' : ''} e a aldeia fica sem este ofício — pode emigrar ou voltar a pedir.`,
      }
    }
  }
  // 3) Empréstimo a negócio em dificuldades (subsídio só p/ essenciais)
  if (!card) {
    const struggling = state.services.find((s) => !s.permanentlyClosed && !PUBLIC_SERVICES.includes(s.type) && (s.cash < 60 || s.insolvencyDays > 0) && !activeLoanFor(state, s.id) && subsidyEligibility(state, s).eligible && canPropose(`subsidio_servico:${s.id}`, 250)) // essenciais têm financiamento próprio; negócio pede empréstimo, e sem empréstimo novo com um por liquidar
    if (struggling) {
      const owner = adults.find((r) => r.id === struggling.ownerId) ?? pickOne(state, adults)
      const diag = subsidyDiagnosis(state, struggling)
      const elig = subsidyEligibility(state, struggling)
      const opinion = publicOpinionOnSubsidy(state, struggling)
      card = {
        ...base, kind: 'subsidio_servico', targetId: struggling.id, requesterId: owner.id, requesterName: owner.name, budgetCost: 250,
        title: `Empréstimo para ${struggling.name}`,
        body: `${owner.name} pede um ${loanTermsText(250)}. Não é subsídio a fundo perdido — negócio reembolsa a Junta todos os meses. Não é aleatório: o pedido nasce porque a caixa de ${struggling.name} caiu para ${eur(struggling.cash)}${struggling.insolvencyDays > 0 ? ` e já acumula ${struggling.insolvencyDays} dia(s) de insolvência` : ''}. ${diag.motive} Consulta pública: ${opinion.support} apoiam, ${opinion.oppose} opõem-se, ${opinion.undecided} indecisos.`,
        facts: [...diag.facts, elig.reason, `Consulta pública: ${opinion.supportPct}% de apoio (${opinion.support} a favor, ${opinion.oppose} contra, ${opinion.undecided} indecisos).`],
        publicOpinion: opinion,
        approveLabel: 'Aprovar empréstimo', rejectLabel: 'Recusar',
        consequence: `O negócio recebe 250€ (caixa passa a ${eur(struggling.cash + 250)}), os dias de insolvência são zerados e ganha fôlego — mas fica a dever 250€ à Junta, em ${LOAN_DAYS} prestações diárias de ${eur(loanDailyPayment(250))} pagas da caixa. Com 90 dias de prestações em falta, encerra e é posto à venda. Fica em cooldown de 60 dias e conta para o limite de ${SUBSIDY_MAX_IN_WINDOW} apoios em 180 dias.`,
        rejectConsequence: opinion.oppose > opinion.support
          ? `A consulta pública é maioritariamente contra: recusar encerra ${struggling.name} e põe-no à venda, para outro habitante com melhores atributos propor adquiri-lo e reabri-lo.`
          : `Sem empréstimo, ${struggling.name} continua com ${eur(struggling.cash)} de caixa e só pode voltar a pedir após 30 dias de cooldown; se esgotar os apoios sem viabilidade, encerra e é vendido.`,
      }
    }
  }
  // 4) Ajuda social a residente apertado
  if (!card) {
    const poor = adults.find((r) => r.money < 25 && canPropose(`ajuda_residente:${r.id}`, 120))
    if (poor) {
      card = {
        ...base, kind: 'ajuda_residente', targetId: poor.id, requesterId: poor.id, requesterName: poor.name, budgetCost: 120,
        title: `Apoio social para ${poor.firstName}`,
        body: `${poor.name} está quase sem dinheiro e pede, com discrição, um apoio da Junta para atravessar o mês.`,
        approveLabel: 'Aprovar apoio', rejectLabel: 'Recusar',
        facts: [`Dinheiro atual de ${poor.name}: ${eur(poor.money)}.`, `Idade: ${poor.age} anos · Profissão: ${poor.profession}.`, `Orçamento da Junta: ${eur(ensureGovernment(state).budget)}.`],
        consequence: `${poor.firstName} recebe 120€ e ânimo. Custa 120€ do orçamento.`,
        rejectConsequence: `${poor.firstName} continua quase sem dinheiro, com ânimo em queda; a rede familiar/social pode aguentar, mas o pedido tende a voltar.`,
      }
    }
  }
  // 5) Obras na aldeia / festa na Praça — nunca a drenar o orçamento
  // de um serviço de fundação que ainda falta aos colonos.
  if (!card && !fNeed && (canPropose('obras', 350) || canPropose('festa', 180)) && chance(state, 0.16)) {
    const requester = pickOne(state, adults)
    if (chance(state, 0.6) ? canPropose('obras', 350) : !canPropose('festa', 180)) {
      card = {
        ...base, kind: 'obras', targetId: requester.id, requesterId: requester.id, requesterName: requester.name, budgetCost: 350,
        title: 'Obras de melhoramento na Praça e passeios',
        body: `${requester.name} propõe obras da Junta: reparar passeios e bancos${state.services.some((sv) => sv.id === 'srv_luz' && !sv.permanentlyClosed) ? ' e a iluminação' : ''} da Praça da Aldeia.`,
        approveLabel: 'Aprovar as obras', rejectLabel: 'Adiar',
        facts: [`População que beneficia: ${living.length} habitantes.`, `Orçamento da Junta: ${eur(ensureGovernment(state).budget)} (as obras são ${Math.round(350/Math.max(1,ensureGovernment(state).budget)*100)}% do saldo).`],
        consequence: 'A aldeia fica mais bonita e toda a gente ganha ânimo. Custa 350€ do orçamento.',
        rejectConsequence: 'Nada se perde de imediato — passeios e iluminação ficam como estão e o orçamento fica para pedidos urgentes.',
      }
    } else {
      card = {
        ...base, kind: 'festa', targetId: requester.id, requesterId: requester.id, requesterName: requester.name, budgetCost: 180,
        title: 'Festa da aldeia na Praça',
        body: `${requester.name} pede apoio da Junta para uma festa na Praça da Aldeia, com música${state.services.some((sv) => !sv.permanentlyClosed) ? ' e bancas dos serviços' : ' e bancas dos colonos'}.`,
        approveLabel: 'Aprovar a festa', rejectLabel: 'Recusar',
        facts: [`População: ${living.length} habitantes; visitantes agora: ${state.visitors?.length ?? 0}.`, `Orçamento da Junta: ${eur(ensureGovernment(state).budget)}.`],
        consequence: 'Festa na Praça e serviços animados. Custa 180€ do orçamento.',
        rejectConsequence: 'Sem festa apoiada desta vez; os serviços perdem um dia de movimento extra, sem dano permanente.',
      }
    }
  }
  // Arranque guiado: dia sem pedido de construção/serviço não é dia
  // vazio — nasce um evento pequeno de escolha A/B.
  if (!card && newDay && isEarlyGame(state)) {
    const requester = pickOne(state, adults)
    if (requester) card = nextEarlyChoiceCard(state, requester)
  }
  if (card) presentProposal(state, card)
}

/** Cartão respondível de um pedido da lista: o guardado, ou
 *  reconstruído (saves antigos só tinham título/estado). */
export function cardForGovernmentRequest(state: WorldState, req: GovernmentRequest): DecisionCard | null {
  const inferred = req.kind ? { kind: req.kind, cost: req.cost } : inferGovernmentRequest(req.title)
  if (!inferred && !req.card) return null
  const kind = req.card?.kind ?? inferred!.kind
  const cost = req.card?.budgetCost ?? (req.cost || inferred!.cost)
  const requester = state.residents.find((r) => r.id === (req.card?.requesterId ?? req.requesterId))
    ?? state.residents.find((r) => r.name === req.requesterName && r.alive && !r.emigrated)
    ?? state.residents.find((r) => r.alive && !r.emigrated && r.age >= 22 && r.age <= 60)
  const baseCard: DecisionCard = req.card ? { ...req.card } : {
    id: req.id, tick: req.tick, expiresTick: state.clock.totalTicks + PROPOSAL_DEADLINE_TICKS,
    title: req.title, kind, targetId: req.targetId, businessId: req.businessId,
    requesterId: requester?.id, requesterName: req.requesterName ?? requester?.name,
    budgetCost: cost, cost: 1,
    body: kind === 'nova_casa'
      ? `${req.requesterName ?? requester?.name ?? 'Um habitante'} pediu licença e apoio da Junta para construir uma nova moradia. O pedido ficou sem resposta e continua a aguardar deliberação.`
      : `O pedido «${req.title}» ficou sem resposta e continua a aguardar deliberação da Junta.`,
    approveLabel: kind === 'nova_casa' ? 'Autorizar a construção' : 'Aprovar',
    rejectLabel: 'Recusar por agora',
    facts: [`Custo: ${eur(cost)} do orçamento da Junta (saldo: ${eur(ensureGovernment(state).budget)}).`],
    consequence: kind === 'nova_casa' ? `Nasce uma casa nova no mapa. Custa ${eur(cost)} do orçamento.` : undefined,
  }
  return {
    ...baseCard,
    id: req.id,
    tick: state.clock.totalTicks,
    expiresTick: state.clock.totalTicks + PROPOSAL_DEADLINE_TICKS,
    budgetCost: cost,
    requesterId: baseCard.requesterId ?? requester?.id,
    requesterName: baseCard.requesterName ?? requester?.name,
    targetId: baseCard.targetId ?? (kind === 'nova_casa' || kind === 'obras' || kind === 'festa' || kind === 'ajuda_residente' ? requester?.id : req.targetId),
  }
}

/** Reapresenta o pedido «a aguardar» mais antigo com aviso.
 *  Devolve true se apresentou (um pedido de cada vez). */
export function representWaitingRequest(state: WorldState): boolean {
  if (state.pendingDecision) return false
  const gov = ensureGovernment(state)
  const waiting = (gov.requests ?? [])
    .filter((r) => r.status === 'aguardar' && r.noticeSnoozedTick == null && state.clock.totalTicks - r.updatedTick >= 48)
    .sort((a, b) => a.updatedTick - b.updatedTick)
  for (const req of waiting) {
    const card = cardForGovernmentRequest(state, req)
    if (!card) continue
    // A/B pode responder-se pela opção barata mesmo sem verba para a outra.
    if (gov.budget < Math.min(card.budgetCost ?? 0, card.rejectBudgetCost ?? card.budgetCost ?? 0)) continue
    presentProposal(state, card)
    return true
  }
  return false
}

/** «Aguardar»: tira o aviso do ecrã principal sem perder o pedido.
 *  Fica «a aguardar» na lista do Governo (respondível lá), não é
 *  reapresentado com aviso nem bloqueia novos pedidos. Não conta
 *  como recusa nem expiração: sem penalização para quem pediu. */
export function snoozeGovernmentRequest(
  state: WorldState, requestId?: string,
): { ok: boolean; message: string } {
  const gov = ensureGovernment(state)
  const id = requestId ?? state.pendingDecision?.id
  if (!id) return { ok: false, message: 'Sem pedidos pendentes na Junta.' }
  let req = (gov.requests ?? []).find((r) => r.id === id)
  if (!req && state.pendingDecision?.id === id) {
    req = registerGovernmentRequest(state, state.pendingDecision)
  }
  if (!req || (req.status !== 'aguardar' && req.status !== 'por_aprovar')) {
    return { ok: false, message: 'Esse pedido já foi deliberado.' }
  }
  if (state.pendingDecision?.id === id) {
    state.pendingDecision = null
    state.lastDecisionTick = state.clock.totalTicks
  }
  req.status = 'aguardar'
  req.noticeSnoozedTick = state.clock.totalTicks
  req.note = 'A aguardar — aviso removido do ecrã principal'
  req.updatedTick = state.clock.totalTicks
  return { ok: true, message: `«${req.title}» fica a aguardar na lista do Governo — aviso removido.` }
}

/** Responder a um pedido diretamente na lista do Governo
 *  (por aprovar ou a aguardar), sem depender do aviso. */
export function resolveGovernmentRequest(
  state: WorldState, requestId: string, approve: boolean,
): { ok: boolean; message: string } {
  if (state.pendingDecision?.id === requestId) return resolveDecision(state, approve)
  if (state.pendingDecision) {
    return { ok: false, message: `Responde primeiro ao pedido atual («${state.pendingDecision.title}»); este continua na lista a aguardar.` }
  }
  const req = (ensureGovernment(state).requests ?? []).find((r) => r.id === requestId)
  if (!req || (req.status !== 'aguardar' && req.status !== 'por_aprovar')) {
    return { ok: false, message: 'Esse pedido já foi deliberado.' }
  }
  const card = cardForGovernmentRequest(state, req)
  if (!card) return { ok: false, message: 'Não foi possível reconstruir esse pedido antigo.' }
  state.pendingDecision = card
  registerGovernmentRequest(state, card)
  return resolveDecision(state, approve)
}

export function resolveDecision(state: WorldState, approve: boolean): { ok: boolean; message: string } {
  const card = state.pendingDecision
  if (!card) return { ok: false, message: 'Sem pedidos pendentes na Junta.' }
  const gov = ensureGovernment(state)
  const cost = card.budgetCost ?? 0
  const requester = state.residents.find((r) => r.id === card.requesterId)

  if (approve && gov.budget < cost) {
    return { ok: false, message: `Orçamento insuficiente: a Junta tem ${eur(gov.budget)} e o pedido custa ${eur(cost)}. O pedido continua à espera.` }
  }

  // Evento inicial A/B: aprovar = opção A, recusar = opção B.
  // Nenhuma é «recusa» — as duas deliberam, custam o seu preço e
  // têm consequência real registada no diário e na lista da Junta.
  if (card.kind === 'evento_inicial') {
    const chosenCost = approve ? cost : (card.rejectBudgetCost ?? 0)
    if (gov.budget < chosenCost) {
      return { ok: false, message: `Orçamento insuficiente para a opção ${approve ? 'A' : 'B'}: a Junta tem ${eur(gov.budget)} e custa ${eur(chosenCost)}. Escolhe a outra opção.` }
    }
    state.pendingDecision = null
    state.lastDecisionTick = state.clock.totalTicks
    gov.budget = Math.round((gov.budget - chosenCost) * 100) / 100
    if (chosenCost > 0) recordLedger(state, `${card.title} — opção ${approve ? 'A' : 'B'}`, -chosenCost)
    recordGovernmentOutcome(state, `${card.title} (opção ${approve ? 'A' : 'B'})`, 'aprovada', chosenCost, card)
    const result = applyEarlyChoice(state, card, approve)
    if (requester) {
      shiftMood(requester, 4)
      addMemory(state, requester, { type: 'evento', summary: `A Junta escolheu a opção ${approve ? 'A' : 'B'} em «${card.title}».`, importance: 5, valence: 4, locationId: 'praca' })
      postToWall(state, requester, `A Junta deliberou «${card.title}»: opção ${approve ? 'A' : 'B'}. ${result}`)
    }
    addDiaryEntry(state, {
      category: 'governo',
      title: `Arranque: ${card.title} — opção ${approve ? 'A' : 'B'}`,
      text: `${result} Custo: ${eur(chosenCost)} do orçamento (saldo: ${eur(gov.budget)}).`,
      residentIds: card.requesterId ? [card.requesterId] : [],
      locationId: 'praca',
    })
    return { ok: true, message: result }
  }

  state.pendingDecision = null
  state.lastDecisionTick = state.clock.totalTicks

  if (!approve) {
    // Cooldown do tipo rejeitado: não volta já a bloquear a fila;
    // outros pedidos podem nascer entretanto.
    setProposalCooldown(state, card, rejectedCooldownTicks(card))
    recordGovernmentOutcome(state, card.title, 'rejeitada', 0, card)
    if (card.kind === 'subsidio_servico') {
      const s = state.services.find((x) => x.id === card.targetId)
      if (s && !s.permanentlyClosed) {
        recordSubsidyOutcome(state, s, 'recusado')
        if (card.publicOpinion && card.publicOpinion.oppose > card.publicOpinion.support) {
          closeAndListForSale(state, s, `A Junta recusou o empréstimo e a consulta pública era maioritariamente contra (${card.publicOpinion.oppose} contra, ${card.publicOpinion.support} a favor): ${card.publicOpinion.reasons.filter((r) => r.stance === 'opoe-se').map((r) => r.text).join('; ')}.`)
        }
      }
    }
    if (requester) {
      shiftMood(requester, -6)
      addMemory(state, requester, { type: 'evento', summary: `A Junta recusou o meu pedido («${card.title}»).`, importance: 6, valence: -5, locationId: 'praca' })
      postToWall(state, requester, `A Junta recusou o meu pedido: «${card.title}». Paciência — volto a tentar.`)
    }
    addDiaryEntry(state, {
      category: 'governo',
      title: `Junta recusou: ${card.title}`,
      text: `Após deliberação, o pedido de ${card.requesterName ?? 'um habitante'} foi recusado. O orçamento fica intacto (${eur(gov.budget)}).`,
      residentIds: card.requesterId ? [card.requesterId] : [],
      locationId: 'praca',
    })
    return { ok: true, message: `Pedido recusado pela Junta: ${card.title}.` }
  }

  gov.budget = Math.round((gov.budget - cost) * 100) / 100
  recordLedger(state, card.title, -cost)
  if (gov.proposalCooldowns) delete gov.proposalCooldowns[proposalCooldownKey(card)]
  recordGovernmentOutcome(state, card.title, 'aprovada', cost, card)
  let msg = ''
  if (card.kind === 'nova_casa') {
    const slot = findAvailableHouseSlot(state.locations, state.villageProfile?.layoutSeed)
    if (slot) {
      buildNewHouse(state, slot)
      msg = 'Licença aprovada: uma nova casa foi construída.'
    } else {
      gov.budget += cost; recordLedger(state, `Devolução: ${card.title}`, cost)
      msg = 'Não há terreno livre — o orçamento foi devolvido.'
    }
  } else if (card.kind === 'apartamentos') {
    // Revalidar na aprovação: se entretanto um lote de habitação ficou
    // livre, não se demole casa nenhuma — o orçamento é devolvido e o
    // próximo pedido será uma moradia nova nesse lote.
    const result = card.targetId && housingLotsExhausted(state.locations, state.villageProfile?.layoutSeed)
      ? buildApartments(state, card.targetId) : null
    if (result) {
      msg = result.oldName.startsWith('lote da ponta')
        ? `Licença aprovada: nasceu o ${result.location.name} no ${result.oldName} (${result.location.units} frações, capacidade ${result.capacityAfter}), sem demolir casa nenhuma.`
        : `Licença aprovada: a antiga ${result.oldName} deu lugar ao ${result.location.name} (${result.location.units} frações, capacidade ${result.capacityBefore} → ${result.capacityAfter}); moradores realojados no prédio.`
      for (const id of result.residentIds) {
        const r = state.residents.find((x) => x.id === id)
        if (r) addMemory(state, r, { type: 'evento', summary: `A nossa casa antiga (${result.oldName}) foi demolida e fomos realojados no ${result.location.name}, no mesmo lugar.`, importance: 7, valence: 3, locationId: result.location.id })
      }
    } else {
      gov.budget += cost; recordLedger(state, `Devolução: ${card.title}`, cost)
      msg = housingLotsExhausted(state.locations, state.villageProfile?.layoutSeed)
        ? 'Já não é possível construir apartamentos ali — o orçamento foi devolvido.'
        : 'Ainda há lotes de habitação livres: não se demole casa nenhuma para apartamentos. O orçamento foi devolvido e o próximo pedido será uma moradia nova.'
    }
  } else if (card.kind === 'novo_servico') {
    const founder = state.residents.find((r) => r.id === card.targetId)
    const service = founder ? openNextBusiness(state, founder, card.businessId) : null
    if (service && !isEssentialBusiness(card.businessId)) {
      createJuntaLoan(state, service, cost, founder?.name)
      msg = `Licença aprovada: abriu ${service.name}! Os ${eur(cost)} da Junta são empréstimo sem juros — ${LOAN_DAYS} prestações diárias de ${eur(loanDailyPayment(cost))} a partir de amanhã.`
    } else if (service) msg = `Licença aprovada: abriu ${service.name}! Serviço essencial, apoio a fundo perdido.`
    else { gov.budget += cost; recordLedger(state, `Devolução: ${card.title}`, cost); msg = 'Não foi possível abrir o serviço — orçamento devolvido.' }
  } else if (card.kind === 'alojamento') {
    const founder = state.residents.find((r) => r.id === card.requesterId) ?? requester
    const result = founder ? buildOrExpandLodging(state, founder) : null
    if (result) {
      const lodging = state.services.find((x) => (x.lodgingRooms ?? 0) > 0 && !x.permanentlyClosed)
      if (lodging) createJuntaLoan(state, lodging, cost, founder?.name)
      msg = `Licença aprovada: ${result} Os ${eur(cost)} da Junta são empréstimo sem juros — ${LOAN_DAYS} prestações diárias de ${eur(loanDailyPayment(cost))}.`
    }
    else { gov.budget += cost; recordLedger(state, `Devolução: ${card.title}`, cost); msg = 'Não foi possível criar alojamento — orçamento devolvido.' }
  } else if (card.kind === 'obras') {
    for (const r of state.residents) if (r.alive && !r.emigrated) shiftMood(r, 3)
    msg = 'Obras aprovadas: Praça e passeios renovados.'
  } else if (card.kind === 'subsidio_servico') {
    const s = state.services.find((x) => x.id === card.targetId)
    if (s && !s.permanentlyClosed) { s.cash = Math.round((s.cash + cost) * 100) / 100; s.insolvencyDays = 0; recordSubsidyOutcome(state, s, 'aprovado', cost); createJuntaLoan(state, s, cost, requester?.name); msg = `Empréstimo de ${eur(cost)} entregue a ${s.name}: sem juros, ${LOAN_DAYS} prestações diárias de ${eur(loanDailyPayment(cost))} a partir de amanhã (cooldown de 60 dias; limite de ${SUBSIDY_MAX_IN_WINDOW} apoios em 180 dias).` }
    else { gov.budget += cost; recordLedger(state, `Devolução: ${card.title}`, cost); msg = 'O negócio já não existe — orçamento devolvido, sem empréstimo.' }
  } else if (card.kind === 'compra_servico') {
    const s = state.services.find((x) => x.id === card.targetId)
    const buyer = state.residents.find((x) => x.id === card.requesterId && x.alive && !x.emigrated)
    if (s?.forSale && buyer) {
      const juntaShare = Math.min(buyer.money, s.forSale.price) - Math.round(Math.min(buyer.money, s.forSale.price) / 2)
      msg = transferServiceSale(state, s, buyer)
      const settled = settleLoanOnSale(state, s.id, juntaShare)
      if (settled) msg = `${msg} ${settled}`
    }
    else msg = 'A venda já não está disponível.'
  } else if (card.kind === 'ajuda_residente') {
    const r = state.residents.find((x) => x.id === card.targetId && x.alive && !x.emigrated)
    if (r) { r.money += cost; shiftMood(r, 14); msg = `Apoio de ${eur(cost)} entregue a ${r.firstName}.` }
    else { gov.budget += cost; recordLedger(state, `Devolução: ${card.title}`, cost); msg = 'A pessoa já não está na aldeia — orçamento devolvido.' }
  } else if (card.kind === 'festa') {
    triggerEvent(state, 'festa')
    msg = 'Festa na Praça aprovada e apoiada pela Junta!'
  }

  if (requester && requester.alive && !requester.emigrated) {
    shiftMood(requester, 10)
    addMemory(state, requester, { type: 'evento', summary: `A Junta aprovou o meu pedido («${card.title}»).`, importance: 7, valence: 7, locationId: 'praca' })
    postToWall(state, requester, `Boas notícias: a Junta aprovou o meu pedido — «${card.title}»! 🎉`)
  }
  addDiaryEntry(state, {
    category: 'governo',
    title: `Junta aprovou: ${card.title}`,
    text: `${msg} Custo: ${eur(cost)} do orçamento (saldo: ${eur(gov.budget)}).`,
    residentIds: card.requesterId ? [card.requesterId] : [],
    locationId: 'praca',
    isMilestone: true,
  })
  // Terceiro serviço mínimo aprovado: objetivo e prémio legislativo já.
  checkEarlyObjective(state)
  return { ok: true, message: msg }
}
