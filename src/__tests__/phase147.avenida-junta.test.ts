// Avenida central + Junta numa ponta + hierarquia de estradas
// (Silvio + Mia, 2026-12-24): eixo cívico praça↔Junta, faixa da
// avenida reservada e nenhum edifício em cima das estradas.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  AVENUE_CORRIDOR, AVENUE_Y, buildPathNetwork, createInitialLocations,
  findFreePlot, overlapsAvenue, roadClassOfSegment, villageLotPlan,
} from '../world/locations'
import { createInitialWorld } from '../engine/simulation'
import { migrateWorldState } from '../engine/persistence'
import type { BiomeId, Location } from '../types/simulation'

const BIOMES: BiomeId[] = ['costa', 'montanha', 'planicie', 'floresta']
const OPEN = new Set(['praca', 'praia', 'cais', 'pesca', 'cemiterio', 'paragem_autocarro', 'horta'])
const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

/** O troço atravessa o interior do retângulo do edifício? */
function segmentCrossesRect(
  a: { x: number; y: number }, b: { x: number; y: number }, r: Location,
): boolean {
  const steps = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.1))
  for (let k = 1; k < steps; k++) {
    const x = a.x + ((b.x - a.x) * k) / steps
    const y = a.y + ((b.y - a.y) * k) / steps
    if (x > r.x + 0.05 && x < r.x + r.w - 0.05 && y > r.y + 0.05 && y < r.y + r.h - 0.05) return true
  }
  return false
}

describe('phase147 avenida central e Junta numa ponta', () => {
  it('Junta fecha a ponta este da avenida; praça na outra; faixa livre', () => {
    for (const biome of BIOMES) {
      for (const seed of [1, 42, 111, 222, 333, 9876]) {
        const { locations } = createInitialLocations(seed, biome)
        const praca = locations.find((l) => l.id === 'praca')!
        const junta = locations.find((l) => l.id === 'junta')!
        expect(junta, `${biome}/${seed}`).toBeTruthy()
        expect(junta.type).toBe('junta')
        // Ponta este: bem a este da praça, porta virada para a avenida.
        expect(junta.x).toBeGreaterThan(praca.x + praca.w + 6)
        expect(Math.abs(junta.doorY - AVENUE_CORRIDOR.y) <= 0.01
          || Math.abs(junta.doorY - (AVENUE_CORRIDOR.y + AVENUE_CORRIDOR.h)) <= 0.01).toBe(true)
        // Nenhum edifício em cima da avenida (praça aberta é exceção).
        for (const loc of locations) {
          if (loc.id === 'praca') continue
          expect(overlapsAvenue(loc), `${loc.id} na avenida ${biome}/${seed}`).toBe(false)
        }
        // Nem os lotes do plano invadem a faixa (casas/serviços futuros).
        for (const lot of villageLotPlan(seed)) {
          if (lot.id === 'praca') continue
          expect(overlapsAvenue(lot), `lote ${lot.id} na avenida seed ${seed}`).toBe(false)
        }
        // Sem sobreposições entre edifícios.
        const built = locations.filter((l) => !['praia', 'pesca', 'cais'].includes(l.id))
        for (let i = 0; i < built.length; i++) for (let j = i + 1; j < built.length; j++) {
          expect(overlap(built[i], built[j]), `${built[i].id}/${built[j].id} seed ${seed}`).toBe(false)
        }
      }
    }
    // Aldeia clássica (sem semente) também: Junta presente e faixa livre.
    const classic = createInitialLocations(undefined, 'costa').locations
    expect(classic.some((l) => l.id === 'junta')).toBe(true)
    for (const loc of classic) {
      if (loc.id === 'praca') continue
      expect(overlapsAvenue(loc), `clássica ${loc.id} na avenida`).toBe(false)
    }
  })

  it('hierarquia: avenida larga no eixo, principais direitas, vielas o resto', () => {
    const { locations } = createInitialLocations(42, 'costa')
    expect(roadClassOfSegment({ x: 36, y: AVENUE_Y }, { x: 50, y: AVENUE_Y }, locations)).toBe('avenida')
    expect(roadClassOfSegment({ x: 12.5, y: 8 }, { x: 12.5, y: 30 }, locations)).toBe('principal')
    expect(roadClassOfSegment({ x: 54.5, y: 8 }, { x: 54.5, y: 30 }, locations)).toBe('principal')
    expect(roadClassOfSegment({ x: 20, y: 12 }, { x: 20, y: 18 }, locations)).toBe('viela')
    // A rede real usa a avenida a sério (eixo praça↔Junta/estação).
    for (const biome of BIOMES) {
      for (const seed of [42, 222]) {
        const locs = createInitialLocations(seed, biome).locations
        const edges = buildPathNetwork(locs, biome)
        let avenueLen = 0
        for (const e of edges) for (let i = 1; i < e.waypoints.length; i++) {
          const a = e.waypoints[i - 1], b = e.waypoints[i]
          if (roadClassOfSegment(a, b, locs) === 'avenida') avenueLen += Math.hypot(b.x - a.x, b.y - a.y)
          // Nenhum troço atravessa um edifício fechado.
          for (const loc of locs) {
            if (OPEN.has(loc.type) || loc.isOutdoor) continue
            expect(segmentCrossesRect(a, b, loc),
              `${e.from}->${e.to} atravessa ${loc.id} ${biome}/${seed}`).toBe(false)
          }
        }
        expect(avenueLen, `avenida usada ${biome}/${seed}`).toBeGreaterThan(10)
      }
    }
  })

  it('fundação nasce com Junta e sem serviços; save antigo ganha-a', () => {
    const setup = { villageName: 'Valadares', biome: 'costa' as const, demonym: 'valadarenses' }
    const w = createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Valadares', setup)
    expect(w.locations.map((l) => l.id).sort())
      .toEqual(['casa_1', 'casa_2', 'cemiterio', 'junta', 'praca'])
    expect(w.services).toHaveLength(0)
    // Save de fundação antigo, sem Junta e com casa em cima da avenida:
    // a migração cria a Junta na ponta e tira a casa da faixa.
    const old = JSON.parse(JSON.stringify(w))
    old.locations = old.locations.filter((l: Location) => l.id !== 'junta')
    const casa = old.locations.find((l: Location) => l.id === 'casa_1')
    casa.x = 40; casa.y = 19 // em cima da avenida
    const migrated = migrateWorldState(old)
    const junta = migrated.locations.find((l) => l.id === 'junta')!
    expect(junta).toBeTruthy()
    expect(overlapsAvenue(junta)).toBe(false)
    for (const loc of migrated.locations) {
      if (loc.id === 'praca') continue
      expect(overlapsAvenue(loc), `migrada ${loc.id} na avenida`).toBe(false)
    }
    expect(migrated.edges.some((e) => e.from === 'junta' || e.to === 'junta')).toBe(true)
    // Idempotente: migrar outra vez não duplica a Junta.
    const again = migrateWorldState(JSON.parse(JSON.stringify(migrated)))
    expect(again.locations.filter((l) => l.id === 'junta')).toHaveLength(1)
  })

  it('terreno livre para edifício novo nunca cai na avenida', () => {
    const { locations } = createInitialLocations(42, 'costa')
    const plot = findFreePlot(locations, 5, 4, 42, { x: 40, y: 19 })!
    expect(plot).toBeTruthy()
    expect(overlapsAvenue({ x: plot.x, y: plot.y, w: 5, h: 4 })).toBe(false)
  })

  it('mapas desenham a hierarquia e a Junta tem símbolo próprio', () => {
    const three = readFileSync('src/components/ThreeMap.tsx', 'utf8')
    expect(three).toContain('roadClassOfSegment')
    expect(three).toContain("avenida: { width: 1.95")
    expect(three).toContain("junta: ['🏛️'")
    const canvas = readFileSync('src/world/renderer/mapCanvas.ts', 'utf8')
    expect(canvas).toContain('roadClassOfSegment')
    expect(canvas).toContain('avenida:')
    const server = readFileSync('src/engine/serverSim.ts', 'utf8')
    expect(server).toContain('ensureJuntaLocation')
  })
})
