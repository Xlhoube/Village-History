import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { migrateWorldState } from '../engine/persistence'

describe('phase65 terreno respeita o bioma', () => {
  it('floresta não nasce à beira-mar', () => {
    const w = createInitialWorld({}, 5150, new Date(2026, 11, 22), 'Pinhal Fundo', {
      villageName: 'Pinhal Fundo', biome: 'floresta' })
    expect(w.villageProfile?.biome).toBe('floresta')
    expect(w.locations.some((l) => l.type === 'praia' || l.type === 'cais')).toBe(false)
    // Fundação por colonos: só praça e 2 casas, sem serviços nem mar.
    expect(w.locations.map((l) => l.id).sort()).toEqual(['casa_1', 'casa_2', 'cemiterio', 'junta', 'praca'])
    expect(w.services).toHaveLength(0)
    expect(w.residents.some((r) => r.profession === 'Pescador')).toBe(false)
  })
  it('montanha e planície também sem mar; costa mantém praia e cais', () => {
    for (const biome of ['montanha', 'planicie'] as const) {
      const w = createInitialWorld({}, 61, new Date(2026, 11, 22), 'Interior', { villageName: 'Interior', biome })
      expect(w.locations.some((l) => l.type === 'praia' || l.type === 'cais')).toBe(false)
    }
    // Costa clássica (sem setup) mantém praia e cais.
    const coast = createInitialWorld({}, 62, new Date(2026, 11, 22), 'Valadares')
    expect(coast.locations.some((l) => l.type === 'praia')).toBe(true)
    expect(coast.locations.some((l) => l.type === 'cais')).toBe(true)
  })
  it('save de floresta já criado perde nomes costeiros na migração', () => {
    const w = createInitialWorld({}, 63, new Date(2026, 11, 22), 'Bosque')
    w.villageProfile!.biome = 'floresta'; w.config.biome = 'floresta'
    w.locations.find((l) => l.id === 'praia')!.name = 'Praia de Valadares'
    w.locations.find((l) => l.id === 'praia')!.type = 'praia'
    const migrated = migrateWorldState(structuredClone(w))
    expect(migrated.locations.find((l) => l.id === 'praia')?.name).toBe('Clareira do Bosque')
    expect(migrated.locations.find((l) => l.id === 'praia')?.type).toBe('praca')
  })
})
