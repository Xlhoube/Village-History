import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

describe('phase91 mapa navegável no telemóvel', () => {
  const gd = readFileSync('godot/scripts/main.gd', 'utf8')
  const shell = readFileSync('godot/web_shell.html', 'utf8')
  const tsx = readFileSync('src/components/GodotMap.tsx', 'utf8')
  const css = readFileSync('src/index.css', 'utf8')

  it('browser não rouba arrasto/pinça: touch-action none no canvas, iframe e wrap', () => {
    expect(shell).toContain('#canvas{touch-action:none')
    expect(shell).toContain("addEventListener('touchmove'")
    expect(shell).toContain('passive: false')
    expect(css).toContain('.godot-map-wrap{touch-action:none')
    expect(css).toContain('.godot-map-frame{touch-action:none')
  })

  it('arrasto a zoom 1 aproxima primeiro (pan era ~nulo com aldeia encaixada)', () => {
    expect(gd).toContain('func _drag_pan(relative: Vector2)')
    expect(gd).toContain('1.7 / cam_zoom')
    expect(gd).toContain('_drag_pan(mm.relative)')
    expect(gd).toContain('_drag_pan(sd.relative)')
  })

  it('botões +/−/⌂ no overlay comandam o zoom do Godot', () => {
    expect(tsx).toContain('godot-map-zoom')
    expect(tsx).toContain("zoomCmd('in')")
    expect(tsx).toContain("zoomCmd('out')")
    expect(tsx).toContain("zoomCmd('reset')")
    expect(tsx).toContain('__aldeiaZoomCmd')
    expect(gd).toContain('func _poll_zoom_cmd()')
    expect(gd).toContain('__aldeiaZoomCmd')
    expect(css).toContain('.godot-map-zoom button{width:44px;height:44px')
  })
})
