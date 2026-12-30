// Evolução macro da aldeia: novas casas, abertura/fecho de negócios locais e séries estatísticas diárias

import type { BiomeId, CourseArea, Location, Service, StatsSnapshot, WorldState } from '../types/simulation'
import { buildPathNetwork, createInfrastructureLocations, createInitialLocations, findAvailableHouseSlot, findFreeApartmentTip, findFreePlot, housingLotsExhausted } from '../world/locations'
import { MAX_STATS_HISTORY } from './config'
import { addDiaryEntry } from './diary'
import { pickOne } from './prng'
import { detectVillageProblems } from './problems'
import { closeAndListForSale } from './subsidy'
import { hasFlourSupply } from './economy'
import { hasVisitorAccess } from './visitors'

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

export interface NewBusiness { id: string; name: string; locationId: string; type: Service['type']; fee: number; area: CourseArea; lodgingRooms?: number; foundingOnly?: boolean }
/** Ofícios novos que um formando pode desbloquear e propor à Junta. */
export const NEW_BUSINESSES: NewBusiness[] = [
  // Serviços essenciais de uma aldeia fundada por colonos: nascem um a
  // um, por necessidade, via pedido à Junta. Em aldeias maduras já
  // existem, por isso nunca são propostos outra vez.
  // Serviços mínimos dos primeiros colonos, por esta ordem: água, luz
  // e saúde vêm antes de mercado/padaria. foundingOnly: nunca são
  // propostos nem abertos automaticamente numa aldeia clássica/existente.
  { id: 'srv_agua', name: 'Rede de Água', locationId: 'deposito_agua', type: 'agua', fee: 20, area: 'construcao', foundingOnly: true },
  { id: 'srv_luz', name: 'Rede de Eletricidade', locationId: 'posto_luz', type: 'luz', fee: 28, area: 'tecnologia', foundingOnly: true },
  { id: 'srv_saude', name: 'Posto de Saúde', locationId: 'centro_saude', type: 'centro_saude', fee: 0, area: 'saude', foundingOnly: true },
  { id: 'srv_mercado', name: 'Mercado da Aldeia', locationId: 'mercado', type: 'mercado', fee: 6.5, area: 'comercio' },
  { id: 'srv_padaria', name: 'Padaria do Largo', locationId: 'padaria', type: 'padaria', fee: 2.5, area: 'comercio' },
  { id: 'srv_cafe', name: 'Café da Praça', locationId: 'cafe', type: 'cafe', fee: 5.5, area: 'turismo' },
  { id: 'srv_escola', name: 'Escola Básica', locationId: 'escola', type: 'escola', fee: 0, area: 'educacao' },
  { id: 'srv_igreja', name: 'Igreja da Aldeia', locationId: 'igreja', type: 'igreja', fee: 0, area: 'educacao' },
  { id: 'srv_autocarro', name: 'Autocarro para a Cidade', locationId: 'paragem_autocarro', type: 'autocarro', fee: 2.5, area: 'transportes' },
  { id: 'srv_grafica', name: 'Oficina Gráfica', locationId: 'oficina_grafica', type: 'oficina_grafica', fee: 18.0, area: 'artes_graficas' },
  { id: 'srv_gelataria', name: 'Gelataria da Praia', locationId: 'praia', type: 'cafe', fee: 3.5, area: 'comercio' },
  { id: 'srv_florista', name: 'Florista da Praça', locationId: 'praca', type: 'mercado', fee: 6.0, area: 'agricultura' },
  { id: 'srv_livraria', name: 'Livraria Atlântica', locationId: 'oficina_grafica', type: 'oficina_grafica', fee: 12.0, area: 'artes_graficas' },
  { id: 'srv_farmacia', name: 'Farmácia da Aldeia', locationId: 'centro_saude', type: 'centro_saude', fee: 7.0, area: 'saude' },
  { id: 'srv_ervanaria', name: 'Ervanária & Plantas Medicinais', locationId: 'ervanaria', type: 'quinta', fee: 5.0, area: 'saude' },
  { id: 'srv_creche', name: 'Creche O Farolinho', locationId: 'escola', type: 'escola', fee: 5.0, area: 'educacao' },
  { id: 'srv_peixaria', name: 'Peixaria do Cais', locationId: 'cais', type: 'mercado', fee: 8.5, area: 'mar_pesca' },
  { id: 'srv_bicicletas', name: 'Oficina de Bicicletas', locationId: 'paragem_autocarro', type: 'autocarro', fee: 6.0, area: 'transportes' },
  { id: 'srv_carpintaria', name: 'Carpintaria do Largo', locationId: 'oficina_grafica', type: 'oficina_grafica', fee: 14.0, area: 'construcao' },
  { id: 'srv_construcao', name: 'Obras & Construção', locationId: 'construcao', type: 'oficina_grafica', fee: 16.0, area: 'construcao' },
  { id: 'srv_serraria', name: 'Serraria Local', locationId: 'serraria', type: 'quinta', fee: 6.0, area: 'construcao' },
  { id: 'srv_pedreira', name: 'Pedreira & Olaria', locationId: 'pedreira', type: 'quinta', fee: 6.5, area: 'construcao' },
  { id: 'srv_mina_ferro', name: 'Prospeção de Ferro', locationId: 'mina_ferro', type: 'quinta', fee: 7.0, area: 'construcao' },
  { id: 'srv_serralharia', name: 'Serralharia & Ferramentas', locationId: 'serralharia', type: 'oficina_grafica', fee: 15.0, area: 'construcao' },
  { id: 'srv_informatica', name: 'Reparações & Informática', locationId: 'oficina_grafica', type: 'oficina_grafica', fee: 15.0, area: 'tecnologia' },
  { id: 'srv_pensao', name: 'Pensão Maré Alta', locationId: 'praia', type: 'cafe', fee: 35.0, area: 'turismo', lodgingRooms: 6 },
  { id: 'srv_horta', name: 'Horta Comunitária & Mercearia', locationId: 'praca', type: 'mercado', fee: 5.5, area: 'agricultura' },
  { id: 'srv_quinta', name: 'Quinta Agrícola', locationId: 'quinta', type: 'quinta', fee: 4.5, area: 'agricultura' },
  { id: 'srv_pecuaria', name: 'Quinta Pecuária', locationId: 'pecuaria', type: 'pecuaria', fee: 5.5, area: 'pecuaria' },
  { id: 'srv_tear', name: 'Oficina de Tear & Tecelagem', locationId: 'tear', type: 'oficina_grafica', fee: 12.0, area: 'comercio' },
]

/** Regista evolução diária: estatísticas, expansão urbana, abertura e solvência de negócios */
export function stepEvolution(state: WorldState, newDay: boolean): void {
  if (!newDay && state.statsHistory.length > 0) return

  const dayKey = `${state.clock.year}-${state.clock.month}-${state.clock.day}`
  if (state.lastStatsDayKey === dayKey && state.statsHistory.length > 0) return
  state.lastStatsDayKey = dayKey
  ensureAutoEntreposto(state)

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

  // Fundação por colonos: casas e serviços SÓ nascem por pedido à
  // Junta (decisions.ts) — construir aqui de graça contornava a
  // deliberação e o orçamento. Aldeias clássicas mantêm o crescimento
  // automático de sempre.
  const isFounding = Boolean(state.villageProfile?.founding)

  // Crescimento urbano: nova moradia quando a aldeia cresce
  const totalCapacity = houses.reduce((acc, h) => acc + h.capacity, 0)
  if (!isFounding && (pop > totalCapacity * 0.7 || houses.some((h) => (h.residentIds?.length ?? 0) >= h.capacity))) {
    const slot = findAvailableHouseSlot(state.locations, state.villageProfile?.layoutSeed)
    if (slot) buildNewHouse(state, slot)
  }

  // Abertura de novo negócio local quando a população e liquidez justificam
  if (!isFounding && pop >= 16 && avgWealth >= 950) {
    const nextBiz = nextBusinessAvailable(state)
    const founder = living.find((r) => r.age >= 22 && r.age <= 55 && !r.isClergy && !r.workplaceServiceId && r.money >= 600)
    if (nextBiz && founder) openNextBusiness(state, founder)
  }

  // Sustentabilidade dos negócios privados
  for (const s of state.services) {
    if (s.permanentlyClosed || ['escola', 'centro_saude', 'igreja', 'agua', 'luz'].includes(s.type)) continue
    if (s.cash <= 0 && s.dailyRevenue === 0) {
      s.insolvencyDays += 1
    } else {
      s.insolvencyDays = Math.max(0, s.insolvencyDays - 1)
    }
    if (s.insolvencyDays >= 45 && !s.ownerId) {
      closeAndListForSale(state, s, `Após ${s.insolvencyDays} dias de insolvência sem cliente nem responsável, ${s.name} encerrou.`)
    }
  }
}

export function buildNewHouse(
  state: WorldState,
  slot: { x: number; y: number; doorX: number; doorY: number; connectTo: string }
): void {
  // Contador nunca atrás da maior casa existente (fundação tem só
  // casa_1/casa_2 e contador=2; o índice antigo (n-8)%8 dava negativo
  // em JS e o nome nascia undefined).
  const maxHouse = state.locations.reduce((max, l) => {
    const m = /^casa_(\d+)$/.exec(l.id)
    return m ? Math.max(max, Number(m[1])) : max
  }, 0)
  state.counters.house = Math.max(state.counters.house ?? 0, maxHouse) + 1
  const id = `casa_${state.counters.house}`
  const takenNames = new Set(state.locations.map((l) => l.name))
  const name = NEW_HOUSE_NAMES.find((n) => !takenNames.has(n))
    ?? `Casa Nova ${state.counters.house}`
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

  // A casa nova entra na rede de ruas: caminhos recalculados das
  // posições reais, a contornar edifícios (nada de linha reta à praça).
  void slot.connectTo
  state.edges = buildPathNetwork(state.locations, state.config.biome ?? state.villageProfile?.biome ?? 'costa', state.edges)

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


export const APARTMENT_UNITS = 4
export const APARTMENT_FLOORS = 4
export const APARTMENT_CAPACITY = 20
export const APARTMENT_COST = 1800

const APARTMENT_NAMES = [
  'Edifício Horizonte', 'Edifício das Camélias', 'Edifício Atlântico',
  'Edifício da Praça', 'Edifício do Largo', 'Edifício Maré Alta',
]

/** Casa candidata a demolição quando já não há terreno para moradias:
 *  a moradia mais antiga (desempate: menos moradores), nunca um prédio
 *  já existente. Null se todas as habitações já forem apartamentos. */
export function apartmentCandidate(state: WorldState): Location | null {
  // Plano de lotes: apartamentos só nas pontas norte/sul — o candidato
  // é o lote livre da ponta, nunca uma casa do centro para demolir.
  // Pontas as duas ocupadas = sem mais prédios.
  const seed = state.villageProfile?.layoutSeed
  if (seed !== undefined) {
    const tip = findFreeApartmentTip(state.locations, seed)
    if (!tip) return null
    return {
      id: tip.id,
      name: tip.id.endsWith('_norte') ? 'lote da ponta norte' : 'lote da ponta sul',
      type: 'casa', x: tip.x, y: tip.y, w: tip.w, h: tip.h,
      doorX: tip.doorX, doorY: tip.doorY, capacity: 0, residentIds: [],
      isOutdoor: false,
      description: 'Lote reservado a apartamentos numa ponta da aldeia, para não tapar as vistas.',
    }
  }
  const houses = state.locations.filter((l) => l.type === 'casa' && l.housingKind !== 'apartamentos')
  if (houses.length === 0) return null
  return [...houses].sort((a, b) =>
    (a.builtYear ?? 9999) - (b.builtYear ?? 9999) ||
    (a.residentIds?.length ?? 0) - (b.residentIds?.length ?? 0) ||
    a.id.localeCompare(b.id))[0]
}

export interface ApartmentResult {
  location: Location
  oldName: string
  residentIds: string[]
  capacityBefore: number
  capacityAfter: number
}

/** Demole a moradia antiga e ergue um prédio de apartamentos no mesmo
 *  lote. O id, a posição, os caminhos e os moradores mantêm-se: quem lá
 *  vivia é realojado numa fração do prédio, sem perder casa nem história
 *  (nome antigo e ano ficam registados na descrição e no diário).
 *  Regra dura: só com TODOS os lotes de habitação esgotados — havendo
 *  um lote livre, constrói-se moradia nova, nunca se demole. */
export function buildApartments(state: WorldState, targetId: string): ApartmentResult | null {
  if (!housingLotsExhausted(state.locations, state.villageProfile?.layoutSeed)) return null
  // Plano de lotes: prédio novo no lote da ponta (norte/sul), sem
  // demolir casa nenhuma do centro nem tapar vistas.
  const seed = state.villageProfile?.layoutSeed
  if (seed !== undefined) {
    const tip = findFreeApartmentTip(state.locations, seed)
    if (!tip || (targetId !== tip.id && !targetId.startsWith('lote_apartamentos'))) return null
    const ponta = tip.id.endsWith('_norte') ? 'ponta norte' : 'ponta sul'
    const taken = new Set(state.locations.map((l) => l.name))
    const name = APARTMENT_NAMES.find((n) => !taken.has(n))
      ?? `Edifício ${state.locations.filter((l) => l.housingKind === 'apartamentos').length + 1}`
    const n = state.locations.filter((l) => l.housingKind === 'apartamentos').length + 1
    const loc: Location = {
      id: `predio_${n}`, name, type: 'casa',
      x: tip.x, y: tip.y, w: tip.w, h: tip.h, doorX: tip.doorX, doorY: tip.doorY,
      capacity: APARTMENT_CAPACITY, residentIds: [],
      housingKind: 'apartamentos', floors: APARTMENT_FLOORS, units: APARTMENT_UNITS,
      apartmentYear: state.clock.year, builtYear: state.clock.year,
      facadeColor: '#f7f3eb', accentColor: '#b7791f', isOutdoor: false,
      description: `Prédio de ${APARTMENT_FLOORS} pisos e ${APARTMENT_UNITS} frações na ${ponta} da aldeia, erguido em ${state.clock.year} quando os lotes de habitação se esgotaram — nas pontas, para não tapar as vistas do centro nem do mar.`,
    }
    state.locations.push(loc)
    state.edges = buildPathNetwork(state.locations, state.config.biome ?? state.villageProfile?.biome ?? 'costa', state.edges)
    addDiaryEntry(state, {
      category: 'evolucao',
      title: `Apartamentos inaugurados: ${name}`,
      text: `Com os lotes de habitação todos esgotados, a aldeia cresceu em altura na ${ponta}: nasceu o ${name}, com ${APARTMENT_FLOORS} pisos e ${APARTMENT_UNITS} frações para vários agregados, sem demolir casa nenhuma nem tapar as vistas.`,
      locationId: loc.id, residentIds: [], isMilestone: true,
    })
    return { location: loc, oldName: `lote da ${ponta}`, residentIds: [], capacityBefore: 0, capacityAfter: loc.capacity }
  }
  const loc = state.locations.find((l) => l.id === targetId && l.type === 'casa')
  if (!loc || loc.housingKind === 'apartamentos') return null
  const oldName = loc.name
  const capacityBefore = loc.capacity
  const residentIds = [...(loc.residentIds ?? [])]
  const taken = new Set(state.locations.map((l) => l.name))
  const name = APARTMENT_NAMES.find((n) => !taken.has(n))
    ?? `Edifício ${state.locations.filter((l) => l.housingKind === 'apartamentos').length + 1}`
  loc.name = name
  loc.housingKind = 'apartamentos'
  loc.floors = APARTMENT_FLOORS
  loc.units = APARTMENT_UNITS
  loc.apartmentYear = state.clock.year
  loc.replacedHouseName = oldName
  loc.capacity = Math.max(APARTMENT_CAPACITY, capacityBefore + 12)
  loc.description = `Prédio de ${APARTMENT_FLOORS} pisos e ${APARTMENT_UNITS} frações, erguido em ${state.clock.year} no lote da antiga ${oldName}${loc.builtYear ? ` (construída em ${loc.builtYear})` : ''}. Com os lotes destinados a habitação todos esgotados, a aldeia cresceu em altura: vários agregados partilham o mesmo edifício e os antigos moradores foram realojados aqui.`
  addDiaryEntry(state, {
    category: 'evolucao',
    title: `Apartamentos inaugurados: ${name}`,
    text: `Com os lotes de habitação todos esgotados, a antiga ${oldName} foi demolida e no seu lugar nasceu o ${name}: ${APARTMENT_FLOORS} pisos, ${APARTMENT_UNITS} frações para vários agregados. Os moradores da casa antiga foram realojados no prédio, e o nome ${oldName} fica na história do lugar.`,
    locationId: loc.id,
    residentIds,
    isMilestone: true,
  })
  return { location: loc, oldName, residentIds, capacityBefore, capacityAfter: loc.capacity }
}

export type VillageVocation = 'turistica' | 'agricola' | 'artesanal' | 'comercial' | 'familiar'

const VOCATIONS: VillageVocation[] = ['turistica', 'agricola', 'artesanal', 'comercial', 'familiar']

export function villageVocationOf(state: WorldState): VillageVocation {
  const seed = Math.abs(Math.floor(state.villageProfile?.layoutSeed ?? state.seed ?? 0))
  return VOCATIONS[seed % VOCATIONS.length]
}

export function biomeAdaptedBusiness(biz: NewBusiness, biome: BiomeId): NewBusiness {
  if (biome === 'costa') return biz
  if (biz.id === 'srv_gelataria') {
    return { ...biz, name: 'Gelataria do Largo', locationId: 'praca' }
  }
  if (biz.id === 'srv_peixaria') {
    const name = biome === 'montanha'
      ? 'Queijaria da Serra'
      : biome === 'planicie'
        ? 'Mercearia do Campo'
        : 'Produtos do Bosque'
    return { ...biz, name, locationId: 'mercado' }
  }
  if (biz.id === 'srv_pensao') {
    const name = biome === 'montanha'
      ? 'Estalagem da Serra'
      : biome === 'planicie'
        ? 'Hospedaria do Campo'
        : 'Refúgio da Floresta'
    return { ...biz, name, locationId: 'praca' }
  }
  if (biz.id === 'srv_livraria') {
    return { ...biz, name: 'Livraria da Aldeia' }
  }
  if (biz.id === 'srv_creche') {
    return { ...biz, name: 'Creche da Aldeia' }
  }
  return biz
}

const BIOME_AFFINITY: Record<BiomeId, Record<string, number>> = {
  costa: {
    srv_peixaria: 28,
    srv_pensao: 22,
    srv_gelataria: 18,
    srv_cafe: 16,
    srv_mercado: 12,
  },
  montanha: {
    srv_carpintaria: 26,
    srv_pensao: 22,
    srv_autocarro: 18,
    srv_farmacia: 16,
    srv_pecuaria: 24,
    srv_peixaria: 14, // adapted to Queijaria da Serra
  },
  planicie: {
    srv_quinta: 30,
    srv_horta: 28,
    srv_pecuaria: 26,
    srv_padaria: 22,
    srv_mercado: 20,
    srv_florista: 16,
    srv_peixaria: 12, // adapted to Mercearia do Campo
  },
  floresta: {
    srv_carpintaria: 28,
    srv_bicicletas: 20,
    srv_quinta: 20,
    srv_horta: 18,
    srv_pecuaria: 18,
    srv_grafica: 16,
    srv_peixaria: 14, // adapted to Produtos do Bosque
  },
}

const VOCATION_AFFINITY: Record<VillageVocation, Record<string, number>> = {
  turistica: { srv_pensao: 24, srv_cafe: 18, srv_gelataria: 16, srv_florista: 12, srv_autocarro: 10 },
  agricola: { srv_quinta: 30, srv_pecuaria: 26, srv_horta: 24, srv_padaria: 18, srv_florista: 14, srv_mercado: 14, srv_peixaria: 10 },
  artesanal: { srv_carpintaria: 24, srv_grafica: 18, srv_livraria: 14, srv_informatica: 12, srv_bicicletas: 10 },
  comercial: { srv_mercado: 24, srv_padaria: 16, srv_cafe: 14, srv_autocarro: 14, srv_farmacia: 10 },
  familiar: { srv_escola: 24, srv_creche: 22, srv_farmacia: 16, srv_padaria: 14, srv_igreja: 12 },
}

function stableTieBreaker(seed: number, id: string): number {
  let h = seed >>> 0
  for (let i = 0; i < id.length; i++) {
    h = (Math.imul(h ^ id.charCodeAt(i), 2654435761)) >>> 0
  }
  return (h % 100) / 20
}

/** Candidate businesses ordered by biome, village vocation, and live resident needs. */
export function prioritizedBusinessesFor(state: WorldState, area?: CourseArea): NewBusiness[] {
  const biome: BiomeId = state.config.biome ?? state.villageProfile?.biome ?? 'costa'
  const vocation = villageVocationOf(state)
  const seed = Math.abs(Math.floor(state.villageProfile?.layoutSeed ?? state.seed ?? 0))
  const living = state.residents.filter((r) => r.alive && !r.emigrated)
  const hasChildren = living.some((r) => r.age < 15)
  const avgHealth = living.length > 0 ? living.reduce((acc, r) => acc + r.needs.saude, 0) / living.length : 100
  const hasSick = living.some((r) => r.isSick) || avgHealth < 65
  const hasVisitors = state.visitors.length > 0
  const avgMood = living.length > 0 ? living.reduce((acc, r) => acc + r.mood, 0) / living.length : 0
  const problems = state.villageProblems?.length ? state.villageProblems : detectVillageProblems(state)
  const hasLodgingUrgent = problems.some((p) => p.kind === 'alojamento' && p.severity >= 2)
  const needsPharmacy = problems.some((p) => p.id === 'prob_servico_em_falta_farmacia')
  const needsDaycare = problems.some((p) => p.id === 'prob_servico_em_falta_creche')
  const highUnemployment = problems.some((p) => p.kind === 'desemprego' && p.severity >= 2)

  const candidates = NEW_BUSINESSES.filter(
    (b) => !b.foundingOnly && (!area || b.area === area) && !state.services.some((s) => s.id === b.id),
  )

  const scoreOf = (b: NewBusiness): number => {
    let score = (BIOME_AFFINITY[biome]?.[b.id] ?? 0) + (VOCATION_AFFINITY[vocation]?.[b.id] ?? 0)
    if (hasChildren && (b.id === 'srv_escola' || b.id === 'srv_creche')) score += 30
    if (hasSick && b.id === 'srv_farmacia') score += 25
    if (hasVisitors && (b.id === 'srv_pensao' || b.id === 'srv_cafe')) score += 20
    if (avgMood < 10 && (b.id === 'srv_cafe' || b.id === 'srv_florista' || b.id === 'srv_livraria')) score += 15
    if (hasLodgingUrgent && b.id === 'srv_pensao') score += 45
    if (needsPharmacy && b.id === 'srv_farmacia') score += 45
    if (needsDaycare && b.id === 'srv_creche') score += 45
    if (highUnemployment && ['srv_mercado', 'srv_padaria', 'srv_cafe', 'srv_carpintaria', 'srv_horta', 'srv_grafica'].includes(b.id)) score += 15
    score += stableTieBreaker(seed, b.id)
    return score
  }

  return candidates
    .map((b) => ({ b, score: scoreOf(b) }))
    .sort((a, b) => b.score - a.score)
    .map(({ b }) => biomeAdaptedBusiness(b, biome))
}

/** Próximo negócio ainda por abrir (para pedidos ao Governo Local). */
export function nextBusinessAvailable(state: WorldState, area?: CourseArea) {
  return prioritizedBusinessesFor(state, area)[0] ?? null
}

/** Abre o próximo negócio local com o fundador indicado. Devolve o serviço ou null. */
export function openNextBusiness(state: WorldState, founder: { id: string; name: string; gender: 'F' | 'M'; workplaceServiceId: string | null; profession: string }, businessId?: string): Service | null {
  const biome: BiomeId = state.config.biome ?? state.villageProfile?.biome ?? 'costa'
  const rawBiz = businessId ? NEW_BUSINESSES.find((b) => b.id === businessId && !state.services.some((s) => s.id === b.id)) ?? null : null
  const nextBiz = rawBiz ? biomeAdaptedBusiness(rawBiz, biome) : nextBusinessAvailable(state)
  if (!nextBiz) return null
  // Fundador tem de estar cá e não pode já ser dono de outro serviço:
  // entre o pedido e a aprovação pode ter morrido, emigrado ou aberto
  // outra coisa — dono de dois serviços é incoerência (auditoria 24 dez).
  const founderResident = state.residents.find((r) => r.id === founder.id)
  if (founderResident && (!founderResident.alive || founderResident.emigrated)) return null
  if (state.services.some((sv) => sv.ownerId === founder.id && !sv.permanentlyClosed)) return null
  // Quem abre o seu negócio deixa de ser funcionário dos outros.
  for (const sv of state.services) sv.employeeIds = sv.employeeIds.filter((id) => id !== founder.id)
  // Edifício-marco: numa aldeia de colonos o edifício ainda não existe
  // no mapa — nasce agora, ligado à praça.
  if (!state.locations.some((l) => l.id === nextBiz.locationId)) {
    const template = createInitialLocations(state.villageProfile?.layoutSeed, state.config.biome ?? 'costa')
      .locations.find((l) => l.id === nextBiz.locationId)
      ?? createInfrastructureLocations(state.villageProfile?.layoutSeed).find((l) => l.id === nextBiz.locationId)
    if (template) {
      // O terreno sorteado pode já ter uma casa nova por cima: nesse
      // caso o edifício nasce no terreno livre mais próximo da semente.
      const clash = state.locations.some((l) => template.x - 1 < l.x + l.w && template.x + template.w + 1 > l.x
        && template.y - 1 < l.y + l.h && template.y + template.h + 1 > l.y)
      if (clash) {
        const plot = findFreePlot(state.locations, template.w, template.h, state.villageProfile?.layoutSeed, { x: template.x, y: template.y }, state.edges)
        if (plot) { template.x = plot.x; template.y = plot.y; template.doorX = plot.doorX; template.doorY = plot.doorY }
      }
      template.name = nextBiz.name
      template.builtYear = state.clock.year
      state.locations.push(template)
      // Edifício novo ligado à rede de ruas (praça + vizinhos), com
      // traçado a contornar os edifícios existentes.
      state.edges = buildPathNetwork(state.locations, state.config.biome ?? state.villageProfile?.biome ?? 'costa', state.edges)
    } else if (nextBiz.locationId === 'quinta' || nextBiz.locationId === 'pecuaria') {
      const plot = findFreePlot(state.locations, 7, 5, state.villageProfile?.layoutSeed, undefined, state.edges)
        ?? findFreePlot(state.locations, 5, 4, state.villageProfile?.layoutSeed, undefined, state.edges)
        ?? { x: nextBiz.locationId === 'quinta' ? 3 : 10, y: 20, doorX: nextBiz.locationId === 'quinta' ? 6 : 13, doorY: 25 }
      const isQuinta = nextBiz.locationId === 'quinta'
      state.locations.push({
        id: nextBiz.locationId,
        name: nextBiz.name,
        type: isQuinta ? 'quinta' : 'pecuaria',
        x: plot.x,
        y: plot.y,
        w: 7,
        h: 5,
        doorX: plot.doorX,
        doorY: plot.doorY,
        capacity: 8,
        facadeColor: isQuinta ? '#e8dfc8' : '#e6dccf',
        accentColor: isQuinta ? '#3f7d3a' : '#8c5a32',
        builtYear: state.clock.year,
        isOutdoor: true,
        description: isQuinta
          ? 'Quinta agrícola dedicada ao cultivo de cereais, vegetais e frutas frescas para a aldeia.'
          : 'Quinta pecuária com vacas, ovelhas e galinhas, produtora de leite, lã e ovos frescos.',
      })
      state.edges = buildPathNetwork(state.locations, state.config.biome ?? state.villageProfile?.biome ?? 'costa', state.edges)
    } else if (['ervanaria', 'serraria', 'pedreira', 'mina_ferro', 'serralharia', 'tear', 'construcao'].includes(nextBiz.locationId)) {
      const plot = findFreePlot(state.locations, 4, 3, state.villageProfile?.layoutSeed, undefined, state.edges)
      if (plot) {
        const accents: Record<string, string> = {
          ervanaria: '#2f855a', serraria: '#8c5a32', pedreira: '#64748b',
          mina_ferro: '#475569', serralharia: '#b45309', tear: '#9333ea', construcao: '#d97706',
        }
        state.locations.push({
          id: nextBiz.locationId,
          name: nextBiz.name,
          type: 'oficina_grafica',
          x: plot.x,
          y: plot.y,
          w: 4,
          h: 3,
          doorX: plot.doorX,
          doorY: plot.doorY,
          capacity: 6,
          facadeColor: '#e8e2d5',
          accentColor: accents[nextBiz.locationId] ?? '#64748b',
          builtYear: state.clock.year,
          isOutdoor: nextBiz.locationId === 'serraria' || nextBiz.locationId === 'pedreira' || nextBiz.locationId === 'mina_ferro',
          description: `${nextBiz.name} da aldeia.`,
        })
        state.edges = buildPathNetwork(state.locations, state.config.biome ?? state.villageProfile?.biome ?? 'costa', state.edges)
      }
    }
  }
  const flourAvailable = hasFlourSupply(state)
  const stockByType: Record<string, Service['stock']> = {
    padaria: { farinha: { id: 'farinha', name: 'Farinha (kg)', quantity: flourAvailable ? 40 : 0, maxQuantity: 80, unitPrice: 1.5, restockCost: 1.1 }, pao: { id: 'pao', name: 'Pão & Broa', quantity: 36, maxQuantity: 70, unitPrice: 2.5, restockCost: 0.7 } },
    cafe: { cafe: { id: 'cafe', name: 'Café & Bebidas', quantity: 60, maxQuantity: 100, unitPrice: 2.0, restockCost: 0.6 }, refeicao: { id: 'refeicao', name: 'Refeições', quantity: 28, maxQuantity: 55, unitPrice: 7.5, restockCost: 3.0 } },
    mercado: { farinha: { id: 'farinha', name: 'Farinha (kg)', quantity: flourAvailable ? 45 : 0, maxQuantity: 100, unitPrice: 1.4, restockCost: 0.85 }, mantimentos: { id: 'mantimentos', name: 'Fruta & Mercearia', quantity: 50, maxQuantity: 100, unitPrice: 6.0, restockCost: 3.2 } },
    centro_saude: { medicamentos: { id: 'medicamentos', name: 'Medicamentos', quantity: 40, maxQuantity: 80, unitPrice: 4.5, restockCost: 2.0 } },
    escola: { material: { id: 'material', name: 'Material Escolar', quantity: 35, maxQuantity: 60, unitPrice: 0, restockCost: 1.5 } },
    oficina_grafica: { papel: { id: 'papel', name: 'Papel & Tinta', quantity: 55, maxQuantity: 100, unitPrice: 12.0, restockCost: 3.5 } },
    igreja: {},
    agua: { agua: { id: 'agua', name: 'Água potável', quantity: 80, maxQuantity: 120, unitPrice: 2.0, restockCost: 0.5 } },
    luz: { energia: { id: 'energia', name: 'Energia elétrica', quantity: 80, maxQuantity: 120, unitPrice: 2.5, restockCost: 0.7 } },
    quinta: {
      cereais: { id: 'cereais', name: 'Cereais (kg)', quantity: 35, maxQuantity: 90, unitPrice: 1.4, restockCost: 0.4 },
      vegetais: { id: 'vegetais', name: 'Vegetais (kg)', quantity: 30, maxQuantity: 80, unitPrice: 2.2, restockCost: 0.6 },
      frutas: { id: 'frutas', name: 'Frutas (kg)', quantity: 25, maxQuantity: 70, unitPrice: 2.8, restockCost: 0.7 },
    },
    pecuaria: {
      leite: { id: 'leite', name: 'Leite (L)', quantity: 30, maxQuantity: 80, unitPrice: 1.6, restockCost: 0.5 },
      la: { id: 'la', name: 'Lã (kg)', quantity: 18, maxQuantity: 50, unitPrice: 5.5, restockCost: 1.5 },
      ovos: { id: 'ovos', name: 'Ovos (dz)', quantity: 28, maxQuantity: 75, unitPrice: 2.4, restockCost: 0.6 },
    },
  }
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
    stock: nextBiz.id === 'srv_ervanaria'
      ? { ervas: { id: 'ervas', name: 'Ervas Medicinais (kg)', quantity: 30, maxQuantity: 80, unitPrice: 2.2, restockCost: 0.5 } }
      : nextBiz.id === 'srv_serraria'
        ? { madeira: { id: 'madeira', name: 'Madeira (un)', quantity: 30, maxQuantity: 90, unitPrice: 3.5, restockCost: 0.6 } }
      : nextBiz.id === 'srv_pedreira'
        ? { pedra: { id: 'pedra', name: 'Pedra & Tijolo (un)', quantity: 30, maxQuantity: 90, unitPrice: 4.0, restockCost: 0.7 } }
      : nextBiz.id === 'srv_mina_ferro'
        ? { ferro: { id: 'ferro', name: 'Minério de Ferro (kg)', quantity: 25, maxQuantity: 85, unitPrice: 4.5, restockCost: 0.8 } }
      : nextBiz.id === 'srv_serralharia'
        ? { ferramentas: { id: 'ferramentas', name: 'Ferramentas & Ferragens', quantity: 14, maxQuantity: 60, unitPrice: 16.0, restockCost: 5.0 } }
      : nextBiz.id === 'srv_tear'
        ? { roupa_la: { id: 'roupa_la', name: 'Roupa de Lã', quantity: 12, maxQuantity: 60, unitPrice: 14.0, restockCost: 4.0 } }
      : nextBiz.id === 'srv_carpintaria'
        ? { moveis: { id: 'moveis', name: 'Móveis', quantity: 10, maxQuantity: 50, unitPrice: 28.0, restockCost: 8.0 } }
      : nextBiz.id === 'srv_construcao'
        ? {
          madeira: { id: 'madeira', name: 'Madeira (Obras)', quantity: 10, maxQuantity: 60, unitPrice: 4.0, restockCost: 3.5 },
          pedra: { id: 'pedra', name: 'Pedra & Tijolo (Obras)', quantity: 10, maxQuantity: 60, unitPrice: 4.5, restockCost: 4.0 },
          ferro: { id: 'ferro', name: 'Ferro & Ferragens (Obras)', quantity: 8, maxQuantity: 50, unitPrice: 6.0, restockCost: 5.0 },
        }
        : stockByType[nextBiz.type] ?? {
          produtos: { id: 'produtos', name: 'Produtos', quantity: 25, maxQuantity: 60, unitPrice: nextBiz.fee, restockCost: nextBiz.fee * 0.45 },
        },
    cash: 900,
    hourlyWage: 7,
    serviceFee: nextBiz.fee,
    dailyRevenue: 0,
    dailyExpenses: 0,
    todayCustomerIds: [],
    totalCustomers: 0,
    insolvencyDays: 0,
    permanentlyClosed: false,
    ...(nextBiz.lodgingRooms ? { lodgingRooms: nextBiz.lodgingRooms } : {}),
  }
  state.services.push(service)
  founder.workplaceServiceId = nextBiz.id
  founder.profession = nextBiz.type === 'escola' ? (founder.gender === 'F' ? 'Professora' : 'Professor')
    : nextBiz.id === 'srv_farmacia' ? (founder.gender === 'F' ? 'Farmacêutica' : 'Farmacêutico')
    : nextBiz.id === 'srv_ervanaria' ? 'Herbalista'
    : nextBiz.id === 'srv_serraria' ? (founder.gender === 'F' ? 'Serradora' : 'Serrador')
    : nextBiz.id === 'srv_pedreira' ? (founder.gender === 'F' ? 'Canteira' : 'Canteiro')
    : nextBiz.id === 'srv_mina_ferro' ? (founder.gender === 'F' ? 'Mineira' : 'Mineiro')
    : nextBiz.id === 'srv_serralharia' ? (founder.gender === 'F' ? 'Serralheira' : 'Serralheiro')
    : nextBiz.id === 'srv_tear' ? (founder.gender === 'F' ? 'Tecelã' : 'Tecelão')
    : nextBiz.id === 'srv_carpintaria' ? (founder.gender === 'F' ? 'Carpinteira' : 'Carpinteiro')
    : nextBiz.id === 'srv_construcao' ? (founder.gender === 'F' ? 'Construtora' : 'Construtor')
    : nextBiz.type === 'centro_saude' ? (founder.gender === 'F' ? 'Médica' : 'Médico')
    : nextBiz.type === 'igreja' ? 'Responsável pela igreja'
    : nextBiz.type === 'agua' ? (founder.gender === 'F' ? 'Técnica de Águas' : 'Técnico de Águas')
    : nextBiz.type === 'luz' ? (founder.gender === 'F' ? 'Eletricista' : 'Eletricista')
    : nextBiz.type === 'quinta' ? (founder.gender === 'F' ? 'Agricultora' : 'Agricultor')
    : nextBiz.type === 'pecuaria' ? (founder.gender === 'F' ? 'Criadora de animais' : 'Criador de animais')
    : `${founder.gender === 'F' ? 'Dona' : 'Dono'} (${nextBiz.name})`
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

export function ensureEntrepostoBuilding(
  state: WorldState,
  managerId: string,
): { location: Location; created: boolean } | null {
  let loc = state.locations.find((l) => l.id === 'entreposto')
  let created = false

  if (!loc) {
    const plot = findFreePlot(state.locations, 5, 4, state.villageProfile?.layoutSeed)
    if (!plot) return null
    loc = {
      id: 'entreposto',
      name: `Entreposto de ${state.villageName}`,
      type: 'mercado',
      x: plot.x,
      y: plot.y,
      w: 5,
      h: 4,
      doorX: plot.doorX,
      doorY: plot.doorY,
      capacity: 12,
      facadeColor: '#efe7d6',
      accentColor: '#b7791f',
      builtYear: state.clock.year,
      isOutdoor: false,
      description: `Entreposto comercial inter-aldeias inaugurado em ${state.clock.year}, ponto de carga e descarga de mercadorias com aldeias vizinhas.`,
    }
    state.locations.push(loc)
    state.edges = buildPathNetwork(
      state.locations,
      state.config.biome ?? state.villageProfile?.biome ?? 'costa',
      state.edges,
    )
    addDiaryEntry(state, {
      category: 'evolucao',
      title: `Entreposto inaugurado: ${loc.name}`,
      text: `Nasceu o ${loc.name}, novo edifício dedicado às trocas comerciais com aldeias vizinhas.`,
      locationId: loc.id,
      residentIds: [managerId],
      isMilestone: true,
    })
    created = true
  }

  const existingService = state.services.find((s) => s.id === 'srv_entreposto')
  if (existingService) {
    existingService.ownerId = managerId
    existingService.isOpen = true
    existingService.closedReason = null
    existingService.permanentlyClosed = false
  } else {
    state.services.push({
      id: 'srv_entreposto',
      name: loc.name,
      type: 'mercado',
      locationId: 'entreposto',
      ownerId: managerId,
      employeeIds: [],
      openHour: 8,
      closeHour: 19,
      openDays: [1, 2, 3, 4, 5, 6],
      isOpen: true,
      closedReason: null,
      stock: {},
      cash: 250,
      hourlyWage: 7,
      serviceFee: 0,
      dailyRevenue: 0,
      dailyExpenses: 0,
      todayCustomerIds: [],
      totalCustomers: 0,
      insolvencyDays: 0,
      permanentlyClosed: false,
    })
  }

  const mgr = state.residents.find((r) => r.id === managerId)
  if (mgr) {
    mgr.workplaceServiceId = 'srv_entreposto'
    mgr.profession = mgr.gender === 'F' ? 'Gestora do Entreposto' : 'Gestor do Entreposto'
  }

  return { location: loc, created }
}

export function ensureAutoEntreposto(
  state: WorldState,
): { location: Location; created: boolean } | null {
  if (!hasVisitorAccess(state)) return null
  state.interVillage = state.interVillage ?? {
    partners: [],
    processedExchangeIds: [],
    lastTradeDayKey: '',
    lastMigrationDayKey: '',
    lastIdeaDayKey: '',
    log: [],
    totalTradeRevenue: 0,
    totalTradeSpent: 0,
    migrantsIn: 0,
    migrantsOut: 0,
  }

  const adults = state.residents.filter((r) => r.alive && !r.emigrated && r.age >= 18)
  if (adults.length === 0) return null

  const currentManager = state.interVillage.managerResidentId
    ? adults.find((r) => r.id === state.interVillage!.managerResidentId) ?? null
    : null

  if (!currentManager) {
    const chosen = adults.find(
      (r) => !state.services.some((s) => s.ownerId === r.id && !s.permanentlyClosed),
    ) ?? adults[0]
    state.interVillage.managerResidentId = chosen.id
    state.interVillage.log.unshift({
      tick: state.clock.totalTicks,
      text: `${chosen.name} foi nomeado(a) para gerir o Entreposto de ${state.villageName}.`,
    })
  }

  const managerId = state.interVillage.managerResidentId!
  const result = ensureEntrepostoBuilding(state, managerId)
  if (result?.created) {
    state.interVillage.log.unshift({
      tick: state.clock.totalTicks,
      text: `Edifício «${result.location.name}» construído no mapa da aldeia.`,
    })
  }
  return result
}
