import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

describe('phase92 navegação como o mapa clássico', () => {
  const gd = readFileSync('godot/scripts/main.gd', 'utf8')
  const tsx = readFileSync('src/components/GodotMap.tsx', 'utf8')
  const css = readFileSync('src/index.css', 'utf8')

  it('overlay DOM com Pointer Events: arrastar, pinça, roda, toque', () => {
    expect(tsx).toContain('godot-map-nav')
    expect(tsx).toContain('onPointerDown')
    expect(tsx).toContain('setPointerCapture')
    expect(tsx).toContain('pointersRef')
    expect(tsx).toContain("sendCam(['pan'")
    expect(tsx).toContain("sendCam(['zoom'")
    expect(tsx).toContain("sendCam(['tap'")
    expect(tsx).toContain("sendCam(['dbl'")
    expect(tsx).toContain("addEventListener('wheel'")
    expect(tsx).toContain('passive: false')
    expect(css).toContain('.godot-map-nav{position:absolute;inset:0;z-index:4;touch-action:none')
  })

  it('botões reais acima do overlay, sem serem roubados por ele', () => {
    expect(css).toContain('.godot-map-zoom{position:absolute;right:8px;bottom:8px;z-index:6')
    expect(tsx).toContain('onPointerDown={(e) => e.stopPropagation()}')
    expect(tsx).toContain("zoomCmd('in')")
    expect(tsx).toContain("zoomCmd('reset')")
  })

  it('canal direto + fila de reserva, sem depender de poll lento', () => {
    expect(tsx).toContain('__aldeiaCam')
    expect(tsx).toContain('__aldeiaCamQueue')
    expect(gd).toContain('JavaScriptBridge.create_callback(_on_cam_js)')
    expect(gd).toContain('func _drain_cam_queue()')
    expect(gd).toContain('_drain_cam_queue()')
  })

  it('câmara suave como o clássico: alvo + damp lambda 7, pan imediato', () => {
    expect(gd).toContain('cam_tzoom')
    expect(gd).toContain('exp(-7.0 * delta)')
    expect(gd).toContain('cam_center = cam_tcenter')
  })
})
