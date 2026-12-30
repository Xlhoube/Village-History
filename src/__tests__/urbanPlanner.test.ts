import { describe, it, expect } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import {
  allocateBuildingSlot,
  getUrbanCorridors,
  repairUrbanOverlaps,
  validateBuildingSlot,
} from '../world/urbanPlanner'

describe('Motor de Planeamento Urbano (slots, estradas e caminho de ferro)', () => {
  it('rejeita slots em cima da avenida, ruas, estrada do autocarro ou corredor ferroviário', () => {
    const w = createInitialWorld({}, 12, new Date('2026-02-01T08:00:00'))
    const corridors = getUrbanCorridors(w.locations)

    // Em cima da avenida central
    const onAvenue = validateBuildingSlot({ x: 24, y: corridors.avenue.y, w: 5, h: 4 }, w.locations, w.edges)
    expect(onAvenue.valid).toBe(false)

    // Em cima do corredor ferroviário (borda este)
    if (corridors.railwayCorridor) {
      const onRail = validateBuildingSlot({ x: corridors.railwayCorridor.x, y: 8, w: 4, h: 4 }, w.locations, w.edges)
      expect(onRail.valid).toBe(false)
    }

    // Alocação de uma quinta 5x4 devolve sempre um slot válido fora de estradas e carris
    const plot = allocateBuildingSlot(w.locations, 5, 4, w.villageProfile?.layoutSeed, undefined, w.edges)
    expect(plot).not.toBeNull()
    if (plot) {
      expect(validateBuildingSlot({ x: plot.x, y: plot.y, w: 5, h: 4 }, w.locations, w.edges).valid).toBe(true)
    }
  })

  it('repara automaticamente uma quinta colocada em cima de uma estrada', () => {
    const w = createInitialWorld({}, 19, new Date('2026-02-01T08:00:00'))
    const corridors = getUrbanCorridors(w.locations)
    // Simular quinta antiga colocada em cima da avenida
    w.locations.push({
      id: 'quinta',
      name: 'Quinta Agrícola',
      type: 'quinta',
      x: 24,
      y: corridors.avenue.y,
      w: 5,
      h: 4,
      doorX: 26,
      doorY: corridors.avenue.y + 4,
      capacity: 8,
      facadeColor: '#e8dfc8',
      accentColor: '#3f7d3a',
      isOutdoor: true,
      description: 'Quinta de teste',
    })

    const moved = repairUrbanOverlaps(w)
    expect(moved).toBeGreaterThanOrEqual(1)
    const quinta = w.locations.find((l) => l.id === 'quinta')!
    expect(validateBuildingSlot(quinta, w.locations, w.edges, 'quinta').valid).toBe(true)
  })
})
