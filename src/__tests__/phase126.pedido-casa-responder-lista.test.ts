import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { ensureGovernment } from '../engine/government'
import { resolveGovernmentRequest, stepDecisions } from '../engine/decisions'
import type { WorldState } from '../types/simulation'

/** Save antigo do Silvio: pedido de casa expirado, só na lista. */
function oldSaveWithHouseRequest(seed: number): WorldState {
  const w = createInitialWorld({}, seed, new Date('2026-12-23T08:00:00'))
  const gov = ensureGovernment(w)
  gov.requests = undefined
  gov.history = [{ tick: 10, title: 'Licença e apoio para uma nova casa', outcome: 'expirada', cost: 0 }]
  gov.budget = 2400
  w.pendingDecision = null
  ensureGovernment(w) // reconstrói a lista: aguardar, sem tipo/custo
  return w
}

describe('Pedido de casa: aviso e responder na lista do Governo', () => {
  it('save antigo infere tipo/custo e o aviso volta a aparecer', () => {
    const w = oldSaveWithHouseRequest(1261)
    const req = (ensureGovernment(w).requests ?? []).find((r) => r.title.includes('nova casa'))
    expect(req?.status).toBe('aguardar')
    expect(req?.kind).toBe('nova_casa')
    expect(req?.cost).toBe(900)
    expect(w.pendingDecision).toBeNull()
    w.clock.totalTicks += 72 // já passaram dias desde que ficou sem resposta
    stepDecisions(w, false)
    // Reapresentado com aviso, como os negócios.
    expect(w.pendingDecision?.kind).toBe('nova_casa')
    expect(w.pendingDecision?.title).toContain('nova casa')
    expect((ensureGovernment(w).requests ?? []).find((r) => r.id === req!.id)?.status).toBe('por_aprovar')
  })

  it('aprovar na lista constrói a casa e debita o orçamento', () => {
    const w = oldSaveWithHouseRequest(1262)
    const req = (ensureGovernment(w).requests ?? [])[0]
    const housesBefore = w.locations.filter((l) => l.type === 'casa').length
    const res = resolveGovernmentRequest(w, req.id, true)
    expect(res.ok).toBe(true)
    expect(w.locations.filter((l) => l.type === 'casa').length).toBe(housesBefore + 1)
    expect(ensureGovernment(w).budget).toBe(2400 - 900)
    expect((ensureGovernment(w).requests ?? []).find((r) => r.id === req.id)?.status).toBe('aprovado')
    expect(w.pendingDecision).toBeNull()
  })

  it('recusar na lista fecha o pedido sem gastar', () => {
    const w = oldSaveWithHouseRequest(1263)
    const req = (ensureGovernment(w).requests ?? [])[0]
    expect(resolveGovernmentRequest(w, req.id, false).ok).toBe(true)
    expect(ensureGovernment(w).budget).toBe(2400)
    expect((ensureGovernment(w).requests ?? []).find((r) => r.id === req.id)?.status).toBe('recusado')
  })

  it('com outro pedido pendente, a lista manda responder a esse primeiro', () => {
    const w = oldSaveWithHouseRequest(1264)
    const req = (ensureGovernment(w).requests ?? [])[0]
    w.pendingDecision = {
      id: 'gov_outro', tick: w.clock.totalTicks, expiresTick: w.clock.totalTicks + 120,
      title: 'Outro pedido', body: 'x', approveLabel: 'Aprovar', rejectLabel: 'Recusar',
      kind: 'festa', cost: 1, budgetCost: 180,
    }
    const res = resolveGovernmentRequest(w, req.id, true)
    expect(res.ok).toBe(false)
    expect(res.message).toContain('primeiro')
    expect((ensureGovernment(w).requests ?? []).find((r) => r.id === req.id)?.status).toBe('aguardar')
  })

  it('UI: botões na lista e aviso de pedido a aguardar', () => {
    const modal = readFileSync('src/components/GovernmentModal.tsx', 'utf8')
    expect(modal).toContain('Aprovar pedido:')
    expect(modal).toContain('Recusar pedido:')
    expect(modal).toContain('onResolve(true, r.id)')
    expect(modal).toContain('onResolve(false, r.id)')
    const app = readFileSync('src/App.tsx', 'utf8')
    expect(app).toContain('Pedido a aguardar resposta')
    expect(app).toContain('Responder no Governo')
  })
})
