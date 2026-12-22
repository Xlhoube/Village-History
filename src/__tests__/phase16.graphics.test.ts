import { describe, expect, it } from 'vitest'
import { createMotion, smoothPathPoints, stepMotion } from '../world/renderer/motion'
import { professionAccessory, shade } from '../world/renderer/sprites'

describe('movimento visual suave', () => {
  it('acelera gradualmente, sem salto inicial', () => {
    const m = createMotion(0, 0)
    m.targetX = 300
    const first = stepMotion(m, 1 / 60)
    expect(first).toBeGreaterThan(0)
    expect(first).toBeLessThan(2) // arranque suave, não teleporte
    for (let i = 0; i < 30; i++) stepMotion(m, 1 / 60)
    expect(m.speed).toBeGreaterThan(40)
    expect(m.moving).toBe(true)
    expect(m.facing).toBe(1)
  })

  it('chega ao destino e pára sem oscilar', () => {
    const m = createMotion(0, 0)
    m.targetX = 120; m.targetY = 40
    for (let i = 0; i < 60 * 6; i++) stepMotion(m, 1 / 60)
    expect(m.x).toBeCloseTo(120, 0)
    expect(m.y).toBeCloseTo(40, 0)
    expect(m.moving).toBe(false)
    const x = m.x
    stepMotion(m, 1 / 60)
    expect(m.x).toBe(x)
  })

  it('direção: esquerda e costas', () => {
    const m = createMotion(200, 200)
    m.targetX = 40
    for (let i = 0; i < 40; i++) stepMotion(m, 1 / 60)
    expect(m.facing).toBe(-1)
    const up = createMotion(0, 300)
    up.targetY = 40
    for (let i = 0; i < 40; i++) stepMotion(up, 1 / 60)
    expect(up.vertical).toBe(-1)
  })

  it('separação afasta agentes sobrepostos', () => {
    const a = createMotion(100, 100)
    const b = createMotion(103, 100)
    a.targetX = 400; b.targetX = 400
    for (let i = 0; i < 50; i++) {
      stepMotion(a, 1 / 60, [b])
      stepMotion(b, 1 / 60, [a])
    }
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(6)
  })

  it('reduced motion salta direto sem ciclo de andar', () => {
    const m = createMotion(0, 0)
    m.targetX = 200; m.targetY = 90
    stepMotion(m, 1 / 60, [], true)
    expect(m.x).toBe(200); expect(m.y).toBe(90); expect(m.moving).toBe(false)
  })

  it('fase do andar avança com a distância', () => {
    const m = createMotion(0, 0)
    m.targetX = 400
    for (let i = 0; i < 60; i++) stepMotion(m, 1 / 60)
    expect(m.phase).toBeGreaterThan(2)
  })
})

describe('caminhos curvos', () => {
  it('suaviza cantos mantendo extremos', () => {
    const pts = smoothPathPoints([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], 8)
    expect(pts[0]).toEqual({ x: 0, y: 0 })
    expect(pts[pts.length - 1]).toEqual({ x: 100, y: 100 })
    expect(pts.length).toBeGreaterThan(10)
    // nenhum salto grande entre pontos consecutivos
    for (let i = 1; i < pts.length; i++) {
      expect(Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)).toBeLessThan(30)
    }
  })
})

describe('sprites', () => {
  it('acessório por profissão', () => {
    expect(professionAccessory('Pescador')).toBe('rede')
    expect(professionAccessory('Padeira')).toBe('avental')
    expect(professionAccessory('Médica')).toBe('bata')
    expect(professionAccessory('Pároco')).toBe('colarinho')
    expect(professionAccessory('Estudante')).toBe('mochila')
    expect(professionAccessory('Reformada')).toBe('nenhum')
  })
  it('shade clareia e escurece', () => {
    expect(shade('#808080', 0.5)).toBe('rgb(192,192,192)')
    expect(shade('#808080', -0.5)).toBe('rgb(64,64,64)')
    expect(shade('não-cor', 0.5)).toBe('não-cor')
  })
})
