// Sistema de relações: amizade, amor, rivalidade, família, ciúmes, reconciliações, decaimento natural e casamentos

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
      promiseTick: null,
      promiseLocationId: null,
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
  deltas: {
    friendship?: number
    romance?: number
    rivalry?: number
    promise?: string | null
    promiseLocationId?: string | null
  }
): void {
  const ra = ensureRelationship(a, b)
  const rb = ensureRelationship(b, a)

  if (deltas.friendship) {
    // Suavização acima de 80 para evitar toda a aldeia saturada a 100
    const multA = deltas.friendship > 0 && ra.friendship >= 80 && !ra.familyRole ? 0.35 : 1
    const multB = deltas.friendship > 0 && rb.friendship >= 80 && !rb.familyRole ? 0.35 : 1
    ra.friendship = clamp(Math.round(ra.friendship + deltas.friendship * multA), -100, 100)
    rb.friendship = clamp(Math.round(rb.friendship + deltas.friendship * multB), -100, 100)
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
    ra.promiseTick = deltas.promise ? tick : null
    rb.promiseTick = deltas.promise ? tick : null
    ra.promiseLocationId = deltas.promiseLocationId ?? null
    rb.promiseLocationId = deltas.promiseLocationId ?? null
  }

  ra.lastInteractionTick = tick
  rb.lastInteractionTick = tick
}

/** Decaimento diário natural de amizades/rivalidades sem interação (evita saturação a 100 com todos) */
export function decayRelationships(state: WorldState): void {
  const tick = state.clock.totalTicks
  for (const r of state.residents) {
    if (!r.alive || r.emigrated) continue
    for (const rel of Object.values(r.relationships)) {
      const idleTicks = tick - rel.lastInteractionTick
      if (idleTicks < 72) continue
      if (!rel.familyRole && rel.friendship > 32) {
        rel.friendship = Math.max(32, rel.friendship - 1)
      }
      if (!rel.familyRole && rel.rivalry > 0 && idleTicks > 120) {
        rel.rivalry = Math.max(0, rel.rivalry - 1)
      }
      if (!rel.familyRole && rel.romance > 0 && idleTicks > 120) {
        rel.romance = Math.max(0, rel.romance - 1)
      }
    }
  }
}

/** Gera ciúmes e consequências reais quando alguém demonstra carinho por outra pessoa */
export function handleJealousyIfApplicable(
  state: WorldState,
  a: Resident,
  b: Resident,
  locId: string
): boolean {
  let triggered = false
  for (const person of [a, b]) {
    const other = person.id === a.id ? b : a
    // Verificar se já existe parceiro ou outro interesse romântico forte (>= 42)
    for (const rel of Object.values(person.relationships)) {
      if (rel.targetId === other.id) continue
      if (rel.romance < 42) continue
      const rival = state.residents.find((r) => r.id === rel.targetId && r.alive && !r.emigrated)
      if (!rival) continue

      adjustRelationship(rival, person, state.clock.totalTicks, {
        rivalry: 14,
        friendship: -10,
        romance: -12,
      })
      adjustRelationship(rival, other, state.clock.totalTicks, {
        rivalry: 18,
        friendship: -12,
      })
      shiftMood(rival, -14)
      addMemory(state, rival, {
        type: 'conflito',
        summary: `Senti ciúmes ao saber do carinho entre ${person.firstName} e ${other.firstName}.`,
        importance: 7,
        valence: -7,
        relatedResidentId: person.id,
        locationId: locId,
      })
      addDiaryEntry(state, {
        category: 'relacao',
        title: `Ciúmes entre ${rival.firstName}, ${person.firstName} e ${other.firstName}`,
        text: `${rival.firstName} não gostou da proximidade crescente entre ${person.firstName} e ${other.firstName}, o que criou tensão na aldeia.`,
        residentIds: [rival.id, person.id, other.id],
        locationId: locId,
      })
      triggered = true
      break
    }
  }
  return triggered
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

  shiftMood(a, 28)
  shiftMood(b, 28)
  driftPersonality(a, { amabilidade: 2, neuroticismo: -2.5, extroversao: 1.5 }, state.config.traitDriftRate)
  driftPersonality(b, { amabilidade: 2, neuroticismo: -2.5, extroversao: 1.5 }, state.config.traitDriftRate)

  // Sem igreja na aldeia, o casamento celebra-se na praça — nada de
  // sinos de uma Igreja Matriz que ainda não nasceu.
  const church = state.services.find((sv) => sv.id === 'srv_igreja' && !sv.permanentlyClosed
    && state.locations.some((l) => l.id === sv.locationId))
  const place = church ? church.name : 'praça da aldeia'
  const placeId = church ? church.locationId : 'praca'

  addMemory(state, a, {
    type: 'romance',
    summary: `Casei-me com ${b.firstName} na ${place}.`,
    importance: 10,
    valence: 10,
    relatedResidentId: b.id,
    locationId: placeId,
  })
  addMemory(state, b, {
    type: 'romance',
    summary: `Casei-me com ${a.firstName} na ${place}.`,
    importance: 10,
    valence: 10,
    relatedResidentId: a.id,
    locationId: placeId,
  })

  addDiaryEntry(state, {
    category: 'casamento',
    title: `Casamento de ${a.firstName} e ${b.firstName}`,
    text: church
      ? `Os sinos da ${church.name} tocaram em festa para celebrar o casamento de ${a.name} e ${b.name}.`
      : `Na praça da aldeia, entre os colonos, celebrou-se o casamento de ${a.name} e ${b.name} — a aldeia ainda não tem igreja.`,
    residentIds: [a.id, b.id],
    locationId: placeId,
    isMilestone: true,
  })
}

/** Verifica compatibilidade amorosa entre dois residentes adultos solteiros (respeita clero e família) */
export function canStartRomance(a: Resident, b: Resident): boolean {
  if (!a.alive || !b.alive || a.emigrated || b.emigrated) return false
  if (a.isClergy || b.isClergy) return false
  if (a.age < 19 || b.age < 19) return false
  if (a.isMarried || b.isMarried) return false
  if (areCloseFamily(a, b)) return false
  if (Math.abs(a.age - b.age) > 22) return false
  return true
}
