import { describe, expect, it } from 'vitest'
import { coverCamera, fitCamera } from '../world/renderer/layout'
import villageMap from '../components/VillageMap.tsx?raw'
import fullscreenCss from '../fullscreen.css?raw'
import indexCss from '../index.css?raw'
import mapCanvas from '../world/renderer/mapCanvas.ts?raw'

describe('fullscreen: correções ao vivo (móvel)', () => {
  it('controlos do mapa fora do overlay inferior (não ficam cortados)', () => {
    const overlayStart = villageMap.indexOf('map-overlay-bottom')
    const zoomStart = villageMap.indexOf('zoom-controls map-zoom')
    expect(overlayStart).toBeGreaterThan(-1)
    expect(zoomStart).toBeGreaterThan(overlayStart)
    // o bloco de zoom já não está dentro do overlay: fecha antes dele
    const between = villageMap.slice(overlayStart, zoomStart)
    expect(between).toContain('</div>')
    // ancorados ao canto superior direito, longe do cais/barco (oeste)
    expect(indexCss).toContain('.map-zoom{position:absolute;right:8px;top:8px')
    expect(indexCss).not.toContain('top:50%;transform:translateY(-50%)')
  })

  it('barra fina fixa e sólida em ecrã total', () => {
    expect(fullscreenCss).toContain('.map-fs-bar')
    expect(fullscreenCss).toContain('position: fixed; top: 0')
    expect(fullscreenCss).toContain('background: rgba(18, 28, 36, 0.88)')
    expect(fullscreenCss).toContain('100dvh')
  })

  it('cover preenche o ecrã em retrato; fit mostra tudo', () => {
    // telemóvel ao alto: 390x780, mapa 64x42 tiles * 16px
    const cover = coverCamera(390, 780, 1024, 672)
    expect(672 * cover.scale).toBeCloseTo(780) // altura cheia, sem faixa vazia
    expect(1024 * cover.scale).toBeGreaterThan(390) // corta laterais (arrastar)
    const fit = fitCamera(390, 780, 1024, 672, 8, 10)
    expect(1024 * fit.scale).toBeLessThanOrEqual(390)
    expect(villageMap).toContain('coverViewport')
    expect(villageMap).toContain('fsFitAll') // Centrar alterna preencher/ver tudo
  })

  it('sair do ecrã total reenquadra e sincroniza o canvas (sem faixa azul)', () => {
    expect(villageMap).toContain('[0, 80, 300, 700]')
    expect(villageMap).toContain('canvas.width = Math.max(1, Math.floor(r.width * dpr))')
    expect(indexCss).not.toContain('background: #2d6a87')
  })

  it('costa estendida em vez de gradiente vazio fora do mapa', () => {
    expect(mapCanvas).toContain('drawBackdrop')
    expect(mapCanvas).not.toContain("bg.addColorStop(0.32, '#7fae9d')")
  })
})
