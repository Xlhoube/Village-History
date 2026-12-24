import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createInitialWorld } from '../engine/simulation'
import { stepFounding } from '../engine/founding'
import { buildNewHouse, stepEvolution } from '../engine/evolution'
import { findAvailableHouseSlot } from '../world/locations'
import { migrateWorldState } from '../engine/persistence'
import { proposalOnCooldown, resolveDecision, stepDecisions } from '../engine/decisions'
import { ensureGovernment, interimPresidentIdOf, isInterimPresident, juntaPresident, juntaPresidentIdOf, presidentLabelOf, stepGovernmentSuccession } from '../engine/government'
import { stepEvents } from '../engine/events'
import { handleDeath, repairServiceOwners } from '../engine/lifecycle'
import { applyOutgoingSent } from '../engine/interactions'
import { spawnVisitor } from '../engine/visitors'
import { stepVillageProblems } from '../engine/problems'
import { eur } from '../format'

const setup = { villageName: 'Pinhal Novo', biome: 'floresta' as const, demonym: 'pinhalenses' }
const founding = (seed = 85) => createInitialWorld({}, seed, new Date('2026-12-22T09:00:00'), 'Pinhal Novo', setup)

describe('auditoria críticos 1) IDs duplicados de colonos + nome de casas', () => {
  it('contador = maior id: fundadores 1,2,4,5 e primeiros colonos sem duplicar', () => {
    const w = founding()
    expect(w.residents.map((r) => r.id).sort()).toEqual(['res_1', 'res_2', 'res_4', 'res_5'])
    expect(w.counters.resident).toBe(5)
    expect(w.counters.house).toBe(2)
    w.villageProfile!.founding!.nextArrivalTick = 0
    stepFounding(w, true)
    const ids = w.residents.map((r) => r.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(w.residents).toHaveLength(6)
    const newcomers = w.residents.filter((r) => !['res_1', 'res_2', 'res_4', 'res_5'].includes(r.id))
    expect(newcomers.map((r) => r.id).sort()).toEqual(['res_6', 'res_7'])
    expect(newcomers[0].partnerId).toBe(newcomers[1].id)
    expect(newcomers[1].partnerId).toBe(newcomers[0].id)
  })

  it('migração repara save duplicado, referências recíprocas e casa sem nome', () => {
    const w = founding()
    const raw = JSON.parse(JSON.stringify(w))
    // Save contaminado pelo bug antigo: colono novo nasceu res_5 outra vez.
    const dup = JSON.parse(JSON.stringify(raw.residents.find((r: { id: string }) => r.id === 'res_5')))
    dup.name = 'Novo Colono'; dup.firstName = 'Novo'; dup.lastName = 'Colono'
    dup.homeId = 'casa_1'; dup.partnerId = 'res_6'; dup.childIds = []
    const partner = JSON.parse(JSON.stringify(raw.residents.find((r: { id: string }) => r.id === 'res_2')))
    partner.id = 'res_6'; partner.name = 'Nova Colona'; partner.firstName = 'Nova'; partner.lastName = 'Colona'
    partner.homeId = 'casa_1'; partner.partnerId = 'res_5'; partner.childIds = []
    raw.residents.push(dup, partner)
    raw.counters.resident = 6
    delete raw.locations.find((l: { id: string }) => l.id === 'casa_2').name
    const m = migrateWorldState(raw)
    const ids = m.residents.map((r) => r.id)
    expect(new Set(ids).size).toBe(ids.length)
    const renumbered = m.residents.find((r) => r.name === 'Novo Colono')!
    expect(renumbered.id).toBe('res_7')
    expect(m.residents.find((r) => r.name === 'Nova Colona')!.partnerId).toBe('res_7')
    expect(m.counters.resident).toBeGreaterThanOrEqual(7)
    const casa1 = m.locations.find((l) => l.id === 'casa_1')!
    expect(casa1.residentIds).toContain('res_7')
    expect(casa1.residentIds).toContain('res_6')
    expect(casa1.residentIds!.filter((id) => id === 'res_5')).toHaveLength(0)
    const casa2 = m.locations.find((l) => l.id === 'casa_2')!
    expect(casa2.name).toBeTruthy()
    expect(casa2.name).not.toBe('undefined')
  })

  it('casa nova na fundação tem id seguinte e nome definido', () => {
    const w = founding()
    const slot = findAvailableHouseSlot(w.locations)!
    buildNewHouse(w, slot)
    const house = w.locations[w.locations.length - 1]
    expect(house.id).toBe('casa_3')
    expect(house.name).toBeTruthy()
    expect(house.name).not.toBe('undefined')
  })
})

describe('auditoria críticos 2) evolução não contorna a Junta na fundação', () => {
  it('stepEvolution não constrói casas nem abre serviços grátis em aldeia de colonos', () => {
    const w = founding()
    // Pressão máxima: casas cheias, muita gente com dinheiro.
    for (const h of w.locations.filter((l) => l.type === 'casa')) {
      h.capacity = 2
      h.residentIds = w.residents.filter((r) => r.homeId === h.id).map((r) => r.id)
    }
    while (w.residents.length < 18) {
      const clone = JSON.parse(JSON.stringify(w.residents[0]))
      clone.id = `extra_${w.residents.length}`; clone.money = 3000; clone.workplaceServiceId = null
      w.residents.push(clone)
    }
    for (const r of w.residents) r.money = 3000
    w.lastStatsDayKey = ''
    stepEvolution(w, true)
    expect(w.locations.filter((l) => l.type === 'casa')).toHaveLength(2)
    expect(w.services).toHaveLength(0)
  })
})

describe('auditoria críticos 3) propostas: essenciais, impagáveis, cooldown de tipo', () => {
  it('água essencial vem antes de casa cheia e de alojamento', () => {
    const w = founding()
    for (const h of w.locations.filter((l) => l.type === 'casa')) {
      h.residentIds = Array.from({ length: h.capacity }, (_, i) => `x${i}`)
    }
    spawnVisitor(w, 'comboio', 'turista')
    stepVillageProblems(w, true)
    stepDecisions(w, true)
    expect(w.pendingDecision?.businessId).toBe('srv_agua')
    expect(w.pendingDecision?.kind).toBe('novo_servico')
  })

  it('impagável não bloqueia: casa de 900€ salta e ajuda de 120€ nasce', () => {
    const w = createInitialWorld({}, 86, new Date('2026-12-22T09:00:00'))
    for (const h of w.locations.filter((l) => l.type === 'casa')) {
      h.residentIds = Array.from({ length: h.capacity }, (_, i) => `x${i}`)
    }
    w.services.forEach((s) => { s.cash = 999; s.insolvencyDays = 0 })
    w.residents.find((r) => r.age >= 18)!.money = 10
    ensureGovernment(w).budget = 200
    w.lastDecisionTick = -9999
    stepDecisions(w, true)
    expect(w.pendingDecision?.kind).toBe('ajuda_residente')
    expect(w.pendingDecision?.budgetCost).toBe(120)
  })

  it('pendente impagável é retirado e a fila anda no mesmo dia', () => {
    const w = createInitialWorld({}, 87, new Date('2026-12-22T09:00:00'))
    w.services.forEach((s) => { s.cash = 999; s.insolvencyDays = 0 })
    w.residents.find((r) => r.age >= 18)!.money = 10
    ensureGovernment(w).budget = 200
    w.pendingDecision = {
      id: 'gov_old', tick: w.clock.totalTicks, expiresTick: w.clock.totalTicks + 24 * 5, cost: 1,
      kind: 'nova_casa', title: 'Licença e apoio para uma nova casa', body: 'x',
      approveLabel: 'Autorizar', rejectLabel: 'Recusar', budgetCost: 900,
    }
    w.lastDecisionTick = -9999
    stepDecisions(w, true)
    expect(w.diary.some((d) => d.title.includes('a aguardar por falta de orçamento'))).toBe(true)
    expect(w.pendingDecision?.kind).toBe('ajuda_residente')
  })

  it('tipo rejeitado entra em cooldown e outro pedido nasce', () => {
    const w = createInitialWorld({}, 88, new Date('2026-12-22T09:00:00'))
    for (const h of w.locations.filter((l) => l.type === 'casa')) {
      h.residentIds = Array.from({ length: h.capacity }, (_, i) => `x${i}`)
    }
    w.services.forEach((s) => { s.cash = 999; s.insolvencyDays = 0 })
    const struggling = w.services.find((s) => !['escola', 'centro_saude', 'igreja'].includes(s.type))!
    struggling.cash = 10
    ensureGovernment(w).budget = 3000
    w.lastDecisionTick = -9999
    stepDecisions(w, true)
    expect(w.pendingDecision?.kind).toBe('nova_casa')
    expect(resolveDecision(w, false).ok).toBe(true)
    expect(proposalOnCooldown(w, 'nova_casa')).toBe(true)
    w.clock.totalTicks += 24 * 8 // passa o cooldown global semanal
    stepDecisions(w, true)
    expect(w.pendingDecision?.kind).toBe('subsidio_servico')
  })
})

describe('auditoria críticos 4) presidente interino ≠ eleito', () => {
  it('fundação em dezembro: interino separado, primeira eleição no outubro seguinte', () => {
    const w = founding()
    const oldest = [...w.residents].sort((a, b) => b.age - a.age)[0]
    expect(w.juntaPresidentId).toBeNull()
    expect(interimPresidentIdOf(w)).toBe(oldest.id)
    expect(juntaPresident(w)?.id).toBe(oldest.id)
    expect(w.juntaPresidentId).toBeNull() // ler presidente não o elege
    expect(ensureGovernment(w).interimPresidentId).toBe(oldest.id)
    expect(ensureGovernment(w).presidentElectedYear).toBeNull()
    expect(ensureGovernment(w).nextElectionYear).toBe(2027)
    expect(isInterimPresident(w, oldest.id)).toBe(true)
    expect(presidentLabelOf(w)).toContain('interino')
  })

  it('eleição de outubro elege a sério e marca a próxima daqui a 4 anos', () => {
    const w = founding()
    w.clock.year = 2027; w.clock.month = 10; w.clock.day = 12
    stepEvents(w, true)
    expect(w.juntaPresidentId).toBeTruthy()
    expect(ensureGovernment(w).presidentElectedYear).toBe(2027)
    expect(ensureGovernment(w).nextElectionYear).toBe(2031)
    expect(ensureGovernment(w).interimPresidentId).toBeNull()
    expect(isInterimPresident(w)).toBe(false)
    expect(juntaPresidentIdOf(w)).toBe(w.juntaPresidentId)
  })

  it('sucessão diária: eleito emigra, interino assume e eleição fica marcada', () => {
    const w = founding()
    w.clock.year = 2027; w.clock.month = 10; w.clock.day = 12
    stepEvents(w, true)
    const elected = w.residents.find((r) => r.id === w.juntaPresidentId)!
    elected.emigrated = true
    w.clock.month = 11
    stepGovernmentSuccession(w, true)
    expect(w.juntaPresidentId).toBeNull()
    expect(ensureGovernment(w).presidentElectedYear).toBeNull()
    expect(ensureGovernment(w).nextElectionYear).toBe(2028)
    const interim = juntaPresident(w)!
    expect(interim.id).not.toBe(elected.id)
    expect(ensureGovernment(w).interimPresidentId).toBe(interim.id)
    expect(w.diary.some((d) => d.title.includes('Sucessão na Junta'))).toBe(true)
  })

  it('migração: interino carimbado em save antigo não conta como eleito', () => {
    const w = founding()
    const raw = JSON.parse(JSON.stringify(w))
    const oldest = [...raw.residents].sort((a: { age: number }, b: { age: number }) => b.age - a.age)[0]
    raw.juntaPresidentId = oldest.id // bug antigo
    delete raw.government.interimPresidentId
    delete raw.government.presidentElectedYear
    delete raw.government.nextElectionYear
    const m = migrateWorldState(raw)
    expect(m.juntaPresidentId).toBeNull()
    expect(m.government?.interimPresidentId).toBe(oldest.id)
    expect(m.government?.nextElectionYear).toBe(2027)
  })
})

describe('auditoria críticos 5) emigração/morte limpam dono, funcionário e casa', () => {
  function ownerAndEmployee() {
    const w = createInitialWorld({}, 89, new Date('2026-12-22T09:00:00'))
    const srv = w.services.find((s) => s.ownerId && !['escola', 'igreja'].includes(s.type))!
    const owner = w.residents.find((r) => r.id === srv.ownerId)!
    const employee = w.residents.find((r) => r.id !== owner.id && r.age >= 18 && r.age < 60 && !r.isClergy
      && !w.services.some((s) => s.ownerId === r.id))!
    employee.workplaceServiceId = srv.id
    employee.skillLevel = 100
    // Isolar o funcionário como único sucessor elegível (formado da
    // área também serviria; aqui testa-se a sucessão pela equipa).
    for (const r of w.residents) {
      if (r.id !== owner.id && r.id !== employee.id) r.age = 70
    }
    srv.employeeIds = [employee.id]
    return { w, srv, owner, employee }
  }

  it('emigrar limpa casa/funcionário e o funcionário sucede como dono', () => {
    const { w, srv, owner, employee } = ownerAndEmployee()
    const home = w.locations.find((l) => l.id === owner.homeId)!
    expect(home.residentIds).toContain(owner.id)
    applyOutgoingSent(w, {
      id: 'x1', kind: 'migracao', fromVillageId: 'a', fromVillageName: w.villageName, fromBiome: 'costa',
      toVillageId: 'b', toVillageName: 'Outra Aldeia', resident: JSON.parse(JSON.stringify(owner)),
    }, 'local_x1')
    expect(owner.emigrated).toBe(true)
    expect(owner.workplaceServiceId).toBeNull()
    expect(home.residentIds).not.toContain(owner.id)
    expect(w.services.every((s) => !s.employeeIds.includes(owner.id))).toBe(true)
    expect(srv.ownerId).toBe(employee.id)
    expect(employee.workplaceServiceId).toBe(srv.id)
    expect(srv.employeeIds).not.toContain(employee.id)
  })

  it('morte do dono tem sucessão e sai de casa/equipa', () => {
    const { w, srv, owner, employee } = ownerAndEmployee()
    handleDeath(w, owner, 'causas naturais')
    expect(srv.ownerId).toBe(employee.id)
    expect(employee.workplaceServiceId).toBe(srv.id)
    expect(w.locations.every((l) => !(l.residentIds ?? []).includes(owner.id))).toBe(true)
    expect(w.services.every((s) => !s.employeeIds.includes(owner.id))).toBe(true)
  })

  it('reparação diária resolve dono emigrado e funcionário morto de save antigo', () => {
    const { w, srv, owner, employee } = ownerAndEmployee()
    owner.emigrated = true // save antigo: ficou dono fantasma
    const dead = w.residents.find((r) => r.id !== owner.id && r.id !== employee.id)!
    dead.alive = false
    srv.employeeIds = [employee.id, dead.id]
    repairServiceOwners(w)
    expect(srv.ownerId).toBe(employee.id)
    expect(srv.employeeIds).not.toContain(dead.id)
    expect(w.locations.every((l) => !(l.residentIds ?? []).includes(owner.id))).toBe(true)
    expect(w.locations.every((l) => !(l.residentIds ?? []).includes(dead.id))).toBe(true)
  })
})

describe('auditoria críticos 6) dinheiro formatado pt-PT', () => {
  it('eur: vírgula decimal, milhares agrupados, sem -0 nem float cru', () => {
    expect(eur(2.5)).toBe('2,50€')
    expect(eur(1234.567)).toBe('1234,57€')
    expect(eur(12345.6)).toContain('345,60€')
    expect(eur(12345.6)).not.toContain('.')
    expect(eur(-0.001)).toBe('0€')
    expect(eur(900)).toBe('900€')
  })

  it('diário da Junta e UI usam eur() para orçamento float', () => {
    const w = founding()
    ensureGovernment(w).budget = 1234.56
    stepDecisions(w, true)
    const entry = w.diary.find((d) => d.title.startsWith('Pedido à Junta'))!
    expect(entry.text).toContain('400€')
    expect(entry.text).not.toMatch(/\d+\.\d+€/)
    for (const f of ['src/components/TopBar.tsx', 'src/App.tsx']) {
      const src = readFileSync(f, 'utf8')
      expect(src, f).toContain('eur(world.government?.budget')
      expect(src, f).not.toContain('${world.government?.budget')
      expect(src, f).not.toContain('{world.government?.budget ?? 0}€')
    }
  })
})
