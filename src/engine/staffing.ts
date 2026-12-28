// Pessoal dos serviços guiado pela demanda.
//
// Regra da aldeia: quando a demanda (clientes recentes, fila à porta ou
// procura estrutural — alunos, doentes, casas ligadas à rede) passa a
// capacidade de produção da equipa atual, o serviço contrata mais um
// trabalhador desempregado. Quando a demanda fica muito abaixo da
// capacidade durante uma semana seguida, o excesso é despedido — com
// histerese e equipa mínima, para não haver contrata/despede ao ritmo
// de um dia bom ou mau.
import type { Resident, Service, ServiceType, WorldState } from '../types/simulation'
import { addMemory } from '../agents/memory'
import { shiftMood } from '../agents/personality'
import { skillOf } from '../agents/skills'
import { addDiaryEntry } from './diary'
import { areasForServiceType, courseOf, isQualifiedFor, isStudent } from './education'

/** Clientes/demanda que um trabalhador consegue servir por dia. */
export const STAFF_CAPACITY_PER_WORKER: Record<ServiceType, number> = {
  padaria: 9,
  cafe: 12,
  mercado: 12,
  centro_saude: 7,
  escola: 10,
  oficina_grafica: 7,
  pesca: 8,
  igreja: 999,
  autocarro: 14,
  agua: 30,
  luz: 30,
  quinta: 10,
  pecuaria: 10,
}

/** Equipa total mínima (dono + funcionários): turnos que não se cortam. */
const MIN_STAFF: Partial<Record<ServiceType, number>> = {
  padaria: 2,
  cafe: 2,
  autocarro: 2,
}
const MAX_STAFF = 8
/** Dias seguidos de excesso antes de despedir. */
const EXCESS_DAYS_TO_FIRE = 7

export interface StaffingEvent {
  kind: 'contratacao' | 'despedimento'
  serviceId: string
  residentId: string
  demand: number
  capacity: number
}

export interface ServiceDemand {
  /** Demanda diária estimada (clientes/alunos/casas, conforme o serviço). */
  demand: number
  /** Pessoas à espera no local agora (sem contar a equipa). */
  queue: number
  /** Capacidade diária da equipa atual. */
  capacity: number
  /** Equipa total necessária para a demanda. */
  desiredStaff: number
  staff: number
}

const living = (r: Resident) => r.alive && !r.emigrated

/** Equipa total registada (dono + funcionários vivos na aldeia). */
export function serviceStaffCount(state: WorldState, service: Service): number {
  const ids = [service.ownerId, ...service.employeeIds].filter((x): x is string => Boolean(x))
  return ids.filter((id) => state.residents.some((r) => r.id === id && living(r))).length
}

/** Capacidade de produção/atendimento por dia da equipa atual. */
export function serviceProductionCapacity(state: WorldState, service: Service): number {
  return Math.max(1, serviceStaffCount(state, service)) * STAFF_CAPACITY_PER_WORKER[service.type]
}

/** Multiplicador de produção física (pão, peixe, refeições, encomendas). */
export function productionMultiplier(staff: number): number {
  return Math.min(2.4, 1 + 0.35 * Math.max(0, staff - 1))
}

/** Atendimentos por hora que a equipa consegue despachar (fila). */
export function hourlyThroughput(service: Service, staff: number): number {
  const perWorker = service.type === 'centro_saude' ? 2
    : service.type === 'escola' ? 30
    : service.type === 'autocarro' ? 8
    : 4
  return Math.max(1, staff) * perWorker
}

function structuralDemand(state: WorldState, service: Service): number {
  const residents = state.residents.filter(living)
  switch (service.type) {
    case 'escola':
      return residents.filter((r) => r.age >= 6 && r.age <= 18).length
    case 'centro_saude':
      return residents.filter((r) => r.isSick).length * 2
        + residents.filter((r) => r.age >= 65).length * 0.25
    case 'agua':
    case 'luz':
      // Casas ligadas à rede: é essa a "produção" a acompanhar.
      return state.locations.filter((l) => l.type === 'casa').length
    case 'autocarro':
      return state.visitors.length * 0.5
    default:
      return 0
  }
}

function queueAt(state: WorldState, service: Service): number {
  const staffIds = new Set([service.ownerId, ...service.employeeIds].filter(Boolean))
  const residents = state.residents.filter(
    (r) => living(r) && r.locationId === service.locationId && !staffIds.has(r.id),
  ).length
  const visitors = state.visitors.filter((v) => v.locationId === service.locationId).length
  return residents + visitors
}

/** Demanda atual vs capacidade de produção de um serviço. */
export function serviceDemand(state: WorldState, service: Service): ServiceDemand {
  const staff = serviceStaffCount(state, service)
  const capacity = serviceProductionCapacity(state, service)
  // Dias fechados com zero clientes não devem fingir que a procura caiu:
  // média dos últimos dias com movimento, sem esquecer o dia mais forte.
  const recent = (service.recentDays ?? []).map((d) => d.customers).filter((c) => c > 0).slice(-3)
  const recentAvg = recent.length ? recent.reduce((a, c) => a + c, 0) / recent.length : 0
  const lastDay = recent.length ? recent[recent.length - 1] : 0
  const demand = Math.max(
    recentAvg,
    lastDay * 0.85,
    service.todayCustomerIds.length,
    structuralDemand(state, service),
  )
  const perWorker = STAFF_CAPACITY_PER_WORKER[service.type]
  const desiredStaff = Math.min(
    MAX_STAFF,
    Math.max(MIN_STAFF[service.type] ?? 1, Math.ceil(demand / perWorker)),
  )
  return {
    demand: Math.round(demand * 10) / 10,
    queue: queueAt(state, service),
    capacity,
    desiredStaff,
    staff,
  }
}

function qualifiedForStaffing(r: Resident, service: Service): boolean {
  if (isQualifiedFor(r, service.type)) return true
  const areas = r.education?.completedAreas ?? []
  if ((service.type === 'agua' || service.type === 'luz')
    && areas.some((a) => a === 'tecnologia' || a === 'construcao')) return true
  return /eletricista|canalizador|t[ée]cnico|enfermeir|m[ée]dic|professor|educador/i.test(r.profession)
}

/** Saúde/escola/redes exigem gente qualificada; o resto prefere, mas aceita. */
function requiresQualification(service: Service): boolean {
  return ['centro_saude', 'escola', 'agua', 'luz'].includes(service.type)
}

function findCandidate(state: WorldState, service: Service): Resident | null {
  const owners = new Set(state.services.map((s) => s.ownerId).filter(Boolean))
  const candidates = state.residents.filter((r) =>
    living(r)
    && r.age >= 18 && r.age < 66
    && !r.isClergy
    && !isStudent(r)
    && !r.workplaceServiceId
    && !owners.has(r.id)
    && !(r.isSick && r.sicknessSeverity >= 2)
    && !/reformad/i.test(r.profession)
    && (!requiresQualification(service) || qualifiedForStaffing(r, service)),
  )
  candidates.sort((a, b) => {
    const qa = qualifiedForStaffing(a, service) ? 1 : 0
    const qb = qualifiedForStaffing(b, service) ? 1 : 0
    if (qa !== qb) return qb - qa
    const score = (r: Resident) => skillOf(r) + r.personality.conscienciosidade * 0.3 - r.money * 0.01
    return score(b) - score(a)
  })
  return candidates[0] ?? null
}

function canAffordHire(service: Service): boolean {
  const openHours = Math.max(1, service.closeHour - service.openHour)
  const wage = service.hourlyWage > 0 ? service.hourlyWage : 5.5
  const dailyWage = wage * openHours
  const recent = service.recentDays ?? []
  const avgRevenue = recent.length
    ? recent.reduce((a, d) => a + d.revenue, 0) / recent.length
    : service.dailyRevenue
  if (['centro_saude', 'escola', 'agua', 'luz'].includes(service.type)) {
    // Financiados por impostos/tarifas: basta almofada curta.
    return service.cash >= dailyWage * 2
  }
  return service.cash >= dailyWage * 4 || avgRevenue >= dailyWage * 1.5
}

function hire(state: WorldState, service: Service, info: ServiceDemand, reason: string): StaffingEvent | null {
  if (service.employeeIds.length >= MAX_STAFF - (service.ownerId ? 1 : 0)) return null
  if (!canAffordHire(service)) return null
  const candidate = findCandidate(state, service)
  if (!candidate) return null

  if (service.hourlyWage <= 0) service.hourlyWage = 5.5
  service.employeeIds.push(candidate.id)
  candidate.workplaceServiceId = service.id
  const area = areasForServiceType(service.type)
    .find((a) => (candidate.education?.completedAreas ?? []).includes(a))
  candidate.profession = area
    ? `${candidate.gender === 'F' ? courseOf(area).title[1] : courseOf(area).title[0]} (${service.name})`
    : `${candidate.gender === 'F' ? 'Colaboradora' : 'Colaborador'} (${service.name})`
  shiftMood(candidate, 8)
  service.staffing = {
    ...(service.staffing ?? {}),
    lastChangeTick: state.clock.totalTicks,
    excessDays: 0,
    lastDemand: info.demand,
    lastCapacity: info.capacity,
  }
  addDiaryEntry(state, {
    category: 'economia',
    title: `${service.name} contratou ${candidate.firstName}`,
    text: `${reason} ${candidate.name} foi contratado${candidate.gender === 'F' ? 'a' : ''} para reforçar a equipa de ${service.name} — agora são ${serviceStaffCount(state, service)} a atender uma demanda de cerca de ${Math.round(info.demand)} por dia.`,
    residentIds: [candidate.id, ...(service.ownerId ? [service.ownerId] : [])],
    locationId: service.locationId,
  })
  addMemory(state, candidate, {
    type: 'trabalho',
    summary: `Fui contratado${candidate.gender === 'F' ? 'a' : ''} por ${service.name}: a demanda era maior do que a equipa conseguia produzir.`,
    importance: 7,
    valence: 6,
    locationId: service.locationId,
  })
  return { kind: 'contratacao', serviceId: service.id, residentId: candidate.id, demand: info.demand, capacity: info.capacity }
}

function fireExcess(state: WorldState, service: Service, info: ServiceDemand): StaffingEvent | null {
  const employees = service.employeeIds
    .map((id) => state.residents.find((r) => r.id === id))
    .filter((r): r is Resident => Boolean(r && living(r)))
  if (!employees.length) return null
  // Sai quem tem menos competência e menos ligação qualificada à casa.
  employees.sort((a, b) => {
    const qa = qualifiedForStaffing(a, service) ? 1 : 0
    const qb = qualifiedForStaffing(b, service) ? 1 : 0
    if (qa !== qb) return qa - qb
    return skillOf(a) - skillOf(b)
  })
  const out = employees[0]
  service.employeeIds = service.employeeIds.filter((id) => id !== out.id)
  out.workplaceServiceId = null
  out.profession = out.gender === 'F' ? 'Desempregada (à procura de trabalho)' : 'Desempregado (à procura de trabalho)'
  shiftMood(out, -10)
  service.staffing = {
    ...(service.staffing ?? {}),
    lastChangeTick: state.clock.totalTicks,
    excessDays: 0,
    lastDemand: info.demand,
    lastCapacity: info.capacity,
  }
  addDiaryEntry(state, {
    category: 'economia',
    title: `${service.name} reduziu a equipa`,
    text: `Com a demanda há uma semana muito abaixo da capacidade de produção (cerca de ${Math.round(info.demand)} por dia para ${info.capacity}), ${service.name} dispensou ${out.name}. Fica à procura de nova colocação na aldeia.`,
    residentIds: [out.id, ...(service.ownerId ? [service.ownerId] : [])],
    locationId: service.locationId,
  })
  addMemory(state, out, {
    type: 'trabalho',
    summary: `Fui dispensado${out.gender === 'F' ? 'a' : ''} de ${service.name}: havia trabalhadores a mais para a demanda.`,
    importance: 8,
    valence: -6,
    locationId: service.locationId,
  })
  return { kind: 'despedimento', serviceId: service.id, residentId: out.id, demand: info.demand, capacity: info.capacity }
}

/**
 * Ajusta as equipas à demanda. A fila à porta contrata no próprio dia;
 * a demanda diária contrata na viragem do dia; o excesso só é despedido
 * após uma semana sustentada abaixo da capacidade.
 */
export function stepStaffing(state: WorldState, newDay: boolean): StaffingEvent[] {
  const events: StaffingEvent[] = []
  const now = state.clock.totalTicks
  for (const service of state.services) {
    if (service.permanentlyClosed || service.type === 'igreja') continue
    const info = serviceDemand(state, service)
    service.staffing = {
      ...(service.staffing ?? {}),
      lastDemand: info.demand,
      lastCapacity: info.capacity,
    }
    const sinceChange = now - (service.staffing.lastChangeTick ?? -9999)

    // Fila maior do que a equipa despacha numa hora: reforço imediato.
    if (service.isOpen && info.queue > hourlyThroughput(service, info.staff) && sinceChange >= 24) {
      const ev = hire(state, service, info,
        `A fila à porta de ${service.name} (${info.queue} pessoas) passou o que ${info.staff} trabalhador(es) conseguem atender.`)
      if (ev) { events.push(ev); continue }
    }

    if (!newDay) continue

    // Demanda diária acima da produção: contrata (um por dia e serviço).
    if (info.demand > info.capacity && info.desiredStaff > info.staff && sinceChange >= 24) {
      const ev = hire(state, service, info,
        `A demanda de ${service.name} (cerca de ${Math.round(info.demand)} por dia) superou a capacidade de produção da equipa (${info.capacity} por dia).`)
      if (ev) { events.push(ev); continue }
    }

    // Excesso sustentado: demanda bem abaixo do que a equipa sem um
    // trabalhador ainda produziria, durante uma semana seguida.
    const minStaff = MIN_STAFF[service.type] ?? 1
    const capacityWithoutOne = Math.max(1, info.staff - 1) * STAFF_CAPACITY_PER_WORKER[service.type]
    const excess = info.staff > Math.max(info.desiredStaff, minStaff)
      && info.demand <= capacityWithoutOne * 0.6
    if (excess) {
      service.staffing.excessDays = (service.staffing.excessDays ?? 0) + 1
      if (service.staffing.excessDays >= EXCESS_DAYS_TO_FIRE && sinceChange >= 24 * 7) {
        const ev = fireExcess(state, service, info)
        if (ev) events.push(ev)
      }
    } else {
      service.staffing.excessDays = 0
    }
  }
  return events
}
