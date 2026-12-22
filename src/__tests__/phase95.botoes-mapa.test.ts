// Botões +/−/⌂ do mapa (pedido do Silvio, 22 dez noite): vivem numa
// barra por baixo do mapa — não tapam a aldeia e o toque não é roubado
// pela captura de ponteiro/arrasto da área do mapa.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fitCamera } from '../world/renderer/layout'

const canvas = readFileSync('src/components/CanvasMap.tsx', 'utf8')
const css = readFileSync('src/index.css', 'utf8')

describe('phase95 botões do mapa na barra, sem tapar a aldeia', () => {
  it('botões fora da área de arrasto do mapa', () => {
    const wrapStart = canvas.indexOf('className="canvas-map-wrap"')
    const toolbarStart = canvas.indexOf('className="canvas-map-toolbar"')
    const zoomStart = canvas.indexOf('className="canvas-map-zoom"')
    expect(wrapStart).toBeGreaterThan(-1)
    expect(toolbarStart).toBeGreaterThan(wrapStart)
    expect(zoomStart).toBeGreaterThan(toolbarStart)
    // dentro da área do mapa não há botões de zoom sobrepostos
    expect(canvas.slice(wrapStart, toolbarStart)).not.toContain('canvas-map-zoom')
    expect(canvas).toContain('canvas-map-shell')
  })

  it('os três botões funcionam por clique/toque simples', () => {
    expect(canvas).toContain('onClick={() => zoomButtons(1.45)}')
    expect(canvas).toContain('onClick={() => zoomButtons(1 / 1.45)}')
    expect(canvas).toContain('onClick={home}')
    expect(canvas).toContain('aria-label="Aproximar mapa"')
    expect(canvas).toContain('aria-label="Afastar mapa"')
    expect(canvas).toContain('aria-label="Ver aldeia inteira"')
    // já não dependem de travar a propagação dentro do mapa
    expect(canvas).not.toContain('canvas-map-zoom" role="group" aria-label="Zoom do mapa"\n        onPointerDown')
  })

  it('barra em fluxo (não absoluta), botões 44px horizontais', () => {
    expect(css).toContain('.canvas-map-shell{display:flex;flex-direction:column')
    expect(css).toContain('.canvas-map-toolbar{flex:none;display:flex')
    expect(css).toContain('.canvas-map-zoom{display:flex;flex-direction:row')
    expect(css).not.toContain('.canvas-map-zoom{position:absolute')
    expect(css).toContain('.canvas-map-zoom button{width:44px;height:44px')
    expect(css).toContain('touch-action:manipulation')
    // avisos de evento não ficam sobre a barra de botões
    expect(css).toContain('.map-overlay-bottom{bottom:60px}')
  })

  it('altura compensada: aldeia inteira cabe no telemóvel com a barra', () => {
    expect(css).toContain('.map-viewport{aspect-ratio:64/51}')
    // telemóvel 390px: viewport 390x311, barra ~52px, palco ~259px
    const fit = fitCamera(390, 259, 1024, 672, 8, 10)
    expect(1024 * fit.scale).toBeLessThanOrEqual(390)
    expect(672 * fit.scale).toBeLessThanOrEqual(259)
  })
})
