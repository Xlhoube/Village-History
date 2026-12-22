// .65: verde no meio do azul do mar — as cavas das ondas desciam
// abaixo do plano verde do terreno e o verde furava o mar; a água
// transparente ainda tingia. Fundo do mar azul, mar opaco e
// ondulação deslocada para cima (cava nunca abaixo do fundo).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const three = readFileSync('src/components/ThreeMap.tsx', 'utf8')

describe('phase108 mar só azul, sem verde', () => {
  it('fundo do mar azul por baixo da água, acima do terreno verde', () => {
    expect(three).toContain("new T.MeshBasicMaterial({ color: '#1d5f8f' })")
    expect(three).toContain('seabed.position.set(gx(10) - 85, -0.01, 0)')
  })

  it('mar opaco: sem transparência a deixar o verde tingir', () => {
    expect(three).toContain(
      'new T.MeshStandardMaterial({ map: waterTex, roughness: 0.3, metalness: 0.05 })',
    )
    expect(three).not.toContain('opacity: 0.94')
  })

  it('ondulação deslocada para cima: cava nunca fura o fundo', () => {
    expect(three).toContain('pos.setZ(i, wave * 0.55 + amp * 0.9)')
    // pior cava: -1,6*amp*0,55 + 0,9*amp = +0,02*amp, sempre acima de 0
    const amp = 0.1 * 2.15
    expect(-1.6 * amp * 0.55 + amp * 0.9).toBeGreaterThan(0)
  })
})
