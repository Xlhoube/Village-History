// .60: nuvens à deriva com sombra no chão, ondas/cristas a viajar
// para a costa e árvores a balancear — movimento visível, ao vento
// real da aldeia, leve (geometria partilhada, sem downloads).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const three = readFileSync('src/components/ThreeMap.tsx', 'utf8')

describe('phase103 nuvens, ondas e árvores a balancear', () => {
  it('nuvens maiores/baixas, sombra a passear, ritmo do vento real', () => {
    expect(three).toContain('cloudShadowGeo')
    expect(three).toContain('for (let i = 0; i < 9; i++)')
    expect(three).toContain('14.5 + hash01(i * 17) * 4.5')
    expect(three).toContain('dt * (1.15 + windKmh * 0.06) * cloud.userData.speed')
    expect(three).toContain('shadow.position.set(cloud.position.x + 3.5')
    // cinzentas com chuva, quentes ao pôr-do-sol, escuras à noite
    expect(three).toContain("rainingNow ? '#9aa7b4' : sunset ? '#ffd9b8'")
  })

  it('ondas: cristas de espuma rumo à areia, rebentação a avançar/recuar', () => {
    expect(three).toContain('waveCrests')
    expect(three).toContain("biome === 'costa' ? 44 : 16")
    expect(three).toContain('crest.position.x += dt * sp * 2.3 // a rolar rumo à praia, bem visível')
    expect(three).toContain('crest.position.z += dt * sp * 2.1 // ribeiro a correr')
    // ondulação dos vértices mais forte e a caminhar para a costa
    expect(three).toContain('Math.sin(bx * 0.85 - t * 2.7 * seaState')
    expect(three).toContain('const surge = Math.sin(t * 1.05)')
  })

  it('árvores balanceiam suave, copa mais do que o tronco', () => {
    expect(three).toContain('const swayAmp = 0.02 + Math.pow(Math.min(plan.gust, 1.3), 1.6) * 0.055')
    expect(three).toContain('userData.crowns')
    expect(three).toContain('crown.mesh.position.x = crown.bx - bend * 2.0 * crown.lift')
    // rajada atravessa a aldeia como onda (fase por posição)
    expect(three).toContain('t * 1.15 - tree.userData.swayX * 0.14')
  })

  it('respeita reduced-motion: sem animação nova fora do guarda', () => {
    expect(three).toContain('if (water && waterTex && !reduced)')
    expect(three).toContain('if (foamStrip && !reduced)')
  })
})
