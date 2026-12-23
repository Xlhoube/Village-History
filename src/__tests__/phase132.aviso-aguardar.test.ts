import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { ensureGovernment } from '../engine/government'
import { resolveGovernmentRequest, snoozeGovernmentRequest, stepDecisions } from '../engine/decisions'
import type { WorldState } from '../types/simulation'

/** Pedido de casa a aguardar, como na captura do Silvio (23 dez). */
function worldWithWaitingHouse(seed: number): WorldState {
  const w = createInitialWorld({}, seed, new Date('2026-12-23T08:00:00'))
  const gov = ensureGovernment(w)
  gov.requests = undefined
  gov.history = [{ tick: 10, title: 'Licença e apoio para uma nova casa', outcome: 'expirada', cost: 0 }]
  gov.budget = 2400
  w.pendingDecision = null
  ensureGovernment(w)
  return w
}

describe('Botão «Aguardar»: remover o aviso sem perder o pedido', () => {
  it('pedido a aguardar: aviso removido, não é reapresentado, fica na lista', () => {
    const w = worldWithWaitingHouse(1321)
    const req = (ensureGovernment(w).requests ?? [])[0]
    const res = snoozeGovernmentRequest(w, req.id)
    expect(res.ok).toBe(true)
    const after = (ensureGovernment(w).requests ?? []).find((r) => r.id === req.id)
    expect(after?.status).toBe('aguardar')
    expect(after?.noticeSnoozedTick).toBe(w.clock.totalTicks)
    expect(ensureGovernment(w).budget).toBe(2400)
    // Dias depois, o aviso não volta (antes era reapresentado às 48h).
    w.clock.totalTicks += 24 * 10
    stepDecisions(w, false)
    expect(w.pendingDecision?.id).not.toBe(req.id)
    expect((ensureGovernment(w).requests ?? []).find((r) => r.id === req.id)?.status).toBe('aguardar')
  })

  it('depois de aguardar, continua respondível na lista do Governo', () => {
    const w = worldWithWaitingHouse(1322)
    const req = (ensureGovernment(w).requests ?? [])[0]
    expect(snoozeGovernmentRequest(w, req.id).ok).toBe(true)
    const housesBefore = w.locations.filter((l) => l.type === 'casa').length
    expect(resolveGovernmentRequest(w, req.id, true).ok).toBe(true)
    expect(w.locations.filter((l) => l.type === 'casa').length).toBe(housesBefore + 1)
    expect(ensureGovernment(w).budget).toBe(2400 - 900)
    expect((ensureGovernment(w).requests ?? []).find((r) => r.id === req.id)?.status).toBe('aprovado')
  })

  it('pedido pendente: aguardar fecha o cartão sem contar como recusa/expiração', () => {
    const w = worldWithWaitingHouse(1323)
    const req = (ensureGovernment(w).requests ?? [])[0]
    w.clock.totalTicks += 72
    stepDecisions(w, false)
    expect(w.pendingDecision?.id).toBe(req.id)
    const expiredBefore = ensureGovernment(w).totalExpired
    const rejectedBefore = ensureGovernment(w).totalRejected
    expect(snoozeGovernmentRequest(w).ok).toBe(true)
    expect(w.pendingDecision).toBeNull()
    const after = (ensureGovernment(w).requests ?? []).find((r) => r.id === req.id)
    expect(after?.status).toBe('aguardar')
    expect(after?.noticeSnoozedTick).not.toBeNull()
    expect(ensureGovernment(w).totalExpired).toBe(expiredBefore)
    expect(ensureGovernment(w).totalRejected).toBe(rejectedBefore)
    expect(ensureGovernment(w).budget).toBe(2400)
    // E não volta a ser apresentado com aviso.
    w.clock.totalTicks += 24 * 10
    stepDecisions(w, false)
    expect(w.pendingDecision?.id).not.toBe(req.id)
  })

  it('UI: botão Aguardar nos dois cartões do ecrã principal', () => {
    const app = readFileSync('src/App.tsx', 'utf8')
    expect(app).toContain('⏳ Aguardar')
    expect(app).toContain('snoozeDecision(visiblePending.id)')
    expect(app).toContain('snoozeDecision(waiting.id)')
    expect(app).toContain('noticeSnoozedTick == null')
    const bridge = readFileSync('src/engine/simBridge.ts', 'utf8')
    expect(bridge).toContain('SNOOZE_DECISION')
    const worker = readFileSync('src/engine/simWorker.ts', 'utf8')
    expect(worker).toContain("case 'SNOOZE_DECISION'")
  })
})
