import { describe, expect, it } from 'vitest'
import { ensureAutoEntreposto, ensureEntrepostoBuilding } from '../engine/evolution'
import { createInitialWorld } from '../engine/simulation'

describe('ensureEntrepostoBuilding', () => {
  it('creates the entreposto building and service once and updates owner on reassignment', () => {
    const world = createInitialWorld({}, 42)
    // Auto-created on world init
    expect(world.locations.filter((l) => l.id === 'entreposto')).toHaveLength(1)
    // Clear to test explicit creation path
    world.locations = world.locations.filter((l) => l.id !== 'entreposto')
    world.services = world.services.filter((s) => s.id !== 'srv_entreposto')
    const adults = world.residents.filter((r) => r.alive && !r.emigrated && r.age >= 18)
    expect(adults.length).toBeGreaterThanOrEqual(2)

    const first = adults[0]
    const second = adults[1]

    const created = ensureEntrepostoBuilding(world, first.id)
    expect(created).not.toBeNull()
    expect(created?.created).toBe(true)

    const entrepostoLocs = world.locations.filter((l) => l.id === 'entreposto')
    expect(entrepostoLocs).toHaveLength(1)

    const srv = world.services.find((s) => s.id === 'srv_entreposto')
    expect(srv).toBeDefined()
    expect(srv?.ownerId).toBe(first.id)
    expect(srv?.locationId).toBe('entreposto')
    expect(first.workplaceServiceId).toBe('srv_entreposto')
    expect(first.profession).toMatch(/^Gestor(a)? do Entreposto$/)

    const updated = ensureEntrepostoBuilding(world, second.id)
    expect(updated).not.toBeNull()
    expect(updated?.created).toBe(false)
    expect(world.locations.filter((l) => l.id === 'entreposto')).toHaveLength(1)
    expect(world.services.find((s) => s.id === 'srv_entreposto')?.ownerId).toBe(second.id)
  })

  it('automatically appoints an adult manager and constructs the entreposto building', () => {
    const world = createInitialWorld({}, 77)
    // Remove auto-assigned state to simulate an older save
    if (world.interVillage) world.interVillage.managerResidentId = null
    world.locations = world.locations.filter((l) => l.id !== 'entreposto')
    world.services = world.services.filter((s) => s.id !== 'srv_entreposto')

    const res = ensureAutoEntreposto(world)
    expect(res).not.toBeNull()
    expect(res?.created).toBe(true)

    const mgrId = world.interVillage?.managerResidentId
    expect(mgrId).toBeTruthy()
    const mgr = world.residents.find((r) => r.id === mgrId)
    expect(mgr?.alive).toBe(true)
    expect((mgr?.age ?? 0) >= 18).toBe(true)

    expect(world.locations.filter((l) => l.id === 'entreposto')).toHaveLength(1)
    const srv = world.services.find((s) => s.id === 'srv_entreposto')
    expect(srv).toBeDefined()
    expect(srv?.ownerId).toBe(mgrId)
    expect(mgr?.workplaceServiceId).toBe('srv_entreposto')
    expect(mgr?.profession).toMatch(/^Gestor(a)? do Entreposto$/)
  })

  it('does not auto-create entreposto or appoint a manager without external accesses', () => {
    const world = createInitialWorld({ biome: 'floresta' }, 99)
    world.locations = world.locations.filter(
      (l) => l.id !== 'entreposto' && l.id !== 'estacao_comboio' && l.id !== 'paragem_autocarro' && l.id !== 'cais',
    )
    world.services = world.services.filter((s) => s.id !== 'srv_entreposto' && s.id !== 'srv_autocarro')
    if (world.interVillage) {
      world.interVillage.managerResidentId = null
      world.interVillage.log = []
    }

    expect(ensureAutoEntreposto(world)).toBeNull()
    expect(world.locations.filter((l) => l.id === 'entreposto')).toHaveLength(0)
    expect(world.interVillage?.managerResidentId ?? null).toBeNull()
    expect(world.interVillage?.log ?? []).toHaveLength(0)
  })
})
