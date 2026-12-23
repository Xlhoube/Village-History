import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { resolveDecision } from '../engine/decisions'
import {
  EARLY_CHOICES, ensureEarlyGame, hasCommunityGarden, stepCommunityGarden,
} from '../engine/earlyGame'
import { mapGrowth } from '../world/renderer/growth'

const setup = { villageName: 'Valadares', biome: 'costa' as const, demonym: 'valadarenses' }
const founding = () => createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Valadares', setup)

function sowGarden(s: ReturnType<typeof founding>) {
  const def = EARLY_CHOICES.find((d) => d.id === 'horta_comunitaria')!
  const requester = s.residents.find((r) => r.age >= 18)!
  s.pendingDecision = {
    id: 'early_horta_test', tick: s.clock.totalTicks,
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

describe('horta comunitária visível e a produzir alimento', () => {
  it('sem semear não há horta no mapa; opção A cria estado e mapa mostra', () => {
    const s = founding()
    expect(hasCommunityGarden(s)).toBe(false)
    expect(mapGrowth(s).communityGarden).toBe(false)
    expect(mapGrowth(s).gardens).toBe(false)
    sowGarden(s)
    expect(s.villageProfile?.founding?.communityGarden).toBeTruthy()
    expect(hasCommunityGarden(s)).toBe(true)
    expect(mapGrowth(s).communityGarden).toBe(true)
    expect(mapGrowth(s).gardens).toBe(true)
  })

  it('colheita diária alimenta habitantes, regista kg e não duplica no mesmo dia', () => {
    const s = founding()
    sowGarden(s)
    for (const r of s.residents) r.needs.fome = 40
    const before = s.residents.map((r) => r.needs.fome)
    const harvest = stepCommunityGarden(s, true)
    expect(harvest).toBeTruthy()
    expect(harvest!.foodKg).toBeGreaterThan(0)
    s.residents.forEach((r, i) => expect(r.needs.fome).toBeGreaterThan(before[i]))
    const garden = s.villageProfile!.founding!.communityGarden!
    expect(garden.harvests).toBe(1)
    expect(garden.foodKg).toBe(harvest!.foodKg)
    expect(s.diary.some((d) => d.title.includes('Colheita da horta'))).toBe(true)
    // mesmo dia outra vez: sem segunda colheita
    expect(stepCommunityGarden(s, true)).toBeNull()
    expect(garden.harvests).toBe(1)
  })

  it('save antigo de quem já pagou recupera a horta do diário e volta a colher', () => {
    const s = founding()
    s.diary.unshift({
      id: 'old_horta', tick: 10, year: 2026, month: 6, day: 2, hour: 9,
      category: 'governo', title: 'Arranque: Horta comunitária na praça — opção A',
      text: 'A horta comunitária nasceu junto à praça. Custo: 50 € do orçamento.',
      residentIds: [], locationId: 'praca', isMilestone: false,
    })
    expect(mapGrowth(s).communityGarden).toBe(true)
    ensureEarlyGame(s)
    expect(s.villageProfile?.founding?.communityGarden?.sinceTick).toBe(10)
    for (const r of s.residents) r.needs.fome = 30
    expect(stepCommunityGarden(s, true)?.foodKg).toBeGreaterThan(0)
  })

  it('simulação diária colhe sozinha (app fechada/servidor incluído)', () => {
    const s = founding()
    sowGarden(s)
    stepTicks(s, 24 * 3)
    const garden = s.villageProfile!.founding!.communityGarden!
    expect(garden.harvests).toBeGreaterThanOrEqual(2)
    expect(garden.foodKg).toBeGreaterThan(0)
  }, 60000)

  it('mapas desenham a horta no lote afastado (Three.js e 2D)', () => {
    const three = readFileSync('src/components/ThreeMap.tsx', 'utf8')
    const canvas = readFileSync('src/world/renderer/mapCanvas.ts', 'utf8')
    expect(three).toContain('horta comunitária no seu lote próprio afastado da aldeia')
    expect(three).toContain("symbolSign('🥕'")
    expect(canvas).toContain('drawCommunityGarden')
    expect(canvas).toContain('growth.communityGarden')
  })
})
