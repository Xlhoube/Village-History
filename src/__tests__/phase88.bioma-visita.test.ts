import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildGodotStateFromNeighbor } from '../engine/godotMap'
import { generateNeighborVillages } from '../engine/neighbors'
import { publicSnapshot } from '../../api/_db'

const gd = readFileSync('godot/scripts/main.gd', 'utf8')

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

  it('estado Godot da visita leva o bioma da vizinha', () => {
    for (const v of generateNeighborVillages()) {
      expect(buildGodotStateFromNeighbor(v).biome).toBe(v.biome)
    }
    expect(new Set(generateNeighborVillages().map((v) => v.biome)).size).toBe(4)
  })

  it('Godot desenha paisagem por bioma e mar só na costa', () => {
    expect(gd).toContain('func _draw_biome_terrain()')
    for (const b of ['"montanha":', '"floresta":', '"planicie":', '"costa":']) {
      expect(gd).toContain(b)
    }
    // _draw_sea só dentro do ramo costa do terreno (e demo costeira)
    const terrain = gd.slice(gd.indexOf('func _draw_biome_terrain'),
      gd.indexOf('func _draw_location'))
    expect(terrain.indexOf('_draw_sea()')).toBeGreaterThan(terrain.indexOf('"costa":'))
    expect(terrain.indexOf('_draw_sea()')).toBeLessThan(terrain.lastIndexOf('"montanha":'))
    // cenário reconstruído quando bioma/aldeia muda
    expect(gd).toContain('scenery_key')
    expect(gd).toContain('biome + "|" + village_name')
    // locais costeiros não nascem fora da costa
    expect(gd).toContain('biome != "costa" and type in ["praia", "pesca", "cais"]')
  })
})
