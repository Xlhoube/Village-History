import { describe, expect, it } from 'vitest'
import { demonymOf, normalizeDemonym, suggestDemonym } from '../engine/biomes'
import { generateNeighborVillages } from '../engine/neighbors'
import { migrateWorldState } from '../engine/persistence'
import { createInitialWorld } from '../engine/simulation'
import { generateWeeklyNewspaper } from '../engine/summaries'
import { publicSnapshot } from '../../api/_db.ts'

describe('phase56 gentílico dos habitantes', () => {
  it('sugere gentílico a partir do nome da aldeia', () => {
    expect(suggestDemonym('Valadares')).toBe('valadarenses')
    expect(suggestDemonym('Alto da Serra')).toBe('serranos')
    expect(suggestDemonym('Pinhal Fundo')).toBe('pinhalenses')
    expect(suggestDemonym('Clareira')).toBe('clareirenses')
    expect(suggestDemonym('Campo Largo')).toBe('campo-larguenses')
    expect(suggestDemonym('')).toBe('aldeões')
    expect(normalizeDemonym('  Valadarenses ', 'Valadares')).toBe('valadarenses')
    expect(normalizeDemonym('', 'Valadares')).toBe('valadarenses')
  })

  it('fundação guarda gentílico escolhido e usa-o na crónica', () => {
    const w = createInitialWorld({}, 42, new Date(2026, 11, 22), 'Valadares', {
      villageName: 'Valadares', demonym: 'valadarenses', biome: 'costa', difficulty: 'normal',
    })
    expect(w.villageProfile?.demonym).toBe('valadarenses')
    expect(demonymOf(w)).toBe('valadarenses')
    expect(w.diary[0]?.text).toContain('valadarenses')
  })

  it('sem gentílico no setup, sugere do nome', () => {
    const w = createInitialWorld({}, 7, new Date(2026, 11, 22), 'Alto da Serra', {
      villageName: 'Alto da Serra', biome: 'montanha', difficulty: 'normal',
    })
    expect(w.villageProfile?.demonym).toBe('serranos')
  })

  it('aldeia existente migra com gentílico sem perder progresso', () => {
    const w = createInitialWorld({}, 99, new Date(2026, 11, 22), 'Valadares')
    const before = w.residents.map((r) => [r.id, r.money])
    delete w.villageProfile!.demonym
    const migrated = migrateWorldState(structuredClone(w))
    expect(migrated.villageProfile?.demonym).toBe('valadarenses')
    expect(migrated.residents.map((r) => [r.id, r.money])).toEqual(before)
  })

  it('jornal e visitas mostram o gentílico', () => {
    const w = createInitialWorld({}, 5, new Date(2026, 11, 22), 'Valadares', {
      villageName: 'Valadares', demonym: 'valadarenses', biome: 'costa', difficulty: 'normal',
    })
    const edition = generateWeeklyNewspaper(w)
    expect(`${edition.leadBody} ${edition.economyNote}`).toContain('valadarense')
    for (const n of generateNeighborVillages()) {
      expect(n.demonym.length).toBeGreaterThan(3)
    }
    const snap = publicSnapshot(w as unknown as Record<string, unknown>)
    expect(snap.demonym).toBe('valadarenses')
  })
})
