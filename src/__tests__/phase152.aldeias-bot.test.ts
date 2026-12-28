import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { generateNeighborVillages } from '../engine/neighbors'
import { GOODS, knownPartners, producerOf, setRealPartners } from '../engine/interactions'
import { openNextBusiness } from '../engine/evolution'

describe('Aldeias bot dinâmicas e integração inter-aldeias', () => {
  it('gera 8 aldeias bot com fingerprints únicos e 4 biomas', () => {
    const bots = generateNeighborVillages()
    expect(bots.length).toBe(8)
    expect(new Set(bots.map((b) => b.layoutFingerprint)).size).toBe(8)
    expect(new Set(bots.map((b) => b.biome)).size).toBe(4)
    expect(bots.some((b) => b.name === 'Vale do Trigo')).toBe(true)
    expect(bots.some((b) => b.name === 'Prado das Ovelhas')).toBe(true)
    expect(bots.some((b) => b.name === 'Ribeira Nova')).toBe(true)
    expect(bots.some((b) => b.name === 'Porto Seguro')).toBe(true)
  })

  it('sincroniza relógio, fase do dia e geração das aldeias bot', () => {
    const bots = generateNeighborVillages(undefined, { year: 2028, month: 4, day: 12, hour: 17 })
    for (const b of bots) {
      expect(b.hour).toBe(17)
      expect(b.phase).toBe('tarde')
      expect(b.generation).toBe('Ano 2028, dia 12')
    }
  })

  it('knownPartners completa com aldeias bot quando há menos de 4 parceiras reais', () => {
    const w = createInitialWorld({}, 152, new Date('2026-12-28T08:00:00'))
    setRealPartners(w, [
      { id: 'real_1', name: 'Aldeia Real', biome: 'costa', specialties: ['peixe'], lacks: ['cereais'], population: 20, real: true },
    ])
    const partners = knownPartners(w)
    expect(partners.some((p) => p.id === 'real_1')).toBe(true)
    expect(partners.length).toBeGreaterThanOrEqual(6)
    expect(partners.some((p) => !p.real)).toBe(true)
  })

  it('deduplica várias aldeias Valadares reais e completa com bots', () => {
    const w = createInitialWorld({}, 154, new Date('2026-12-28T08:00:00'))
    setRealPartners(w, [
      { id: 'v1', name: 'Valadares', biome: 'costa', specialties: ['peixe'], lacks: ['cereais'], population: 12, real: true },
      { id: 'v2', name: 'Valadares', biome: 'costa', specialties: ['peixe'], lacks: ['cereais'], population: 25, real: true },
      { id: 'v3', name: 'Valadares', biome: 'costa', specialties: ['peixe'], lacks: ['cereais'], population: 18, real: true },
    ])
    const partners = knownPartners(w)
    const valadares = partners.filter((p) => p.name === 'Valadares' && p.biome === 'costa')
    expect(valadares.length).toBe(1)
    expect(valadares[0].id).toBe('v2')
    expect(partners.some((p) => !p.real)).toBe(true)
  })

  it('producerOf reconhece Quinta Agrícola e Quinta Pecuária para exportações', () => {
    const w = createInitialWorld({}, 153, new Date('2026-12-28T08:00:00'))
    const candidates = w.residents.filter((r) => r.alive && !r.emigrated && !w.services.some((s) => s.ownerId === r.id))
    openNextBusiness(w, candidates[0], 'srv_quinta')
    openNextBusiness(w, candidates[1], 'srv_pecuaria')
    expect(GOODS.frutas).toBeTruthy()
    expect(GOODS.ovos).toBeTruthy()
    expect(producerOf(w, 'cereais')?.serviceId).toBe('srv_quinta')
    expect(producerOf(w, 'frutas')?.serviceId).toBe('srv_quinta')
    expect(producerOf(w, 'hortícolas')?.serviceId).toBe('srv_quinta')
    expect(producerOf(w, 'leite')?.serviceId).toBe('srv_pecuaria')
    expect(producerOf(w, 'lã')?.serviceId).toBe('srv_pecuaria')
    expect(producerOf(w, 'ovos')?.serviceId).toBe('srv_pecuaria')
  })
})
