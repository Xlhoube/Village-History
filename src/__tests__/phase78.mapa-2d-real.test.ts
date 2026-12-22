import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createInitialWorld } from '../engine/simulation'

describe('phase78 mapa 2D ligado ao estado real', () => {
  it('mundo real alimenta o mapa: colonos, casas e praça', () => {
    const world = createInitialWorld({}, 42, new Date('2026-12-22T10:00:00'))
    expect(world.residents.filter((r) => r.alive && !r.emigrated).length).toBeGreaterThan(0)
    expect(world.locations.some((l) => l.type === 'casa')).toBe(true)
    expect(world.locations.some((l) => l.type === 'praca')).toBe(true)
  })
  it('fundação por colonos: só praça + 2 casas, 4 colonos', () => {
    const world = createInitialWorld({}, 7, new Date('2026-12-22T10:00:00'), 'Valadares',
      { villageName: 'Valadares', biome: 'costa' })
    expect(world.locations.filter((l) => l.type === 'casa')).toHaveLength(2)
    expect(world.residents.filter((r) => r.alive && !r.emigrated)).toHaveLength(4)
    expect(world.services).toHaveLength(0)
  })
  it('UI é um só mapa Three.js, sem iframe, fallback 2D sem WebGL', () => {
    const map = readFileSync('src/components/VillageMap.tsx', 'utf8')
    expect(map).toContain('ThreeMap')
    expect(map).not.toContain('<iframe')
    expect(map).not.toContain('Godot')
    const canvas = readFileSync('src/components/CanvasMap.tsx', 'utf8')
    expect(canvas).toContain('VillageCanvasController')
    expect(canvas).not.toContain('<iframe')
    expect(canvas.toLowerCase()).not.toContain('webgl')
  })
})
