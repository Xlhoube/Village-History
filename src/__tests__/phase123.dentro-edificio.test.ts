// Dentro de um edifício fechado, o habitante desaparece do mapa:
// anda até à porta, entra e só reaparece quando sai. Vale nos dois
// mapas (Three.js e 2D leve); ao ar livre continua visível.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import type { Location, LocationType } from '../types/simulation'
import {
  anchorForLocation, doorPointForLocation, isIndoorBuilding, personHiddenInside,
} from '../world/renderer/layout'

const loc = (type: LocationType, isOutdoor = false): Location => ({
  id: type, name: type, type, x: 20, y: 10, w: 5, h: 4,
  doorX: 22, doorY: 14, capacity: 10, isOutdoor, description: '',
})

describe('phase123 dentro do edifício desaparece do mapa', () => {
  it('edifícios fechados escondem quem lá está dentro', () => {
    for (const type of ['casa', 'cafe', 'padaria', 'mercado', 'escola', 'centro_saude', 'igreja', 'oficina_grafica', 'agua', 'luz'] as LocationType[]) {
      expect(isIndoorBuilding(loc(type)), type).toBe(true)
      expect(personHiddenInside(loc(type), false), type).toBe(true)
    }
  })

  it('ao ar livre continua visível (praça, praia, plataforma, paragem, cais…)', () => {
    const open: [LocationType, boolean][] = [
      ['praca', true], ['praia', true], ['cais', true], ['cemiterio', true],
      ['paragem_autocarro', true], ['pesca', true], ['estacao_comboio', false],
    ]
    for (const [type, outdoor] of open) {
      expect(isIndoorBuilding(loc(type, outdoor)), type).toBe(false)
      expect(personHiddenInside(loc(type, outdoor), false), type).toBe(false)
    }
    expect(personHiddenInside(undefined, false)).toBe(false)
  })

  it('a caminho continua visível a andar até à porta; só some ao chegar', () => {
    expect(personHiddenInside(loc('cafe'), true)).toBe(false)
    expect(personHiddenInside(loc('cafe'), false)).toBe(true)
  })

  it('a porta é junto à fachada, não encostado cá fora a 25px', () => {
    const cafe = loc('cafe')
    const door = doorPointForLocation(cafe, 0, 1)
    const anchor = anchorForLocation(cafe, 0, 1)
    expect(door.y).toBe((cafe.y + cafe.h) * 16 + 5)
    expect(door.y).toBeLessThan(anchor.y)
    expect(door.x).toBe((cafe.x + cafe.w / 2) * 16)
    // várias pessoas: desfasadas na porta, sem sair da fachada
    const doors = [0, 1, 2, 3].map((slot) => doorPointForLocation(cafe, slot, 4))
    expect(new Set(doors.map((d) => d.x)).size).toBe(4)
    for (const d of doors) {
      expect(d.x).toBeGreaterThan(cafe.x * 16)
      expect(d.x).toBeLessThan((cafe.x + cafe.w) * 16)
    }
  })

  it('Three.js: corpo e nome escondidos dentro; anel fica na porta; toque ignora', () => {
    const three = readFileSync('src/components/ThreeMap.tsx', 'utf8')
    expect(three).toContain('doorPointForLocation(loc, slot, group.length, TILE)')
    expect(three).toContain('const hiddenInside = agent.inside && agent.route.length === 0')
    expect(three).toContain('agent.body.visible = !hiddenInside')
    expect(three).toContain('agent.label.visible = !hiddenInside')
    expect(three).toContain('!agent.sleeping && !agent.inside && !reduced')
    expect(three).toContain('if (a.body.visible) agentObjs.push(a.group)')
  })

  it('2D: não desenha quem está dentro, sem passeio nem balões sobre o telhado', () => {
    const canvas = readFileSync('src/world/renderer/mapCanvas.ts', 'utf8')
    expect(canvas).toContain('doorPointForLocation(loc, slot, group.length, TILE_SIZE)')
    expect(canvas).toContain('personHiddenInside(loc, !!m.transition || m.route.length > 0)')
    expect(canvas).toContain('const insideBuilding = this.personInside(r.id)')
    expect(canvas).toContain('if (!vis || this.personInside(v.id)) continue')
    expect(canvas).toContain("!this.personInside(r.id)).map((r) => r.id)")
    expect(canvas).toContain('if (!vis || this.personInside(r.id)) continue')
  })
})
