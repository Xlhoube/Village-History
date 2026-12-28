import { describe, expect, it } from 'vitest'
import { areaNeed } from '../engine/education'
import { biomeAdaptedBusiness, NEW_BUSINESSES, prioritizedBusinessesFor } from '../engine/evolution'
import { createInitialWorld } from '../engine/simulation'
import type { BiomeId } from '../types/simulation'

function makeBiomeWorld(biome: BiomeId, seed = 101) {
  const world = createInitialWorld({}, seed)
  world.config.biome = biome
  if (world.villageProfile) {
    world.villageProfile.biome = biome
    world.villageProfile.layoutSeed = seed
  }
  world.services = []
  world.visitors = []
  // Ensure no children or sick residents by default for clean baseline
  world.residents = world.residents.map((r) => ({ ...r, age: Math.max(25, r.age), isSick: false }))
  return world
}

describe('village evolution diversity', () => {
  it('produces distinct top business priorities across biomes', () => {
    const tops = (['costa', 'montanha', 'planicie', 'floresta'] as BiomeId[]).map((b) => {
      const w = makeBiomeWorld(b, 100) // fixed seed => same vocation
      return prioritizedBusinessesFor(w)[0]?.id
    })
    expect(new Set(tops).size).toBeGreaterThanOrEqual(3)
  })

  it('adapts coastal business names and locations for mountain villages', () => {
    const gelataria = biomeAdaptedBusiness(NEW_BUSINESSES.find((b) => b.id === 'srv_gelataria')!, 'montanha')
    const peixaria = biomeAdaptedBusiness(NEW_BUSINESSES.find((b) => b.id === 'srv_peixaria')!, 'montanha')
    const pensao = biomeAdaptedBusiness(NEW_BUSINESSES.find((b) => b.id === 'srv_pensao')!, 'montanha')

    expect(gelataria.name).toBe('Gelataria do Largo')
    expect(gelataria.locationId).toBe('praca')
    expect(peixaria.name).toBe('Queijaria da Serra')
    expect(pensao.name).toBe('Estalagem da Serra')

    const mountainList = prioritizedBusinessesFor(makeBiomeWorld('montanha', 100))
    expect(mountainList.some((b) => b.name === 'Gelataria da Praia')).toBe(false)
    expect(mountainList.some((b) => b.name === 'Peixaria do Cais')).toBe(false)
  })

  it('boosts school and daycare priority when living children are present', () => {
    const withoutKids = makeBiomeWorld('planicie', 100)
    const beforeRank = prioritizedBusinessesFor(withoutKids).findIndex((b) => b.id === 'srv_escola')

    const withKids = makeBiomeWorld('planicie', 100)
    withKids.residents.push({
      ...withKids.residents[0],
      id: 'res_child_test',
      age: 7,
      alive: true,
      emigrated: false,
    })
    const afterRank = prioritizedBusinessesFor(withKids).findIndex((b) => b.id === 'srv_escola')

    expect(afterRank).toBeGreaterThanOrEqual(0)
    expect(afterRank).toBeLessThan(beforeRank)
  })

  it('boosts pharmacy priority and health education need when pharmacy problem is active', () => {
    const base = makeBiomeWorld('planicie', 100)
    base.villageProblems = []
    const baseFarmaciaRank = prioritizedBusinessesFor(base).findIndex((b) => b.id === 'srv_farmacia')
    const baseHealthNeed = areaNeed(base, 'saude')

    const pressured = makeBiomeWorld('planicie', 100)
    pressured.villageProblems = [{
      id: 'prob_servico_em_falta_farmacia',
      kind: 'servico_em_falta',
      severity: 2,
      title: 'Falta uma farmácia',
      detail: '3 habitantes 65+ sem farmácia.',
      metric: 'habitantes 65+',
      value: 3,
      threshold: 3,
      sinceTick: 0,
      lastSeenTick: 24,
    }]
    const pressuredFarmaciaRank = prioritizedBusinessesFor(pressured).findIndex((b) => b.id === 'srv_farmacia')
    const pressuredHealthNeed = areaNeed(pressured, 'saude')

    expect(pressuredFarmaciaRank).toBeGreaterThanOrEqual(0)
    expect(pressuredFarmaciaRank).toBeLessThan(baseFarmaciaRank)
    expect(pressuredHealthNeed).toBeGreaterThan(baseHealthNeed)
  })
})
