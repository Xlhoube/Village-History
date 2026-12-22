import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { handleDeath, spawnBaby } from '../engine/lifecycle'
import { isValidWorldState, parseWorldJson } from '../engine/persistence'

describe('Fase 5 — Ciclo de Vida, Evolução e Estabilidade Multi-Ano', () => {
  it('suporta nascimento, ligação à árvore genealógica e herança após morte', () => {
    const state = createInitialWorld({ initialResidentCount: 14 }, 1234)
    const mother = state.residents.find((r) => r.firstName === 'Beatriz')!
    const father = state.residents.find((r) => r.firstName === 'Rui')!
    const initialCount = state.residents.length

    const baby = spawnBaby(state, mother, father)
    expect(state.residents.length).toBe(initialCount + 1)
    expect(baby.parentIds).toEqual([mother.id, father.id])
    expect(mother.childIds).toContain(baby.id)
    expect(state.diary.some((d) => d.category === 'nascimento')).toBe(true)

    const ze = state.residents.find((r) => r.firstName === 'Zé Manel')!
    const rosa = state.residents.find((r) => r.firstName === 'Rosa')!
    const rosaBefore = rosa.money
    const zeMoney = ze.money

    handleDeath(state, ze, 'causas naturais')
    expect(ze.alive).toBe(false)
    expect(rosa.money).toBeGreaterThanOrEqual(rosaBefore + zeMoney)
    expect(rosa.griefTicksLeft).toBeGreaterThan(0)
    expect(state.diary.some((d) => d.category === 'morte' && d.isMilestone)).toBe(true)
  })

  it('mantém estabilidade numérica e económica durante 3 anos simulados', () => {
    const state = createInitialWorld({ initialResidentCount: 14, birthRateMultiplier: 1.5 }, 2025)
    stepTicks(state, 24 * 365 * 3)

    expect(state.clock.year).toBe(2028)
    expect(state.statsHistory.length).toBeGreaterThan(1000)

    const living = state.residents.filter((r) => r.alive)
    expect(living.length).toBeGreaterThan(0)

    for (const r of state.residents) {
      expect(Number.isNaN(r.money)).toBe(false)
      expect(Number.isNaN(r.mood)).toBe(false)
      expect(Number.isNaN(r.needs.fome)).toBe(false)
    }

    for (const s of state.services) {
      expect(Number.isNaN(s.cash)).toBe(false)
    }

    // Validar serialização e importação JSON
    const serialized = JSON.stringify(state)
    const restored = parseWorldJson(serialized)
    expect(isValidWorldState(restored)).toBe(true)
    expect(restored.clock.year).toBe(2028)
  }, 90_000)

  it('é determinístico para a mesma semente', () => {
    const a = createInitialWorld({}, 777)
    const b = createInitialWorld({}, 777)
    stepTicks(a, 24 * 14)
    stepTicks(b, 24 * 14)
    expect(a.clock.totalTicks).toBe(b.clock.totalTicks)
    expect(a.weather.temperature).toBe(b.weather.temperature)
    expect(a.residents[0].money).toBe(b.residents[0].money)
    expect(a.diary.length).toBe(b.diary.length)
  })
})
