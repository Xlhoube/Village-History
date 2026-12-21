// Orquestrador mestre da simulação "Aldeia Viva" (1 tick = 1 hora simulada)

import type { SimulationConfig, WorldState } from '../types/simulation'
import { createInitialResidents } from '../agents/initialResidents'
import { stepDialogues } from '../agents/dialogue'
import { addMemory } from '../agents/memory'
import { decideNextAction, updateNeeds } from '../agents/utility'
import { createInitialLocations } from '../world/locations'
import { createInitialServices } from '../world/services'
import { advanceClock, createInitialClock } from './clock'
import { DEFAULT_CONFIG, MAP_HEIGHT, MAP_WIDTH, WORLD_SCHEMA_VERSION } from './config'
import { addDiaryEntry } from './diary'
import { stepEconomy } from './economy'
import { stepEvents } from './events'
import { stepEvolution } from './evolution'
import { stepLifecycle } from './lifecycle'
import { createSeed } from './prng'
import { createInitialWeather, stepWeather } from './weather'

/** Cria o estado inicial completo de Valadares (determinístico pela semente) */
export function createInitialWorld(
  customConfig: Partial<SimulationConfig> = {},
  seed = 20250501
): WorldState {
  const config: SimulationConfig = { ...DEFAULT_CONFIG, ...customConfig }
  const clock = createInitialClock()
  const weather = createInitialWeather(clock)
  const { locations, edges } = createInitialLocations()
  const residents = createInitialResidents(locations, clock.year, config.initialResidentCount)
  const services = createInitialServices(residents)

  const state: WorldState = {
    version: WORLD_SCHEMA_VERSION,
    seed,
    rngState: createSeed(seed),
    config,
    clock,
    weather,
    mapWidth: MAP_WIDTH,
    mapHeight: MAP_HEIGHT,
    locations,
    edges,
    services,
    residents,
    activeDialogues: [],
    rumors: [],
    activeEvents: [],
    diary: [],
    statsHistory: [],
    juntaPresidentId: null,
    counters: {
      diary: 0,
      memory: 0,
      dialogue: 0,
      rumor: 0,
      event: 0,
      house: locations.filter((l) => l.type === 'casa').length,
      resident: residents.length,
      service: services.length,
    },
    todayCashCirculation: 0,
    lastStatsDayKey: '',
    recentNews: ['Começa mais uma primavera luminosa em Valadares'],
  }

  // Memórias iniciais autênticas
  const ze = state.residents.find((r) => r.firstName === 'Zé Manel')
  if (ze) {
    addMemory(state, ze, {
      type: 'trabalho',
      summary: 'A última madrugada no mar rendeu bom robalo fresco.',
      importance: 6,
      valence: 7,
      locationId: 'pesca',
    })
  }
  const antonio = state.residents.find((r) => r.firstName === 'António')
  if (antonio) {
    addMemory(state, antonio, {
      type: 'social',
      summary: 'A esplanada do Café Atlântico encheu no fim de semana passado.',
      importance: 5,
      valence: 6,
      locationId: 'cafe',
    })
  }

  addDiaryEntry(state, {
    category: 'evolucao',
    title: 'Início da crónica de Valadares',
    text: `Arranca a simulação autónoma da Aldeia Viva com ${residents.length} residentes e ${services.length} serviços ativos à beira do Atlântico.`,
    locationId: 'praca',
    isMilestone: true,
  })

  // Posicionar todos os residentes para a hora inicial e tirar o primeiro snapshot
  stepEconomy(state, false)
  for (const r of state.residents) {
    decideNextAction(r, state)
  }
  stepEvolution(state, true)

  return state
}

/** Avança a simulação em exatamente 1 hora simulada (1 tick) */
export function stepTick(state: WorldState): void {
  // 1. Relógio e calendário
  const { newDay, newMonth, holidayStarted, holidayPostponedNow } = advanceClock(
    state.clock,
    state.weather.isSevereStorm
  )

  if (holidayStarted) {
    addDiaryEntry(state, {
      category: 'evento',
      title: `Hoje celebra-se ${holidayStarted}`,
      text: state.clock.holidayPostponed
        ? `As celebrações ao ar livre de ${holidayStarted} foram adiadas devido ao temporal.`
        : `A aldeia veste-se a rigor para celebrar ${holidayStarted}.`,
      locationId: 'praca',
    })
  } else if (holidayPostponedNow && state.clock.activeHoliday) {
    addDiaryEntry(state, {
      category: 'tempo',
      title: `${state.clock.activeHoliday} adiada pelo mau tempo`,
      text: `O vento e a chuva forte obrigaram a adiar os festejos exteriores de ${state.clock.activeHoliday}.`,
      locationId: 'praca',
    })
  }

  // 2. Meteorologia dinâmica
  const weatherRes = stepWeather(state)
  if (weatherRes.changed && weatherRes.condition === 'temporal') {
    addDiaryEntry(state, {
      category: 'tempo',
      title: 'Temporal aproximou-se de Valadares',
      text: `O céu carregou-se sobre o Atlântico com vento de ${Math.round(state.weather.windKmh)} km/h e chuva intensa.`,
      locationId: 'praia',
    })
  }

  // 3. Eventos emergentes
  stepEvents(state, newDay)

  // 4. Ciclo de vida (doenças, aniversários, gravidez, nascimento, morte, herança)
  stepLifecycle(state, newDay, newMonth)

  // 5. Estado dos serviços (abertura/fecho) antes das decisões dos agentes
  stepEconomy(state, newDay)

  // 6. Atualização de necessidades e decisão autónoma de cada residente
  for (const r of state.residents) {
    if (!r.alive || r.emigrated) continue
    updateNeeds(r, state)
    decideNextAction(r, state)
  }

  // 7. Interações, diálogos contextuais e rumores
  stepDialogues(state)

  // 8. Evolução macro e estatísticas diárias
  stepEvolution(state, newDay)
}

/** Avança N horas simuladas de uma só vez */
export function stepTicks(state: WorldState, count: number): void {
  const safeCount = Math.max(1, Math.min(24 * 365 * 5, Math.floor(count)))
  for (let i = 0; i < safeCount; i++) {
    stepTick(state)
  }
}
