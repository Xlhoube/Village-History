import { describe, expect, it } from 'vitest'
import { ensureVillageProfile } from '../engine/biomes'
import { ensureGovernment } from '../engine/government'
import {
  applyIncomingExchange,
  GOODS,
  hasExternalTradeAccess,
  knownPartners,
  planOutgoingExchanges,
  stepEntrepostoTrade,
} from '../engine/interactions'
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

  it('blocks all trades when the village has no external accesses', () => {
    const world = createInitialWorld({}, 42)
    const profile = ensureVillageProfile(world)
    const gov = ensureGovernment(world)
    gov.budget = 1500

    // Remove all external accesses (train station, bus/road stop, pier)
    world.locations = world.locations.filter(
      (l) => l.id !== 'estacao_comboio' && l.id !== 'paragem_autocarro' && l.id !== 'cais',
    )
    world.services = world.services.filter((s) => s.id !== 'srv_autocarro')
    expect(hasExternalTradeAccess(world)).toBe(false)

    for (const g of Object.keys(GOODS)) profile.resources[g] = 30
    const lacking = profile.lacks[0] ?? 'queijo'
    const specialty = profile.specialties[0] ?? 'peixe'
    profile.resources[lacking] = 0
    profile.resources[specialty] = 120
    if (world.interVillage) world.interVillage.lastTradeDayKey = ''

    const res = stepEntrepostoTrade(world)
    expect(res.imported).toBe(0)
    expect(res.exported).toBe(0)

    const drafts = planOutgoingExchanges(world, knownPartners(world))
    expect(drafts.filter((d) => d.kind === 'comercio')).toHaveLength(0)

    const verdict = applyIncomingExchange(world, {
      id: 'ex_no_access_1',
      kind: 'comercio',
      fromVillageId: 'other',
      fromVillageName: 'Aldeia Vizinha',
      fromBiome: 'montanha',
      toVillageId: profile.id,
      toVillageName: world.villageName,
      good: lacking,
      quantity: 10,
      price: 50,
      createdTick: world.clock.totalTicks,
    })
    expect(verdict.accepted).toBe(false)
  })

  it('blocks outgoing commerce when no manager is allocated to the Entreposto', () => {
    const world = createInitialWorld({}, 42)
    const profile = ensureVillageProfile(world)
    if (world.interVillage) {
      world.interVillage.managerResidentId = null
      world.interVillage.lastTradeDayKey = ''
    }
    const specialty = profile.specialties[0] ?? 'peixe'
    profile.resources[specialty] = 120

    expect(stepEntrepostoTrade(world)).toEqual({ imported: 0, exported: 0 })
    const drafts = planOutgoingExchanges(world, knownPartners(world))
    expect(drafts.filter((d) => d.kind === 'comercio')).toHaveLength(0)
  })
})
