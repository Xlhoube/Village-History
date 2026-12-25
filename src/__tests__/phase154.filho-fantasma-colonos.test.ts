import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { addCustomResident } from '../engine/lifecycle'
import { migrateWorldState, repairPregnancyAndFamilyLinks } from '../engine/persistence'

describe('Fase 154 — colono adulto nunca vira filho fantasma de casal fundador', () => {
  it('remove relação fantasma res_6 (filha/filho) herdada de saves antigos quando chega colono de 26 anos', () => {
    const setup = { villageName: 'Valadares', biome: 'costa' as const, demonym: 'valadarenses' }
    const world = createInitialWorld({}, 42, new Date('2026-12-25T10:00:00Z'), 'Valadares', setup)
    const father = world.residents.find((r) => r.id === 'res_4')!
    const mother = world.residents.find((r) => r.id === 'res_5')!

    // Simula save antigo (pré-poda): res_4 e res_5 traziam relação para res_6 (filha)
    father.relationships['res_6'] = {
      targetId: 'res_6', friendship: 92, romance: 0, rivalry: 0, familyRole: 'filha', lastInteractionTick: 0,
    }
    mother.relationships['res_6'] = {
      targetId: 'res_6', friendship: 92, romance: 0, rivalry: 0, familyRole: 'filha', lastInteractionTick: 0,
    }

    // Chega novo colono adulto de 26 anos, que recebe id res_6
    const newcomer = addCustomResident(world, {
      firstName: 'Tiago', lastName: 'Almeida', gender: 'M', age: 26,
      profession: 'Colono', homeId: 'casa_2', workplaceServiceId: null,
      temperament: 'calmo', lifeGoal: 'Ajudar a aldeia',
    })
    expect(newcomer.id).toBe('res_6')

    const migrated = migrateWorldState(world)
    const f = migrated.residents.find((r) => r.id === 'res_4')!
    const m = migrated.residents.find((r) => r.id === 'res_5')!
    expect(f.childIds).not.toContain('res_6')
    expect(m.childIds).not.toContain('res_6')
    expect(f.relationships['res_6']).toBeUndefined()
    expect(m.relationships['res_6']).toBeUndefined()
  })

  it('remove ligação parentIds/childIds biologicamente impossível (diferença < 14 anos)', () => {
    const setup = { villageName: 'Valadares', biome: 'costa' as const, demonym: 'valadarenses' }
    const world = createInitialWorld({}, 42, new Date('2026-12-25T10:00:00Z'), 'Valadares', setup)
    const father = world.residents.find((r) => r.id === 'res_4')! // 34 anos
    const newcomer = addCustomResident(world, {
      firstName: 'Tiago', lastName: 'Almeida', gender: 'M', age: 26,
      profession: 'Colono', homeId: 'casa_2', workplaceServiceId: null,
      temperament: 'calmo', lifeGoal: 'Ajudar a aldeia',
    })
    father.childIds.push(newcomer.id)
    newcomer.parentIds.push(father.id)

    repairPregnancyAndFamilyLinks(world)
    expect(father.childIds).not.toContain(newcomer.id)
    expect(newcomer.parentIds).not.toContain(father.id)
  })
})
