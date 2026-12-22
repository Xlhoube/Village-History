// .63: ondas a rolar até à praia bem visíveis — cristas grossas/altas
// (antes finas e submersas pela ondulação da água), mais rápidas,
// a alargar e ganhar espuma ao aproximar da areia; rebentação larga
// com renda de espuma em contra-fase.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const three = readFileSync('src/components/ThreeMap.tsx', 'utf8')

describe('phase106 ondas a rolar para a costa', () => {
  it('cristas grossas, altas e acima da ondulação da água', () => {
    expect(three).toContain("biome === 'costa' ? 44 : 16")
    expect(three).toContain('const thick = biome === \'costa\' ? 0.3 + hash01(i * 3) * 0.22 : 0.14')
    expect(three).toContain('m.scale.set(thick, 0.16, len)')
    expect(three).toContain("crest.position.y = (biome === 'costa' ? 0.36 : 0.13)")
  })

  it('rolam depressa rumo à praia e rebentam a alargar', () => {
    expect(three).toContain('crest.position.x += dt * sp * 2.3 // a rolar rumo à praia, bem visível')
    expect(three).toContain('crest.scale.x = crest.userData.thick * (0.8 + shore * 1.1)')
    expect(three).toContain('Math.min(0.95, (0.38 + shore * 0.58)')
    // renascem ao largo e só morrem depois da linha de rebentação
    expect(three).toContain('if (crest.position.x > gx(10.6))')
    expect(three).toContain('crest.position.x = gx(-6 - Math.random() * 4)')
  })

  it('espuma móvel: rebentação larga + renda em contra-fase', () => {
    expect(three).toContain('new T.PlaneGeometry(2.6, MH + 380)')
    expect(three).toContain('foamStrip.position.x = gx(10.3) + surge * 1.05')
    expect(three).toContain('foamLace.position.x = gx(8.6) + Math.sin(t * 1.05 - 0.9) * 0.8')
    expect(three).toContain('waterTex.offset.y = (t * 0.13 * seaState) % 1')
  })
})
