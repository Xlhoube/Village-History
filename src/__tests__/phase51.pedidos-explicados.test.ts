import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { stepDecisions, subsidyDiagnosis } from '../engine/decisions'
import { stepEconomy } from '../engine/economy'

describe('Pedidos à Junta explicam a causa com números', () => {
  it('subsídio da padaria: caixa, insolvência, clientes/receita, motivo e recusar', () => {
    const w = createInitialWorld({}, 51)
    const padaria = w.services.find((s) => s.type === 'padaria')!
    padaria.cash = 32
    padaria.insolvencyDays = 4
    padaria.recentDays = [
      { revenue: 18, expenses: 44, customers: 1 },
      { revenue: 22, expenses: 41, customers: 2 },
      { revenue: 15, expenses: 39, customers: 1 },
    ]
    padaria.totalCustomers = 120
    // Isola o pedido: sem pressão de casa/alojamento/serviço novo à frente
    w.visitors = []
    stepDecisions(w, true)
    const card = w.pendingDecision
    expect(card?.kind).toBe('subsidio_servico')
    expect(card!.body).toContain('Não é aleatório')
    expect(card!.body).toMatch(/Motivo provável/)
    const facts = (card!.facts ?? []).join(' | ')
    expect(facts).toContain('Caixa atual')
    expect(facts).toContain('32')
    expect(facts).toContain('Dias de insolvência acumulados: 4')
    expect(facts).toContain('Clientes: 4 em 3 dia(s)')
    expect(facts).toMatch(/receita/)
    expect(card!.rejectConsequence).toBeTruthy()
    expect(card!.consequence).toContain('282')
  })

  it('diagnóstico distingue custos acima da receita com clientes', () => {
    const w = createInitialWorld({}, 52)
    const cafe = w.services.find((s) => s.type === 'cafe')!
    cafe.cash = 40
    cafe.recentDays = [{ revenue: 60, expenses: 120, customers: 9 }, { revenue: 55, expenses: 110, customers: 8 }]
    const d = subsidyDiagnosis(w, cafe)
    expect(d.motive).toContain('custos acima da receita')
  })

  it('histórico de 7 dias é registado ao fechar o dia', () => {
    const w = createInitialWorld({}, 53)
    const padaria = w.services.find((s) => s.type === 'padaria')!
    padaria.dailyRevenue = 50; padaria.dailyExpenses = 30; padaria.todayCustomerIds = ['a', 'b', 'c']
    stepEconomy(w, true)
    expect(padaria.recentDays?.at(-1)).toEqual({ revenue: 50, expenses: 30, customers: 3 })
    expect(padaria.dailyRevenue).toBeLessThan(50) // reset + receita da hora
  })
})
