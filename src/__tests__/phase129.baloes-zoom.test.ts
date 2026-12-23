// Balões de conversa/pensamento só com zoom aproximado: com a aldeia
// inteira à vista (zoom out) não se vê nenhum; ao aproximar de uma
// personagem aparecem, nos dois mapas (Three.js e 2D leve).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import type { Resident, WorldState } from '../types/simulation'
import { bubbleVisibilityForZoom, mapBubbles, thoughtTextForResident } from '../world/renderer/bubbles'

const resident = (id: string, firstName: string): Resident => ({
  id, firstName, alive: true, emigrated: false, statusIcon: 'none', lifeStage: 'adulto',
  locationId: 'praca', x: 30, y: 20, isSick: false, pregnancy: null, mood: 0,
  currentAction: 'A passear na praça', reflections: [],
  needs: { fome: 80, sono: 80, energia: 80, saude: 80, dinheiro: 80, socializacao: 80, diversao: 80, proposito: 80 },
} as unknown as Resident)

function dayWorld(): WorldState {
  return {
    clock: { hour: 10, totalTicks: 1000 },
    weather: { condition: 'sol' },
    residents: [resident('r1', 'Rosa'), resident('r2', 'Zé'), resident('r3', 'Ana')],
    visitors: [],
    activeDialogues: [],
  } as unknown as WorldState
}

describe('phase129 balões só com zoom in', () => {
  it('zoom out não mostra nada; zoom in mostra, com transição suave', () => {
    expect(bubbleVisibilityForZoom(1)).toBe(0) // aldeia inteira
    expect(bubbleVisibilityForZoom(1.2)).toBe(0)
    expect(bubbleVisibilityForZoom(1.5)).toBeGreaterThan(0)
    expect(bubbleVisibilityForZoom(1.5)).toBeLessThan(1)
    expect(bubbleVisibilityForZoom(1.9)).toBe(1) // duplo toque
    expect(bubbleVisibilityForZoom(3)).toBe(1)
    expect(bubbleVisibilityForZoom(Number.NaN)).toBe(0)
  })

  it('conversa ativa tem prioridade e a linha roda entre quem fala', () => {
    const s = dayWorld()
    const [a, b, c] = s.residents
    s.activeDialogues = [{
      id: 'dlg_teste', tick: s.clock.totalTicks, ttlTicks: 3,
      locationId: a.locationId, x: a.x, y: a.y,
      speakerId: a.id, speakerName: a.firstName,
      listenerId: b.id, listenerName: b.firstName,
      lines: [
        { speakerId: a.id, text: 'Bom dia! Viste o mar hoje?' },
        { speakerId: b.id, text: 'Vi, estava lindo.' },
      ],
      topic: 'teste',
    }]
    const visibleIds = [a.id, b.id, c.id]
    const first = mapBubbles(s, { visibleIds, max: 3, nowMs: 0 })
    expect(first[0].kind).toBe('conversa')
    expect([a.id, b.id]).toContain(first[0].personId)
    // quem conversa não tem também balão de pensamento
    expect(first.filter((x) => x.personId === a.id || x.personId === b.id)).toHaveLength(1)
    // mais tarde, a outra pessoa responde (linha seguinte)
    const later = mapBubbles(s, { visibleIds, max: 3, nowMs: 4500 })
    expect(later[0].kind).toBe('conversa')
    expect(later[0].personId).not.toBe(first[0].personId)
    expect(later[0].text).not.toBe(first[0].text)
  })

  it('sem conversa, quem está perto do foco mostra pensamento coerente', () => {
    const s = dayWorld()
    const [a, b] = s.residents
    s.activeDialogues = []
    a.needs.fome = 10
    const bubbles = mapBubbles(s, { visibleIds: [b.id, a.id], focusId: a.id, max: 2, nowMs: 0 })
    expect(bubbles[0]).toMatchObject({ personId: a.id, kind: 'pensamento' })
    expect(bubbles[0].text).toMatch(/fome|pãozinho/)
    // reflexão recente é o pensamento mostrado
    a.reflections = [{ tick: s.clock.totalTicks, text: 'A aldeia está a crescer bem.', sentiment: 0.5 }]
    expect(thoughtTextForResident(s, a, 0)).toBe('A aldeia está a crescer bem.')
  })

  it('à noite e sem ninguém visível não há balões', () => {
    const s = dayWorld()
    expect(mapBubbles(s, { visibleIds: [], nowMs: 0 })).toEqual([])
    s.clock.hour = 23
    expect(mapBubbles(s, { visibleIds: s.residents.map((r) => r.id), nowMs: 0 })).toEqual([])
  })

  it('os dois mapas ligam os balões ao zoom e escondem no zoom out', () => {
    const three = readFileSync('src/components/ThreeMap.tsx', 'utf8')
    expect(three).toContain('bubbleVisibilityForZoom(homeDist / Math.max(1, cam.dist))')
    expect(three).toContain('if (visibility <= 0)')
    expect(three).toContain('mapBubbles(world, { visibleIds: near, focusId, max: 3, nowMs })')
    expect(three).toContain('a.body.visible && !a.sleeping') // dentro de edifício: sem balão
    const canvas = readFileSync('src/world/renderer/mapCanvas.ts', 'utf8')
    expect(canvas).toContain('bubbleVisibilityForZoom(fit > 0 ? this.scale / fit : 1)')
    expect(canvas).toContain('if (visibility <= 0) return')
    expect(canvas).toContain('mapBubbles(world, { visibleIds, focusId, max: 3, nowMs: now })')
  })
})
