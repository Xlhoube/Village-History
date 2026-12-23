import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { resolveDecision } from '../engine/decisions'
import { EARLY_CHOICES, ensureEarlyGame } from '../engine/earlyGame'
import { migrateWorldState } from '../engine/persistence'
import {
  COMMUNITY_GARDEN_ID, ensureCommunityGardenLocation,
  findCommunityGardenPlot, findFreePlot, findPath,
} from '../world/locations'
import type { Location } from '../types/simulation'

const setup = { villageName: 'Valadares', biome: 'costa' as const, demonym: 'valadarenses' }
const founding = (seed = 42) => createInitialWorld({}, seed, new Date(2026, 5, 1, 9), 'Valadares', setup)

const centre = (l: Location) => ({ x: l.x + l.w / 2, y: l.y + l.h / 2 })
const dist = (a: Location, b: Location) => {
  const ca = centre(a); const cb = centre(b)
  return Math.hypot(ca.x - cb.x, ca.y - cb.y)
}
const overlaps = (a: Location, b: Location) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

function sowGarden(s: ReturnType<typeof founding>) {
  const def = EARLY_CHOICES.find((d) => d.id === 'horta_comunitaria')!
  const requester = s.residents.find((r) => r.age >= 18)!
  s.pendingDecision = {
    id: 'early_horta_lote', tick: s.clock.totalTicks,
    expiresTick: s.clock.totalTicks + 48, kind: 'evento_inicial',
    earlyEventId: def.id, targetId: requester.id, requesterId: requester.id,
    requesterName: requester.name, budgetCost: def.costA,
    rejectBudgetCost: def.costB, cost: 1, title: def.title,
    body: def.body(s.villageName), approveLabel: def.optionA,
    rejectLabel: def.optionB, consequence: def.consequenceA,
    rejectConsequence: def.consequenceB, facts: [],
  }
  expect(resolveDecision(s, true).ok).toBe(true)
}

describe('horta comunitária em lote próprio afastado da aldeia', () => {
  it('semear cria o lote fora da praça, sem sobrepor nada e com caminho', () => {
    const s = founding()
    expect(s.locations.some((l) => l.id === COMMUNITY_GARDEN_ID)).toBe(false)
    sowGarden(s)
    const garden = s.locations.find((l) => l.id === COMMUNITY_GARDEN_ID)!
    const praca = s.locations.find((l) => l.id === 'praca')!
    expect(garden.type).toBe('horta')
    expect(garden.isOutdoor).toBe(true)
    expect(dist(garden, praca)).toBeGreaterThanOrEqual(15)
    expect(overlaps(garden, praca)).toBe(false)
    for (const loc of s.locations) {
      if (loc.id !== garden.id) expect(overlaps(garden, loc)).toBe(false)
    }
    // Periferia do mapa (norte, sul ou este), nunca no mar/praia.
    const edge = Math.min(garden.y - 1, 41 - (garden.y + garden.h), 63 - (garden.x + garden.w))
    expect(edge).toBeLessThanOrEqual(5)
    expect(garden.x).toBeGreaterThanOrEqual(15)
    // Caminho da praça até à horta na rede de ruas.
    expect(s.edges.some((e) =>
      (e.from === 'praca' && e.to === COMMUNITY_GARDEN_ID)
      || (e.from === COMMUNITY_GARDEN_ID && e.to === 'praca'))).toBe(true)
    expect(findPath(s.locations, s.edges, 'praca', COMMUNITY_GARDEN_ID).length).toBeGreaterThan(1)
  })

  it('lote reservado: terreno livre futuro nunca nasce em cima da horta', () => {
    const s = founding()
    sowGarden(s)
    const garden = s.locations.find((l) => l.id === COMMUNITY_GARDEN_ID)!
    for (let seed = 1; seed <= 12; seed++) {
      const plot = findFreePlot(s.locations, 5, 4, seed * 977)
      if (!plot) continue
      const rect = { ...garden, x: plot.x, y: plot.y, w: 5, h: 4 }
      expect(overlaps(rect, garden)).toBe(false)
    }
    // Garantir outra vez não move o lote (estável entre sessões).
    const before = { x: garden.x, y: garden.y }
    expect(ensureCommunityGardenLocation(s.locations, s.villageProfile?.layoutSeed)).toBe(false)
    expect({ x: garden.x, y: garden.y }).toEqual(before)
  })

  it('save antigo já pago (horta em cima da praça) ganha o lote afastado', () => {
    const s = founding()
    s.diary.unshift({
      id: 'old_horta_lote', tick: 10, year: 2026, month: 6, day: 2, hour: 9,
      category: 'governo', title: 'Arranque: Horta comunitária na praça — opção A',
      text: 'A horta comunitária nasceu junto à praça. Custo: 50 € do orçamento.',
      residentIds: [], locationId: 'praca', isMilestone: false,
    })
    expect(s.locations.some((l) => l.id === COMMUNITY_GARDEN_ID)).toBe(false)
    const migrated = migrateWorldState(structuredClone(s))
    const garden = migrated.locations.find((l) => l.id === COMMUNITY_GARDEN_ID)!
    const praca = migrated.locations.find((l) => l.id === 'praca')!
    expect(garden).toBeTruthy()
    expect(dist(garden, praca)).toBeGreaterThanOrEqual(15)
    expect(overlaps(garden, praca)).toBe(false)
    // Migrar outra vez mantém exatamente o mesmo lote.
    const again = migrateWorldState(structuredClone(migrated))
    const garden2 = again.locations.find((l) => l.id === COMMUNITY_GARDEN_ID)!
    expect({ x: garden2.x, y: garden2.y }).toEqual({ x: garden.x, y: garden.y })
    // E o ensure do arranque também o cria sem migração.
    ensureEarlyGame(s)
    expect(s.locations.some((l) => l.id === COMMUNITY_GARDEN_ID)).toBe(true)
  })

  it('sementes/biomas variados: lote sempre afastado e sem sobreposições', () => {
    for (const biome of ['costa', 'montanha', 'planicie', 'floresta'] as const) {
      for (const seed of [3, 17, 42, 99, 1234]) {
        const s = createInitialWorld({}, seed, new Date(2026, 5, 1, 9), 'Aldeia', {
          villageName: 'Aldeia', biome, demonym: 'aldeões',
        })
        const plot = findCommunityGardenPlot(s.locations, s.villageProfile?.layoutSeed)
        expect(plot).toBeTruthy()
        const praca = s.locations.find((l) => l.id === 'praca')!
        const rect = { ...praca, x: plot!.x, y: plot!.y, w: 6, h: 4 }
        expect(dist(rect, praca)).toBeGreaterThanOrEqual(15)
        for (const loc of s.locations) expect(overlaps(rect, loc)).toBe(false)
      }
    }
  })

  it('mapas desenham a horta no lote dela, não na praça; habitantes lá vão', () => {
    const three = readFileSync('src/components/ThreeMap.tsx', 'utf8')
    const canvas = readFileSync('src/world/renderer/mapCanvas.ts', 'utf8')
    const utility = readFileSync('src/agents/utility.ts', 'utf8')
    expect(three).toContain("loc.type === 'horta'")
    expect(three).toContain('lote próprio afastado da aldeia')
    expect(three).not.toContain('hg.position.set(5.6, 0, 3.4)')
    expect(canvas).toContain('drawCommunityGarden(ctx, loc, world)')
    expect(canvas).toContain('const hx = garden.x * T')
    expect(canvas).not.toContain('drawCommunityGarden(ctx, praca, world)')
    expect(utility).toContain('A cuidar da horta comunitária')
  })
})
