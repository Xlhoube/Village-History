// Anos por gerações: o tempo da aldeia conta-se em gerações de 25 anos
// desde a fundação (1.ª geração, ano 1…25; 2.ª geração, ano 1…25; …).
// Em 100 anos vai-se na 5.ª geração — continua a fazer sentido e liga
// à genealogia, em vez de um simples Ano 1, Ano 2, … Ano 100.

import type { WorldState } from '../types/simulation'

export const YEARS_PER_GENERATION = 25

export interface GenerationInfo {
  /** 1, 2, 3, … */
  generation: number
  /** Ano dentro da geração atual: 1..25 */
  yearInGeneration: number
  /** Ano desde a fundação, 1-based (ano da fundação = 1) */
  yearsSinceFounding: number
  /** Ex.: «2.ª geração · ano 3» */
  label: string
  /** Ex.: «2.ª geração, ano 3 (ano 28 desde a fundação)» */
  longLabel: string
}

/** Ordinal feminino em pt-PT: 1.ª, 2.ª, … */
export function ordinalGeneration(generation: number): string {
  return `${Math.max(1, Math.floor(generation))}.ª`
}

/**
 * Geração a partir do ano simulado atual e do ano simulado da fundação.
 * O ano da fundação é o ano 1 da 1.ª geração.
 */
export function generationForYear(currentYear: number, foundedYear: number): GenerationInfo {
  const yearsSinceFounding = Math.max(1, Math.floor(currentYear) - Math.floor(foundedYear) + 1)
  const generation = Math.floor((yearsSinceFounding - 1) / YEARS_PER_GENERATION) + 1
  const yearInGeneration = ((yearsSinceFounding - 1) % YEARS_PER_GENERATION) + 1
  return {
    generation,
    yearInGeneration,
    yearsSinceFounding,
    label: `${ordinalGeneration(generation)} geração · ano ${yearInGeneration}`,
    longLabel:
      `${ordinalGeneration(generation)} geração, ano ${yearInGeneration} ` +
      `(ano ${yearsSinceFounding} desde a fundação)`,
  }
}

/**
 * Ano simulado da fundação. Aldeias novas guardam-no no perfil; saves
 * antigos (sem esse campo) estimam-no a partir dos ticks já vividos
 * (1 tick = 1 hora simulada), sem tocar em progresso nem residentes.
 */
export function foundedYearOf(world: Pick<WorldState, 'clock' | 'villageProfile'>): number {
  const stored = world.villageProfile?.foundedYear
  if (typeof stored === 'number' && Number.isFinite(stored)) return Math.floor(stored)
  const yearsLived = Math.floor(Math.max(0, world.clock.totalTicks) / (24 * 365))
  return world.clock.year - yearsLived
}

/** Grava o ano de fundação no perfil se ainda não existir (migração). */
export function ensureFoundedYear(world: WorldState): number {
  const year = foundedYearOf(world)
  if (world.villageProfile && world.villageProfile.foundedYear !== year) {
    world.villageProfile.foundedYear = year
  }
  return year
}

/** Geração atual da aldeia. */
export function generationOf(world: Pick<WorldState, 'clock' | 'villageProfile'>): GenerationInfo {
  return generationForYear(world.clock.year, foundedYearOf(world))
}

/** Geração de um ano qualquer da crónica (entradas antigas do diário). */
export function generationLabelForYear(
  world: Pick<WorldState, 'clock' | 'villageProfile'>,
  year: number,
): string {
  return generationForYear(year, foundedYearOf(world)).label
}
