import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseGodotMessage } from '../engine/godotMap'

describe('phase81 Godot vivo, sem mapa clássico', () => {
  it('colonos passeiam, animais/folhas/fonte animados no Godot', () => {
    const gd = readFileSync('godot/scripts/main.gd', 'utf8')
    expect(gd).toContain('wander_phase')
    expect(gd).toContain('_draw_animal')
    expect(gd).toContain('"cao"')
    expect(gd).toContain('"galinha"')
    expect(gd).toContain('_draw_leaves')
    expect(gd).toContain('draw_arc')
    expect(gd).toContain('aldeia-godot-photo')
  })
  it('foto do dia validada; payloads maus recusados', () => {
    expect(parseGodotMessage({ type: 'aldeia-godot-photo', dataUrl: 'data:image/png;base64,AAAA' }))
      .toEqual({ type: 'photo', dataUrl: 'data:image/png;base64,AAAA' })
    expect(parseGodotMessage({ type: 'aldeia-godot-photo', dataUrl: 'https://evil.example/x.png' })).toBeNull()
    expect(parseGodotMessage({ type: 'aldeia-godot-photo', dataUrl: 5 })).toBeNull()
  })
  it('sem alternador nem canvas clássico na UI do mapa', () => {
    const map = readFileSync('src/components/VillageMap.tsx', 'utf8')
    expect(map).not.toContain('map-mode-toggle')
    expect(map).not.toContain('<canvas')
    expect(readFileSync('src/engine/godotMap.ts', 'utf8')).not.toContain('classico')
  })
})
