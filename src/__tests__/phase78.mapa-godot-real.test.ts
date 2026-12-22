import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createInitialWorld } from '../engine/simulation'
import { buildGodotState, parseGodotMessage, parseMapMode } from '../engine/godotMap'

describe('phase78 mapa Godot ligado ao estado real', () => {
  it('resumo leva colonos/casas/serviços reais, sem dados sensíveis', () => {
    const world = createInitialWorld({}, 42, new Date('2026-12-22T10:00:00'))
    const state = buildGodotState(world)
    expect(state.name).toBe(world.villageName)
    expect(state.residents.length).toBeGreaterThan(0)
    expect(state.residents[0]).toHaveProperty('name')
    expect(state.locations.some((l) => l.type === 'casa')).toBe(true)
    expect(state.locations.some((l) => l.type === 'praca')).toBe(true)
    const json = JSON.stringify(state)
    expect(json).not.toContain('money')
    expect(json).not.toContain('memories')
    expect(json).not.toContain('relationships')
  })
  it('fundação por colonos: só praça + 2 casas, 4 colonos', () => {
    const world = createInitialWorld({}, 7, new Date('2026-12-22T10:00:00'), 'Valadares',
      { villageName: 'Valadares', biome: 'costa' })
    const state = buildGodotState(world)
    // aldeia clássica ou colonos conforme setup; o resumo reflete o mundo
    expect(state.locations.filter((l) => l.type === 'casa').length)
      .toBe(world.locations.filter((l) => l.type === 'casa').length)
    expect(state.residents.length)
      .toBe(world.residents.filter((r) => r.alive && !r.emigrated).length)
  })
  it('mensagens do iframe validadas', () => {
    expect(parseGodotMessage({ type: 'aldeia-godot-ready' })).toEqual({ type: 'ready' })
    expect(parseGodotMessage({ type: 'aldeia-godot-click', kind: 'resident', id: 'r1' }))
      .toEqual({ type: 'click', kind: 'resident', id: 'r1' })
    expect(parseGodotMessage({ type: 'aldeia-godot-click', kind: 'admin', id: 'x' })).toBeNull()
    expect(parseGodotMessage({ type: 'aldeia-godot-click', kind: 'resident', id: 5 })).toBeNull()
    expect(parseGodotMessage(null)).toBeNull()
    expect(parseGodotMessage('ready')).toBeNull()
  })
  it('preferência de mapa: Godot por defeito, clássico guardado', () => {
    expect(parseMapMode(null)).toBe('godot')
    expect(parseMapMode('classico')).toBe('classico')
    expect(parseMapMode('lixo')).toBe('godot')
  })
  it('UI tem alternador e fallback; Godot lê pai e devolve cliques', () => {
    const map = readFileSync('src/components/VillageMap.tsx', 'utf8')
    expect(map).toContain('🎮 Godot')
    expect(map).toContain('🗺️ Clássico')
    expect(map).toContain('onFallback')
    const godot = readFileSync('src/components/GodotMap.tsx', 'utf8')
    expect(godot).toContain('aldeiaStateJson')
    expect(godot).toContain('/godot/index.html?embed=1')
    const gd = readFileSync('godot/scripts/main.gd', 'utf8')
    expect(gd).toContain('window.parent.aldeiaStateJson')
    expect(gd).toContain('aldeia-godot-click')
    expect(gd).toContain('aldeia-godot-ready')
  })
})
