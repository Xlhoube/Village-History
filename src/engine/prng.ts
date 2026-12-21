// Gerador pseudo-aleatório determinístico (mulberry32)
// O estado é guardado em WorldState.rngState para permitir reprodutibilidade e save/load fiel.

import type { WorldState } from '../types/simulation'

/** Avança o estado do PRNG e devolve um número em [0, 1) */
export function nextFloat(state: Pick<WorldState, 'rngState'>): number {
  let t = (state.rngState + 0x6d2b79f5) | 0
  state.rngState = t
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** Cria um estado de PRNG a partir de uma semente numérica */
export function createSeed(seed: number): number {
  return (seed >>> 0) || 123456789
}

/** Devolve inteiro inclusivo entre min e max */
export function nextInt(state: Pick<WorldState, 'rngState'>, min: number, max: number): number {
  const lo = Math.ceil(min)
  const hi = Math.floor(max)
  if (hi <= lo) return lo
  return lo + Math.floor(nextFloat(state) * (hi - lo + 1))
}

/** Avalia um acontecimento com probabilidade p em [0, 1] */
export function chance(state: Pick<WorldState, 'rngState'>, p: number): boolean {
  if (p <= 0) return false
  if (p >= 1) return true
  return nextFloat(state) < p
}

/** Escolhe um elemento aleatório de uma lista não vazia */
export function pickOne<T>(state: Pick<WorldState, 'rngState'>, items: readonly T[]): T {
  const idx = Math.floor(nextFloat(state) * items.length)
  return items[Math.min(idx, items.length - 1)]
}

/** Sorteio ponderado: devolve o item escolhido com base nos pesos relativos */
export function weightedPick<T>(
  state: Pick<WorldState, 'rngState'>,
  entries: readonly { item: T; weight: number }[]
): T {
  const valid = entries.filter((e) => e.weight > 0)
  if (valid.length === 0) {
    return entries[0].item
  }
  const total = valid.reduce((acc, e) => acc + e.weight, 0)
  let roll = nextFloat(state) * total
  for (const entry of valid) {
    roll -= entry.weight
    if (roll <= 0) return entry.item
  }
  return valid[valid.length - 1].item
}

/** Limita um número ao intervalo [min, max] */
export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min
  return Math.max(min, Math.min(max, value))
}
