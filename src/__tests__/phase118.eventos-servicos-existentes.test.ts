import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { eventPossible, stepEvents, triggerEvent } from '../engine/events'

// Silvio (23 dez): «apareceu uma greve no autocarro de Gaia e o autocarro
// de Gaia ainda nem sequer existe» — eventos só sobre serviços existentes.
const founding = (biome: 'costa' | 'floresta' = 'costa') =>
  createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Aldeia Nova', {
    villageName: 'Aldeia Nova', biome, demonym: 'aldeões',
  })

describe('eventos só para serviços existentes', () => {
  it('aldeia fundada sem autocarro: greve impossível e nunca dispara', () => {
    const s = founding()
    expect(s.services.some((sv) => sv.id === 'srv_autocarro')).toBe(false)
    expect(eventPossible(s, 'greve_autocarro')).toBe(false)
    expect(triggerEvent(s, 'greve_autocarro')).toBeNull()
    expect(s.activeEvents).toHaveLength(0)
    expect(s.diary.some((d) => /greve/i.test(d.title))).toBe(false)
  })

  it('greve fantasma já ativa num save antigo sai no próximo tick, sem anúncio', () => {
    const s = founding()
    s.activeEvents.push({
      id: 'evt_fantasma', type: 'greve_autocarro', title: 'Greve do autocarro para Gaia',
      description: 'fantasma', startTick: 0, durationTicks: 24, remainingTicks: 24,
      affectedServiceId: 'srv_autocarro',
    })
    stepEvents(s, false)
    expect(s.activeEvents).toHaveLength(0)
    expect(s.diary.some((d) => /greve/i.test(d.title))).toBe(false)
  })

  it('sem padaria/café/gráfica/luz não há avaria; sem pesca não há peixe escasso', () => {
    const s = founding()
    expect(eventPossible(s, 'avaria')).toBe(false)
    expect(triggerEvent(s, 'avaria')).toBeNull()
    expect(eventPossible(s, 'peixe_escasso')).toBe(false)
    expect(triggerEvent(s, 'peixe_escasso')).toBeNull()
  })

  it('fora da costa: sem peixe escasso, agitação marítima nem turistas de praia', () => {
    const s = founding('floresta')
    for (const t of ['peixe_escasso', 'temporal_maritimo', 'turistas_verao'] as const) {
      expect(eventPossible(s, t)).toBe(false)
      expect(triggerEvent(s, t)).toBeNull()
    }
  })

  it('com autocarro existente a greve acontece e usa o nome real do serviço', () => {
    const s = createInitialWorld({}, 7, new Date(2026, 5, 1, 9)) // clássica: tem autocarro
    const bus = s.services.find((sv) => sv.id === 'srv_autocarro')!
    expect(eventPossible(s, 'greve_autocarro')).toBe(true)
    const ev = triggerEvent(s, 'greve_autocarro')!
    expect(ev.title.toLowerCase()).toContain(bus.name.toLowerCase())
    expect(ev.affectedServiceId).toBe('srv_autocarro')
    // serviço encerrado de vez também não faz greve
    bus.permanentlyClosed = true
    s.activeEvents = []
    expect(eventPossible(s, 'greve_autocarro')).toBe(false)
    expect(triggerEvent(s, 'greve_autocarro')).toBeNull()
  })

  it('sorteio diário numa aldeia fundada nunca escolhe evento impossível', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = createInitialWorld({}, seed, new Date(2026, 11, 23, 9), 'Aldeia Nova', {
        villageName: 'Aldeia Nova', biome: 'costa', demonym: 'aldeões',
      })
      for (let day = 0; day < 60; day++) {
        s.activeEvents = []
        stepEvents(s, true)
        for (const ev of s.activeEvents) expect(eventPossible(s, ev.type)).toBe(true)
      }
    }
  })
})
