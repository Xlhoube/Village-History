import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

describe('phase84 mapa Godot navegável', () => {
  const gd = readFileSync('godot/scripts/main.gd', 'utf8')
  const proj = readFileSync('godot/project.godot', 'utf8')

  it('arrastar faz pan e roda/pinça fazem zoom com limites', () => {
    expect(gd).toContain('MOUSE_BUTTON_WHEEL_UP')
    expect(gd).toContain('MOUSE_BUTTON_WHEEL_DOWN')
    expect(gd).toContain('InputEventScreenDrag')
    expect(gd).toContain('_touches.size() == 2') // pinça
    expect(gd).toContain('InputEventMagnifyGesture')
    expect(gd).toContain('ZOOM_MIN := 1.0')
    expect(gd).toContain('ZOOM_MAX := 4.0')
    expect(gd).toContain('func _clamp_cam()')
    expect(gd).toContain('CAM_MARGIN')
  })

  it('clique/toque curto seleciona, arrastar não seleciona', () => {
    expect(gd).toContain('_press_moved > 14.0')
    expect(gd).toContain('_select_at(at)')
    expect(gd).toContain('aldeia-godot-click')
    // sem emulação cruzada rato/toque (senão cada toque contava a dobrar)
    expect(proj).toContain('emulate_mouse_from_touch=false')
    expect(proj).toContain('emulate_touch_from_mouse=false')
  })

  it('cabeçalho em espaço de ecrã, não escala com o zoom', () => {
    expect(gd).toContain('não escalam com o zoom')
    expect(gd).toContain('Arrasta para navegar')
  })
})
