import { describe, expect, it } from 'vitest'
import { ensureEntrepostoBuilding } from '../engine/evolution'
import { createInitialWorld } from '../engine/simulation'

describe('ensureEntrepostoBuilding', () => {
  it('creates the entreposto building and service once and updates owner on reassignment', () => {
    const world = createInitialWorld({}, 42)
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

    const updated = ensureEntrepostoBuilding(world, second.id)
    expect(updated).not.toBeNull()
    expect(updated?.created).toBe(false)
    expect(world.locations.filter((l) => l.id === 'entreposto')).toHaveLength(1)
    expect(world.services.find((s) => s.id === 'srv_entreposto')?.ownerId).toBe(second.id)
  })
})
