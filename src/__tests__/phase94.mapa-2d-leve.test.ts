// Mapa 2D leve sem WebGL (substitui o Godot/iframe, que falhava no
// telemóvel do Silvio): navegação clássica direta no DOM/canvas.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { buildVisitWorld } from '../engine/visitWorld'
import { generateNeighborVillages } from '../engine/neighbors'

const canvas = readFileSync('src/components/CanvasMap.tsx', 'utf8')
const css = readFileSync('src/index.css', 'utf8')

describe('phase94 mapa 2D leve, navegação clássica', () => {
  it('sem iframe, sem WebGL, sem downloads para o mapa abrir', () => {
    for (const f of ['src/components/CanvasMap.tsx', 'src/components/VillageMap.tsx', 'src/components/VisitVillage.tsx']) {
      const src = readFileSync(f, 'utf8')
      expect(src, f).not.toContain('<iframe')
      expect(src.toLowerCase(), f).not.toContain('godot')
    }
    expect(readFileSync('src/world/renderer/mapCanvas.ts', 'utf8')).toContain("getContext('2d')")
    expect(readFileSync('package.json', 'utf8')).not.toContain('unpack-godot')
  })

  it('arrastar faz pan já; pinça, roda e botões fazem zoom; toque seleciona', () => {
    expect(canvas).toContain('onPointerDown')
    expect(canvas).toContain('setPointerCapture')
    expect(canvas).toContain('pointersRef')
    expect(canvas).toContain('ctrl.panBy(dx, dy)')
    expect(canvas).toContain('dist / pinchRef.current') // pinça
    expect(canvas).toContain("addEventListener('wheel'")
    expect(canvas).toContain('passive: false')
    expect(canvas).toContain('zoomButtons(1.45)')
    expect(canvas).toContain('zoomButtons(1 / 1.45)')
    expect(canvas).toContain('pickAt(e.clientX, e.clientY)')
    expect(canvas).toContain('Arrasta para navegar')
    expect(css).toContain('.canvas-map-wrap{touch-action:none')
    expect(css).toContain('.canvas-map-zoom button{width:44px;height:44px')
  })

  it('teclado também navega (+/−/0/setas)', () => {
    expect(canvas).toContain("e.key === '+'")
    expect(canvas).toContain("e.key === '0'")
    expect(canvas).toContain('ArrowLeft')
  })

  it('visita: mundo só-leitura com presidente, hora e serviços da vizinha', () => {
    const [v] = generateNeighborVillages()
    const world = buildVisitWorld(v)
    expect(world.clock.hour).toBe(v.hour)
    expect(world.visitors).toEqual([])
    expect(world.activeDialogues).toEqual([])
    const president = (v.residents ?? []).find((r) => r.president)
    expect(world.juntaPresidentId).toBe(president?.id ?? null)
    // serviços derivados dos edifícios com serviceId, aberto/fechado coerente
    for (const svc of world.services) {
      expect(world.locations.some((l) => l.id === svc.locationId)).toBe(true)
    }
  })

  it('pedido à Junta sempre visível (sticky) e SW sem cache antiga', () => {
    expect(readFileSync('src/App.tsx', 'utf8')).toContain('junta-request')
    expect(css).toContain('.junta-request{position:sticky')
    const sw = readFileSync('public/sw.js', 'utf8')
    expect(sw).toContain('aldeia-viva-v8')
    expect(sw).not.toContain('/godot/')
  })
})
