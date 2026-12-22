// Alojamento de visitantes: pensão/hotel/alojamento local com quartos limitados.
// Quem tem anfitrião (parente/emigrante/noivo) dorme em casa dele; os outros
// precisam de cama paga. Sem cama: desconforto, queixa pública e partida cedo —
// e a pressão fica registada para o sistema de problemas/Governo detetar.
import type { Service, Visitor, WorldState } from '../types/simulation'
import { addDiaryEntry } from './diary'
import { openNextBusiness } from './evolution'

export const LODGING_BUSINESS_ID = 'srv_pensao'
export const DEFAULT_LODGING_ROOMS = 6
export const LODGING_EXPANSION_ROOMS = 4

export function ensureLodgingStats(state: WorldState) {
  state.lodgingStats ??= { unmetVisitors: 0, unmetNights: 0, lastUnmetTick: -99999, totalLodgingRevenue: 0 }
  // Saves com a pensão aberta antes desta funcionalidade ganham quartos.
  for (const s of state.services) {
    if (s.id === LODGING_BUSINESS_ID && s.lodgingRooms === undefined) s.lodgingRooms = DEFAULT_LODGING_ROOMS
  }
  return state.lodgingStats
}

export function lodgingServices(state: WorldState): Service[] {
  ensureLodgingStats(state)
  return state.services.filter((s) => !s.permanentlyClosed && (s.lodgingRooms ?? 0) > 0)
}
export function lodgingCapacity(state: WorldState): number {
  return lodgingServices(state).reduce((a, s) => a + (s.lodgingRooms ?? 0), 0)
}
export function lodgingOccupied(state: WorldState, serviceId?: string): number {
  return state.visitors.filter(
    (v) => v.lodgingStatus === 'hospedado' && (!serviceId || v.lodgingServiceId === serviceId),
  ).length
}
export function visitorsWithoutBed(state: WorldState): Visitor[] {
  return state.visitors.filter((v) => v.lodgingStatus === 'sem_cama')
}
export function nightlyRate(service: Service, state: WorldState): number {
  const highSeason = state.clock.month >= 6 && state.clock.month <= 8
  return Math.round(service.serviceFee * (highSeason ? 1.25 : 1) * 100) / 100
}

function complainNoBed(state: WorldState, v: Visitor): void {
  if (v.complainedLodging) return
  v.complainedLodging = true
  const stats = ensureLodgingStats(state)
  stats.unmetVisitors += 1
  stats.lastUnmetTick = state.clock.totalTicks
  const title = `${v.name} ficou sem alojamento`
  addDiaryEntry(state, {
    category: 'visitante',
    title,
    text: `${v.name}, ${v.kind} vindo de ${v.origin}, não encontrou cama em ${state.villageName}: não há quartos livres (capacidade ${lodgingCapacity(state)}). Vai encurtar a estadia e deixou queixa pública — a aldeia recebe visitantes mas não tem onde os hospedar.`,
    locationId: 'praca',
  })
  state.recentNews.unshift(title)
  state.recentNews = state.recentNews.slice(0, 8)
  state.wallPosts ??= []
  state.wallPosts.unshift({
    id: `wall_lodging_${state.clock.totalTicks}_${v.id}`,
    tick: state.clock.totalTicks,
    residentId: v.id,
    residentName: v.name,
    text: `Adoro ${state.villageName}, mas onde é que um visitante dorme aqui? Não há um quarto livre… 😞`,
    mood: -30,
    likes: 3,
    comments: [{ residentName: 'Junta', text: 'Tem razão — fica registado para deliberação.' }],
  })
  state.wallPosts = state.wallPosts.slice(0, 60)
}

/** Atribui cama a um visitante recém-chegado (ou migrado de save antigo). */
export function assignLodging(state: WorldState, v: Visitor, opts: { silent?: boolean } = {}): Visitor {
  ensureLodgingStats(state)
  v.lodgingPaid ??= 0
  if (v.hostResidentId) {
    const host = state.residents.find((r) => r.id === v.hostResidentId && r.alive && !r.emigrated)
    if (host) {
      v.lodgingStatus = 'anfitriao'
      v.lodgingServiceId = null
      v.lodgingLocationId = host.homeId
      v.comfort = 80
      return v
    }
  }
  const free = lodgingServices(state)
    .filter((s) => lodgingOccupied(state, s.id) < (s.lodgingRooms ?? 0))
    .sort((a, b) => nightlyRate(a, state) - nightlyRate(b, state))[0]
  if (free && v.money >= nightlyRate(free, state)) {
    v.lodgingStatus = 'hospedado'
    v.lodgingServiceId = free.id
    v.lodgingLocationId = free.locationId
    v.comfort = 85
    return v
  }
  // Sem cama: desconforto e partida mais cedo (máx. ~2 dias).
  v.lodgingStatus = 'sem_cama'
  v.lodgingServiceId = null
  v.lodgingLocationId = 'praca'
  v.comfort = 35
  const maxStay = state.clock.totalTicks + 48
  if (v.departureTick > maxStay) v.departureTick = maxStay
  if (!opts.silent) complainNoBed(state, v)
  else {
    const stats = ensureLodgingStats(state)
    stats.unmetVisitors += 1
    stats.lastUnmetTick = state.clock.totalTicks
    v.complainedLodging = true
  }
  return v
}

/** Garante alojamento a visitantes de saves antigos, sem spam de queixas. */
export function ensureVisitorLodging(state: WorldState): void {
  ensureLodgingStats(state)
  for (const v of state.visitors) {
    if (!v.lodgingStatus) assignLodging(state, v, { silent: true })
  }
}

/** Cobrança noturna (22h): hospedados pagam; quem não pode pagar fica sem cama. */
export function stepLodgingNight(state: WorldState): void {
  if (state.clock.hour !== 22) return
  const stats = ensureLodgingStats(state)
  for (const v of state.visitors) {
    if (v.lodgingStatus === 'hospedado') {
      const svc = state.services.find((s) => s.id === v.lodgingServiceId)
      if (!svc || svc.permanentlyClosed) {
        v.lodgingStatus = 'sem_cama'; v.lodgingServiceId = null; v.lodgingLocationId = 'praca'; v.comfort = 35
        complainNoBed(state, v)
        continue
      }
      const rate = nightlyRate(svc, state)
      if (v.money < rate) {
        v.lodgingStatus = 'sem_cama'; v.lodgingServiceId = null; v.lodgingLocationId = 'praca'; v.comfort = 30
        const maxStay = state.clock.totalTicks + 24
        if (v.departureTick > maxStay) v.departureTick = maxStay
        complainNoBed(state, v)
        continue
      }
      v.money -= rate; v.spent += rate; v.lodgingPaid = (v.lodgingPaid ?? 0) + rate
      svc.cash += rate; svc.dailyRevenue += rate; svc.totalCustomers += 1
      if (!svc.todayCustomerIds.includes(v.id)) svc.todayCustomerIds.push(v.id)
      state.todayCashCirculation += rate
      stats.totalLodgingRevenue += rate
      v.comfort = Math.min(95, (v.comfort ?? 85) + 5)
    } else if (v.lodgingStatus === 'sem_cama') {
      stats.unmetNights += 1
      stats.lastUnmetTick = state.clock.totalTicks
      v.comfort = Math.max(5, (v.comfort ?? 35) - 15)
    } else if (v.lodgingStatus === 'anfitriao') {
      v.comfort = Math.min(90, (v.comfort ?? 80) + 3)
    }
  }
}

/** Pressão de alojamento: procura recente sem cama ou lotação esgotada. */
export function lodgingPressure(state: WorldState): { pressured: boolean; capacity: number; occupied: number; withoutBed: number; recentUnmet: boolean } {
  const stats = ensureLodgingStats(state)
  const capacity = lodgingCapacity(state)
  const occupied = lodgingOccupied(state)
  const withoutBed = visitorsWithoutBed(state).length
  const recentUnmet = state.clock.totalTicks - stats.lastUnmetTick <= 24 * 14
  const needsBed = state.visitors.filter((v) => !v.hostResidentId).length
  return {
    pressured: withoutBed > 0 || (recentUnmet && capacity === 0) || (capacity > 0 && occupied >= capacity && needsBed > capacity),
    capacity, occupied, withoutBed, recentUnmet,
  }
}

/** Constrói a pensão (se não existir) ou amplia os quartos. Devolve descrição. */
export function buildOrExpandLodging(
  state: WorldState,
  founder: { id: string; name: string; gender: 'F' | 'M'; workplaceServiceId: string | null; profession: string },
): string | null {
  ensureLodgingStats(state)
  const existing = lodgingServices(state)[0]
  if (existing) {
    existing.lodgingRooms = (existing.lodgingRooms ?? 0) + LODGING_EXPANSION_ROOMS
    addDiaryEntry(state, {
      category: 'evolucao',
      title: `${existing.name} ampliou o alojamento`,
      text: `Com o apoio da Junta, ${existing.name} passa a ter ${existing.lodgingRooms} quartos para visitantes e turistas.`,
      locationId: existing.locationId,
      isMilestone: true,
    })
    // Quem estava sem cama ganha quarto já esta noite.
    for (const v of visitorsWithoutBed(state)) {
      if (lodgingOccupied(state, existing.id) >= (existing.lodgingRooms ?? 0)) break
      if (v.money >= nightlyRate(existing, state)) {
        v.lodgingStatus = 'hospedado'; v.lodgingServiceId = existing.id
        v.lodgingLocationId = existing.locationId; v.comfort = 80
      }
    }
    return `${existing.name} ampliada para ${existing.lodgingRooms} quartos.`
  }
  const service = openNextBusiness(state, founder, LODGING_BUSINESS_ID)
  if (!service) return null
  service.lodgingRooms = DEFAULT_LODGING_ROOMS
  for (const v of visitorsWithoutBed(state)) {
    if (lodgingOccupied(state, service.id) >= DEFAULT_LODGING_ROOMS) break
    if (v.money >= nightlyRate(service, state)) {
      v.lodgingStatus = 'hospedado'; v.lodgingServiceId = service.id
      v.lodgingLocationId = service.locationId; v.comfort = 80
    }
  }
  return `Abriu ${service.name} com ${DEFAULT_LODGING_ROOMS} quartos para visitantes.`
}
