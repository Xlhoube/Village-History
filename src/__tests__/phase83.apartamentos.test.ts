import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { resolveDecision, stepDecisions } from '../engine/decisions'
import { apartmentCandidate, buildApartments } from '../engine/evolution'
import { ensureGovernment } from '../engine/government'
import { findAvailableHouseSlot } from '../world/locations'
import { buildGodotState } from '../engine/godotMap'
import { migrateWorldState } from '../engine/persistence'

const SLOTS = [
  { x: 16, y: 3 }, { x: 40, y: 3 }, { x: 38, y: 24 }, { x: 56, y: 3 },
  { x: 15, y: 36 }, { x: 56, y: 35 }, { x: 58, y: 11 }, { x: 28, y: 36 },
]

function fullVillage(seed = 80) {
  const w = createInitialWorld({}, seed, new Date('2026-12-22T08:00:00'))
  SLOTS.forEach((slot, i) => w.locations.push({
    id: `lote_ocupado_${i}`, name: 'Lote ocupado', type: 'praca',
    x: slot.x, y: slot.y, w: 4, h: 4, doorX: slot.x, doorY: slot.y,
    capacity: 1, isOutdoor: true, description: '',
  }))
  expect(findAvailableHouseSlot(w.locations)).toBeNull()
  for (const h of w.locations.filter((l) => l.type === 'casa')) {
    h.residentIds = w.residents.filter((r) => r.homeId === h.id).map((r) => r.id)
    h.capacity = Math.max(1, h.residentIds.length)
  }
  ensureGovernment(w).budget = 3000
  return w
}

describe('apartamentos quando não há espaço para casas', () => {
  it('Junta propõe demolir a casa mais antiga e erguer prédio', () => {
    const w = fullVillage()
    stepDecisions(w, true)
    expect(w.pendingDecision?.kind).toBe('apartamentos')
    expect(w.pendingDecision?.targetId).toBe('casa_5')
    expect(w.pendingDecision?.title).toContain('Casa dos Azulejos')
    expect(w.pendingDecision?.body).toContain('não há terreno livre')
    expect(w.pendingDecision?.facts?.join(' ')).toContain('realojados')
  })

  it('aprovar realoja moradores no mesmo lugar, sem perder história', () => {
    const w = fullVillage(81)
    const moradoresAntes = w.residents.filter((r) => r.homeId === 'casa_5').map((r) => r.id)
    expect(moradoresAntes.length).toBeGreaterThan(0)
    const posAntes = { ...w.locations.find((l) => l.id === 'casa_5')! }
    stepDecisions(w, true)
    expect(resolveDecision(w, true).ok).toBe(true)
    const predio = w.locations.find((l) => l.id === 'casa_5')!
    expect(predio.housingKind).toBe('apartamentos')
    expect(predio.units).toBe(4)
    expect(predio.floors).toBe(4)
    expect(predio.capacity).toBeGreaterThanOrEqual(20)
    expect(predio.name).toMatch(/^Edifício/)
    expect(predio.replacedHouseName).toBe('Casa dos Azulejos')
    expect(predio.description).toContain('Casa dos Azulejos')
    expect(predio.x).toBe(posAntes.x)
    expect(predio.y).toBe(posAntes.y)
    for (const id of moradoresAntes) {
      const r = w.residents.find((x) => x.id === id)!
      expect(r.homeId).toBe('casa_5')
      expect(r.memories.some((m) => m.summary.includes('realojados'))).toBe(true)
    }
    expect(ensureGovernment(w).budget).toBe(3000 - 1800)
    expect(w.diary.some((d) => d.title.includes('Apartamentos inaugurados'))).toBe(true)
    const gl = buildGodotState(w).locations.find((l) => l.id === 'casa_5')!
    expect(gl.housingKind).toBe('apartamentos')
    expect(gl.floors).toBe(4)
    expect(gl.units).toBe(4)
    const migrated = migrateWorldState(JSON.parse(JSON.stringify(w)))
    expect(migrated.locations.find((l) => l.id === 'casa_5')?.housingKind).toBe('apartamentos')
  })

  it('recusar mantém a casa antiga intacta', () => {
    const w = fullVillage(82)
    stepDecisions(w, true)
    expect(resolveDecision(w, false).ok).toBe(true)
    const casa = w.locations.find((l) => l.id === 'casa_5')!
    expect(casa.name).toBe('Casa dos Azulejos')
    expect(casa.housingKind).toBeUndefined()
    expect(ensureGovernment(w).budget).toBe(3000)
  })

  it('com terreno livre continua a propor moradia, não prédio', () => {
    const w = createInitialWorld({}, 83, new Date('2026-12-22T08:00:00'))
    for (const h of w.locations.filter((l) => l.type === 'casa')) {
      h.residentIds = Array.from({ length: h.capacity }, (_, i) => `x${i}`)
    }
    stepDecisions(w, true)
    expect(w.pendingDecision?.kind).toBe('nova_casa')
  })

  it('candidato salta prédios existentes e para quando tudo é prédio', () => {
    const w = fullVillage(84)
    expect(buildApartments(w, 'casa_5')?.location.housingKind).toBe('apartamentos')
    expect(buildApartments(w, 'casa_5')).toBeNull()
    expect(apartmentCandidate(w)?.id).toBe('casa_1')
    for (const h of w.locations.filter((l) => l.type === 'casa')) h.housingKind = 'apartamentos'
    expect(apartmentCandidate(w)).toBeNull()
  })
})
