import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createInitialWorld } from '../engine/simulation'
import { ambientPlan, animalSpots } from '../world/renderer/ambient'

const classic = () => createInitialWorld({}, 42, new Date(2026, 5, 1, 11))

describe('mapa vivo — vida ambiente', () => {
  it('dia calmo e quente: pássaros, borboletas, folhas e galinhas com tetos', () => {
    const s = classic()
    s.weather = { ...s.weather, condition: 'sol', temperature: 24, windKmh: 12, rainIntensity: 0, isSevereStorm: false }
    const p = ambientPlan(s, 60_000)
    expect(p.birds).toBeGreaterThan(0)
    expect(p.butterflies).toBeGreaterThan(0)
    expect(p.leaves).toBeGreaterThan(0)
    expect(p.chickens).toBeGreaterThan(0)
    expect(p.grassTufts).toBeLessThanOrEqual(120)
    expect(p.gust).toBeGreaterThan(0)
  })

  it('reduced motion: nada voa nem deriva; cena parada', () => {
    const s = classic()
    const p = ambientPlan(s, 60_000, true)
    expect(p).toMatchObject({ gust: 0, birds: 0, gulls: 0, butterflies: 0, leaves: 0, fireflies: 0 })
  })

  it('temporal e noite fechada calam a vida ambiente', () => {
    const s = classic()
    s.weather = { ...s.weather, isSevereStorm: true, rainIntensity: 1 }
    expect(ambientPlan(s, 0).birds).toBe(0)
    expect(ambientPlan(s, 0).butterflies).toBe(0)
    const night = classic()
    night.clock.hour = 2
    night.weather = { ...night.weather, temperature: 10 }
    expect(ambientPlan(night, 0).birds).toBe(0)
    expect(ambientPlan(night, 0).fireflies).toBe(0)
  })

  it('animais passeiam à volta da praça e mexem com o tempo', () => {
    const s = classic()
    const a = animalSpots(s, 10_000)
    const b = animalSpots(s, 40_000)
    expect(a.map((x) => x.kind)).toContain('gato')
    expect(a.map((x) => x.kind)).toContain('cao')
    expect(a[0].x).not.toBeCloseTo(b[0].x, 0)
    const still = animalSpots(s, 10_000, true)
    expect(still.every((x) => !x.moving)).toBe(true)
  })

  it('render liga ambiente, bandeiras e gestos', () => {
    const map = readFileSync('src/world/renderer/mapCanvas.ts', 'utf8')
    for (const fn of ['drawGrassWind', 'drawBirds', 'drawFlags', 'drawAnimal', 'drawFireflies']) {
      expect(map).toContain(fn)
    }
    const sprites = readFileSync('src/world/renderer/sprites.ts', 'utf8')
    expect(sprites).toContain("statusIcon === 'socializing'")
    expect(sprites).toContain("statusIcon === 'fishing'")
    expect(sprites).toContain('wind = 0.45')
  })
})
