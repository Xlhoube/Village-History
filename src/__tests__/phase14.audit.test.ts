import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../engine/config'
import { migrateWorldState } from '../engine/persistence'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { decayRelationships } from '../agents/relationships'

describe('Fase 14 — Correções de auditoria', () => {
  it('doença: probabilidade horária realista e migração de saves antigos', () => {
    expect(DEFAULT_CONFIG.illnessProbability).toBeLessThanOrEqual(0.0003)
    const old = createInitialWorld({}, 1)
    old.config.illnessProbability = 0.0012
    expect(migrateWorldState(old).config.illnessProbability).toBe(DEFAULT_CONFIG.illnessProbability)
  })
  it('romance decai sem interação', () => {
    const s = createInitialWorld({}, 1)
    const [a, b] = s.residents
    a.relationships[b.id] = { targetId: b.id, friendship: 50, romance: 60, rivalry: 0, lastInteractionTick: 0 }
    s.clock.totalTicks = 500
    decayRelationships(s)
    expect(a.relationships[b.id].romance).toBeLessThan(60)
  })
  it('1 ano: sem relações órfãs para visitantes partidos', () => {
    const s = createInitialWorld({ initialResidentCount: 14 }, 42)
    stepTicks(s, 24 * 365)
    const ids = new Set([...s.residents.map((r) => r.id), ...(s.visitors ?? []).map((v) => v.id)])
    for (const r of s.residents) {
      for (const rel of Object.values(r.relationships)) expect(ids.has(rel.targetId)).toBe(true)
    }
    const living = s.residents.filter((r) => r.alive && !r.emigrated)
    expect(living.length).toBeLessThan(35)
    for (const svc of s.services) expect(svc.cash).toBeLessThan(30000)
  }, 120_000)
})
