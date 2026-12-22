import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { resolveDecision } from '../engine/decisions'

const setup = { villageName: 'Pinhal Novo', biome: 'floresta' as const, demonym: 'pinhalenses' }
const founding = () => createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Pinhal Novo', setup)
const living = (s: ReturnType<typeof founding>) => s.residents.filter((r) => r.alive && !r.emigrated).length

describe('primeiros dias vivos', () => {
  it('pedido de água nasce nas primeiras horas, sem esperar pelo virar do dia', () => {
    const s = founding()
    stepTicks(s, 3)
    expect(s.pendingDecision?.title).toBe('Construir Rede de Água')
    expect(s.diary.some((d) => d.title.includes('Pedido à Junta'))).toBe(true)
    expect((s.wallPosts ?? []).some((w) => w.text.includes('pedido à Junta'))).toBe(true)
  })

  it('água, luz e saúde deliberados em dias seguidos (não semanas)', () => {
    const s = founding()
    const titles: string[] = []
    for (let tick = 0; tick < 24 * 6 && titles.length < 3; tick++) {
      stepTicks(s, 1)
      if (s.pendingDecision) { titles.push(s.pendingDecision.title); resolveDecision(s, true) }
    }
    expect(titles).toEqual(['Construir Rede de Água', 'Construir Rede de Eletricidade', 'Construir Posto de Saúde'])
    expect(s.services.map((x) => x.id)).toEqual(expect.arrayContaining(['srv_agua', 'srv_luz', 'srv_saude']))
  }, 60000)

  it('colonos chegam nos primeiros dias e há crónica do arranque', () => {
    const s = founding()
    for (let day = 0; day < 7; day++) {
      stepTicks(s, 24)
      if (s.pendingDecision) resolveDecision(s, true)
    }
    expect(living(s)).toBeGreaterThanOrEqual(8) // 2 casais fundadores + 2 chegadas
    expect(s.diary.some((d) => d.title.startsWith('Novos colonos'))).toBe(true)
    expect(s.diary.some((d) => d.title === 'Primeiro conselho na praça')).toBe(true)
  }, 60000)

  it('aldeia de colonos antiga (chegada a 7 dias) é puxada para perto', () => {
    const s = founding()
    s.villageProfile!.founding!.nextArrivalTick = s.clock.totalTicks + 24 * 7
    for (let day = 0; day < 4; day++) {
      stepTicks(s, 24)
      if (s.pendingDecision) resolveDecision(s, true)
    }
    expect(living(s)).toBeGreaterThanOrEqual(6)
  }, 60000)

  it('aldeia clássica mantém cadência semanal e sem crónica de fundação', () => {
    const s = createInitialWorld({}, 42)
    stepTicks(s, 24 * 3)
    expect(s.diary.some((d) => d.title === 'Primeiro conselho na praça')).toBe(false)
    expect(s.villageProfile?.founding).toBeUndefined()
  }, 60000)
})
