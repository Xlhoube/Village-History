import { describe, expect, it } from 'vitest'
import { createInitialClock } from '../engine/clock'
import { createInitialWeather } from '../engine/weather'
import { createInitialLocations } from '../world/locations'
import { DEFAULT_CONFIG, MAP_HEIGHT, MAP_WIDTH } from '../engine/config'
import { createInitialResidents } from '../agents/initialResidents'
import { addMemory, recallMemories } from '../agents/memory'
import { driftPersonality } from '../agents/personality'
import { decideNextAction, updateNeeds } from '../agents/utility'
import type { WorldState } from '../types/simulation'

function buildPhase2State(): WorldState {
  const clock = createInitialClock()
  const weather = createInitialWeather(clock)
  const { locations, edges } = createInitialLocations()
  const residents = createInitialResidents(locations, clock.year, 14)
  return {
    version: 2,
    villageName: 'Valadares',
    seed: 10,
    rngState: 10,
    config: DEFAULT_CONFIG,
    isPaused: false,
    speed: 1,
    lastRealTimestampMs: 0,
    clock,
    weather,
    mapWidth: MAP_WIDTH,
    mapHeight: MAP_HEIGHT,
    locations,
    edges,
    services: [
      {
        id: 'srv_cafe',
        name: 'Café Atlântico',
        type: 'cafe',
        locationId: 'cafe',
        ownerId: 'res_4',
        employeeIds: ['res_5'],
        openHour: 7,
        closeHour: 22,
        openDays: [0, 1, 2, 3, 4, 5, 6],
        isOpen: true,
        closedReason: null,
        stock: {},
        cash: 500,
        hourlyWage: 8,
        serviceFee: 5,
        dailyRevenue: 0,
        dailyExpenses: 0,
        todayCustomerIds: [],
        totalCustomers: 0,
        insolvencyDays: 0,
        permanentlyClosed: false,
      },
      {
        id: 'srv_pesca',
        name: 'Pesca do Zé Manel',
        type: 'pesca',
        locationId: 'pesca',
        ownerId: 'res_1',
        employeeIds: [],
        openHour: 6,
        closeHour: 13,
        openDays: [1, 2, 3, 4, 5, 6],
        isOpen: true,
        closedReason: null,
        stock: {},
        cash: 400,
        hourlyWage: 0,
        serviceFee: 10,
        dailyRevenue: 0,
        dailyExpenses: 0,
        todayCustomerIds: [],
        totalCustomers: 0,
        insolvencyDays: 0,
        permanentlyClosed: false,
      },
    ],
    residents,
    visitors: [],
    activeDialogues: [],
    rumors: [],
    activeEvents: [],
    diary: [],
    dailySummaries: [],
    newspapers: [],
    photos: [],
    destiny: { points: 2, maxPoints: 3, lastRegenRealMs: 0, cooldownUntilRealMs: 0, totalInterventions: 0 },
    statsHistory: [],
    juntaPresidentId: null,
    counters: { diary: 0, memory: 0, dialogue: 0, rumor: 0, event: 7, house: 7, resident: 14, service: 2, summary: 0, newspaper: 0, photo: 0, visitor: 0 },
    todayCashCirculation: 0,
    lastStatsDayKey: '',
    recentNews: [],
  }
}

describe('Fase 2 — Residentes, Necessidades, Personalidade Dinâmica e Rotinas', () => {
  it('cria 14 residentes autênticos incluindo Zé Manel pescador e relações familiares', () => {
    const state = buildPhase2State()
    expect(state.residents).toHaveLength(14)
    const ze = state.residents.find((r) => r.firstName === 'Zé Manel')
    expect(ze).toBeDefined()
    expect(ze?.profession).toBe('Pescador')
    expect(ze?.isMarried).toBe(true)
    expect(ze?.childIds.length).toBeGreaterThanOrEqual(1)
  })

  it('guarda e poda memórias episódicas preservando as mais importantes', () => {
    const state = buildPhase2State()
    const ze = state.residents[0]
    addMemory(state, ze, {
      type: 'luto',
      summary: 'Perdeu um grande amigo de pesca.',
      importance: 10,
      valence: -9,
      locationId: 'pesca',
    })
    for (let i = 0; i < 45; i++) {
      addMemory(state, ze, {
        type: 'tempo',
        summary: `Dia vulgar ${i}`,
        importance: 1,
        valence: 0,
      })
    }
    expect(ze.memories.length).toBe(state.config.maxMemoriesPerResident)
    expect(recallMemories(ze, { type: 'luto' })[0].summary).toContain('grande amigo')
  })

  it('deriva personalidade e temperamento com experiências marcantes', () => {
    const state = buildPhase2State()
    const tiago = state.residents.find((r) => r.firstName === 'Tiago')!
    const beforeExt = tiago.personality.extroversao
    tiago.griefTicksLeft = 24
    driftPersonality(tiago, { extroversao: -15, neuroticismo: 20 }, 1)
    expect(tiago.personality.extroversao).toBeLessThan(beforeExt)
    expect(tiago.temperament).toBe('melancolico')
  })

  it('chuva reduz preferência pela praia e incentiva o café; noite incentiva dormir', () => {
    const state = buildPhase2State()
    const duarte = state.residents.find((r) => r.firstName === 'Duarte')!
    duarte.workplaceServiceId = null
    duarte.needs.sono = 80
    duarte.needs.energia = 80
    duarte.needs.fome = 60
    duarte.needs.socializacao = 40
    duarte.needs.diversao = 40

    // Sol de verão
    state.clock.season = 'verao'
    state.clock.hour = 15
    state.weather.condition = 'sol'
    state.weather.temperature = 27
    state.weather.beachPenalty = -25
    state.weather.cafeBonus = 10
    state.weather.isSevereStorm = false
    let beachSun = 0
    for (let i = 0; i < 120; i++) {
      decideNextAction(duarte, state)
      if (duarte.locationId === 'praia') beachSun++
    }

    // Temporal
    state.weather.condition = 'temporal'
    state.weather.beachPenalty = 95
    state.weather.cafeBonus = 36
    state.weather.isSevereStorm = true
    let beachStorm = 0
    for (let i = 0; i < 120; i++) {
      decideNextAction(duarte, state)
      if (duarte.locationId === 'praia') beachStorm++
    }
    expect(beachSun).toBeGreaterThan(beachStorm)
    expect(beachStorm).toBe(0)

    // Madrugada: dormir em casa
    state.clock.hour = 2
    duarte.needs.sono = 20
    updateNeeds(duarte, state)
    decideNextAction(duarte, state)
    expect(duarte.locationId).toBe(duarte.homeId)
    expect(duarte.statusIcon).toBe('sleeping')
  })
})
