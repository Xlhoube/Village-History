import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { resolveDecision } from '../engine/decisions'
import { openNextBusiness } from '../engine/evolution'
import { repairServiceOwners } from '../engine/lifecycle'

const setup = { villageName: 'Pinhal Novo', biome: 'floresta' as const, demonym: 'pinhalenses' }
const founding = () => createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Pinhal Novo', setup)

describe('ninguém é dono/funcionário duplicado (auditoria madrugada)', () => {
  it('fundador que já é dono não abre segundo serviço; funcionário sai da equipa antiga', () => {
    const s = founding()
    const [a, b] = s.residents
    const agua = openNextBusiness(s, a, 'srv_agua')!
    expect(agua.ownerId).toBe(a.id)
    expect(openNextBusiness(s, a, 'srv_luz')).toBeNull()
    // b funcionário da água abre a luz: deixa de ser funcionário da água
    agua.employeeIds.push(b.id)
    b.workplaceServiceId = 'srv_agua'
    const luz = openNextBusiness(s, b, 'srv_luz')!
    expect(luz.ownerId).toBe(b.id)
    expect(agua.employeeIds).not.toContain(b.id)
    expect(b.workplaceServiceId).toBe('srv_luz')
  })

  it('reparação diária desfaz dono duplo e funcionário em vários serviços', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 1, 9))
    const owner = s.residents.find((r) => s.services.some((sv) => sv.ownerId === r.id))!
    const others = s.services.filter((sv) => sv.ownerId !== owner.id && !sv.permanentlyClosed)
    others[0].ownerId = owner.id
    others[1].employeeIds.push(owner.id)
    const emp = s.residents.find((r) => r.id !== owner.id && r.age >= 18)!
    for (const sv of others.slice(2, 4)) if (!sv.employeeIds.includes(emp.id)) sv.employeeIds.push(emp.id)
    emp.workplaceServiceId = others[2].id
    repairServiceOwners(s)
    expect(s.services.filter((sv) => sv.ownerId === owner.id && !sv.permanentlyClosed)).toHaveLength(1)
    expect(s.services.filter((sv) => sv.employeeIds.includes(owner.id))).toHaveLength(0)
    expect(s.services.filter((sv) => sv.employeeIds.includes(emp.id))).toHaveLength(1)
  })

  it('1 ano de fundação a aprovar tudo: sem donos duplos nem funcionários fantasmas', () => {
    const s = founding()
    for (let day = 0; day < 365; day++) {
      stepTicks(s, 24)
      if (s.pendingDecision) resolveDecision(s, true)
    }
    const owners = new Map<string, string[]>()
    for (const sv of s.services) {
      if (sv.ownerId && !sv.permanentlyClosed)
        owners.set(sv.ownerId, [...(owners.get(sv.ownerId) ?? []), sv.id])
      for (const eid of sv.employeeIds) {
        const e = s.residents.find((r) => r.id === eid)!
        expect(e.alive && !e.emigrated).toBe(true)
        expect(e.workplaceServiceId).toBe(sv.id)
      }
      if (sv.ownerId && !sv.permanentlyClosed) {
        const o = s.residents.find((r) => r.id === sv.ownerId)!
        expect(o.workplaceServiceId).toBe(sv.id)
      }
    }
    for (const list of owners.values()) expect(list).toHaveLength(1)
  }, 180_000)
})
