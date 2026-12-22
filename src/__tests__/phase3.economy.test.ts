import { describe, expect, it } from 'vitest'
import { createInitialClock } from '../engine/clock'
import { createInitialWeather } from '../engine/weather'
import { createInitialLocations } from '../world/locations'
import { DEFAULT_CONFIG, MAP_HEIGHT, MAP_WIDTH } from '../engine/config'
import { createInitialResidents } from '../agents/initialResidents'
import { createInitialServices } from '../world/services'
import { stepEconomy } from '../engine/economy'
import type { WorldState } from '../types/simulation'

function makeEconomyState(): WorldState {
  const clock = createInitialClock()
  clock.hour = 10
  clock.weekday = 2 // Terça
  const weather = createInitialWeather(clock)
  const { locations, edges } = createInitialLocations()
  const residents = createInitialResidents(locations, clock.year, 14)
  const services = createInitialServices(residents)
  return {
    version: 2,
    villageName: 'Valadares',
    seed: 99,
    rngState: 99,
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
    services,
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
    counters: { diary: 0, memory: 0, dialogue: 0, rumor: 0, event: 0, house: 7, resident: 14, service: 9, summary: 0, newspaper: 0, photo: 0, visitor: 0 },
    todayCashCirculation: 0,
    lastStatsDayKey: '',
    recentNews: [],
  }
}

describe('Fase 3 — Serviços Básicos e Economia Local', () => {
  it('cria os 9 serviços essenciais ligados aos donos e locais', () => {
    const state = makeEconomyState()
    expect(state.services).toHaveLength(9)
    expect(state.services.map((s) => s.type)).toEqual(
      expect.arrayContaining([
        'padaria',
        'cafe',
        'mercado',
        'centro_saude',
        'escola',
        'oficina_grafica',
        'pesca',
        'igreja',
        'autocarro',
      ])
    )
  })

  it('fecha um serviço quando o dono fica doente e regista no diário', () => {
    const state = makeEconomyState()
    // Abrir primeiro
    stepEconomy(state, false)
    const mercado = state.services.find((s) => s.id === 'srv_mercado')!
    expect(mercado.isOpen).toBe(true)

    // Dona do mercado (Maria Nunes, res_7) adoece: leve (gravidade 1) não
    // fecha o serviço (ronda 5); grave (gravidade 2) fecha.
    const maria = state.residents.find((r) => r.id === 'res_7')!
    maria.isSick = true
    maria.sicknessSeverity = 1
    stepEconomy(state, false)
    expect(mercado.isOpen).toBe(true)
    maria.sicknessSeverity = 2
    stepEconomy(state, false)
    expect(mercado.isOpen).toBe(false)
    expect(mercado.closedReason).toContain('doente')
    expect(state.diary.some((d) => d.title.includes('Mercado da Maré'))).toBe(true)
  })

  it('abastece mercado com peixe do Zé Manel e padaria com farinha do mercado', () => {
    const state = makeEconomyState()
    const pesca = state.services.find((s) => s.id === 'srv_pesca')!
    const mercado = state.services.find((s) => s.id === 'srv_mercado')!
    const padaria = state.services.find((s) => s.id === 'srv_padaria')!

    pesca.stock.peixe.quantity = 10
    mercado.stock.peixe.quantity = 5
    padaria.stock.farinha.quantity = 6
    const beforeMercadoFarinha = mercado.stock.farinha.quantity
    const beforePescaCash = pesca.cash

    stepEconomy(state, false)

    expect(mercado.stock.peixe.quantity).toBeGreaterThan(5)
    expect(pesca.cash).toBeGreaterThan(beforePescaCash)
    expect(padaria.stock.farinha.quantity).toBeGreaterThan(6)
    expect(mercado.stock.farinha.quantity).toBeLessThan(beforeMercadoFarinha)
    expect(state.todayCashCirculation).toBeGreaterThan(0)
  })
})
