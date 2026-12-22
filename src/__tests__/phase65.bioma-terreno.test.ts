import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { migrateWorldState } from '../engine/persistence'

describe('phase65 terreno respeita o bioma', () => {
  it('floresta não nasce à beira-mar', () => {
    const w = createInitialWorld({}, 5150, new Date(2026, 11, 22), 'Pinhal Fundo', {
      villageName: 'Pinhal Fundo', biome: 'floresta' })
    expect(w.villageProfile?.biome).toBe('floresta')
    expect(w.locations.some((l) => l.type === 'praia' || l.type === 'cais')).toBe(false)
    expect(w.locations.find((l) => l.id === 'praia')?.name).toBe('Clareira do Bosque')
    expect(w.locations.find((l) => l.id === 'pesca')?.name).toBe('Serraria do Pinhal')
    const primary = w.services.find((s) => s.id === 'srv_pesca')!
    expect(primary.name).toBe('Serraria do Pinhal')
    expect(primary.stock.madeira).toBeTruthy()
    expect(primary.stock.peixe).toBeUndefined()
    expect(w.residents.some((r) => r.profession === 'Pescador')).toBe(false)
    expect(w.residents.some((r) => r.profession === 'Lenhador')).toBe(true)
  })
  it('montanha e planície também sem mar; costa mantém praia e cais', () => {
    for (const biome of ['montanha', 'planicie'] as const) {
      const w = createInitialWorld({}, 61, new Date(2026, 11, 22), 'Interior', { villageName: 'Interior', biome })
      expect(w.locations.some((l) => l.type === 'praia' || l.type === 'cais')).toBe(false)
    }
    const coast = createInitialWorld({}, 62, new Date(2026, 11, 22), 'Valadares', { villageName: 'Valadares', biome: 'costa' })
    expect(coast.locations.some((l) => l.type === 'praia')).toBe(true)
    expect(coast.locations.some((l) => l.type === 'cais')).toBe(true)
  })
  it('save de floresta já criado perde nomes costeiros na migração', () => {
    const w = createInitialWorld({}, 63, new Date(2026, 11, 22), 'Bosque', { villageName: 'Bosque', biome: 'floresta' })
    w.locations.find((l) => l.id === 'praia')!.name = 'Praia de Valadares'
    w.locations.find((l) => l.id === 'praia')!.type = 'praia'
    const migrated = migrateWorldState(structuredClone(w))
    expect(migrated.locations.find((l) => l.id === 'praia')?.name).toBe('Clareira do Bosque')
    expect(migrated.locations.find((l) => l.id === 'praia')?.type).toBe('praca')
  })
})
