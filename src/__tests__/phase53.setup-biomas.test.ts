import { describe, expect, it } from 'vitest'
import { BIOMES, buildSetupConfig, ensureVillageProfile } from '../engine/biomes'
import { migrateWorldState } from '../engine/persistence'
import { createInitialWorld } from '../engine/simulation'

describe('phase53 menu de configuração / biomas', () => {
  it('funda aldeia de montanha desafiante com habitantes renomeados', () => {
    const w = createInitialWorld({}, 42, new Date(2026, 11, 22), 'Alto da Serra', {
      villageName: 'Alto da Serra', biome: 'montanha', difficulty: 'desafiante',
      residentOverrides: [{ firstName: 'Pastorina', temperament: 'impulsivo' }],
    })
    expect(w.villageName).toBe('Alto da Serra')
    expect(w.villageProfile?.biome).toBe('montanha')
    expect(w.villageProfile?.specialties).toContain('queijo')
    expect(w.villageProfile?.lacks).toContain('peixe')
    expect(w.villageProfile?.resources.queijo).toBeGreaterThan(0)
    expect(w.villageProfile?.tradePartners).toEqual([])
    expect(w.residents[0].firstName).toBe('Pastorina')
    expect(w.residents[0].name).toContain('Pastorina')
    expect(w.residents[0].temperament).toBe('impulsivo')
    expect(w.config.biome).toBe('montanha')
    expect(w.config.visitorFrequency).toBe('raro')
  })

  it('dificuldade muda recursos iniciais (tranquila > desafiante)', () => {
    const easy = createInitialWorld({}, 7, new Date(2026, 11, 22), 'A', {
      villageName: 'A', biome: 'planicie', difficulty: 'tranquila' })
    const hard = createInitialWorld({}, 7, new Date(2026, 11, 22), 'B', {
      villageName: 'B', biome: 'planicie', difficulty: 'desafiante' })
    const sum = (w: typeof easy) => w.residents.reduce((a, r) => a + r.money, 0)
    expect(sum(easy)).toBeGreaterThan(sum(hard))
    expect((easy.government?.budget ?? 0)).toBeGreaterThan(hard.government?.budget ?? 0)
    expect(easy.villageProfile?.specialties).toContain('cereais')
  })

  it('cada bioma produz o que falta a outro (base do comércio)', () => {
    for (const b of BIOMES) {
      expect(b.specialties.length).toBeGreaterThan(0)
      expect(b.lacks.length).toBeGreaterThan(0)
      expect(BIOMES.some((o) => o.id !== b.id && o.specialties.some((s) => b.lacks.includes(s)))).toBe(true)
    }
    expect(buildSetupConfig('floresta', 'normal').circusEnabled).toBe(false)
  })

  it('save antigo migra com perfil costeiro sem perder progresso', () => {
    const w = createInitialWorld({}, 99, new Date(2026, 11, 22), 'Valadares')
    const before = w.residents.map((r) => [r.id, r.money])
    delete (w as Partial<typeof w>).villageProfile
    const migrated = migrateWorldState(structuredClone(w))
    expect(migrated.villageName).toBe('Valadares')
    expect(migrated.villageProfile?.biome).toBe('costa')
    expect(migrated.residents.map((r) => [r.id, r.money])).toEqual(before)
    expect(ensureVillageProfile(migrated).id).toBe(migrated.villageProfile?.id)
  })
})

import { generateNeighborVillages, uniqueLayoutSeed } from '../engine/neighbors'
import { createInitialLocations, layoutFingerprint } from '../world/locations'

describe('phase53 layout único e visitas', () => {
  it('layouts procedurais diferem por seed/bioma e nunca colidem com conhecidos', () => {
    const a = layoutFingerprint(createInitialLocations(111, 'costa').locations)
    const b = layoutFingerprint(createInitialLocations(222, 'costa').locations)
    const c = layoutFingerprint(createInitialLocations(111, 'montanha').locations)
    expect(new Set([a, b, c]).size).toBe(3)
    const { fingerprint } = uniqueLayoutSeed(111, 'costa', [a])
    expect(fingerprint).not.toBe(a)
  })

  it('aldeia fundada tem fingerprint diferente de todas as vizinhas', () => {
    const w = createInitialWorld({}, 1234, new Date(2026, 11, 22), 'Nova', {
      villageName: 'Nova', biome: 'floresta', difficulty: 'normal' })
    const fps = generateNeighborVillages().map((n) => n.layoutFingerprint)
    expect(new Set(fps).size).toBe(fps.length)
    expect(fps).not.toContain(w.villageProfile?.layoutFingerprint)
    expect(w.villageProfile?.layoutSeed).toBeTypeOf('number')
  })

  it('vizinhas visitáveis têm mapa, mural e jornal (só leitura)', () => {
    for (const n of generateNeighborVillages()) {
      expect(n.locations.length).toBeGreaterThan(10)
      expect(n.wallPosts.length).toBeGreaterThan(0)
      expect(n.newspaper.headline.length).toBeGreaterThan(5)
    }
  })
})
