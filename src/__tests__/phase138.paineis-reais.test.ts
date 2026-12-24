import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { availableBillboardPanels, ensureBillboards } from '../engine/billboards'
import type { WorldState } from '../types/simulation'

function classic(): WorldState {
  return createInitialWorld({}, 7, new Date('2026-12-22T08:00:00'))
}

describe('painéis só onde o sítio e a gráfica existem', () => {
  it('sem Oficina Gráfica não há painéis nem diário a creditá-la', () => {
    const w = classic()
    w.services = w.services.filter((s) => ['srv_mercado', 'srv_padaria'].includes(s.id))
    w.billboards = []
    const diaryBefore = w.diary.length
    expect(ensureBillboards(w)).toBe(0)
    expect(w.billboards).toEqual([])
    expect(w.diary).toHaveLength(diaryBefore)
  })

  it('sem estação nem paragem, só o painel do passeio marítimo — sem duplicados', () => {
    const w = classic()
    w.locations = w.locations.filter((l) => !['estacao_comboio', 'paragem_autocarro'].includes(l.id))
    w.services = w.services.filter((s) => ['srv_mercado', 'srv_padaria', 'srv_grafica'].includes(s.id))
    w.billboards = []
    expect(availableBillboardPanels(w).map((p) => p.id)).toEqual(['praia'])
    expect(ensureBillboards(w)).toBe(1)
    expect(w.billboards).toHaveLength(1)
    const entry = w.diary.find((d) => d.title.includes('painéis publicitários'))!
    expect(entry).toBeTruthy()
    expect(entry.text).toContain('passeio marítimo')
    expect(entry.text).not.toContain('estação')
    expect(entry.text).not.toContain('estrada')
    // o anunciante aparece uma única vez no texto
    expect(entry.text.split(w.billboards![0].serviceName)).toHaveLength(2)
  })

  it('campanhas fantasma/duplicadas de saves antigos são retiradas', () => {
    const w = classic()
    w.locations = w.locations.filter((l) => !['estacao_comboio', 'paragem_autocarro'].includes(l.id))
    const tick = w.clock.totalTicks
    const mk = (serviceId: string, serviceName: string, panelId: string) => ({
      id: `bb_${serviceId}_${panelId}`, serviceId, serviceName, slogan: 'x', priceLabel: 'y',
      color: '#000', panelId, startTick: tick, endTick: tick + 72, cost: 45,
    })
    w.billboards = [
      mk('srv_mercado', 'Mercado da Aldeia', 'praia'),
      mk('srv_mercado', 'Mercado da Aldeia', 'estacao'),
      mk('srv_padaria', 'Padaria do Largo', 'estrada'),
    ] as never
    ensureBillboards(w)
    const boards = w.billboards as { serviceId: string; panelId: string }[]
    expect(boards.map((b) => `${b.serviceId}@${b.panelId}`)).toEqual(['srv_mercado@praia'])
  })

  it('fundação pequena na costa ainda não tem passeio marítimo nem painéis', () => {
    const setup = { villageName: 'Maré Nova', biome: 'costa' as const, demonym: 'marenovenses' }
    const w = createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Maré Nova', setup)
    const ref = classic()
    w.services = ref.services.filter((s) => ['srv_mercado', 'srv_grafica'].includes(s.id))
    w.locations.push(...ref.locations.filter((l) => ['mercado', 'oficina_grafica'].includes(l.id)))
    w.billboards = []
    expect(availableBillboardPanels(w)).toEqual([])
    expect(ensureBillboards(w)).toBe(0)
    expect(w.billboards).toEqual([])
  })

  it('aldeia clássica completa mantém os 3 painéis, serviços distintos', () => {
    const w = classic()
    w.billboards = []
    expect(ensureBillboards(w)).toBe(3)
    expect(new Set(w.billboards!.map((b) => b.serviceId)).size).toBe(3)
    expect(new Set(w.billboards!.map((b) => b.panelId))).toEqual(new Set(['praia', 'estacao', 'estrada']))
  })
})
