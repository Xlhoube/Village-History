import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { migrateWorldState } from '../engine/persistence'
import { ensureEducation, enrolInCourse, findSuccessor, isStudent, stepEducation } from '../engine/education'
import { decideNextAction } from '../agents/utility'
import { nextBusinessAvailable } from '../engine/evolution'
import { stepDecisions, resolveDecision } from '../engine/decisions'

// Silvio 22 dez: 13 anos a trabalhar é cedo — percurso académico completo,
// formandos substituem profissionais e desbloqueiam ofícios novos.
describe('percurso académico completo', () => {
  it('crianças no básico, jovens 13-18 em curso e nunca empregados tempo inteiro', () => {
    const world = createInitialWorld()
    const young = world.residents.find((r) => r.age >= 24 && r.workplaceServiceId && r.id !== 'res_9')!
    young.age = 15; young.lifeStage = 'jovem'; Reflect.set(young, 'education', undefined)
    const srv = world.services.find((s) => s.id === young.workplaceServiceId)!
    if (!srv.employeeIds.includes(young.id)) srv.employeeIds.push(young.id)
    ensureEducation(world)
    expect(isStudent(young)).toBe(true)
    expect(young.education?.courseArea ?? '').not.toBe('')
    expect(young.workplaceServiceId).toBe('srv_escola')
    expect(world.services.every((s) => s.id === 'srv_escola' || !s.employeeIds.includes(young.id))).toBe(true)
    const child = world.residents.find((r) => r.lifeStage === 'crianca')!
    expect(child.education?.stage).toBe('basico')
    // Em horário letivo vai às aulas do curso, não trabalhar.
    world.clock.weekday = 2; world.clock.hour = 10; young.isSick = false
    let inClass = false
    for (let i = 0; i < 40 && !inClass; i++) {
      decideNextAction(young, world)
      inClass = young.locationId === 'escola' && young.currentAction.includes('aulas')
      expect(young.statusIcon).not.toBe('working')
    }
    expect(inClass).toBe(true)
  })

  it('migração de save antigo: jovem trabalhador volta a estudante, adulto fica qualificado', () => {
    const world = createInitialWorld()
    const young = world.residents.find((r) => r.age >= 24 && r.id !== 'res_9')!
    young.age = 16; young.lifeStage = 'jovem'; Reflect.set(young, 'education', undefined)
    young.workplaceServiceId = 'srv_cafe'; young.profession = 'Colaborador (Café Atlântico)'
    const migrated = migrateWorldState(world as never)
    const mYoung = migrated.residents.find((r) => r.id === young.id)!
    expect(isStudent(mYoung)).toBe(true)
    expect(mYoung.workplaceServiceId).toBe('srv_escola')
    const teacher = migrated.residents.find((r) => r.id === 'res_9')!
    expect(teacher.education?.completedAreas).toContain('educacao')
    expect(teacher.workplaceServiceId).toBe('srv_escola')
  })

  it('concluir o curso aos 18 qualifica, sobe competência e coloca na área', () => {
    const world = createInitialWorld()
    const r = world.residents.find((x) => x.age >= 24 && x.id !== 'res_9')!
    r.age = 18; r.lifeStage = 'jovem'; Reflect.set(r, 'education', undefined); r.skillLevel = 20
    enrolInCourse(world, r, false)
    r.education!.courseArea = 'saude' as never
    r.education!.courseName = 'Curso de Saúde e Cuidados'
    r.education!.progress = 99.9
    stepEducation(world, true)
    // progresso diário pode não fechar num dia: força o fecho
    if (isStudent(r)) { r.education!.progress = 100; stepEducation(world, true) }
    expect(r.education?.stage ?? '').toBe('concluido')
    expect(r.education?.completedAreas ?? []).toContain('saude')
    expect(r.skillLevel!).toBeGreaterThanOrEqual(50)
    expect(r.workplaceServiceId).toBe('srv_saude')
    expect(world.diary.some((d) => d.title.includes('concluiu'))).toBe(true)
  })

  it('formado substitui dono reformado/falecido na sua área', () => {
    const world = createInitialWorld()
    const cafe = world.services.find((s) => s.id === 'srv_cafe')!
    const graduate = world.residents.find((r) => r.age >= 24 && r.id !== cafe.ownerId && r.id !== 'res_9')!
    graduate.workplaceServiceId = null
    graduate.education = { stage: 'concluido', progress: 100, completedAreas: ['comercio'], qualification: 'Comerciante' }
    const successor = findSuccessor(world, cafe, cafe.ownerId!)
    expect(successor).toBeTruthy()
    expect(successor!.education?.completedAreas).toContain('comercio')
    cafe.ownerId = null
    stepEducation(world, true)
    expect(cafe.ownerId).toBe(successor!.id)
    expect(successor!.profession).toContain('Responsável')
  })

  it('ofício novo desbloqueia por área e a Junta pode aprovar a abertura', () => {
    const world = createInitialWorld()
    expect(nextBusinessAvailable(world, 'saude')?.name).toContain('Farmácia')
    expect(nextBusinessAvailable(world, 'construcao')?.name).toContain('Carpintaria')
    // Formada em saúde sem colocação propõe a farmácia à Junta.
    const founder = world.residents.find((r) => r.age >= 24 && r.age <= 40 && r.id !== 'res_9')!
    for (const s of world.services) {
      s.employeeIds = s.employeeIds.filter((id) => id !== founder.id)
      if (s.ownerId === founder.id) s.ownerId = null
    }
    founder.workplaceServiceId = null; founder.money = 300
    founder.education = { stage: 'concluido', progress: 100, completedAreas: ['saude'], qualification: 'Enfermeira' }
    founder.profession = 'Enfermeira (à procura de colocação)'
    Reflect.set(world, 'pendingDecision', null)
    world.lastDecisionTick = -99999
    world.config.destinyCooldownDisabled = true
    // Sem pressão habitacional a tapar o pedido de serviço.
    for (const l of world.locations) if (l.type === 'casa') l.capacity = 20
    stepDecisions(world, true)
    expect(world.pendingDecision?.kind).toBe('novo_servico')
    expect(world.pendingDecision?.businessId).toBe('srv_farmacia')
    const res = resolveDecision(world, true)
    expect(res.ok).toBe(true)
    expect(world.services.some((s) => s.id === 'srv_farmacia' && s.ownerId === founder.id)).toBe(true)
  })

  it('simulação longa: ninguém com 13-18 trabalha tempo inteiro', () => {
    const world = createInitialWorld()
    stepTicks(world, 24 * 400)
    for (const r of world.residents) {
      if (!r.alive || r.emigrated || r.age < 13 || r.age > 18) continue
      // Aos 18, já formado, pode estar colocado num ofício.
      if (r.education?.stage === 'concluido') continue
      expect(isStudent(r)).toBe(true)
      expect(r.workplaceServiceId).toBe('srv_escola')
    }
  }, 60000)
})
