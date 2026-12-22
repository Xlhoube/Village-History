// .64: árvores deixam de parecer tempestade — balanço suave e natural,
// amplitude não-linear com a rajada real (só vento forte abana a sério),
// ritmo lento, copa desloca-se pouco. Fallback 2D igual.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const three = readFileSync('src/components/ThreeMap.tsx', 'utf8')
const sprites = readFileSync('src/world/renderer/sprites.ts', 'utf8')

const amp = (gust: number) => 0.02 + Math.pow(Math.min(gust, 1.3), 1.6) * 0.055

describe('phase107 árvores suaves, sem tempestade', () => {
  it('brisa leve mexe pouco, só vento forte abana', () => {
    expect(three).toContain('const swayAmp = 0.02 + Math.pow(Math.min(plan.gust, 1.3), 1.6) * 0.055')
    // sem o piso generoso antigo que fazia tempestade com vento fraco
    expect(three).not.toContain('0.07 + Math.max(plan.gust, 0.45)')
    // números: calma ~1,4°, típico ~2°, forte ~3,8°, tempestade ~6°
    expect(amp(0.2)).toBeLessThan(0.03)
    expect(amp(0.45)).toBeLessThan(0.04)
    expect(amp(0.9)).toBeGreaterThan(0.055)
    expect(amp(0.9)).toBeLessThan(0.075)
    expect(amp(1.3)).toBeGreaterThan(0.09)
    // crescimento não-linear: dobrar o vento mais do que dobra o extra
    expect(amp(0.9) - 0.02).toBeGreaterThan(2 * (amp(0.45) - 0.02))
  })

  it('ritmo lento e copa desloca-se pouco', () => {
    expect(three).toContain('t * 1.15 - tree.userData.swayX * 0.14')
    expect(three).not.toContain('t * 1.9 - tree.userData.swayX')
    expect(three).toContain('crown.mesh.position.x = crown.bx - bend * 2.0 * crown.lift')
    expect(three).not.toContain('bend * 3.6')
    expect(three).toContain('swayAmp * 1.2 * crown.lift')
    expect(three).toContain('swayAmp * 0.45')
  })

  it('fallback 2D também suave e lento', () => {
    expect(sprites).toContain('Math.sin(timeMs / 1600 + seed * 1.7) * (0.45 + Math.pow(Math.min(wind, 1.3), 1.6) * 1.9)')
    expect(sprites).not.toContain('(1.1 + wind * 2.6)')
  })
})
