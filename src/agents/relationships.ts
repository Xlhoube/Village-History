// Sistema de relações: amizade, amor, rivalidade, família, ciúmes, reconciliações e casamentos

import type { Relationship, Resident, WorldState } from '../types/simulation'
import { addDiaryEntry } from '../engine/diary'
import { clamp } from '../engine/prng'
import { addMemory } from './memory'
import { driftPersonality, shiftMood } from './personality'

/** Obtém ou inicializa a relação entre dois residentes */
export function ensureRelationship(a: Resident, b: Resident): Relationship {
  if (!a.relationships[b.id]) {
    a.relationships[b.id] = {
      targetId: b.id,
      friendship: 12,
      romance: 0,
      rivalry: 0,
      pendingPromise: null,
      lastInteractionTick: 0,
    }
  }
  return a.relationships[b.id]
}

/** Verifica se dois residentes são parentes próximos (impede romance entre familiares) */
export function areCloseFamily(a: Resident, b: Resident): boolean {
  if (a.parentIds.includes(b.id) || b.parentIds.includes(a.id)) return true
  if (a.childIds.includes(b.id) || b.childIds.includes(a.id)) return true
  const role = a.relationships[b.id]?.familyRole
  if (role && ['pai', 'mae', 'filho', 'filha', 'irmao', 'irma', 'avo'].includes(role)) {
    return true
  }
  return a.parentIds.length > 0 && a.parentIds.some((pid) => b.parentIds.includes(pid))
}

/** Aplica ajuste simétrico de amizade, romance e rivalidade */
export function adjustRelationship(
  a: Resident,
  b: Resident,
  tick: number,
  deltas: { friendship?: number; romance?: number; rivalry?: number; promise?: string | null }
): void {
  const ra = ensureRelationship(a, b)
  const rb = ensureRelationship(b, a)

  if (deltas.friendship) {
    ra.friendship = clamp(Math.round(ra.friendship + deltas.friendship), -100, 100)
    rb.friendship = clamp(Math.round(rb.friendship + deltas.friendship), -100, 100)
  }
  if (deltas.romance && !areCloseFamily(a, b)) {
    ra.romance = clamp(Math.round(ra.romance + deltas.romance), 0, 100)
    rb.romance = clamp(Math.round(rb.romance + deltas.romance), 0, 100)
  }
  if (deltas.rivalry) {
    ra.rivalry = clamp(Math.round(ra.rivalry + deltas.rivalry), 0, 100)
    rb.rivalry = clamp(Math.round(rb.rivalry + deltas.rivalry), 0, 100)
  }
  if (deltas.promise !== undefined) {
    ra.pendingPromise = deltas.promise
    rb.pendingPromise = deltas.promise
  }

  ra.lastInteractionTick = tick
  rb.lastInteractionTick = tick
}

/** Celebra um casamento na Igreja Matriz e junta a família na mesma casa */
export function celebrateMarriage(state: WorldState, a: Resident, b: Resident): void {
  a.partnerId = b.id
  b.partnerId = a.id
  a.isMarried = true
  b.isMarried = true
  const ra = ensureRelationship(a, b)
  const rb = ensureRelationship(b, a)
  ra.familyRole = 'conjuge'
  rb.familyRole = 'conjuge'
  ra.romance = Math.max(ra.romance, 88)
  rb.romance = Math.max(rb.romance, 88)
  ra.friendship = Math.max(ra.friendship, 82)
  rb.friendship = Math.max(rb.friendship, 82)
  ra.rivalry = 0
  rb.rivalry = 0

  // Morar juntos se houver espaço numa das casas
  const homeA = state.locations.find((l) => l.id === a.homeId)
  const homeB = state.locations.find((l) => l.id === b.homeId)
  if (homeA && (homeA.residentIds?.length ?? 0) < homeA.capacity && a.homeId !== b.homeId) {
    if (homeB?.residentIds) homeB.residentIds = homeB.residentIds.filter((id) => id !== b.id)
    if (!homeA.residentIds) homeA.residentIds = []
    homeA.residentIds.push(b.id)
    b.homeId = homeA.id
  }

  // Efeitos emocionais e deriva positiva de personalidade
  shiftMood(a, 28)
  shiftMood(b, 28)
  driftPersonality(a, { amabilidade: 2, neuroticismo: -2.5, extroversao: 1.5 }, state.config.traitDriftRate)
  driftPersonality(b, { amabilidade: 2, neuroticismo: -2.5, extroversao: 1.5 }, state.config.traitDriftRate)

  const summary = `Casei-me com ${b.firstName} na Igreja Matriz de Valadares.`
  addMemory(state, a, {
    type: 'romance',
    summary,
    importance: 10,
    valence: 10,
    relatedResidentId: b.id,
    locationId: 'igreja',
  })
  addMemory(state, b, {
    type: 'romance',
    summary: `Casei-me com ${a.firstName} na Igreja Matriz de Valadares.`,
    importance: 10,
    valence: 10,
    relatedResidentId: a.id,
    locationId: 'igreja',
  })

  addDiaryEntry(state, {
    category: 'casamento',
    title: `Casamento de ${a.firstName} e ${b.firstName}`,
    text: `Os sinos da Igreja Matriz tocaram em festa para celebrar o casamento de ${a.name} e ${b.name}.`,
    residentIds: [a.id, b.id],
    locationId: 'igreja',
    isMilestone: true,
  })
}

/** Verifica compatibilidade amorosa entre dois residentes adultos solteiros */
export function canStartRomance(a: Resident, b: Resident): boolean {
  if (!a.alive || !b.alive || a.emigrated || b.emigrated) return false
  if (a.age < 19 || b.age < 19) return false
  if (a.isMarried || b.isMarried) return false
  if (areCloseFamily(a, b)) return false
  if (Math.abs(a.age - b.age) > 22) return false
  return true
}
