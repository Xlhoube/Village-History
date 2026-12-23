import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { ensureGovernment } from '../engine/government'
import { resolveDecision, stepDecisions } from '../engine/decisions'
import type { WorldState } from '../types/simulation'

function worldWithRequest(seed: number): WorldState {
  const w = createInitialWorld({}, seed, new Date('2026-12-23T08:00:00'))
  for (const h of w.locations.filter((l) => l.type === 'casa')) {
    h.residentIds = Array.from({ length: h.capacity }, (_, i) => `x${i}`)
  }
  stepDecisions(w, true)
  expect(w.pendingDecision).not.toBeNull()
  return w
}

describe('Governo Local: lista de pedidos com estado', () => {
  it('pedido novo entra na lista como por aprovar', () => {
    const w = worldWithRequest(121)
    const req = (ensureGovernment(w).requests ?? []).find((r) => r.id === w.pendingDecision!.id)
    expect(req?.status).toBe('por_aprovar')
    expect(req?.title).toBe(w.pendingDecision!.title)
  })

  it('sem resposta não se perde: fica a aguardar', () => {
    const w = worldWithRequest(122)
    const title = w.pendingDecision!.title
    w.pendingDecision!.expiresTick = w.clock.totalTicks - 1
    stepDecisions(w, false)
    expect(w.pendingDecision).toBeNull()
    const req = (ensureGovernment(w).requests ?? []).find((r) => r.title === title)
    expect(req?.status).toBe('aguardar')
  })

  it('recusado e aprovado mudam o estado na lista', () => {
    const w1 = worldWithRequest(123)
    const t1 = w1.pendingDecision!.title
    expect(resolveDecision(w1, false).ok).toBe(true)
    expect((ensureGovernment(w1).requests ?? []).find((r) => r.title === t1)?.status).toBe('recusado')

    const w2 = worldWithRequest(124)
    const t2 = w2.pendingDecision!.title
    expect(resolveDecision(w2, true).ok).toBe(true)
    expect((ensureGovernment(w2).requests ?? []).find((r) => r.title === t2)?.status).toBe('aprovado')
  })

  it('save antigo: pedido expirado no histórico volta como a aguardar', () => {
    const w = createInitialWorld({}, 125, new Date('2026-12-23T08:00:00'))
    const gov = ensureGovernment(w)
    gov.requests = undefined
    gov.history = [
      { tick: 10, title: 'Construir uma nova moradia', outcome: 'expirada', cost: 0 },
      { tick: 5, title: 'Festa da aldeia na Praça', outcome: 'rejeitada', cost: 0 },
    ]
    w.pendingDecision = null
    const reqs = ensureGovernment(w).requests ?? []
    expect(reqs.find((r) => r.title.includes('moradia'))?.status).toBe('aguardar')
    expect(reqs.find((r) => r.title.includes('Festa'))?.status).toBe('recusado')
  })

  it('página do Governo mostra a lista com os estados', () => {
    const src = readFileSync('src/components/GovernmentModal.tsx', 'utf8')
    expect(src).toContain('Pedidos à Junta')
    expect(src).toContain('Por aprovar')
    expect(src).toContain('A aguardar')
    expect(src).toContain('Aprovado')
    expect(src).toContain('Recusado')
  })
})
