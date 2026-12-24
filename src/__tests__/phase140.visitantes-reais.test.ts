import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { resolveDecision } from '../engine/decisions'
import { resolveVisitorTransport, spawnVisitor, visitorArrivalLocationId } from '../engine/visitors'
import { migrateWorldState } from '../engine/persistence'

const setup = { villageName: 'Pinhal Novo', biome: 'floresta' as const, demonym: 'pinhalenses' }
const founding = () => createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Pinhal Novo', setup)

describe('visitantes só com transporte e locais reais (auditoria madrugada)', () => {
  it('aldeia de colonos sem estação nem cais: chega de carrinha à praça', () => {
    const s = founding()
    expect(s.locations.some((l) => l.id === 'estacao_comboio' || l.id === 'cais')).toBe(false)
    expect(resolveVisitorTransport(s, 'comboio')).toBe('carrinha')
    expect(resolveVisitorTransport(s, 'barco')).toBe('carrinha')
    expect(visitorArrivalLocationId('carrinha')).toBe('praca')
    const v = spawnVisitor(s, 'comboio', 'turista')!
    expect(v.transport).toBe('carrinha')
    expect(v.locationId).toBe('praca')
    expect(v.reason).not.toContain('praia')
    const entry = s.diary.find((d) => d.title.includes('chegou'))!
    expect(entry.title).toContain('chegou de carrinha')
    expect(entry.locationId).toBe('praca')
  })

  it('aldeia clássica com estação e cais mantém comboio e barco', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 1, 9))
    expect(resolveVisitorTransport(s, 'comboio')).toBe('comboio')
    expect(resolveVisitorTransport(s, 'barco')).toBe('barco')
    expect(spawnVisitor(s, 'barco', 'parente')!.locationId).toBe('cais')
  })

  it('60 dias de fundação: visitantes e diário nunca apontam para locais inexistentes', () => {
    const s = founding()
    for (let day = 0; day < 60; day++) {
      stepTicks(s, 24)
      if (s.pendingDecision) resolveDecision(s, true)
      const locIds = new Set(s.locations.map((l) => l.id))
      for (const v of s.visitors) {
        expect(locIds.has(v.locationId)).toBe(true)
        expect(locIds.has(v.lodgingLocationId)).toBe(true)
        if (v.transport === 'comboio') expect(locIds.has('estacao_comboio')).toBe(true)
        if (v.transport === 'barco') expect(s.locations.some((l) => l.id === 'cais' && l.type === 'cais')).toBe(true)
      }
    }
    const locIds = new Set(s.locations.map((l) => l.id))
    for (const d of s.diary.filter((x) => x.category === 'visitante')) {
      if (d.locationId) expect(locIds.has(d.locationId)).toBe(true)
      expect(d.title).not.toMatch(/chegou de (comboio|barco)|partiu de (comboio|barco)/)
    }
  }, 120_000)

  it('save antigo com visitante fantasma é reparado na migração', () => {
    const s = founding()
    const v = spawnVisitor(s, 'comboio', 'turista')!
    v.transport = 'comboio'
    v.locationId = 'praia'
    v.lodgingLocationId = 'cafe'
    const m = migrateWorldState(JSON.parse(JSON.stringify(s)))
    const mv = m.visitors.find((x) => x.id === v.id)!
    expect(mv.transport).toBe('carrinha')
    expect(mv.locationId).toBe('praca')
    expect(mv.lodgingLocationId).toBe('praca')
  })
})
