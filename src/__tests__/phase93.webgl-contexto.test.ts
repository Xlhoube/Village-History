import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseGodotMessage } from '../engine/godotMap'

describe('phase93 contexto WebGL perdido no telemóvel', () => {
  const shell = readFileSync('godot/web_shell.html', 'utf8')
  const map = readFileSync('src/components/GodotMap.tsx', 'utf8')
  const gd = readFileSync('godot/scripts/main.gd', 'utf8')
  const project = readFileSync('godot/project.godot', 'utf8')

  it('sem alerta do motor: interceta em captura e avisa em pt-PT', () => {
    expect(shell).toContain("window.addEventListener('webglcontextlost'")
    expect(shell).toContain('e.stopImmediatePropagation()')
    expect(shell).toContain('}, true);')
    expect(shell).toContain('O mapa perdeu o contexto gráfico. A recuperar…')
    expect(shell).not.toContain('alert(')
    expect(shell).not.toContain('please reload')
    expect(parseGodotMessage({ type: 'aldeia-godot-context-lost' })).toEqual({ type: 'context-lost' })
    expect(parseGodotMessage({ type: 'aldeia-godot-context-restored' })).toEqual({ type: 'context-restored' })
  })

  it('recupera remontando em qualidade leve, com limite de tentativas', () => {
    expect(map).toContain("msg.type === 'context-lost'")
    expect(map).toContain('contextRecoveriesRef.current >= 2')
    expect(map).toContain('setLowQuality(true)')
    expect(map).toContain('setRecovering(true)')
    expect(map).toContain('A recuperar o mapa…')
    expect(map).toContain("isVisit || lowQuality ? '&quality=low'")
    expect(shell).toContain("params.get('recovered') !== '1'")
  })

  it('menos memória/resolução: DPR contido, visita leve, fps e AA reduzidos', () => {
    expect(shell).toContain('const cap = lowQuality ? 1 : 1.5')
    expect(shell).toContain("Object.defineProperty(window, 'devicePixelRatio'")
    expect(gd).toContain('Engine.max_fps = 20')
    expect(gd).toContain('Engine.max_fps = 30')
    expect(project).toContain('anti_aliasing/quality/msaa_2d=0')
    expect(project).toContain('anti_aliasing/quality/screen_space_aa=0')
  })
})
