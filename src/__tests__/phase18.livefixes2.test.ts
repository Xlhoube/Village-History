import { describe, expect, it } from 'vitest'
import { createInitialLocations } from '../world/locations'
import { anchorForLocation, idleWanderTarget, sanitizeWaypoint } from '../world/renderer/layout'
import { createMotion, stepMotion } from '../world/renderer/motion'

const TILE = 16
const { locations } = createInitialLocations()

describe('segunda ronda ao vivo (móvel)', () => {
  it('passeio ocioso anda a velocidade visível, não ~5px/s', () => {
    const m = createMotion(0, 0)
    m.targetX = 12; m.targetY = 0; m.boost = 0.85
    let travelled = 0
    for (let i = 0; i < 30; i++) travelled += stepMotion(m, 1 / 60)
    expect(travelled).toBeGreaterThan(6) // >6px do mundo em 0,5s
    expect(m.moving || travelled > 10).toBe(true)
  })
  it('alvo ocioso muda em poucos segundos e raramente fica parado', () => {
    const anchor = { x: 400, y: 300 }
    let stays = 0, total = 0
    for (let seed = 1; seed < 40; seed++) {
      for (let t = 0; t < 60000; t += 3400) {
        const w = idleWanderTarget(anchor, seed, t, 15); total++
        if (w.x === anchor.x && w.y === anchor.y) stays++
      }
    }
    expect(stays / total).toBeLessThan(0.3)
  })
  it('ninguém fica nem atravessa a fonte da praça', () => {
    const praca = locations.find((l) => l.id === 'praca')!
    const cx = (praca.x + praca.w / 2) * TILE, cy = (praca.y + praca.h / 2) * TILE
    for (let slot = 0; slot < 20; slot++) {
      const a = anchorForLocation(praca, slot, 20, TILE)
      expect(Math.hypot(a.x - cx, (a.y - cy) * 1.35)).toBeGreaterThan(40)
    }
    const fixed = sanitizeWaypoint({ x: cx, y: cy }, locations, TILE)
    expect(Math.hypot(fixed.x - cx, (fixed.y - cy) * 1.35)).toBeGreaterThan(40)
  })
  it('estação: pés na plataforma, atrás dos carris', () => {
    const st = locations.find((l) => l.id === 'estacao_comboio')!
    const bottom = (st.y + st.h) * TILE
    for (let slot = 0; slot < 6; slot++) {
      const a = anchorForLocation(st, slot, 6, TILE)
      expect(a.y).toBeLessThan(bottom - 15) // acima da linha dos carris
      expect(a.y).toBeGreaterThan(bottom - 27) // sobre a laje da plataforma
    }
  })
})
