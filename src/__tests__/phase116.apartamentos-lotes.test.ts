import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { resolveDecision, stepDecisions } from '../engine/decisions'
import { buildApartments } from '../engine/evolution'
import { ensureGovernment } from '../engine/government'
import { detectVillageProblems } from '../engine/problems'
import { findAvailableHouseSlot, housingLotsExhausted } from '../world/locations'
import type { Location } from '../types/simulation'

const SLOTS = [
  { x: 16, y: 3 }, { x: 40, y: 3 }, { x: 38, y: 24 }, { x: 56, y: 3 },
  { x: 15, y: 36 }, { x: 56, y: 35 }, { x: 58, y: 11 }, { x: 28, y: 36 },
]

function blocker(i: number, x: number, y: number, w = 4, h = 4): Location {
  return {
    id: `lote_ocupado_${i}`, name: 'Lote ocupado', type: 'praca',
    x, y, w, h, doorX: x, doorY: y, capacity: 1, isOutdoor: true, description: '',
  }
}

/** Aldeia clássica cheia, com `free` lotes de habitação ainda livres. */
function crowdedVillage(seed: number, free: number) {
  const w = createInitialWorld({}, seed, new Date('2026-12-22T08:00:00'))
  SLOTS.slice(0, SLOTS.length - free).forEach((slot, i) => w.locations.push(blocker(i, slot.x, slot.y)))
  for (const h of w.locations.filter((l) => l.type === 'casa')) {
    h.residentIds = w.residents.filter((r) => r.homeId === h.id).map((r) => r.id)
    h.capacity = Math.max(1, h.residentIds.length)
  }
  ensureGovernment(w).budget = 3000
  return w
}

describe('apartamentos só com os lotes de habitação todos esgotados', () => {
  it('com um lote livre propõe moradia nova, nunca prédio, e não demole', () => {
    const w = crowdedVillage(116, 1)
    expect(housingLotsExhausted(w.locations)).toBe(false)
    expect(findAvailableHouseSlot(w.locations)).not.toBeNull()
    stepDecisions(w, true)
    expect(w.pendingDecision?.kind).toBe('nova_casa')
    // Nem por chamada direta: havendo lote livre, não há demolição.
    expect(buildApartments(w, 'casa_5')).toBeNull()
    expect(w.locations.find((l) => l.id === 'casa_5')?.housingKind).toBeUndefined()
  })

  it('só com todos os lotes ocupados propõe apartamentos', () => {
    const w = crowdedVillage(117, 0)
    expect(housingLotsExhausted(w.locations)).toBe(true)
    stepDecisions(w, true)
    expect(w.pendingDecision?.kind).toBe('apartamentos')
    expect(w.pendingDecision?.body).toContain('lotes destinados a habitação estão esgotados')
  })

  it('se um lote libertar antes da aprovação, não demole e devolve o orçamento', () => {
    const w = crowdedVillage(118, 0)
    stepDecisions(w, true)
    expect(w.pendingDecision?.kind).toBe('apartamentos')
    // Um lote fica livre entre a proposta e a deliberação.
    w.locations = w.locations.filter((l) => l.id !== 'lote_ocupado_0')
    expect(housingLotsExhausted(w.locations)).toBe(false)
    const res = resolveDecision(w, true)
    expect(res.ok).toBe(true)
    expect(res.message).toContain('lotes de habitação livres')
    expect(w.locations.find((l) => l.id === 'casa_5')?.housingKind).toBeUndefined()
    expect(w.locations.find((l) => l.id === 'casa_5')?.name).toBe('Casa dos Azulejos')
    expect(ensureGovernment(w).budget).toBe(3000)
  })

  it('lote sobreposto parcialmente por edifício largo conta como ocupado', () => {
    const locations: Location[] = SLOTS.slice(0, 7).map((s, i) => blocker(i, s.x, s.y))
    const last = SLOTS[7]
    // Edifício largo a entrar 2 colunas no último lote: a antiga
    // verificação por distância de centros deixava-o passar por livre.
    locations.push(blocker(7, last.x - 6, last.y, 8, 4))
    expect(findAvailableHouseSlot(locations)).toBeNull()
    expect(housingLotsExhausted(locations)).toBe(true)
  })

  it('com plano de lotes, só os lotes de habitação contam (buraco fora do plano não é lote)', () => {
    // Plano de lotes (2026-12-24): casas só nascem nos lotes de
    // habitação definidos. Um buraco livre fora do plano não conta
    // como lote — esgotados os lotes do plano, é altura de apartamentos
    // nas pontas.
    const locations: Location[] = [
      blocker(0, 13, 1, 8, 41),
      blocker(1, 27, 1, 37, 41),
      blocker(2, 21, 1, 6, 10),
      blocker(3, 21, 17, 6, 25),
    ]
    expect(findAvailableHouseSlot(locations, 42)).toBeNull()
    expect(housingLotsExhausted(locations, 42)).toBe(true)
    // Com um lote do plano livre, é esse que é oferecido.
    const free = locations.filter((l) => l.id !== 'lote_ocupado_1')
    const slot = findAvailableHouseSlot(free, 42)
    expect(slot).toBeTruthy()
    expect(housingLotsExhausted(free, 42)).toBe(false)
  })

  it('preocupação habitacional só sugere apartamentos com lotes esgotados', () => {
    const comLote = crowdedVillage(119, 1)
    const detalheLivre = detectVillageProblems(comLote).find((p) => p.kind === 'habitacao')?.detail ?? ''
    expect(detalheLivre).toContain('lotes de habitação livres')
    expect(detalheLivre).not.toContain('apartamentos')

    const semLotes = crowdedVillage(120, 0)
    const detalheEsgotado = detectVillageProblems(semLotes).find((p) => p.kind === 'habitacao')?.detail ?? ''
    expect(detalheEsgotado).toContain('lotes destinados a habitação estão todos esgotados')
    expect(detalheEsgotado).toContain('apartamentos')
  })
})
