import { describe, expect, it } from 'vitest'
import { buildPathNetwork, createInitialLocations, findPath } from '../world/locations'
import { createInitialWorld } from '../engine/simulation'
import { buildNewHouse, openNextBusiness } from '../engine/evolution'
import { migrateWorldState } from '../engine/persistence'
import type { BiomeId, Location } from '../types/simulation'

const BIOMES: BiomeId[] = ['costa', 'montanha', 'planicie', 'floresta']

/** Um ponto do caminho dentro de um edifício fechado (com margem)? */
function insideBuilding(x: number, y: number, locations: Location[]): Location | undefined {
  return locations.find((l) =>
    (!l.isOutdoor || l.type === 'cemiterio' || l.type === 'pesca' || l.type === 'cais') &&
    x > l.x + 0.15 && x < l.x + l.w - 0.15 && y > l.y + 0.15 && y < l.y + l.h - 0.15)
}

function assertNetworkClean(locations: Location[], biome: BiomeId) {
  const edges = buildPathNetwork(locations, biome)
  // todos os locais ligados (grafo conexo a partir da praça)
  const adj = new Map<string, string[]>()
  for (const e of edges) {
    adj.set(e.from, [...(adj.get(e.from) ?? []), e.to])
    adj.set(e.to, [...(adj.get(e.to) ?? []), e.from])
  }
  const seen = new Set<string>(['praca'])
  const queue = ['praca']
  while (queue.length) {
    for (const n of adj.get(queue.pop()!) ?? []) {
      if (!seen.has(n)) { seen.add(n); queue.push(n) }
    }
  }
  expect(seen.size).toBe(locations.length)
  // nenhum troço atravessa edifícios nem mar
  for (const e of edges) {
    expect(e.waypoints.length).toBeGreaterThanOrEqual(2)
    for (let i = 1; i < e.waypoints.length; i++) {
      const a = e.waypoints[i - 1], b = e.waypoints[i]
      const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.2)
      for (let k = 0; k <= steps; k++) {
        const x = a.x + ((b.x - a.x) * k) / steps
        const y = a.y + ((b.y - a.y) * k) / steps
        expect(insideBuilding(x, y, locations), `${e.from}->${e.to} atravessa edifício em ${x},${y}`).toBeUndefined()
        if (biome === 'costa') expect(x, `${e.from}->${e.to} entra no mar`).toBeGreaterThanOrEqual(10.2)
      }
    }
  }
  return edges
}

describe('lógica dos caminhos', () => {
  it('rede limpa em todos os biomas e layouts (clássico e semeados)', () => {
    for (const biome of BIOMES) {
      assertNetworkClean(createInitialLocations(undefined, biome).locations, biome)
      for (const seed of [7, 42, 1234, 98765]) {
        assertNetworkClean(createInitialLocations(seed, biome).locations, biome)
      }
    }
  })

  it('fundação: praça + 2 casas + cemitério + Junta ligados por caminhos que contornam', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Maré Nova',
      { villageName: 'Maré Nova', biome: 'costa', demonym: 'marenovenses' })
    expect(s.edges).toHaveLength(4)
    expect(s.edges.every((e) => e.to === 'praca' && e.waypoints.length >= 2)).toBe(true)
  })

  it('casa e serviço novos entram na rede; colonos seguem caminhos', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Pinhal Novo',
      { villageName: 'Pinhal Novo', biome: 'floresta', demonym: 'pinhalenses' })
    openNextBusiness(s, s.residents[0], 'srv_agua')
    expect(s.edges.some((e) => e.from === 'deposito_agua' && e.to === 'praca')).toBe(true)
    buildNewHouse(s, { x: 20, y: 30, doorX: 22, doorY: 34, connectTo: 'praca' })
    const casa = s.locations[s.locations.length - 1]
    expect(s.edges.some((e) => e.from === casa.id)).toBe(true)
    // rota casa -> depósito segue a rede sem atravessar edifícios
    const path = findPath(s.locations, s.edges, casa.id, 'deposito_agua')
    expect(path.length).toBeGreaterThan(2)
    for (const p of path) expect(insideBuilding(p.x, p.y, s.locations)).toBeUndefined()
  })

  it('migração regenera caminhos de saves antigos', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Maré Nova',
      { villageName: 'Maré Nova', biome: 'costa', demonym: 'marenovenses' })
    s.edges = [{ from: 'casa_1', to: 'casa_2', waypoints: [{ x: 0, y: 0 }, { x: 60, y: 40 }], distance: 72 }]
    const migrated = migrateWorldState(JSON.parse(JSON.stringify(s)))
    expect(migrated.edges.length).toBeGreaterThanOrEqual(2)
    expect(migrated.edges.every((e) => e.waypoints.every((p) => p.x >= 10.2))).toBe(true)
  })
})
