import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { spawnVisitor } from '../engine/visitors'
import { migrateWorldState } from '../engine/persistence'

describe('v3 visitantes externos', () => {
  it('locais estação e cais existem', () => {
    const s = createInitialWorld({}, 42)
    expect(s.locations.some(l => l.id === 'estacao_comboio')).toBe(true)
    expect(s.locations.some(l => l.id === 'cais')).toBe(true)
  })
  it('spawn respeita teto e regista no diário', () => {
    const s = createInitialWorld({ maxVisitors: 2 }, 42)
    expect(spawnVisitor(s, 'comboio', 'turista')).not.toBeNull()
    expect(spawnVisitor(s, 'barco', 'parente')).not.toBeNull()
    expect(spawnVisitor(s, 'comboio', 'turista')).toBeNull()
    expect(s.diary.some(d => d.category === 'visitante')).toBe(true)
  })
  it('visitantes gastam e partem (ou ficam) ao fim da estadia', () => {
    const s = createInitialWorld({ visitorFrequency: 'frequente' }, 7)
    const v = spawnVisitor(s, 'comboio', 'turista')!
    v.departureTick = s.clock.totalTicks + 30
    const cashBefore = s.services.reduce((a, x) => a + x.cash, 0)
    stepTicks(s, 48)
    expect(s.visitors.some(x => x.id === v.id)).toBe(false)
    expect(s.diary.some(d => d.category === 'visitante' && (d.title.includes('partiu') || d.title.includes('ficou')))).toBe(true)
    expect(s.services.reduce((a, x) => a + x.cash, 0)).not.toBe(cashBefore)
  })
  it('migração v2 ganha visitantes e novos locais', () => {
    const s = createInitialWorld({}, 42)
    const old = JSON.parse(JSON.stringify(s))
    delete old.visitors; delete old.counters.visitor
    old.locations = old.locations.filter((l: {id:string}) => l.id !== 'cais' && l.id !== 'estacao_comboio')
    const m = migrateWorldState(old)
    expect(m.visitors).toEqual([])
    expect(m.locations.some(l => l.id === 'cais')).toBe(true)
    expect(m.config.visitorFrequency).toBeDefined()
  })
})
