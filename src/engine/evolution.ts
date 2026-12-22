// Evolução macro da aldeia: novas casas, abertura/fecho de negócios locais e séries estatísticas diárias

import type { Location, Service, StatsSnapshot, WorldState } from '../types/simulation'
import { findAvailableHouseSlot } from '../world/locations'
import { MAX_STATS_HISTORY } from './config'
import { addDiaryEntry } from './diary'
import { pickOne } from './prng'

const NEW_HOUSE_NAMES = [
  'Casa do Mar',
  'Casa da Brisa',
  'Casa do Jardim',
  'Casa da Vela',
  'Casa da Oliveira',
  'Casa do Sol',
  'Casa da Serra',
  'Casa da Ribeira',
]
const ACCENT_COLORS = ['#2b6cb0', '#c05621', '#2f855a', '#b83227', '#8c5a32', '#3b6ea5']

const NEW_BUSINESSES: { id: string; name: string; locationId: string; type: Service['type']; fee: number }[] = [
  { id: 'srv_gelataria', name: 'Gelataria da Praia', locationId: 'praia', type: 'cafe', fee: 3.5 },
  { id: 'srv_florista', name: 'Florista da Praça', locationId: 'praca', type: 'mercado', fee: 6.0 },
  { id: 'srv_livraria', name: 'Livraria Atlântica', locationId: 'oficina_grafica', type: 'oficina_grafica', fee: 12.0 },
]

/** Regista evolução diária: estatísticas, expansão urbana, abertura e solvência de negócios */
export function stepEvolution(state: WorldState, newDay: boolean): void {
  if (!newDay && state.statsHistory.length > 0) return

  const dayKey = `${state.clock.year}-${state.clock.month}-${state.clock.day}`
  if (state.lastStatsDayKey === dayKey && state.statsHistory.length > 0) return
  state.lastStatsDayKey = dayKey

  const living = state.residents.filter((r) => r.alive && !r.emigrated)
  const pop = living.length
  const avgWealth = pop > 0 ? living.reduce((a, r) => a + r.money, 0) / pop : 0
  const avgHappiness = pop > 0 ? living.reduce((a, r) => a + (r.mood + 100) / 2, 0) / pop : 0
  const avgHealth = pop > 0 ? living.reduce((a, r) => a + r.needs.saude, 0) / pop : 0
  const openServices = state.services.filter((s) => !s.permanentlyClosed && s.isOpen).length
  const sickCount = living.filter((r) => r.isSick).length
  const houses = state.locations.filter((l) => l.type === 'casa')

  const snap: StatsSnapshot = {
    tick: state.clock.totalTicks,
    year: state.clock.year,
    month: state.clock.month,
    day: state.clock.day,
    label: `${String(state.clock.day).padStart(2, '0')}/${String(state.clock.month).padStart(2, '0')}/${String(state.clock.year).slice(-2)}`,
    population: pop,
    avgWealth: Math.round(avgWealth),
    avgHappiness: Math.round(avgHappiness),
    avgHealth: Math.round(avgHealth),
    openServices,
    totalCashCirculation: Math.round(state.todayCashCirculation),
    sickCount,
    housesCount: houses.length,
  }

  state.statsHistory.push(snap)
  if (state.statsHistory.length > MAX_STATS_HISTORY) {
    const first = state.statsHistory.slice(0, 2)
    const rest = state.statsHistory.slice(2).filter((_, i) => i % 2 === 0 || i > state.statsHistory.length - 400)
    state.statsHistory = [...first, ...rest]
  }
  state.todayCashCirculation = 0

  // Crescimento urbano: nova moradia quando a aldeia cresce
  const totalCapacity = houses.reduce((acc, h) => acc + h.capacity, 0)
  if (pop > totalCapacity * 0.7 || houses.some((h) => (h.residentIds?.length ?? 0) >= h.capacity)) {
    const slot = findAvailableHouseSlot(state.locations)
    if (slot) buildNewHouse(state, slot)
  }

  // Abertura de novo negócio local quando a população e liquidez justificam
  if (pop >= 16 && avgWealth >= 950) {
    const nextBiz = NEW_BUSINESSES.find((b) => !state.services.some((s) => s.id === b.id))
    const founder = living.find((r) => r.age >= 22 && r.age <= 55 && !r.isClergy && !r.workplaceServiceId && r.money >= 600)
    if (nextBiz && founder) openNextBusiness(state, founder)
  }

  // Sustentabilidade dos negócios privados
  for (const s of state.services) {
    if (s.permanentlyClosed || ['escola', 'centro_saude', 'igreja'].includes(s.type)) continue
    if (s.cash <= 0 && s.dailyRevenue === 0) {
      s.insolvencyDays += 1
    } else {
      s.insolvencyDays = Math.max(0, s.insolvencyDays - 1)
    }
    if (s.insolvencyDays >= 45 && !s.ownerId) {
      s.permanentlyClosed = true
      s.isOpen = false
      s.closedReason = 'Encerrou por falta de procura'
      addDiaryEntry(state, {
        category: 'evolucao',
        title: `${s.name} encerrou portas`,
        text: `Após semanas sem cliente nem responsável, ${s.name} acabou por fechar.`,
        locationId: s.locationId,
        isMilestone: true,
      })
    }
  }
}

export function buildNewHouse(
  state: WorldState,
  slot: { x: number; y: number; doorX: number; doorY: number; connectTo: string }
): void {
  state.counters.house += 1
  const id = `casa_${state.counters.house}`
  const name = NEW_HOUSE_NAMES[(state.counters.house - 8) % NEW_HOUSE_NAMES.length]
  const loc: Location = {
    id,
    name,
    type: 'casa',
    x: slot.x,
    y: slot.y,
    w: 4,
    h: 4,
    doorX: slot.doorX,
    doorY: slot.doorY,
    capacity: 5,
    residentIds: [],
    facadeColor: '#f7f3eb',
    accentColor: pickOne(state, ACCENT_COLORS),
    builtYear: state.clock.year,
    isOutdoor: false,
    description: `Moradia construída em ${state.clock.year} para acompanhar o crescimento de ${state.villageName}.`,
  }
  state.locations.push(loc)

  const target = state.locations.find((l) => l.id === slot.connectTo)
  if (target) {
    state.edges.push({
      from: id,
      to: target.id,
      waypoints: [
        { x: loc.doorX, y: loc.doorY },
        { x: target.doorX, y: target.doorY },
      ],
      distance: Math.hypot(loc.doorX - target.doorX, loc.doorY - target.doorY),
    })
  }

  const candidate = state.residents.find((r) => {
    if (!r.alive || r.emigrated || r.age < 22) return false
    const oldHome = state.locations.find((l) => l.id === r.homeId)
    return Boolean(oldHome && (oldHome.residentIds?.length ?? 0) >= 3)
  })
  if (candidate) {
    const oldHome = state.locations.find((l) => l.id === candidate.homeId)
    if (oldHome?.residentIds) oldHome.residentIds = oldHome.residentIds.filter((rid) => rid !== candidate.id)
    candidate.homeId = id
    loc.residentIds!.push(candidate.id)
    if (candidate.partnerId) {
      const partner = state.residents.find((p) => p.id === candidate.partnerId && p.alive)
      if (partner) {
        const pOld = state.locations.find((l) => l.id === partner.homeId)
        if (pOld?.residentIds) pOld.residentIds = pOld.residentIds.filter((rid) => rid !== partner.id)
        partner.homeId = id
        loc.residentIds!.push(partner.id)
      }
    }
  }

  addDiaryEntry(state, {
    category: 'evolucao',
    title: `Nova moradia construída: ${name}`,
    text: `Com o crescimento de ${state.villageName}, foi erguida a ${name} em ${state.clock.year}.`,
    locationId: id,
    isMilestone: true,
  })
}

/** Próximo negócio ainda por abrir (para pedidos ao Governo Local). */
export function nextBusinessAvailable(state: WorldState) {
  return NEW_BUSINESSES.find((b) => !state.services.some((s) => s.id === b.id)) ?? null
}

/** Abre o próximo negócio local com o fundador indicado. Devolve o serviço ou null. */
export function openNextBusiness(state: WorldState, founder: { id: string; name: string; gender: 'F' | 'M'; workplaceServiceId: string | null; profession: string }): Service | null {
  const nextBiz = nextBusinessAvailable(state)
  if (!nextBiz) return null
  const service: Service = {
    id: nextBiz.id,
    name: nextBiz.name,
    type: nextBiz.type,
    locationId: nextBiz.locationId,
    ownerId: founder.id,
    employeeIds: [],
    openHour: 9,
    closeHour: 19,
    openDays: [1, 2, 3, 4, 5, 6],
    isOpen: true,
    closedReason: null,
    stock: {
      produtos: { id: 'produtos', name: 'Produtos', quantity: 25, maxQuantity: 60, unitPrice: nextBiz.fee, restockCost: nextBiz.fee * 0.45 },
    },
    cash: 450,
    hourlyWage: 7,
    serviceFee: nextBiz.fee,
    dailyRevenue: 0,
    dailyExpenses: 0,
    todayCustomerIds: [],
    totalCustomers: 0,
    insolvencyDays: 0,
    permanentlyClosed: false,
  }
  state.services.push(service)
  founder.workplaceServiceId = nextBiz.id
  founder.profession = `${founder.gender === 'F' ? 'Dona' : 'Dono'} (${nextBiz.name})`
  addDiaryEntry(state, {
    category: 'evolucao',
    title: `Novo negócio: abriu ${nextBiz.name}!`,
    text: `${founder.name} inaugurou ${nextBiz.name} para acompanhar o crescimento de ${state.villageName}.`,
    residentIds: [founder.id],
    locationId: nextBiz.locationId,
    isMilestone: true,
  })
  return service
}
