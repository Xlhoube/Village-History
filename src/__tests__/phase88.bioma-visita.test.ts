import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildVisitWorld } from '../engine/visitWorld'
import { generateNeighborVillages } from '../engine/neighbors'
import { publicSnapshot } from '../../api/_db'

describe('phase88 visita respeita o bioma', () => {
  it('snapshot público leva o bioma de cada aldeia', () => {
    for (const biome of ['costa', 'montanha', 'planicie', 'floresta']) {
      const snap = publicSnapshot({
        villageName: 'Teste', villageProfile: { biome }, config: { biome },
        residents: [], locations: [], services: [], clock: {}, weather: {},
      })
      expect(snap.biome).toBe(biome)
    }
  })

  it('mundo de visita leva o bioma e os edifícios/habitantes da vizinha', () => {
    for (const v of generateNeighborVillages()) {
      const world = buildVisitWorld(v)
      expect(world.villageName).toBe(v.name)
      expect(world.config.biome).toBe(v.biome)
      expect(world.villageProfile?.biome).toBe(v.biome)
      expect(world.locations.map((l) => l.id)).toEqual(v.locations.map((l) => l.id))
      expect(world.residents.length).toBe((v.residents ?? []).length)
      expect(world.residents.every((r) => world.locations.some((l) => l.id === r.locationId))).toBe(true)
    }
    expect(new Set(generateNeighborVillages().map((v) => v.biome)).size).toBe(4)
  })

  it('terreno 2D por bioma e mar só na costa', () => {
    const map = readFileSync('src/world/renderer/mapCanvas.ts', 'utf8')
    expect(map).toContain('drawBiomeWest')
    expect(map).toContain("biome === 'floresta'")
    expect(map).toContain("biome === 'montanha'")
    expect(map).toContain("biome === 'planicie'")
    // mar/areia só dentro do ramo costa do terreno
    const terrain = map.slice(map.indexOf('private terrain('), map.indexOf('private drawBiomeWest'))
    expect(terrain).toContain("if (biomeOf(world) !== 'costa') this.drawBiomeWest")
    expect(terrain).toContain("if (biomeOf(world) === 'costa')")
  })
})
