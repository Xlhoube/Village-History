import { describe, expect, it } from 'vitest'
import { createInitialClock } from '../engine/clock'
import { createInitialWeather } from '../engine/weather'
import { createInitialLocations } from '../world/locations'
import { DEFAULT_CONFIG, MAP_HEIGHT, MAP_WIDTH } from '../engine/config'
import { createInitialResidents } from '../agents/initialResidents'
import { createInitialServices } from '../world/services'
import { createRumor, generateContextualDialogue } from '../agents/dialogue'
import { adjustRelationship } from '../agents/relationships'
import { triggerEvent } from '../engine/events'
import { stepEconomy } from '../engine/economy'
import type { WorldState } from '../types/simulation'

function makeSocialState(): WorldState {
  const clock = createInitialClock()
  clock.hour = 14
  const weather = createInitialWeather(clock)
  const { locations, edges } = createInitialLocations()
  const residents = createInitialResidents(locations, clock.year, 14)
  const services = createInitialServices(residents)
  return {
    version: 2,
    villageName: 'Valadares',
    seed: 7,
    rngState: 7,
    config: { ...DEFAULT_CONFIG, rumorDistortionChance: 1.0 },
    isPaused: false,
    speed: 1,
    lastRealTimestampMs: 0,
    clock,
    weather,
    mapWidth: MAP_WIDTH,
    mapHeight: MAP_HEIGHT,
    locations,
    edges,
    services,
    residents,
    visitors: [],
    activeDialogues: [],
    rumors: [],
    activeEvents: [],
    diary: [],
    dailySummaries: [],
    newspapers: [],
    photos: [],
    destiny: { points: 2, maxPoints: 3, lastRegenRealMs: 0, cooldownUntilRealMs: 0, totalInterventions: 0 },
    statsHistory: [],
    juntaPresidentId: null,
    counters: { diary: 0, memory: 0, dialogue: 0, rumor: 0, event: 0, house: 7, resident: 14, service: 9, summary: 0, newspaper: 0, photo: 0, visitor: 0 },
    todayCashCirculation: 0,
    lastStatsDayKey: '',
    recentNews: ['O mar amanheceu sereno'],
  }
}

describe('Fase 4 — Diálogos Contextuais, Relações, Rumores e Eventos', () => {
  it('propaga rumores e distorce o texto quando rumorDistortionChance = 1', () => {
    const state = makeSocialState()
    const a = state.residents.find((r) => r.firstName === 'António')!
    const b = state.residents.find((r) => r.firstName === 'Dona Lurdes')!
    const rumor = createRumor(state, 'O Zé Manel pescou um robalo gigante.', a.id, 'res_1', 6)

    // Forçar cenário de rumor repetindo até sair (sempre que a tem rumor que b desconhece)
    let spread = false
    for (let i = 0; i < 15; i++) {
      const dlg = generateContextualDialogue(state, a, b, 'cafe')
      if (dlg.topic === 'Rumor da aldeia') {
        spread = true
        break
      }
      b.knownRumorIds = []
    }
    expect(spread).toBe(true)
    expect(rumor.distortionLevel).toBeGreaterThanOrEqual(1)
    expect(rumor.currentText).not.toBe(rumor.originalText)
  })

  it('celebra casamento quando romance atinge nível elevado', () => {
    const state = makeSocialState()
    const tiago = state.residents.find((r) => r.firstName === 'Tiago')!
    const sofia = state.residents.find((r) => r.firstName === 'Dr.ª Sofia')!
    adjustRelationship(tiago, sofia, 10, { friendship: 60, romance: 82 })

    const dlg = generateContextualDialogue(state, tiago, sofia, 'praia')
    expect(dlg.topic).toBe('Pedido de casamento')
    expect(tiago.isMarried).toBe(true)
    expect(sofia.partnerId).toBe(tiago.id)
    expect(state.diary.some((d) => d.category === 'casamento')).toBe(true)
  })

  it('greve do autocarro fecha o serviço e eleições elegem presidente da junta', () => {
    const state = makeSocialState()
    triggerEvent(state, 'greve_autocarro')
    stepEconomy(state, false)
    const bus = state.services.find((s) => s.id === 'srv_autocarro')!
    expect(bus.isOpen).toBe(false)
    expect(bus.closedReason).toContain('Greve')

    triggerEvent(state, 'eleicoes_junta')
    expect(state.juntaPresidentId).not.toBeNull()
    expect(state.diary.some((d) => d.isMilestone && d.title.includes('Eleições'))).toBe(true)
  })
})
