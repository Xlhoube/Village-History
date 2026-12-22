// Tempo da aldeia: conta-se desde a fundação, em gerações de 25 anos.
// Formato principal em toda a app: «1ª Gen, dia 1 ano 1» — o dia 1 é o
// dia da fundação, cada ano da aldeia tem 365 dias e cada geração 25
// anos. A data do calendário real (estações, feriados, tempo) continua
// a existir, mas como informação secundária.

import type { WorldState } from '../types/simulation'

export const YEARS_PER_GENERATION = 25
export const DAYS_PER_VILLAGE_YEAR = 365

export interface GenerationInfo {
  /** 1, 2, 3, … */
  generation: number
  /** Ano dentro da geração atual: 1..25 */
  yearInGeneration: number
  /** Ano desde a fundação, 1-based (ano da fundação = 1) */
  yearsSinceFounding: number
  /** Dia dentro do ano da aldeia: 1..365 (dia 1 = fundação/aniversário) */
  dayInYear: number
  /** Dias desde a fundação, 1-based (dia da fundação = 1) */
  daysSinceFounding: number
  /** Ex.: «1ª Gen, dia 1 ano 1» */
  label: string
  /** Ex.: «1ª Gen, dia 1 ano 1 (ano 1 desde a fundação)» */
  longLabel: string
}

/** Ordinal feminino em pt-PT: 1ª, 2ª, … */
export function ordinalGeneration(generation: number): string {
  return `${Math.max(1, Math.floor(generation))}ª`
}

function infoFor(yearsSinceFounding: number, dayInYear: number): GenerationInfo {
  const years = Math.max(1, Math.floor(yearsSinceFounding))
  const day = Math.min(DAYS_PER_VILLAGE_YEAR, Math.max(1, Math.floor(dayInYear)))
  const generation = Math.floor((years - 1) / YEARS_PER_GENERATION) + 1
  const yearInGeneration = ((years - 1) % YEARS_PER_GENERATION) + 1
  const label = `${ordinalGeneration(generation)} Gen, dia ${day} ano ${yearInGeneration}`
  return {
    generation,
    yearInGeneration,
    yearsSinceFounding: years,
    dayInYear: day,
    daysSinceFounding: (years - 1) * DAYS_PER_VILLAGE_YEAR + day,
    label,
    longLabel: `${label} (ano ${years} desde a fundação)`,
  }
}

/**
 * Tempo da aldeia a partir dos ticks vividos (1 tick = 1 hora simulada).
 * Tick 0 é a fundação: «1ª Gen, dia 1 ano 1».
 */
export function generationForTicks(totalTicks: number): GenerationInfo {
  const days = Math.floor(Math.max(0, totalTicks) / 24)
  const years = Math.floor(days / DAYS_PER_VILLAGE_YEAR) + 1
  const dayInYear = (days % DAYS_PER_VILLAGE_YEAR) + 1
  return infoFor(years, dayInYear)
}

/**
 * Geração a partir de um ano do calendário simulado (compatibilidade
 * para registos antigos sem tick): assume o primeiro dia desse ano.
 */
export function generationForYear(currentYear: number, foundedYear: number): GenerationInfo {
  const yearsSinceFounding = Math.max(1, Math.floor(currentYear) - Math.floor(foundedYear) + 1)
  return infoFor(yearsSinceFounding, 1)
}

/**
 * Ano simulado da fundação. Aldeias novas guardam-no no perfil; saves
 * antigos (sem esse campo) estimam-no a partir dos ticks já vividos
 * (1 tick = 1 hora simulada), sem tocar em progresso nem residentes.
 */
export function foundedYearOf(world: Pick<WorldState, 'clock' | 'villageProfile'>): number {
  const stored = world.villageProfile?.foundedYear
  if (typeof stored === 'number' && Number.isFinite(stored)) return Math.floor(stored)
  const yearsLived = Math.floor(Math.max(0, world.clock.totalTicks) / (24 * DAYS_PER_VILLAGE_YEAR))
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

/** Tempo atual da aldeia, contado desde a fundação. */
export function generationOf(world: Pick<WorldState, 'clock' | 'villageProfile'>): GenerationInfo {
  return generationForTicks(world.clock.totalTicks)
}

/** Rótulo principal do tempo da aldeia: «1ª Gen, dia 1 ano 1». */
export function villageTimeLabelOf(world: Pick<WorldState, 'clock' | 'villageProfile'>): string {
  return generationOf(world).label
}

/** Tempo da aldeia num tick qualquer (entradas antigas do diário). */
export function generationLabelForTick(tick: number): string {
  return generationForTicks(tick).label
}

/**
 * Tempo da aldeia numa data do calendário simulado, derivado da
 * distância ao relógio atual (resumos/Gazeta antigos, sem tick guardado).
 */
export function generationLabelForDate(
  world: Pick<WorldState, 'clock' | 'villageProfile'>,
  year: number,
  month: number,
  day: number,
): string {
  const diffDays = Math.round(
    (Date.UTC(world.clock.year, world.clock.month - 1, world.clock.day) -
      Date.UTC(year, month - 1, day)) / 86400000,
  )
  return generationForTicks(Math.max(0, world.clock.totalTicks - diffDays * 24)).label
}

/** Geração de um ano qualquer da crónica (registos antigos sem tick). */
export function generationLabelForYear(
  world: Pick<WorldState, 'clock' | 'villageProfile'>,
  year: number,
): string {
  return generationForYear(year, foundedYearOf(world)).label
}
