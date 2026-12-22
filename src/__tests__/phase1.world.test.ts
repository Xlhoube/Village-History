import { describe, expect, it } from 'vitest'
import { advanceClock, createInitialClock, getSeason, getHolidayInfo } from '../engine/clock'
import { createInitialWeather, stepWeather } from '../engine/weather'
import { createInitialLocations, findPath } from '../world/locations'
import { DEFAULT_CONFIG, MAP_HEIGHT, MAP_WIDTH } from '../engine/config'
import type { WorldState } from '../types/simulation'

describe('Fase 1 — Mundo, Relógio, Calendário e Meteorologia', () => {
  it('avança relógio, estações e deteta feriados portugueses', () => {
    const clock = createInitialClock()
    expect(clock.year).toBe(2025)
    expect(clock.month).toBe(5)
    expect(clock.day).toBe(1)
    expect(clock.activeHoliday).toBe('Dia do Trabalhador')
    expect(getSeason(6, 24)).toBe('verao')
    expect(getSeason(12, 25)).toBe('inverno')
    expect(getHolidayInfo(24, 6)?.name).toBe('Festa de São João (Gaia)')
    expect(getHolidayInfo(15, 8)?.name).toBe('Assunção / Festas de Valadares')

    // Avançar 24h muda o dia
    for (let i = 0; i < 24; i++) {
      advanceClock(clock, false)
    }
    expect(clock.day).toBe(2)
    expect(clock.hour).toBe(7)
    expect(clock.totalTicks).toBe(24)

    // À noite a luz ambiente é baixa; ao meio-dia é alta
    clock.hour = 23
    advanceClock(clock, false) // 00:00
    expect(clock.ambientLight).toBeLessThan(0.25)
    for (let i = 0; i < 12; i++) advanceClock(clock, false) // 12:00
    expect(clock.ambientLight).toBeGreaterThan(0.8)
  })

  it('adia festas ao ar livre quando há temporal', () => {
    const clock = createInitialClock()
    clock.month = 6
    clock.day = 24
    clock.hour = 9
    clock.holidayPostponed = false
    const res = advanceClock(clock, true)
    expect(clock.activeHoliday).toBe('Festa de São João (Gaia)')
    expect(clock.holidayPostponed).toBe(true)
    expect(res.holidayPostponedNow).toBe(true)
  })

  it('evolui meteorologia de forma estável ao longo de um ano', () => {
    const clock = createInitialClock()
    const weather = createInitialWeather(clock)
    const { locations, edges } = createInitialLocations()
    const fakeState: WorldState = {
      version: 2,
      villageName: 'Valadares',
      seed: 42,
      rngState: 42,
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
      services: [],
      residents: [],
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
      counters: { diary: 0, memory: 0, dialogue: 0, rumor: 0, event: 0, house: 7, resident: 0, service: 0, summary: 0, newspaper: 0, photo: 0, visitor: 0 },
      todayCashCirculation: 0,
      lastStatsDayKey: '',
      recentNews: [],
    }

    const seenConditions = new Set<string>()
    for (let i = 0; i < 24 * 365; i++) {
      advanceClock(fakeState.clock, fakeState.weather.isSevereStorm)
      stepWeather(fakeState)
      expect(Number.isNaN(fakeState.weather.temperature)).toBe(false)
      expect(fakeState.weather.temperature).toBeGreaterThanOrEqual(-1)
      expect(fakeState.weather.temperature).toBeLessThanOrEqual(41)
      seenConditions.add(fakeState.weather.condition)
    }
    expect(seenConditions.size).toBeGreaterThanOrEqual(4)
  })

  it('inclui todos os locais obrigatórios ligados por caminhos', () => {
    const { locations, edges } = createInitialLocations()
    const types = new Set(locations.map((l) => l.type))
    const required = [
      'casa',
      'cafe',
      'padaria',
      'mercado',
      'escola',
      'centro_saude',
      'igreja',
      'praca',
      'praia',
      'oficina_grafica',
      'paragem_autocarro',
      'cemiterio',
      'pesca',
    ]
    for (const req of required) {
      expect(types.has(req as never)).toBe(true)
    }

    // Todos os locais devem ser alcançáveis a partir da Praça
    for (const loc of locations) {
      const path = findPath(locations, edges, 'praca', loc.id)
      expect(path.length).toBeGreaterThan(0)
    }
  })
})
