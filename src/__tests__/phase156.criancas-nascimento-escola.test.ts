import { describe, expect, it } from 'vitest'
import { ensureResidentArrivals } from '../engine/arrivals'
import type { Resident, WorldState } from '../types/simulation'

function makeWorld(opts: { hasSchool: boolean; year: number; child: Partial<Resident> }): WorldState {
  const parent: Resident = {
    id: 'res_colono_1',
    name: 'André Silva',
    firstName: 'André',
    age: 35,
    birthYear: opts.year - 35,
    alive: true,
    emigrated: false,
    parentIds: [],
    profession: 'Carpinteiro',
    arrival: {
      kind: 'colono',
      tick: 0,
      year: opts.year - 10,
      month: 1,
      day: 1,
      hour: 9,
      origin: 'Porto',
      transport: 'de carrinha própria, carregada de móveis e ferramentas, pelo caminho de terra',
      reason: 'fundou a aldeia',
    },
  } as unknown as Resident

  const child: Resident = {
    id: 'res_crianca_7',
    name: 'Inês Silva',
    firstName: 'Inês',
    age: 7,
    birthYear: opts.year - 7,
    alive: true,
    emigrated: false,
    parentIds: [parent.id],
    profession: 'Estudante',
    workplaceServiceId: null,
    ...opts.child,
  } as unknown as Resident

  return {
    villageName: 'Paraíso',
    clock: { year: opts.year, month: 6, day: 15, hour: 12, totalTicks: 10 * 365 * 24 },
    residents: [parent, child],
    services: opts.hasSchool
      ? [{ id: 'srv_escola', name: 'Escola Básica', type: 'escola', permanentlyClosed: false }]
      : [],
    diary: [],
    villageProfile: { id: 'v1', biome: 'costa', foundedAtRealMs: 0, resources: {}, founding: true },
  } as unknown as WorldState
}

describe('phase156 crianças nascidas na aldeia sem escola', () => {
  it('criança de 7 anos nascida depois da chegada dos pais não herda chegada de carrinha', () => {
    const world = makeWorld({ hasSchool: false, year: 2026, child: { arrival: undefined } })
    ensureResidentArrivals(world)
    const child = world.residents.find((r) => r.id === 'res_crianca_7')!
    expect(child.arrival?.kind).toBe('nascimento')
    expect(child.arrival?.transport).toBe('nasceu na aldeia')
    expect(child.arrival?.origin).toBe('Paraíso')
  })

  it('repara save antigo onde criança nascida na aldeia tinha arrival colono/carrinha', () => {
    const world = makeWorld({
      hasSchool: false,
      year: 2026,
      child: {
        arrival: {
          kind: 'colono',
          tick: 0,
          year: 2016,
          month: 1,
          day: 1,
          hour: 9,
          origin: 'Porto',
          transport: 'de carrinha própria, carregada de móveis e ferramentas, pelo caminho de terra',
          reason: 'veio com os pais, ainda criança',
        },
      },
    })
    ensureResidentArrivals(world)
    const child = world.residents.find((r) => r.id === 'res_crianca_7')!
    expect(child.arrival?.kind).toBe('nascimento')
    expect(child.arrival?.transport).toBe('nasceu na aldeia')
  })

  it('criança sem escola não aparece como Estudante (passa a Criança)', () => {
    const world = makeWorld({ hasSchool: false, year: 2026, child: { profession: 'Estudante' } })
    ensureResidentArrivals(world)
    const child = world.residents.find((r) => r.id === 'res_crianca_7')!
    expect(child.profession).toBe('Criança')
  })

  it('mantém Estudante quando existe escola ativa', () => {
    const world = makeWorld({
      hasSchool: true,
      year: 2026,
      child: { profession: 'Estudante', workplaceServiceId: 'srv_escola' },
    })
    ensureResidentArrivals(world)
    const child = world.residents.find((r) => r.id === 'res_crianca_7')!
    expect(child.profession).toBe('Estudante')
  })
})
