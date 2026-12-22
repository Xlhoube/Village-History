import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { transposeReadingToSimulatedMonth, type RealWeatherReading } from '../engine/realWeather'
import { generateDailySummary } from '../engine/summaries'
import { addDiaryEntry } from '../engine/diary'
import { migrateWorldState } from '../engine/persistence'

const reading: RealWeatherReading = {
  condition: 'chuva', temperature: 15, windKmh: 25, rainIntensity: 0.6, fogIntensity: 0.18,
  realSunriseHour: 7.9, realSunsetHour: 17.2, fetchedAtMs: new Date(2026, 11, 22).getTime(),
}

describe('Noite — coerência v2', () => {
  it('transpõe chuva real de dezembro para julho simulado mais quente', () => {
    const july = transposeReadingToSimulatedMonth(reading, 7, 12)
    expect(july.condition).toBe('chuva')
    expect(july.temperature).toBeGreaterThan(24)
    const same = transposeReadingToSimulatedMonth(reading, 12, 12)
    expect(same.temperature).toBe(15)
  })

  it('resumo do dia traz números reais, não frase genérica', () => {
    const state = createInitialWorld({}, 42)
    state.clock.month = 7; state.clock.day = 10
    state.todayCashCirculation = 123
    addDiaryEntry(state, { category: 'visitante', title: 'Ana chegou de comboio', text: 'x' })
    addDiaryEntry(state, { category: 'visitante', title: 'Rui partiu de barco', text: 'x' })
    addDiaryEntry(state, { category: 'evento', title: 'Hoje celebra-se São João', text: 'x' })
    const sum = generateDailySummary(state, state.clock.year, 7, 10)
    expect(sum.narrative).toContain('residentes')
    expect(sum.narrative).toContain('123€')
    expect(sum.narrative).toContain('chegada de visitante')
    expect(sum.holiday).toBe('São João')
  })

  it('migra coordenadas antigas de Lisboa para Valadares, preserva escolha do utilizador', () => {
    const state = createInitialWorld({}, 7)
    const old = structuredClone(state)
    old.config.weatherLocation = { name: 'Lisboa', lat: 38.72, lon: -9.14 }
    expect(migrateWorldState(old).config.weatherLocation.lat).toBeCloseTo(41.0958)
    const chosen = structuredClone(state)
    chosen.config.weatherLocation = { name: 'A minha terra', lat: 38.72, lon: -9.14 }
    expect(migrateWorldState(chosen).config.weatherLocation.name).toBe('A minha terra')
  })
})
