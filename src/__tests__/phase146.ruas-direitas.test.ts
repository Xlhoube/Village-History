import { describe, expect, it } from 'vitest'
import {
  buildPathNetwork, createInitialLocations, hasDiagonalStreets, streetGridLines,
} from '../world/locations'
import { createInitialWorld } from '../engine/simulation'
import { migrateWorldState } from '../engine/persistence'
import type { BiomeId, Location, PathEdge } from '../types/simulation'

const BIOMES: BiomeId[] = ['costa', 'montanha', 'planicie', 'floresta']

function diagonalSegments(edges: PathEdge[]) {
  const bad: string[] = []
  for (const e of edges) {
    for (let i = 1; i < e.waypoints.length; i++) {
      const a = e.waypoints[i - 1], b = e.waypoints[i]
      if (Math.abs(a.x - b.x) > 0.01 && Math.abs(a.y - b.y) > 0.01) {
        bad.push(`${e.from}->${e.to} (${a.x},${a.y})->(${b.x},${b.y})`)
      }
    }
  }
  return bad
}

/** Fração do comprimento total sobre os corredores de rua do plano. */
function streetShare(locations: Location[], edges: PathEdge[]) {
  const streets = streetGridLines(locations)
  let total = 0, onStreet = 0
  for (const e of edges) {
    for (let i = 1; i < e.waypoints.length; i++) {
      const a = e.waypoints[i - 1], b = e.waypoints[i]
      const len = Math.hypot(b.x - a.x, b.y - a.y)
      total += len
      const horizontal = Math.abs(a.y - b.y) <= 0.01
      const line = horizontal
        ? streets.y.some((sy) => Math.abs(a.y - sy) <= 0.76)
        : streets.x.some((sx) => Math.abs(a.x - sx) <= 0.76)
      if (line) onStreet += len
    }
  }
  return total > 0 ? onStreet / total : 0
}

describe('estradas e caminhos direitos (plano de lotes)', () => {
  it('nenhum troço diagonal, em todos os biomas e desenhos', () => {
    for (const biome of BIOMES) {
      const classic = createInitialLocations(undefined, biome).locations
      expect(diagonalSegments(buildPathNetwork(classic, biome)), biome).toEqual([])
      for (const seed of [7, 42, 1234, 98765, 20261224]) {
        const locations = createInitialLocations(seed, biome).locations
        const edges = buildPathNetwork(locations, biome)
        expect(diagonalSegments(edges), `${biome}/${seed}`).toEqual([])
        expect(hasDiagonalStreets(edges)).toBe(false)
      }
    }
  })

  it('a maior parte do traçado segue os corredores de rua entre lotes', () => {
    for (const biome of BIOMES) {
      for (const seed of [7, 42, 1234]) {
        const locations = createInitialLocations(seed, biome).locations
        const edges = buildPathNetwork(locations, biome)
        expect(streetShare(locations, edges), `${biome}/${seed}`).toBeGreaterThan(0.45)
      }
    }
  })

  it('fundação e migração: ruas direitas também nas aldeias existentes', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Maré Nova',
      { villageName: 'Maré Nova', biome: 'costa', demonym: 'marenovenses' })
    expect(diagonalSegments(s.edges)).toEqual([])
    // Save antigo com traçado diagonal: a migração regenera direito.
    s.edges = [{ from: 'casa_1', to: 'praca', waypoints: [{ x: 16, y: 30 }, { x: 30, y: 21 }], distance: 16.6 }]
    expect(hasDiagonalStreets(s.edges)).toBe(true)
    const migrated = migrateWorldState(JSON.parse(JSON.stringify(s)))
    expect(diagonalSegments(migrated.edges)).toEqual([])
    expect(hasDiagonalStreets(migrated.edges)).toBe(false)
  })
})
