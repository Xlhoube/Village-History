// Gestão de memória episódica dos residentes (guarda acontecimentos com importância e poda automática)

import type { Memory, MemoryType, Resident, WorldState } from '../types/simulation'

/** Regista uma nova memória episódica no residente e poda se ultrapassar o limite */
export function addMemory(
  state: WorldState,
  resident: Resident,
  params: {
    type: MemoryType
    summary: string
    importance: number
    valence: number
    relatedResidentId?: string
    locationId?: string
  }
): Memory {
  state.counters.memory += 1
  const memory: Memory = {
    id: `mem_${state.counters.memory}`,
    tick: state.clock.totalTicks,
    year: state.clock.year,
    day: state.clock.day,
    month: state.clock.month,
    type: params.type,
    summary: params.summary,
    importance: Math.max(1, Math.min(10, Math.round(params.importance))),
    valence: Math.max(-10, Math.min(10, Math.round(params.valence))),
    relatedResidentId: params.relatedResidentId,
    locationId: params.locationId,
  }

  resident.memories.unshift(memory)
  pruneMemories(resident, state.config.maxMemoriesPerResident)
  return memory
}

/** Mantém o limite de memórias preservando as mais importantes e mais recentes */
export function pruneMemories(resident: Resident, maxCount: number): void {
  if (resident.memories.length <= maxCount) return
  const scored = resident.memories.map((m, idx) => ({
    m,
    score: m.importance * 12 - Math.min(idx, 60) * 0.6,
  }))
  scored.sort((a, b) => b.score - a.score)
  resident.memories = scored
    .slice(0, maxCount)
    .map((s) => s.m)
    .sort((a, b) => b.tick - a.tick)
}

/** Recupera memórias relevantes envolvendo outro residente ou local */
export function recallMemories(
  resident: Resident,
  filter: { relatedResidentId?: string; locationId?: string; type?: MemoryType; limit?: number }
): Memory[] {
  const limit = filter.limit ?? 5
  return resident.memories
    .filter((m) => {
      if (filter.relatedResidentId && m.relatedResidentId !== filter.relatedResidentId) return false
      if (filter.locationId && m.locationId !== filter.locationId) return false
      if (filter.type && m.type !== filter.type) return false
      return true
    })
    .sort((a, b) => b.importance * 2 + b.tick / 10000 - (a.importance * 2 + a.tick / 10000))
    .slice(0, limit)
}

/** Calcula o peso emocional das memórias ligadas a um local (ex.: evitar após susto, preferir após alegria) */
export function locationMemoryBias(resident: Resident, locationId: string): number {
  let bias = 0
  for (const m of resident.memories) {
    if (m.locationId === locationId) {
      bias += m.valence * (m.importance / 6)
    }
  }
  return Math.max(-18, Math.min(18, bias))
}

/** Bias emocional por local, calculado numa só passagem pelas memórias */
export function locationMemoryBiasMap(resident: Resident): Map<string, number> {
  const map = new Map<string, number>()
  for (const m of resident.memories) {
    if (!m.locationId) continue
    map.set(m.locationId, (map.get(m.locationId) ?? 0) + m.valence * (m.importance / 6))
  }
  for (const [k, v] of map) map.set(k, Math.max(-18, Math.min(18, v)))
  return map
}
