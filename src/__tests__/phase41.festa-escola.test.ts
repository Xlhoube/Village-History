import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { decideNextAction } from '../agents/utility'
import { migrateWorldState } from '../engine/persistence'

// Silvio 22 dez: festas na Praça da Aldeia; só crianças vão à escola.
describe('festa na praça e escola só para crianças', () => {
  it('adulto/jovem ligado à escola não vai às aulas; criança e professor sim', () => {
    const world = createInitialWorld()
    world.clock.weekday = 2; world.clock.hour = 10
    const adult = world.residents.find((r) => r.lifeStage === 'adulto' && r.id !== 'res_9')!
    adult.workplaceServiceId = 'srv_escola'; adult.profession = 'Estudante'
    for (let i = 0; i < 30; i++) { decideNextAction(adult, world); expect(adult.locationId).not.toBe('escola') }
    const child = world.residents.find((r) => r.lifeStage === 'crianca')!
    let went = false
    for (let i = 0; i < 30 && !went; i++) { decideNextAction(child, world); went = child.locationId === 'escola' && child.currentAction.includes('aulas') }
    expect(went).toBe(true)
    const teacher = world.residents.find((r) => r.id === 'res_9')!
    let taught = false
    for (let i = 0; i < 30 && !taught; i++) { decideNextAction(teacher, world); taught = teacher.locationId === 'escola' }
    expect(taught).toBe(true)
  })

  it('migração desliga jovem/adulto da escola, mantém criança e professor', () => {
    const world = createInitialWorld()
    const adult = world.residents.find((r) => r.lifeStage === 'adulto' && r.id !== 'res_9')!
    adult.workplaceServiceId = 'srv_escola'; adult.profession = 'Estudante'
    const migrated = migrateWorldState(world as never)
    expect(migrated.residents.find((r) => r.id === adult.id)!.workplaceServiceId).toBeNull()
    expect(migrated.residents.find((r) => r.lifeStage === 'crianca')!.workplaceServiceId).toBe('srv_escola')
    expect(migrated.residents.find((r) => r.id === 'res_9')!.workplaceServiceId).toBe('srv_escola')
  })

  it('festa/feriado puxa habitantes para a Praça', () => {
    const world = createInitialWorld()
    world.clock.hour = 15; world.clock.activeHoliday = 'Festa de São João (Gaia)'; world.clock.holidayPostponed = false
    let praca = 0; const alive = world.residents.filter((r) => r.alive && r.lifeStage !== 'bebe')
    for (const r of alive) { r.isSick = false; decideNextAction(r, world); if (r.locationId === 'praca') praca++ }
    expect(praca).toBeGreaterThanOrEqual(Math.ceil(alive.length / 2))
  })
})
