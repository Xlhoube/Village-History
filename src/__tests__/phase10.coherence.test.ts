import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { applyRealWeatherToWorld, type RealWeatherReading } from '../engine/realWeather'
import { generateDailySummary } from '../engine/summaries'
import { addDiaryEntry } from '../engine/diary'
import { buildTimeAndWeatherLine } from '../agents/dialogue'

const reading: RealWeatherReading = {
  condition: 'chuva', temperature: 15, windKmh: 25, rainIntensity: 0.6, fogIntensity: 0.18,
  realSunriseHour: 7.9, realSunsetHour: 17.2, fetchedAtMs: new Date(2026, 11, 22).getTime(),
}

describe('Coerência — teste ao vivo', () => {
  it('tempo ajustado igual em estado, diálogo e resumo; diálogos antigos caem', () => {
    const state = createInitialWorld({}, 42)
    state.clock.month = 7; state.clock.day = 10; state.clock.hour = 11
    state.activeDialogues = [{ id: 'd1' } as never]
    applyRealWeatherToWorld(state, reading)
    expect(state.weather.temperature).toBeGreaterThan(24)
    expect(state.activeDialogues).toHaveLength(0)
    const line = buildTimeAndWeatherLine(state, 'Ana')
    expect(line).toContain(`${Math.round(state.weather.temperature)}°C`)
    expect(line).not.toContain('15°C')
    const sum = generateDailySummary(state, state.clock.year, 7, 10)
    expect(sum.weatherSummary).toContain(`${Math.round(state.weather.temperature)}°C`)
  })

  it('resumo: serviços em funcionamento (não 0 à meia-noite) e concordância', () => {
    const state = createInitialWorld({}, 3)
    state.clock.month = 7; state.clock.day = 10; state.clock.hour = 0
    state.services.forEach((s) => { s.isOpen = false })
    state.todayCashCirculation = 50
    const living = state.residents.filter((r) => r.alive)
    living[0].isSick = true; living[1].isSick = true
    addDiaryEntry(state, { category: 'conversa', title: 'A e B conversaram', text: 'x' })
    const sum = generateDailySummary(state, state.clock.year, 7, 10)
    expect(sum.narrative).not.toContain('0 serviços')
    expect(sum.narrative).toContain('serviços em funcionamento')
    expect(sum.narrative).toContain('1 conversa registada')
    expect(sum.narrative).toContain('2 doentes')
  })
})
