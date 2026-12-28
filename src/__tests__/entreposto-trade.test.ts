import { describe, expect, it } from 'vitest'
import { ensureVillageProfile } from '../engine/biomes'
import { ensureGovernment } from '../engine/government'
import { GOODS, stepEntrepostoTrade } from '../engine/interactions'
import { createInitialWorld } from '../engine/simulation'

describe('autonomous inter-Entreposto trading', () => {
  it('imports lacking supplies and exports surplus through the allocated manager', () => {
    const world = createInitialWorld({}, 42)
    const profile = ensureVillageProfile(world)
    const gov = ensureGovernment(world)
    gov.budget = 1500

    const mgrId = world.interVillage?.managerResidentId
    expect(mgrId).toBeTruthy()
    const mgr = world.residents.find((r) => r.id === mgrId)
    expect(mgr).toBeDefined()

    // Ensure ONLY the targeted lacking good has 0 stock and a specialty has surplus
    for (const g of Object.keys(GOODS)) profile.resources[g] = 30
    const lacking = profile.lacks[0] ?? 'queijo'
    const specialty = profile.specialties[0] ?? 'peixe'
    profile.resources[lacking] = 0
    profile.resources[specialty] = 100
    if (world.interVillage) {
      world.interVillage.lastTradeDayKey = ''
      world.interVillage.totalTradeRevenue = 0
      world.interVillage.totalTradeSpent = 0
    }

    const result = stepEntrepostoTrade(world)
    expect(result.imported).toBe(1)
    expect(result.exported).toBe(1)
    expect(profile.resources[lacking]).toBeGreaterThan(0)
    expect(profile.resources[specialty]).toBeLessThan(100)
    expect(world.interVillage?.totalTradeSpent ?? 0).toBeGreaterThan(0)
    expect(world.interVillage?.totalTradeRevenue ?? 0).toBeGreaterThan(0)

    const logText = (world.interVillage?.log ?? []).map((e) => e.text).join(' ')
    expect(logText).toContain(mgr!.name)
    expect(logText).toContain('Entreposto de ')
  })
})
