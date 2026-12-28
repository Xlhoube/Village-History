import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { hasVisitorAccess, visitorAccessMissing } from '../engine/visitors'

describe('visitor external access requirement', () => {
  it('blocks visitors when only internal paths (edges) exist', () => {
    const world = createInitialWorld({}, 42)
    world.locations = world.locations.filter(
      (l) => l.id !== 'estacao_comboio' && l.id !== 'paragem_autocarro' && l.id !== 'cais',
    )
    world.services = world.services.filter((s) => s.id !== 'srv_autocarro')

    expect(world.edges.length).toBeGreaterThan(0)
    expect(visitorAccessMissing(world)).toHaveLength(3)
    expect(hasVisitorAccess(world)).toBe(false)
  })

  it('allows visitors once at least one external access exists', () => {
    const world = createInitialWorld({}, 42)
    const cais = world.locations.find((l) => l.id === 'cais')
    expect(cais).toBeDefined()

    world.locations = world.locations.filter(
      (l) => l.id !== 'estacao_comboio' && l.id !== 'paragem_autocarro' && l.id !== 'cais',
    )
    world.services = world.services.filter((s) => s.id !== 'srv_autocarro')
    expect(hasVisitorAccess(world)).toBe(false)

    world.locations.push(cais!)
    expect(visitorAccessMissing(world)).toHaveLength(2)
    expect(hasVisitorAccess(world)).toBe(true)
  })
})
