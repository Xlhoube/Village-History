import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { stepEconomy } from '../engine/economy'
import {
  productionMultiplier,
  serviceDemand,
  serviceProductionCapacity,
  stepStaffing,
} from '../engine/staffing'
import type { WorldState } from '../types/simulation'

/** Isola um serviço: os outros fecham para não roubarem candidatos. */
function isolate(state: WorldState, keepId: string) {
  for (const s of state.services) {
    if (s.id !== keepId) s.permanentlyClosed = true
  }
  return state.services.find((s) => s.id === keepId)!
}

/** Adulto desempregado disponível para contratar. */
function unemployed(state: WorldState, keepId: string, qualified: string[] = []) {
  const keep = state.services.find((x) => x.id === keepId)!
  const owners = new Set(state.services.map((x) => x.ownerId).filter(Boolean))
  const r = state.residents.find((x) => x.alive && x.id !== keep.ownerId && !owners.has(x.id) && x.age >= 18 && x.age < 60 && !x.isClergy)!
  for (const srv of state.services) srv.employeeIds = srv.employeeIds.filter((id) => id !== r.id)
  r.workplaceServiceId = null
  r.profession = 'Desempregado (à procura de trabalho)'
  r.isSick = false
  r.education = {
    stage: 'concluido', progress: 100,
    completedAreas: qualified as never[],
  }
  return r
}

describe('trabalhadores conforme a demanda vs produção', () => {
  it('demanda diária acima da capacidade contrata um desempregado', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 1, 9))
    const mercado = isolate(s, 'srv_mercado')
    mercado.employeeIds = []
    mercado.cash = 5000
    mercado.recentDays = [30, 32, 31].map((customers) => ({ revenue: 300, expenses: 80, customers }))
    const candidate = unemployed(s, 'srv_mercado', ['comercio'])

    const info = serviceDemand(s, mercado)
    expect(info.capacity).toBe(12) // só o dono
    expect(info.demand).toBeGreaterThan(info.capacity)
    expect(info.desiredStaff).toBeGreaterThan(info.staff)

    const events = stepStaffing(s, true)
    expect(events.some((e) => e.kind === 'contratacao' && e.residentId === candidate.id)).toBe(true)
    expect(mercado.employeeIds).toContain(candidate.id)
    expect(candidate.workplaceServiceId).toBe('srv_mercado')
    expect(s.diary.some((d) => d.title.includes('contratou'))).toBe(true)
    // Capacidade sobe com a contratação
    expect(serviceProductionCapacity(s, mercado)).toBe(24)
  })

  it('fila à porta maior do que a equipa despacha contrata no próprio dia', () => {
    const s = createInitialWorld({}, 7, new Date(2026, 5, 1, 10))
    const cafe = isolate(s, 'srv_cafe')
    cafe.isOpen = true
    cafe.cash = 5000
    cafe.recentDays = [{ revenue: 200, expenses: 60, customers: 10 }]
    const candidate = unemployed(s, 'srv_mercado', ['comercio'])
    // Fila: muita gente no café sem ser da equipa
    const staffIds = new Set([cafe.ownerId, ...cafe.employeeIds])
    let queued = 0
    for (const r of s.residents) {
      if (staffIds.has(r.id) || r.id === candidate.id) continue
      r.locationId = cafe.locationId
      queued++
      if (queued >= 10) break
    }
    expect(serviceDemand(s, cafe).queue).toBeGreaterThanOrEqual(10)

    const events = stepStaffing(s, false)
    expect(events.some((e) => e.kind === 'contratacao' && e.serviceId === 'srv_cafe')).toBe(true)
    expect(cafe.employeeIds).toContain(candidate.id)
  })

  it('excesso sustentado uma semana despede um trabalhador; antes disso não', () => {
    const s = createInitialWorld({}, 11, new Date(2026, 5, 1, 9))
    const mercado = isolate(s, 'srv_mercado')
    mercado.cash = 5000
    mercado.recentDays = [2, 3, 2].map((customers) => ({ revenue: 20, expenses: 50, customers }))
    // Equipa a mais: dono + 2 funcionários para ~2 clientes/dia
    const extras = s.residents
      .filter((r) => r.alive && r.id !== mercado.ownerId && r.age >= 18 && r.age < 60 && !r.isClergy)
      .slice(0, 2)
    mercado.employeeIds = extras.map((r) => r.id)
    for (const r of extras) r.workplaceServiceId = mercado.id

    for (let day = 0; day < 6; day++) {
      s.clock.totalTicks += 24
      expect(stepStaffing(s, true).filter((e) => e.kind === 'despedimento')).toHaveLength(0)
    }
    s.clock.totalTicks += 24
    const events = stepStaffing(s, true)
    const fired = events.find((e) => e.kind === 'despedimento')
    expect(fired).toBeTruthy()
    expect(mercado.employeeIds).toHaveLength(1)
    const out = s.residents.find((r) => r.id === fired!.residentId)!
    expect(out.workplaceServiceId).toBeNull()
    expect(out.profession).toMatch(/Desempregad/)
  })

  it('não despede abaixo da equipa mínima nem com demanda alta', () => {
    const s = createInitialWorld({}, 13, new Date(2026, 5, 1, 9))
    const padaria = isolate(s, 'srv_padaria') // dono + 1 = equipa mínima 2
    const helper = s.residents.find((r) => r.alive && r.id !== padaria.ownerId && r.age >= 18 && !r.isClergy)!
    padaria.employeeIds = [helper.id]
    helper.workplaceServiceId = padaria.id
    padaria.cash = 5000
    padaria.recentDays = [1, 1, 1].map((customers) => ({ revenue: 5, expenses: 40, customers }))
    for (let day = 0; day < 10; day++) {
      s.clock.totalTicks += 24
      stepStaffing(s, true)
    }
    expect(padaria.employeeIds).toHaveLength(1)
  })

  it('saúde só contrata qualificado', () => {
    const s = createInitialWorld({}, 17, new Date(2026, 5, 1, 9))
    const saude = isolate(s, 'srv_saude')
    saude.employeeIds = []
    saude.cash = 5000
    saude.recentDays = [20, 21, 20].map((customers) => ({ revenue: 0, expenses: 60, customers }))
    const unqualified = unemployed(s, 'srv_saude', [])
    // Nenhum outro desempregado qualificado disponível
    for (const r of s.residents) {
      if (r.id !== unqualified.id && !r.workplaceServiceId) r.age = 70
    }
    expect(stepStaffing(s, true).filter((e) => e.kind === 'contratacao')).toHaveLength(0)

    unqualified.education = { stage: 'concluido', progress: 100, completedAreas: ['saude'] }
    s.clock.totalTicks += 24
    const events = stepStaffing(s, true)
    expect(events.some((e) => e.kind === 'contratacao' && e.residentId === unqualified.id)).toBe(true)
  })

  it('mais trabalhadores produzem mais (padaria)', () => {
    expect(productionMultiplier(1)).toBe(1)
    expect(productionMultiplier(3)).toBeGreaterThan(1.5)

    const s = createInitialWorld({}, 19, new Date(2026, 5, 1, 10))
    s.clock.hour = 10
    s.clock.weekday = 1
    const padaria = s.services.find((x) => x.id === 'srv_padaria')!
    const extras = s.residents
      .filter((r) => r.alive && r.id !== padaria.ownerId && !padaria.employeeIds.includes(r.id) && r.age >= 18)
      .slice(0, 1)
    padaria.employeeIds = [...padaria.employeeIds, ...extras.map((r) => r.id)]
    for (const r of s.residents) { r.locationId = 'praca'; r.statusIcon = 'sleeping' }
    padaria.stock.farinha.quantity = 50
    padaria.stock.pao.quantity = 0
    stepEconomy(s, false)
    // Equipa de 3: fornada maior do que os 8 pães de uma equipa mínima
    expect(padaria.stock.pao.quantity).toBeGreaterThan(8)
  })
})
