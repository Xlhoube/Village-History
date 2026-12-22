// .59: barco só mar/cais (pesca fora da costa = serraria/queijaria/
// celeiro), veleiro nasce no mar, movimento visível já ao abrir.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
const three = readFileSync('src/components/ThreeMap.tsx', 'utf8')
describe('phase102 movimento visível, barco só no mar', () => {
  it('pesca fora da costa não desenha barco', () => {
    expect(three).toContain("loc.type === 'pesca' && biome !== 'costa'")
    expect(three).toContain('nunca um barco na praça')
    expect(three).toContain("biome === 'costa' ? boat('#2563a6')")
    expect(three).toContain("biome === 'costa' && pier")
  })
  it('veleiro nasce no mar, não na origem/praça', () => {
    expect(three).toContain('sailboat.position.set(gx(4.6), 0.12, 0)')
  })
  it('veículos passam ao abrir e com cadência curta de dia', () => {
    expect(three).toContain('nextVehicleAt')
    expect(three).toContain('noteWorldForVehicles(world, nowMs) // cadência visível')
    expect(three).toContain('nowMs + 42000')
  })
  it('colonos maiores, passeio rápido e pausas curtas', () => {
    expect(three).toContain('1.22')
    expect(three).toContain('250 + Math.random() * 1300')
    expect(three).toContain('1.4 + Math.random() * 2.6')
  })
})
