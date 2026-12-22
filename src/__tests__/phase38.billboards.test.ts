import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { BILLBOARD_PANELS, adBoostFactor, ensureBillboards, stepBillboards } from '../engine/billboards'
import { migrateWorldState } from '../engine/persistence'

describe('billboards da Oficina Gráfica', () => {
  it('aldeia nova arranca com 3 painéis ocupados, slogans e preços', () => {
    const w = createInitialWorld({}, 7, new Date('2026-12-22T08:00:00'))
    expect(w.billboards).toHaveLength(3)
    expect(new Set(w.billboards!.map(b => b.panelId))).toEqual(new Set(BILLBOARD_PANELS.map(p => p.id)))
    for (const b of w.billboards!) {
      expect(b.slogan.length).toBeGreaterThan(5)
      expect(b.priceLabel.length).toBeGreaterThan(2)
      expect(b.endTick).toBeGreaterThan(w.clock.totalTicks)
    }
  })

  it('anunciante paga à gráfica, que consome papel; boost de procura ativo', () => {
    const w = createInitialWorld({}, 7, new Date('2026-12-22T08:00:00'))
    w.billboards = []
    const grafica = w.services.find(s => s.id === 'srv_grafica')!
    const cashBefore = grafica.cash, paperBefore = grafica.stock.papel.quantity
    const created = ensureBillboards(w)
    expect(created).toBe(3)
    expect(grafica.cash).toBeGreaterThan(cashBefore)
    expect(grafica.stock.papel.quantity).toBeLessThan(paperBefore)
    const advertised = w.billboards!.find(b => b.serviceId !== 'srv_grafica')!
    expect(adBoostFactor(w, advertised.serviceId)).toBeGreaterThan(1)
    expect(adBoostFactor(w, 'srv_escola')).toBe(1)
  })

  it('campanhas expiram, rodam de painel e são substituídas', () => {
    const w = createInitialWorld({}, 9, new Date('2026-12-22T08:00:00'))
    const panelsBefore = w.billboards!.map(b => `${b.serviceId}@${b.panelId}`)
    stepBillboards(w, true) // rotação diária
    const panelsAfter = w.billboards!.map(b => `${b.serviceId}@${b.panelId}`)
    expect(panelsAfter).not.toEqual(panelsBefore)
    stepTicks(w, 24 * 4)
    expect(w.billboards).toHaveLength(3)
    expect(w.billboards!.every(b => b.endTick > w.clock.totalTicks)).toBe(true)
  })

  it('campanha especial de turistas ocupa o painel da estação', () => {
    const w = createInitialWorld({}, 3, new Date('2026-07-15T08:00:00'))
    w.billboards = []
    w.activeEvents.push({ id:'ev_t', type:'turistas_verao', title:'Onda de turistas', description:'', startTick:w.clock.totalTicks, endTick:w.clock.totalTicks+72 } as never)
    ensureBillboards(w)
    const station = w.billboards!.find(b => b.panelId === 'estacao')!
    expect(station.special).toBe('turistas')
    expect(station.slogan).toContain('Valadares')
  })

  it('save antigo sem billboards migra e ganha painéis no passo seguinte', () => {
    const w = createInitialWorld({}, 5, new Date('2026-12-22T08:00:00'))
    const raw = JSON.parse(JSON.stringify(w)); delete raw.billboards
    const m = migrateWorldState(raw)
    expect(m.billboards).toEqual([])
    stepTicks(m, 1)
    expect(m.billboards).toHaveLength(3)
  })
})
