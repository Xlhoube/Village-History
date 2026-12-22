// Mapa Three.js: movimento contínuo (colonos, animais, água),
// navegação clássica e fallback 2D se o WebGL falhar no telemóvel.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const three = readFileSync('src/components/ThreeMap.tsx', 'utf8')

describe('phase97 mapa Three.js com movimento', () => {
  it('Three.js carregado à parte; aldeia e visitas usam o mesmo mapa', () => {
    expect(three).toContain("import('three')")
    expect(readFileSync('package.json', 'utf8')).toContain('"three"')
    expect(readFileSync('src/components/VillageMap.tsx', 'utf8')).toContain('<ThreeMap')
    expect(readFileSync('src/components/VisitVillage.tsx', 'utf8')).toContain('<ThreeMap')
  })

  it('fallback 2D se WebGL falhar ou contexto se perder (sem alerta)', () => {
    expect(three).toContain('webglcontextlost')
    expect(three).toContain('if (failed) return <CanvasMap {...props} />')
    expect(three).not.toContain('alert(')
  })

  it('movimento: colonos andam pelas ruas e passeiam, animais e água mexem', () => {
    expect(three).toContain('findPath(world.locations, world.edges')
    expect(three).toContain('agent.wander')
    expect(three).toContain('legL.rotation.x')
    expect(three).toContain('animalSpots(world, nowMs, reduced)')
    expect(three).toContain('waterTex.offset.y')
    expect(three).toContain('fountainDrops')
    expect(three).toContain('requestAnimationFrame(tick)')
  })

  it('navegação clássica: arrastar, pinça, roda, toque, teclado — sem botões', () => {
    expect(three).toContain('onPointerDown')
    expect(three).toContain('setPointerCapture')
    expect(three).toContain('dist / pinchRef.current')
    expect(three).toContain("addEventListener('wheel'")
    expect(three).not.toContain('canvas-map-zoom')
    expect(three).toContain('pinça ou roda para zoom')
    expect(three).toContain('pickAt(e.clientX, e.clientY)')
    expect(three).toContain('Arrasta para navegar')
  })

  it('biomas: mar só na costa, montanhas/pinhal/searas nos outros', () => {
    expect(three).toContain("if (biome === 'costa')")
    expect(three).toContain("biome === 'montanha'")
    expect(three).toContain("biome === 'floresta'")
    expect(three).toContain("biome === 'planicie'")
  })
})
