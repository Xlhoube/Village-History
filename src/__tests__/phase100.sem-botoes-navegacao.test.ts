// Sem botões de navegação no mapa (pedido do Silvio, 22 dez noite):
// os dedos chegam — arrastar, pinça e duplo toque; no desktop, roda
// do rato e teclado (+/−/0/setas) continuam a funcionar.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const three = readFileSync('src/components/ThreeMap.tsx', 'utf8')
const canvas = readFileSync('src/components/CanvasMap.tsx', 'utf8')
const css = readFileSync('src/index.css', 'utf8')

describe('phase100 mapa sem botões de navegação', () => {
  it('nenhum botão +/−/⌂ no mapa Three.js nem no fallback 2D', () => {
    for (const src of [three, canvas]) {
      expect(src).not.toContain('canvas-map-zoom')
      expect(src).not.toContain('aria-label="Aproximar mapa"')
      expect(src).not.toContain('aria-label="Afastar mapa"')
      expect(src).not.toContain('aria-label="Ver aldeia inteira"')
      expect(src).not.toContain('botões +/−')
    }
    expect(css).not.toContain('.canvas-map-zoom')
  })

  it('dedos: arrastar, pinça e duplo toque mantêm-se nos dois mapas', () => {
    for (const src of [three, canvas]) {
      expect(src).toContain('onPointerDown')
      expect(src).toContain('dist / pinchRef.current')
      expect(src).toContain('lastTapRef')
      expect(src).toContain('panBy(dx, dy)')
    }
  })

  it('roda do rato e teclado mantêm-se', () => {
    for (const src of [three, canvas]) {
      expect(src).toContain("addEventListener('wheel'")
      expect(src).toContain("e.key === '+'")
      expect(src).toContain("e.key === '-'")
      expect(src).toContain("e.key === '0'")
      expect(src).toContain('ArrowLeft')
    }
  })

  it('dica atualizada, sem mencionar botões', () => {
    for (const src of [three, canvas]) {
      expect(src).toContain('Arrasta para navegar · pinça ou duplo toque para zoom')
    }
  })
})
