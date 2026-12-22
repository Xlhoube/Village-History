import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { foundingInfrastructure, foundingNeed } from '../engine/founding'
import { nextBusinessAvailable, openNextBusiness } from '../engine/evolution'
import { resolveDecision } from '../engine/decisions'
import { mapGrowth } from '../world/renderer/growth'

const setup = { villageName: 'Pinhal Novo', biome: 'floresta' as const, demonym: 'pinhalenses' }
const founding = () => createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Pinhal Novo', setup)

describe('serviços mínimos dos primeiros colonos', () => {
  it('prioridade: água, luz e saúde antes de mercado/padaria', () => {
    const s = founding()
    expect(foundingNeed(s)?.businessId).toBe('srv_agua')
    const founder = () => s.residents.find((r) => r.age >= 18 && !r.workplaceServiceId)!
    openNextBusiness(s, founder(), 'srv_agua')
    expect(foundingNeed(s)?.businessId).toBe('srv_luz')
    openNextBusiness(s, founder(), 'srv_luz')
    expect(foundingNeed(s)?.businessId).toBe('srv_saude')
    openNextBusiness(s, founder(), 'srv_saude')
    expect(foundingInfrastructure(s)).toEqual({ water: true, power: true, health: true, missing: [] })
    // só depois dos mínimos é que mercado/padaria entram na fila
    expect(['srv_mercado', 'srv_padaria', null]).toContain(foundingNeed(s)?.businessId ?? null)
    // infra no mapa: edifícios-marco ligados à praça
    for (const id of ['deposito_agua', 'posto_luz', 'centro_saude']) {
      expect(s.locations.some((l) => l.id === id)).toBe(true)
      expect(s.edges.some((e) => e.from === id && e.to === 'praca')).toBe(true)
    }
    const g = mapGrowth(s)
    expect(g.water && g.power && g.health).toBe(true)
    expect(g.lamps).toBeGreaterThan(0)
  })

  it('sem água/luz/saúde pesa no dia a dia; com eles, não', () => {
    const sem = founding()
    const com = founding()
    // mesma seed: uma com os três mínimos instalados, outra sem nenhum
    openNextBusiness(com, com.residents[1], 'srv_agua')
    openNextBusiness(com, com.residents[2], 'srv_luz')
    openNextBusiness(com, com.residents[3], 'srv_saude')
    stepTicks(sem, 24); stepTicks(com, 24)
    expect(sem.residents[0].needs.saude).toBeLessThan(com.residents[0].needs.saude)
    expect(sem.residents[0].mood).toBeLessThan(com.residents[0].mood)
    expect(mapGrowth(sem).lamps).toBe(0)
    expect(mapGrowth(sem).fountain).toBe(false)
  })

  it('pedidos à Junta nascem pela ordem dos mínimos e aprovam', () => {
    const s = founding()
    const titles: string[] = []
    for (let day = 0; day < 60 && titles.length < 3; day++) {
      stepTicks(s, 24)
      if (s.pendingDecision) { titles.push(s.pendingDecision.title); resolveDecision(s, true) }
    }
    expect(titles).toEqual(['Construir Rede de Água', 'Construir Rede de Eletricidade', 'Construir Posto de Saúde'])
    expect(s.services.map((x) => x.id)).toEqual(expect.arrayContaining(['srv_agua', 'srv_luz', 'srv_saude']))
  }, 60000)

  it('aldeia clássica/existente intacta: sem pedidos de infra nem abertura automática', () => {
    const s = createInitialWorld({}, 42)
    expect(foundingNeed(s)).toBeNull()
    expect(nextBusinessAvailable(s)?.foundingOnly).toBeFalsy()
    expect(nextBusinessAvailable(s, 'construcao')?.id).not.toBe('srv_agua')
    expect(nextBusinessAvailable(s, 'tecnologia')?.id).not.toBe('srv_luz')
    expect(s.locations.some((l) => l.id === 'deposito_agua' || l.id === 'posto_luz')).toBe(false)
    const g = mapGrowth(s)
    expect(g.water && g.power && g.health).toBe(true)
    expect(g.lamps).toBe(9)
  })
})
