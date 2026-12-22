// Mundo só-leitura para visitar uma aldeia vizinha no mapa 2D:
// o mesmo renderer da nossa aldeia, alimentado pelo snapshot público
// dela (edifícios e habitantes reais, bioma e layout próprios).
// Nada aqui simula nem altera a aldeia visitada.
import type { Location, Resident, Service, WeatherCondition, WorldState } from '../types/simulation'
import { createInitialWorld } from './simulation'
import { createInitialLocations } from '../world/locations'
import type { NeighborVillage } from './neighbors'

const WEATHERS: WeatherCondition[] = ['sol', 'nublado', 'chuva', 'temporal', 'nevoeiro', 'onda_calor', 'onda_frio']

function phaseForHour(hour: number): WorldState['clock']['dayPhase'] {
  if (hour >= 6 && hour < 8) return 'amanhecer'
  if (hour >= 8 && hour < 19) return 'dia'
  if (hour >= 19 && hour < 21) return 'por_do_sol'
  if (hour >= 21 || hour < 5) return 'noite'
  return 'madrugada'
}

function lightForHour(hour: number): number {
  if (hour >= 8 && hour < 19) return 0.95
  if (hour >= 6 && hour < 8) return 0.55
  if (hour >= 19 && hour < 21) return 0.5
  return 0.14
}

/** Local mais perto de um ponto (tiles), para ancorar cada habitante. */
function nearestLocationId(locations: Location[], x: number, y: number): string {
  let best = locations[0]
  let bestDist = Infinity
  for (const loc of locations) {
    const d = Math.hypot(loc.doorX - x, loc.doorY - y)
    if (d < bestDist) { bestDist = d; best = loc }
  }
  return best?.id ?? 'praca'
}

export function buildVisitWorld(village: NeighborVillage): WorldState {
  const hour = village.hour ?? 10
  // Base completa e válida (relógio, tempo, config com o bioma dela);
  // por cima entram os edifícios/habitantes reais do snapshot.
  const world = createInitialWorld(
    { biome: village.biome },
    village.layoutSeed || 1,
    new Date(),
    village.name,
  )
  const locations: Location[] = village.locations.map((l) => {
    const raw = l as unknown as Record<string, unknown>
    return {
      ...l,
      doorX: typeof raw.doorX === 'number' ? raw.doorX : l.x + l.w / 2,
      doorY: typeof raw.doorY === 'number' ? raw.doorY : l.y + l.h,
      capacity: typeof raw.capacity === 'number' ? raw.capacity : 10,
      isOutdoor: typeof raw.isOutdoor === 'boolean' ? raw.isOutdoor : false,
      description: typeof raw.description === 'string' ? raw.description : '',
    }
  })
  const locationIds = new Set(locations.map((l) => l.id))
  // Caminhos do layout dela (mesma semente/bioma), só entre locais que existem.
  const edges = createInitialLocations(village.layoutSeed || undefined, village.biome).edges
    .filter((e) => locationIds.has(e.from) && locationIds.has(e.to))

  const template = world.residents[0]
  const residents: Resident[] = (village.residents ?? []).map((r, i) => {
    const locationId = nearestLocationId(locations, r.x, r.y)
    return {
      ...template,
      id: r.id,
      name: r.name,
      firstName: r.name,
      lastName: '',
      gender: r.gender === 'F' ? 'F' : 'M',
      age: r.age,
      birthYear: world.clock.year - r.age,
      alive: true,
      emigrated: false,
      lifeStage: r.age < 13 ? 'crianca' : r.age < 18 ? 'jovem' : r.age >= 65 ? 'idoso' : 'adulto',
      profession: r.president ? 'Presidente da Junta' : 'Habitante',
      homeId: locationId,
      workplaceServiceId: null,
      partnerId: null,
      isMarried: false,
      parentIds: [],
      childIds: [],
      locationId,
      targetLocationId: locationId,
      x: r.x,
      y: r.y,
      currentPath: [],
      currentAction: r.action || 'A viver a vida da aldeia',
      statusIcon: (r.status || '🙂') as Resident['statusIcon'],
      relationships: {},
      memories: [],
      appearance: {
        ...template.appearance,
        hairStyle: r.gender === 'F' ? 'comprido' : 'curto',
        shirtColor: ['#c0392b', '#2563a6', '#2f855a', '#b7791f', '#7c3aed', '#0e7490'][i % 6],
      },
    }
  })

  const services: Service[] = locations
    .filter((l) => l.serviceId)
    .map((l) => {
      const raw = l as unknown as Record<string, unknown>
      const open = typeof raw.open === 'boolean' ? raw.open : hour >= 8 && hour < 19
      return {
        id: l.serviceId!,
        name: l.name,
        type: (l.serviceId!.replace(/^srv_/, '') as Service['type']),
        locationId: l.id,
        ownerId: null,
        employeeIds: [],
        openHour: 8,
        closeHour: 19,
        openDays: [0, 1, 2, 3, 4, 5, 6],
        isOpen: open,
        closedReason: open ? null : 'Fechado agora',
        stock: {},
        cash: 0,
        hourlyWage: 0,
        serviceFee: 0,
        dailyRevenue: 0,
        dailyExpenses: 0,
        todayCustomerIds: [],
        totalCustomers: 0,
        insolvencyDays: 0,
        permanentlyClosed: false,
      }
    })

  const president = (village.residents ?? []).find((r) => r.president)

  return {
    ...world,
    villageName: village.name,
    locations,
    edges,
    residents,
    services,
    visitors: [],
    activeDialogues: [],
    activeEvents: [],
    billboards: [],
    juntaPresidentId: president?.id ?? null,
    government: undefined,
    villageProfile: world.villageProfile
      ? { ...world.villageProfile, biome: village.biome, founding: undefined }
      : world.villageProfile,
    clock: {
      ...world.clock,
      hour,
      dayPhase: phaseForHour(hour),
      ambientLight: lightForHour(hour),
      activeHoliday: null,
      holidayDecoration: null,
      holidayPostponed: false,
    },
    weather: {
      ...world.weather,
      condition: WEATHERS.includes(village.weather as WeatherCondition)
        ? (village.weather as WeatherCondition)
        : 'sol',
      isSevereStorm: village.weather === 'temporal',
    },
  }
}
