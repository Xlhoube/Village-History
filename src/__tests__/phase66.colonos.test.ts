import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { resolveDecision } from '../engine/decisions'

const setup = { villageName: 'Pinhal Novo', biome: 'floresta' as const, demonym: 'pinhalenses' }

describe('fundação por colonos', () => {
  it('começa com 2 casais, praça e 2 casas, sem serviços', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Pinhal Novo', setup)
    expect(s.residents).toHaveLength(4)
    expect(s.residents.filter((r) => r.isMarried)).toHaveLength(4)
    expect(s.locations.map((l) => l.id).sort()).toEqual(['casa_1', 'casa_2', 'cemiterio', 'junta', 'praca'])
    expect(s.services).toHaveLength(0)
    expect(s.government?.budget).toBe(2400)
    expect(s.villageProfile?.founding).toBeTruthy()
  })

  it('aldeia clássica sem setup fica intacta', () => {
    const s = createInitialWorld({}, 42)
    expect(s.residents.length).toBeGreaterThanOrEqual(12)
    expect(s.services.length).toBeGreaterThan(5)
    expect(s.villageProfile?.founding).toBeUndefined()
  })

  it('simulação longa: colonos chegam, casas e serviços nascem por necessidade', () => {
    const s = createInitialWorld({}, 7, new Date(2026, 5, 1, 9), 'Pinhal Novo', setup)
    for (let day = 0; day < 150; day++) {
      stepTicks(s, 24)
      if (s.pendingDecision) resolveDecision(s, true)
    }
    const living = s.residents.filter((r) => r.alive && !r.emigrated)
    expect(living.length).toBeGreaterThanOrEqual(12)
    expect(s.services.length).toBeGreaterThanOrEqual(3)
    expect(s.services.some((x) => x.id === 'srv_mercado')).toBe(true)
    expect(s.locations.filter((l) => l.type === 'casa').length).toBeGreaterThanOrEqual(3)
    expect(living.every((r) => r.money >= 0)).toBe(true)
  }, 120000)
})
