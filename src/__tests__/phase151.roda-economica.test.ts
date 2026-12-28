import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { openNextBusiness } from '../engine/evolution'
import { getEconomicWheelSummary, stepEconomy } from '../engine/economy'
import { ensureGovernment } from '../engine/government'

function makeWorld(seed = 151) {
  return createInitialWorld({}, seed, new Date('2026-12-28T08:00:00'))
}

describe('Roda Económica', () => {
  it('identifica gargalos quando faltam Quinta Agrícola e Pecuária', () => {
    const w = makeWorld(151)
    const summary = getEconomicWheelSummary(w)
    expect(Object.keys(summary.sectors)).toEqual([
      'primario',
      'transformacao',
      'comercio',
      'habitantes',
      'junta',
    ])
    expect(summary.bottlenecks.some((b) => b.includes('Quinta Agrícola'))).toBe(true)
    expect(summary.bottlenecks.some((b) => b.includes('Quinta Pecuária'))).toBe(true)
  })

  it('regista fluxos entre sectores e roda para lastDayFlows no novo dia', () => {
    const w = makeWorld(152)
    const candidates = w.residents.filter((r) => r.alive && !r.emigrated && !w.services.some((s) => s.ownerId === r.id))
    const quinta = openNextBusiness(w, candidates[0], 'srv_quinta')!
    const pecuaria = openNextBusiness(w, candidates[1], 'srv_pecuaria')!
    const padaria = w.services.find((s) => s.id === 'srv_padaria')!
    const mercado = w.services.find((s) => s.id === 'srv_mercado')!

    quinta.isOpen = true
    quinta.openHour = 6
    quinta.closeHour = 20
    quinta.openDays = [0, 1, 2, 3, 4, 5, 6]
    pecuaria.isOpen = true
    pecuaria.openHour = 6
    pecuaria.closeHour = 20
    pecuaria.openDays = [0, 1, 2, 3, 4, 5, 6]
    padaria.cash = 500
    padaria.stock.farinha.quantity = 10
    mercado.cash = 500
    mercado.stock.mantimentos.quantity = 10

    w.clock.hour = 8
    stepEconomy(w, false)
    w.clock.hour = 16
    stepEconomy(w, false)

    const summaryToday = getEconomicWheelSummary(w)
    expect(summaryToday.totalVolume).toBeGreaterThan(0)
    expect(summaryToday.flows.some((f) => f.from === 'primario' && f.to === 'transformacao')).toBe(true)
    expect(summaryToday.flows.some((f) => f.from === 'primario' && f.to === 'comercio')).toBe(true)

    // Virar de dia com apoio social e salário pendente
    padaria.payrollDue = { [candidates[0].id]: 15 }
    ensureGovernment(w).budget = 500
    candidates[2].money = 10
    w.clock.day += 1
    w.clock.hour = 0
    stepEconomy(w, true)

    expect(w.economicWheel?.lastDayVolume).toBeGreaterThan(0)
    const afterRoll = getEconomicWheelSummary(w)
    expect(afterRoll.flows.some((f) => f.to === 'habitantes' && f.label === 'Salários')).toBe(true)
    expect(afterRoll.flows.some((f) => f.from === 'junta' && f.to === 'habitantes' && f.label === 'Apoio social')).toBe(true)
  })
})
