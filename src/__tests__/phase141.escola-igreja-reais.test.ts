import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { resolveDecision } from '../engine/decisions'
import { celebrateMarriage } from '../agents/relationships'
import { handleDeath } from '../engine/lifecycle'
import { migrateWorldState } from '../engine/persistence'

const setup = { villageName: 'Pinhal Novo', biome: 'floresta' as const, demonym: 'pinhalenses' }
const founding = () => createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Pinhal Novo', setup)

describe('escola/igreja só quando existem; sem relações órfãs (auditoria madrugada)', () => {
  it('fundadores não trazem relações para quem não veio', () => {
    const s = founding()
    const ids = new Set(s.residents.map((r) => r.id))
    for (const r of s.residents)
      for (const rel of Object.values(r.relationships)) expect(ids.has(rel.targetId)).toBe(true)
    for (const r of s.residents)
      for (const m of r.memories)
        if (m.locationId) expect(s.locations.some((l) => l.id === m.locationId)).toBe(true)
  })

  it('criança em aldeia sem escola estuda em casa, sem workplace fantasma', () => {
    const s = founding()
    // 90 dias a aprovar pedidos: pode nascer escola entretanto — nesse
    // caso o workplace passa a ser real; nunca aponta para o vazio.
    for (let day = 0; day < 90; day++) {
      stepTicks(s, 24)
      if (s.pendingDecision) resolveDecision(s, true)
      const svcIds = new Set(s.services.map((x) => x.id))
      for (const r of s.residents.filter((x) => x.alive && !x.emigrated))
        if (r.workplaceServiceId) expect(svcIds.has(r.workplaceServiceId)).toBe(true)
    }
    const locIds = new Set(s.locations.map((l) => l.id))
    for (const d of s.diary) if (d.locationId) expect(locIds.has(d.locationId)).toBe(true)
  }, 120_000)

  it('casamento e funeral sem igreja são na praça/cemitério, sem Igreja Matriz', () => {
    const s = founding()
    const [a, b] = s.residents.filter((r) => r.age >= 18)
    a.partnerId = null; b.partnerId = null; a.isMarried = false; b.isMarried = false
    celebrateMarriage(s, a, b)
    const wedding = s.diary.find((d) => d.category === 'casamento')!
    expect(wedding.locationId).toBe('praca')
    expect(wedding.text).not.toContain('Igreja Matriz')
    const elder = s.residents.find((r) => r.id !== a.id && r.id !== b.id)!
    handleDeath(s, elder, 'causas naturais')
    const death = s.diary.find((d) => d.category === 'morte')!
    expect(death.locationId).toBe('cemiterio')
    expect(death.text).not.toContain('Igreja Matriz')
  })

  it('migração poda relações órfãs de saves antigos', () => {
    const s = founding()
    s.residents[0].relationships['res_999'] = {
      targetId: 'res_999', friendship: 50, romance: 0, rivalry: 0, lastInteractionTick: 0,
    }
    const m = migrateWorldState(JSON.parse(JSON.stringify(s)))
    expect(m.residents[0].relationships['res_999']).toBeUndefined()
  })
})
