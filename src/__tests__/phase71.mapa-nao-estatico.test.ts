import { describe, expect, it } from 'vitest'
import { declutterLabels, idleWanderTarget } from '../world/renderer/layout'
import { createMotion, stepMotion } from '../world/renderer/motion'
import { animalSpots } from '../world/renderer/ambient'
import { createInitialWorld } from '../engine/simulation'

describe('mapa não estático', () => {
  it('alvo ocioso desloca-se continuamente e depressa à escala do ecrã', () => {
    const anchor = { x: 400, y: 300 }
    let path = 0
    let prev = idleWanderTarget(anchor, 42, 0, 27)
    for (let t = 250; t <= 10_000; t += 250) {
      const w = idleWanderTarget(anchor, 42, t, 27)
      path += Math.hypot(w.x - prev.x, w.y - prev.y)
      prev = w
    }
    // >120px do mundo em 10s (~45px no ecrã móvel): visível, não congelado
    expect(path).toBeGreaterThan(120)
  })

  it('habitante a seguir o passeio anda metros de ecrã em 3 segundos', () => {
    const anchor = { x: 400, y: 300 }
    const start = idleWanderTarget(anchor, 7, 0, 27)
    const m = createMotion(start.x, start.y)
    let travelled = 0
    for (let i = 0; i < 180; i++) {
      const w = idleWanderTarget(anchor, 7, i * 16.7, 27)
      m.targetX = w.x; m.targetY = w.y; m.boost = 1.05
      travelled += stepMotion(m, 1 / 60)
    }
    expect(travelled).toBeGreaterThan(25)
  })

  it('animais mexem visivelmente em 3 segundos, mesmo na fundação', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 11, 22, 11))
    const a = animalSpots(s, 10_000)
    const b = animalSpots(s, 13_000)
    expect(a.map((x) => x.kind)).toContain('cao')
    const moved = Math.max(...a.map((x, i) => Math.hypot(x.x - b[i].x, x.y - b[i].y)))
    expect(moved).toBeGreaterThan(12)
  })

  it('etiquetas sobrepostas são separadas ou omitidas', () => {
    const rects = Array.from({ length: 8 }, (_, i) => ({ x: 200 + i * 4, top: 100, w: 110, h: 16 }))
    const out = declutterLabels(rects)
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const overlap = Math.abs(out[i].x - out[j].x) < (out[i].w + out[j].w) / 2 + 2
          && Math.abs(out[i].top - out[j].top) < out[i].h + 2
        expect(overlap).toBe(false)
      }
    }
    expect(out.length).toBeLessThan(rects.length)
  })
})
