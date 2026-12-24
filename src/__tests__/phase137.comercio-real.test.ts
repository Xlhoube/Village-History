// Comércio só com produção e transporte reais: sem pescador não há
// peixe para exportar, sem estação não vai «de comboio», e o diário
// diz quem produziu.
import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import {
  applyIncomingExchange, applyOutgoingSent, planOutgoingExchanges,
  producerOf, realTransport, stepInterVillage,
} from '../engine/interactions'
import type { PartnerVillage } from '../types/simulation'

const partner: PartnerVillage = {
  id: 'aldeia_pedra_fria', name: 'Pedra Fria', biome: 'montanha',
  specialties: ['queijo', 'leite', 'lã'], lacks: ['peixe', 'marisco', 'cereais'],
  population: 11, real: true,
}

const founding = () => createInitialWorld({}, 42, new Date(2026, 11, 22), 'Valadares', {
  villageName: 'Valadares', biome: 'costa',
})

describe('phase137 comércio com produção/transporte reais', () => {
  it('aldeia de colonos sem pesca não produz nem exporta peixe', () => {
    const w = founding()
    expect(w.services.some((s) => s.id === 'srv_pesca')).toBe(false)
    expect(producerOf(w, 'peixe')).toBeNull()
    w.villageProfile!.resources.peixe = 200
    const drafts = planOutgoingExchanges(w, [partner])
    expect(drafts.some((d) => d.kind === 'comercio')).toBe(false)
    stepInterVillage(w, true)
    expect(w.villageProfile!.resources.peixe).toBeLessThan(200)
    // Rascunho velho também não sai.
    applyOutgoingSent(w, {
      id: 'velho', kind: 'comercio', fromVillageId: w.villageProfile!.id,
      fromVillageName: 'Valadares', fromBiome: 'costa',
      toVillageId: partner.id, toVillageName: 'Pedra Fria',
      good: 'peixe', quantity: 53, price: 229, transport: 'comboio',
    }, 'local_velho')
    expect(w.diary.some((d) => d.title.includes('Exportação'))).toBe(false)
  })

  it('sem estação nem autocarro, o transporte é carrinha pela estrada', () => {
    const w = founding()
    expect(realTransport(w, 'montanha')).toBe('carrinha')
    const classic = createInitialWorld(undefined, 42, new Date('2026-12-22T10:00:00Z'))
    expect(realTransport(classic, 'montanha')).toBe('comboio')
  })

  it('com pescador real exporta de carrinha e o diário diz quem pescou', () => {
    const w = founding()
    const fisher = w.residents[0]
    w.services.push({
      id: 'srv_pesca', name: 'Pesca do Zé Manel', type: 'pesca',
      locationId: 'pesca', ownerId: fisher.id, employeeIds: [],
      openHour: 6, closeHour: 13, openDays: [1, 2, 3, 4, 5, 6],
      isOpen: true, closedReason: null, stock: {}, cash: 500,
      hourlyWage: 0, serviceFee: 5.5, dailyRevenue: 0, dailyExpenses: 0,
      todayCustomerIds: [], totalCustomers: 0, insolvencyDays: 0,
      permanentlyClosed: false,
    } as never)
    expect(producerOf(w, 'peixe')?.workerNames).toContain(fisher.name)
    w.villageProfile!.resources.peixe = 200
    const trade = planOutgoingExchanges(w, [partner]).find((d) => d.kind === 'comercio')
    expect(trade?.transport).toBe('carrinha')
    expect(trade?.originName).toContain(fisher.name)
    applyOutgoingSent(w, trade!, 'local_teste')
    const entry = w.diary.find((d) => d.title.includes('Exportação'))
    expect(entry?.text).toContain(`pescado por ${fisher.name}`)
    expect(entry?.text).toContain('de carrinha pela estrada')
    expect(entry?.text).not.toContain('comboio')
  })

  it('importação «de comboio» sem estação cá chega de carrinha', () => {
    const w = founding()
    w.villageProfile!.resources.queijo = 0
    const verdict = applyIncomingExchange(w, {
      id: 'troca_sem_estacao', kind: 'comercio',
      fromVillageId: partner.id, fromVillageName: 'Pedra Fria',
      fromBiome: 'montanha', toVillageId: w.villageProfile!.id,
      toVillageName: 'Valadares', good: 'queijo', quantity: 20,
      price: 100, transport: 'comboio',
    })
    expect(verdict.accepted).toBe(true)
    const entry = w.diary.find((d) => d.title.includes('Importação'))
    expect(entry?.text).toContain('de carrinha pela estrada')
    expect(entry?.text).not.toContain('comboio')
  })
})
