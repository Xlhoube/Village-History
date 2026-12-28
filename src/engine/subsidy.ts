// Apoios a negócios com escrutínio: hoje são EMPRÉSTIMOS reembolsáveis
// (ver loans.ts), não subsídios a fundo perdido — esses ficam para os
// serviços essenciais (água, luz, saúde, educação). Não recorrentes.
// - Limite: no máximo 2 subsídios aprovados em 180 dias por serviço e
//   cooldown de 60 dias entre aprovações (30 após recusa/expiração).
// - Antes da deliberação há consulta pública: os habitantes apoiam ou
//   opõem-se com razões (clientes, preços, qualidade/stock, competência
//   do dono, subsídios anteriores).
// - Se a Junta recusar com oposição maioritária, ou o serviço já tiver
//   esgotado os subsídios, encerra e é posto à venda; outro habitante
//   com melhores atributos pode propor à Junta adquiri-lo e reabri-lo.
import type { CourseArea, PublicOpinion, Resident, Service, WorldState } from '../types/simulation'
import { addDiaryEntry } from './diary'
import { skillOf } from '../agents/skills'
import { eur } from '../format'
import { recordLedger } from './government'

export const SUBSIDY_COOLDOWN_TICKS = 24 * 60
export const SUBSIDY_REFUSAL_COOLDOWN_TICKS = 24 * 30
export const SUBSIDY_WINDOW_TICKS = 24 * 180
export const SUBSIDY_MAX_IN_WINDOW = 2
export const PUBLIC_SERVICES = ['escola', 'centro_saude', 'igreja', 'agua', 'luz']

const AREA_BY_TYPE: Record<string, CourseArea> = {
  padaria: 'comercio', cafe: 'comercio', mercado: 'comercio',
  oficina_grafica: 'artes_graficas', pesca: 'mar_pesca', autocarro: 'transportes',
  quinta: 'agricultura', pecuaria: 'pecuaria',
}

export function subsidyHistory(s: Service) { return s.subsidyHistory ?? [] }
export function approvedSubsidiesInWindow(state: WorldState, s: Service): number {
  return subsidyHistory(s).filter((h) => h.outcome === 'aprovado' && state.clock.totalTicks - h.tick < SUBSIDY_WINDOW_TICKS).length
}

export function subsidyEligibility(state: WorldState, s: Service): { eligible: boolean; reason: string; approvedInWindow: number } {
  const now = state.clock.totalTicks
  const approved = approvedSubsidiesInWindow(state, s)
  if (approved >= SUBSIDY_MAX_IN_WINDOW) {
    return { eligible: false, approvedInWindow: approved, reason: `Já recebeu ${approved} apoios (empréstimos) nos últimos 180 dias — o limite acabou. Sem viabilidade própria, o caminho é encerrar e vender a quem consiga gerir melhor.` }
  }
  const last = [...subsidyHistory(s)].sort((a, b) => b.tick - a.tick)[0]
  if (last) {
    const cooldown = last.outcome === 'aprovado' ? SUBSIDY_COOLDOWN_TICKS : SUBSIDY_REFUSAL_COOLDOWN_TICKS
    const wait = last.tick + cooldown - now
    if (wait > 0) {
      return { eligible: false, approvedInWindow: approved, reason: `Cooldown de apoios: último desfecho (${last.outcome}) há ${Math.floor((now - last.tick) / 24)} dia(s); só pode voltar a pedir daqui a ${Math.ceil(wait / 24)} dia(s).` }
    }
  }
  return { eligible: true, approvedInWindow: approved, reason: approved === 0 ? 'Primeiro pedido de empréstimo — sem histórico.' : `Já teve ${approved} empréstimo(s) aprovado(s) nos últimos 180 dias (limite ${SUBSIDY_MAX_IN_WINDOW}).` }
}

export function recordSubsidyOutcome(state: WorldState, s: Service, outcome: 'aprovado' | 'recusado' | 'expirado', amount = 0): void {
  s.subsidyHistory = [...subsidyHistory(s), { tick: state.clock.totalTicks, outcome, amount }].slice(-12)
}

/** Consulta pública: cada adulto (exceto o dono) pontua o subsídio. */
export function publicOpinionOnSubsidy(state: WorldState, s: Service): PublicOpinion {
  const owner = state.residents.find((r) => r.id === s.ownerId)
  const fees = state.services.filter((x) => !x.permanentlyClosed && !PUBLIC_SERVICES.includes(x.type)).map((x) => x.serviceFee).sort((a, b) => a - b)
  const medianFee = fees.length ? fees[Math.floor(fees.length / 2)] : s.serviceFee
  const days = s.recentDays ?? []
  const avgCust = days.length ? days.reduce((a, d) => a + d.customers, 0) / days.length : s.todayCustomerIds.length
  const emptyStock = Object.values(s.stock ?? {}).filter((i) => i.quantity <= 0).map((i) => i.name)
  const approved = approvedSubsidiesInWindow(state, s)
  const ownerSkill = owner ? Math.round(skillOf(owner)) : 0

  let support = 0, oppose = 0, undecided = 0
  const voices: { residentName: string; stance: 'apoia' | 'opoe-se'; text: string; weight: number }[] = []
  for (const r of state.residents) {
    if (!r.alive || r.emigrated || r.age < 18 || r.id === s.ownerId) continue
    let score = 0
    const pro: string[] = [], con: string[] = []
    if (s.todayCustomerIds.includes(r.id) || avgCust >= 4) { score += 2; pro.push('sou cliente e faz falta à aldeia') }
    else if (avgCust < 2) { score -= 2; con.push(`quase ninguém lá vai (${avgCust.toFixed(1).replace('.', ',')} clientes/dia)`) }
    if (s.serviceFee > medianFee * 1.3) { score -= 2; con.push(`preços altos (${eur(s.serviceFee)} contra mediana de ${eur(medianFee)})`) }
    else if (s.serviceFee <= medianFee) { score += 1; pro.push('preços justos') }
    if (emptyStock.length) { score -= 1; con.push(`stock esgotado (${emptyStock.join(', ')})`) }
    if (owner) {
      if (ownerSkill >= 65) { score += 1; pro.push(`${owner.firstName} sabe do ofício (competência ${ownerSkill}/100)`) }
      else if (ownerSkill < 40) { score -= 2; con.push(`gestão fraca — competência do dono ${ownerSkill}/100`) }
      const rel = r.relationships?.[owner.id]
      if (rel && rel.friendship >= 40) { score += 1; pro.push(`confio em ${owner.firstName}`) }
      if (rel && (rel.friendship <= -20 || rel.rivalry >= 50)) { score -= 1; con.push(`não confio na gestão de ${owner.firstName}`) }
    } else { score -= 1; con.push('nem dono responsável tem') }
    if (approved >= 1) { score -= approved >= 2 ? 3 : 1; con.push(`já teve ${approved} empréstimo(s) da Junta em 180 dias — não pode ser recorrente`) }
    if (['padaria', 'mercado', 'pesca'].includes(s.type)) { score += 1; pro.push('é um serviço essencial') }
    if (s.insolvencyDays >= 10) { score -= 1; con.push(`já vai em ${s.insolvencyDays} dias de insolvência`) }

    if (score >= 2) { support++; voices.push({ residentName: r.name, stance: 'apoia', text: pro[0] ?? 'faz falta à aldeia', weight: score }) }
    else if (score <= -2) { oppose++; voices.push({ residentName: r.name, stance: 'opoe-se', text: con[0] ?? 'não justifica dinheiro público', weight: -score }) }
    else undecided++
  }
  const total = support + oppose + undecided
  const reasons = [...voices.filter((v) => v.stance === 'apoia').sort((a, b) => b.weight - a.weight).slice(0, 3),
    ...voices.filter((v) => v.stance === 'opoe-se').sort((a, b) => b.weight - a.weight).slice(0, 3)]
    .map(({ residentName, stance, text }) => ({ residentName, stance, text }))
  return { support, oppose, undecided, supportPct: total ? Math.round((support / total) * 100) : 0, reasons }
}

/** Encerra o serviço e põe-no à venda (leilão/proposta à Junta). */
export function closeAndListForSale(state: WorldState, s: Service, reason: string): void {
  if (s.forSale) return
  const previousOwnerId = s.ownerId
  const price = Math.max(300, Math.round((500 + s.totalCustomers * 2 + Math.max(0, s.cash)) / 50) * 50)
  s.forSale = { sinceTick: state.clock.totalTicks, price, reason, previousOwnerId, lastProposalTick: state.clock.totalTicks - 24 * 14 }
  s.permanentlyClosed = true
  s.isOpen = false
  s.closedReason = 'Encerrado — à venda'
  for (const r of state.residents) {
    if (r.workplaceServiceId === s.id) r.workplaceServiceId = null
  }
  s.ownerId = null
  s.employeeIds = []
  addDiaryEntry(state, {
    category: 'governo',
    title: `${s.name} encerrou e está à venda`,
    text: `${reason} A Junta pôs ${s.name} à venda por ${eur(price)}: quem tiver melhores atributos para o negócio pode propor adquiri-lo e reabri-lo.`,
    locationId: s.locationId,
    isMilestone: true,
  })
}

/** Pontuação de um candidato a dono: competência, formação na área, rigor, meios. */
export function buyerScore(_state: WorldState, s: Service, r: Resident): number {
  const area = AREA_BY_TYPE[s.type]
  let score = skillOf(r) + r.personality.conscienciosidade * 0.4 + Math.min(20, r.money / 100)
  if (area && (r.education?.completedAreas ?? []).includes(area)) score += 25
  if (!r.workplaceServiceId) score += 10
  if (r.age >= 22 && r.age <= 50) score += 5
  return Math.round(score)
}

export function bestBuyerCandidate(state: WorldState, s: Service): { buyer: Resident; score: number; previousScore: number } | null {
  if (!s.forSale) return null
  const previous = state.residents.find((r) => r.id === s.forSale!.previousOwnerId)
  const previousScore = previous ? buyerScore(state, s, previous) : 0
  const candidates = state.residents
    .filter((r) => r.alive && !r.emigrated && r.age >= 18 && r.age <= 60 && !r.isClergy
      && r.id !== s.forSale!.previousOwnerId
      && !state.services.some((x) => x.ownerId === r.id && !x.permanentlyClosed)
      && r.money >= s.forSale!.price)
    .map((r) => ({ buyer: r, score: buyerScore(state, s, r) }))
    .sort((a, b) => b.score - a.score)
  const best = candidates[0]
  if (!best) return null
  // Só propõe quem traz atributos melhores (ou formação na área) que o anterior.
  const area = AREA_BY_TYPE[s.type]
  const formed = area ? (best.buyer.education?.completedAreas ?? []).includes(area) : false
  if (previous && best.score <= previousScore && !formed) return null
  return { ...best, previousScore }
}

/** Transfere o serviço vendido: comprador paga, metade ao antigo dono, metade à Junta. */
export function transferServiceSale(state: WorldState, s: Service, buyer: Resident): string {
  const sale = s.forSale!
  const paid = sale.price
  buyer.money -= paid
  const previous = state.residents.find((r) => r.id === sale.previousOwnerId && r.alive)
  let juntaShare = paid - Math.round(paid / 2)
  if (state.government) {
    const beforeSale = state.government.budget
    state.government.budget = Math.min(5000, state.government.budget + juntaShare)
    juntaShare = state.government.budget - beforeSale
    recordLedger(state, `Venda de ${s.name} (parte da Junta)`, juntaShare)
  }
  // O que o teto da Junta não recebe vai para o antigo dono: nada desaparece.
  if (previous) previous.money += paid - juntaShare
  s.forSale = null
  s.permanentlyClosed = false
  s.isOpen = true
  s.closedReason = null
  for (const other of state.services) other.employeeIds = other.employeeIds.filter((id) => id !== buyer.id)
  s.ownerId = buyer.id
  // Caixa é a que existe; sem reforço sem pagador.
  s.insolvencyDays = 0
  for (const item of Object.values(s.stock ?? {})) item.quantity = Math.max(item.quantity, Math.ceil(item.maxQuantity / 2))
  buyer.workplaceServiceId = s.id
  buyer.profession = `${buyer.gender === 'F' ? 'Dona' : 'Dono'} (${s.name})`
  addDiaryEntry(state, {
    category: 'governo',
    title: `${s.name} vendido e reaberto`,
    text: `${buyer.name} adquiriu ${s.name} por ${eur(paid)} em proposta aprovada pela Junta e reabriu portas com nova gestão.`,
    residentIds: [buyer.id],
    locationId: s.locationId,
    isMilestone: true,
  })
  return `${s.name} vendido a ${buyer.name} por ${eur(paid)} e reaberto com nova gestão.`
}
