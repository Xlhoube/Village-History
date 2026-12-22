import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'

describe('Fase 13 — Equilíbrio longo prazo', () => {
  it('2 anos: população e caixa dos serviços sem explosão', () => {
    const s = createInitialWorld({ initialResidentCount: 14 }, 42)
    stepTicks(s, 24 * 365 * 2)
    const living = s.residents.filter((r) => r.alive && !r.emigrated)
    // Antes: 14 -> 55 habitantes e café com 258 mil € em 2 anos
    expect(living.length).toBeGreaterThan(10)
    expect(living.length).toBeLessThan(40)
    for (const svc of s.services) {
      expect(svc.cash).toBeGreaterThanOrEqual(0)
      expect(svc.cash).toBeLessThan(30000)
    }
    const health = s.diary.filter((d) => d.category === 'saude').length
    expect(health).toBeLessThan(s.diary.length * 0.3)
  }, 120_000)
})
