import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('phase80 mapa Godot sem ecrã de apresentação', () => {
  it('shell próprio sem splash/logo, só indicador discreto', () => {
    const shell = readFileSync('godot/web_shell.html', 'utf8')
    expect(shell).toContain('$GODOT_URL')
    expect(shell).toContain('$GODOT_CONFIG')
    expect(shell).not.toContain('status-splash')
    expect(shell).not.toContain('index.png')
    expect(shell).toContain('aria-label="A carregar o mapa"')
    const preset = readFileSync('godot/export_presets.cfg', 'utf8')
    expect(preset).toContain('html/custom_html_shell="res://web_shell.html"')
    const project = readFileSync('godot/project.godot', 'utf8')
    expect(project).toContain('boot_splash/show_image=false')
  })

  it('iframe fica invisível até ready e sem faixa de carregamento', () => {
    const map = readFileSync('src/components/GodotMap.tsx', 'utf8')
    expect(map).toContain('godot-map-frame is-ready')
    expect(map).toContain('godot-map-spinner')
    expect(map).not.toContain('A carregar o mapa Godot')
    const css = readFileSync('src/index.css', 'utf8')
    expect(css).toContain('.godot-map-frame{display:block;width:100%;height:100%;border:0;opacity:0')
    expect(css).toContain('.godot-map-frame.is-ready{opacity:1}')
  })

  it('build retira splash mesmo de um export com shell padrão', () => {
    const unpack = readFileSync('scripts/unpack-godot.mjs', 'utf8')
    expect(unpack).toContain('status-splash')
    expect(unpack).toContain("rmSync(join(outDir, 'index.png')")
  })
})
