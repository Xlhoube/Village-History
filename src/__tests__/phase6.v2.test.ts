import { describe, expect, it } from 'vitest'
import { computeEasterDate, getHolidayDetails } from '../engine/clock'
import { REAL_MS_PER_SIMULATED_HOUR } from '../engine/config'
import { ensureGovernment, juntaPresidentIdOf } from '../engine/government'
import { stepEconomy } from '../engine/economy'
import { addCustomResident, removeResidentById } from '../engine/lifecycle'
import { applyRealWeatherToWorld, mapWmoCodeToCondition } from '../engine/realWeather'
import { applyOfflineCatchUp, createInitialWorld, stepTicks } from '../engine/simulation'
import { buildTimeAndWeatherLine, stepDialogues } from '../agents/dialogue'
import { adjustRelationship, canStartRomance, decayRelationships, handleJealousyIfApplicable } from '../agents/relationships'

describe('Aldeia Viva v2 — Tempo Real, Meteorologia, Festividades, Ciclo de Vida e Extras', () => {
  it('ritmo único 1 hora real = 1 dia simulado e catch-up offline', () => {
    expect(REAL_MS_PER_SIMULATED_HOUR).toBe(150_000)

    const state = createInitialWorld({}, 2026)
    const now = Date.now()
    // Simular 1 hora real passada -> deve avançar ~24 horas simuladas (1 dia)
    state.lastRealTimestampMs = now - 3_600_000
    const away = applyOfflineCatchUp(state, now)
    expect(away).not.toBeNull()
    expect(away!.simulatedHours).toBe(24)
    expect(away!.simulatedDays).toBe(1)

    // O resto dentro da hora atual fica na âncora: reabrir não perde minutos
    state.lastRealTimestampMs = now - 75_000
    const tickBefore = state.clock.totalTicks
    expect(applyOfflineCatchUp(state, now)).toBeNull()
    expect(state.clock.totalTicks).toBe(tickBefore)
    expect(state.lastRealTimestampMs).toBe(now - 75_000)
    expect(applyOfflineCatchUp(state, now + 75_000)).toBeNull()
    expect(state.clock.totalTicks).toBe(tickBefore + 1)
  })

  it('mapeia códigos WMO da Open-Meteo e aplica tempo real com nascer/pôr do sol', () => {
    expect(mapWmoCodeToCondition(0, 22, 10)).toBe('sol')
    expect(mapWmoCodeToCondition(63, 14, 20)).toBe('chuva')
    expect(mapWmoCodeToCondition(95, 16, 45)).toBe('temporal')
    expect(mapWmoCodeToCondition(45, 12, 6)).toBe('nevoeiro')
    expect(mapWmoCodeToCondition(0, 35, 5)).toBe('onda_calor')

    const state = createInitialWorld({}, 1)
    applyRealWeatherToWorld(state, {
      condition: 'chuva',
      temperature: 13.5,
      windKmh: 28,
      rainIntensity: 0.7,
      fogIntensity: 0.2,
      realSunriseHour: 7.9,
      realSunsetHour: 17.3,
      fetchedAtMs: Date.now(),
    })
    expect(state.weather.source).toBe('open-meteo')
    expect(state.weather.condition).toBe('chuva')
    expect(state.weather.realSunriseHour).toBe(7.9)
  })

  it('calcula Páscoa, Carnaval e São João e fecha a Escola nos feriados', () => {
    // Páscoa de 2026: 5 de Abril
    expect(computeEasterDate(2026)).toEqual({ month: 4, day: 5 })
    expect(getHolidayDetails(5, 4, 2026)?.name).toBe('Domingo de Páscoa')
    expect(getHolidayDetails(17, 2, 2026)?.name).toBe('Carnaval')
    expect(getHolidayDetails(24, 6, 2026)?.name).toBe('Festa de São João (Gaia)')

    const state = createInitialWorld({}, 1, new Date(2026, 5, 24, 10, 0)) // 24 Jun 2026
    stepEconomy(state, false)
    const escola = state.services.find((s) => s.id === 'srv_escola')!
    expect(escola.isOpen).toBe(false)
    expect(escola.closedReason).toContain('São João')
  })

  it('gera nascimentos e mortes visíveis em 2 anos simulados', () => {
    const state = createInitialWorld({ initialResidentCount: 16 }, 202601)
    const startTotal = state.residents.length
    stepTicks(state, 24 * 365 * 2)
    const births = state.diary.filter((d) => d.category === 'nascimento' && d.title.startsWith('Nascimento'))
    const deaths = state.diary.filter((d) => d.category === 'morte')
    expect(state.residents.length).toBeGreaterThan(startTotal)
    expect(births.length + deaths.length).toBeGreaterThanOrEqual(1)
  }, 90_000)

  it('impede romance com o Padre Joaquim, gera ciúmes e aplica decaimento de amizades', () => {
    const state = createInitialWorld({}, 12)
    const padre = state.residents.find((r) => r.firstName === 'Padre Joaquim')!
    const maria = state.residents.find((r) => r.firstName === 'Maria')!
    expect(padre.isClergy).toBe(true)
    expect(canStartRomance(padre, maria)).toBe(false)

    // Ciúmes
    const tiago = state.residents.find((r) => r.firstName === 'Tiago')!
    const sofia = state.residents.find((r) => r.firstName === 'Dr.ª Sofia')!
    const duarte = state.residents.find((r) => r.firstName === 'Duarte')!
    adjustRelationship(tiago, sofia, 10, { romance: 50, friendship: 60 })
    const jealous = handleJealousyIfApplicable(state, sofia, duarte, 'cafe')
    expect(jealous).toBe(true)
    expect(tiago.relationships[duarte.id].rivalry).toBeGreaterThan(0)

    // Decaimento de amizades inativas
    adjustRelationship(tiago, duarte, 0, { friendship: 50 })
    const beforeDecay = tiago.relationships[duarte.id].friendship
    state.clock.totalTicks = 200
    decayRelationships(state)
    expect(tiago.relationships[duarte.id].friendship).toBeLessThan(beforeDecay)
  })

  it('nunca fala de "dia de sol" à noite nem conversa com residentes a dormir', () => {
    const state = createInitialWorld({}, 5)
    state.clock.hour = 22
    state.weather.condition = 'sol'
    const line = buildTimeAndWeatherLine(state, 'Maria')
    expect(line.toLowerCase()).not.toContain('belo dia de sol')
    expect(line.toLowerCase()).toContain('noite')

    state.clock.hour = 14
    for (const r of state.residents) {
      r.locationId = 'cafe'
      r.statusIcon = 'sleeping'
    }
    state.activeDialogues = []
    stepDialogues(state)
    expect(state.activeDialogues).toHaveLength(0)
  })

  it('gera resumos diários, jornal semanal e permite personalizar aldeia/residentes', () => {
    const state = createInitialWorld({}, 99, new Date(2026, 4, 1, 10, 0), 'Minha Aldeia')
    expect(state.villageName).toBe('Minha Aldeia')
    stepTicks(state, 24 * 8)
    expect(state.dailySummaries.length).toBeGreaterThanOrEqual(7)
    expect(state.newspapers.length).toBeGreaterThanOrEqual(1)
    expect(state.newspapers[0].villageName).toBe('Minha Aldeia')

    const custom = addCustomResident(state, {
      firstName: 'Silvio',
      lastName: 'Moreira',
      gender: 'M',
      age: 35,
      profession: 'Criador',
      homeId: 'casa_1',
      workplaceServiceId: null,
      temperament: 'sociavel',
      lifeGoal: 'Ver a aldeia florescer',
    })
    expect(state.residents.some((r) => r.id === custom.id && r.name === 'Silvio Moreira')).toBe(true)
    // Identidade imutável após a fundação: ninguém é removido.
    expect(removeResidentById(state, custom.id)).toBe(false)
    expect(state.residents.some((r) => r.id === custom.id)).toBe(true)
  })

  it('Governo Local: pontos antigos convertem em orçamento da Junta', () => {
    const state = createInitialWorld({}, 42)
    const gov = ensureGovernment(state)
    expect(gov.budget).toBe(600 + state.destiny.points * 250)
    // Sem eleição ainda: preside interino, eleito continua por eleger.
    expect(state.juntaPresidentId).toBeNull()
    expect(gov.interimPresidentId).toBeTruthy()
    expect(juntaPresidentIdOf(state)).toBe(gov.interimPresidentId)
    expect(gov.nextElectionYear).toBeTruthy()
  })
})
