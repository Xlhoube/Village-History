// Sistema de relógio, ciclo dia/noite, estações e calendário REAL português (Gaia / Valadares)
// Inclui feriados nacionais, municipais (São João) e móveis (Carnaval, Sexta-feira Santa, Páscoa, Corpo de Deus).

import type { DayPhase, HolidayDecoration, Season, SimClock } from '../types/simulation'
import { clamp } from './prng'

export const WEEKDAY_NAMES = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
] as const

export const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'] as const

export const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const

export const SEASON_LABELS: Record<Season, string> = {
  primavera: 'Primavera',
  verao: 'Verão',
  outono: 'Outono',
  inverno: 'Inverno',
}

export const DAY_PHASE_LABELS: Record<DayPhase, string> = {
  madrugada: 'Madrugada',
  amanhecer: 'Amanhecer',
  dia: 'Dia',
  por_do_sol: 'Pôr do sol',
  noite: 'Noite',
}

export interface HolidayDetails {
  name: string
  outdoor: boolean
  schoolClosed: boolean
  isMajorClosure: boolean
  decoration: HolidayDecoration | null
}

/** Feriados fixos nacionais, municipais (Gaia) e festas tradicionais de Valadares */
const FIXED_HOLIDAYS: Record<string, HolidayDetails> = {
  '1-1': { name: 'Ano Novo', outdoor: false, schoolClosed: true, isMajorClosure: true, decoration: 'ano_novo' },
  '25-4': { name: 'Dia da Liberdade (25 de Abril)', outdoor: true, schoolClosed: true, isMajorClosure: false, decoration: 'arraial' },
  '1-5': { name: 'Dia do Trabalhador', outdoor: true, schoolClosed: true, isMajorClosure: false, decoration: 'arraial' },
  '10-6': { name: 'Dia de Portugal', outdoor: true, schoolClosed: true, isMajorClosure: false, decoration: 'arraial' },
  '24-6': { name: 'Festa de São João (Gaia)', outdoor: true, schoolClosed: true, isMajorClosure: false, decoration: 'sao_joao' },
  '15-8': { name: 'Assunção / Festas de Valadares', outdoor: true, schoolClosed: true, isMajorClosure: false, decoration: 'arraial' },
  '5-10': { name: 'Implantação da República', outdoor: false, schoolClosed: true, isMajorClosure: false, decoration: null },
  '1-11': { name: 'Dia de Todos os Santos', outdoor: true, schoolClosed: true, isMajorClosure: false, decoration: null },
  '1-12': { name: 'Restauração da Independência', outdoor: false, schoolClosed: true, isMajorClosure: false, decoration: null },
  '8-12': { name: 'Imaculada Conceição', outdoor: false, schoolClosed: true, isMajorClosure: false, decoration: 'natal' },
  '24-12': { name: 'Consoada', outdoor: false, schoolClosed: true, isMajorClosure: false, decoration: 'natal' },
  '25-12': { name: 'Natal', outdoor: false, schoolClosed: true, isMajorClosure: true, decoration: 'natal' },
  '31-12': { name: 'Passagem de Ano', outdoor: true, schoolClosed: true, isMajorClosure: false, decoration: 'ano_novo' },
}

/** Algoritmo gregoriano de Meeus/Jones/Butcher para calcular o Domingo de Páscoa */
export function computeEasterDate(year: number): { month: number; day: number } {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return { month, day }
}

function shiftDate(year: number, month: number, day: number, offsetDays: number): { day: number; month: number } {
  const dt = new Date(Date.UTC(year, month - 1, day + offsetDays))
  return { day: dt.getUTCDate(), month: dt.getUTCMonth() + 1 }
}

/** Devolve os detalhes completos do feriado/festividade para uma data real */
export function getHolidayDetails(day: number, month: number, year: number): HolidayDetails | null {
  const fixed = FIXED_HOLIDAYS[`${day}-${month}`]
  if (fixed) return fixed

  const easter = computeEasterDate(year)
  const carnival = shiftDate(year, easter.month, easter.day, -47)
  if (day === carnival.day && month === carnival.month) {
    return { name: 'Carnaval', outdoor: true, schoolClosed: true, isMajorClosure: false, decoration: 'carnaval' }
  }
  const goodFriday = shiftDate(year, easter.month, easter.day, -2)
  if (day === goodFriday.day && month === goodFriday.month) {
    return { name: 'Sexta-feira Santa', outdoor: false, schoolClosed: true, isMajorClosure: false, decoration: 'pascoa' }
  }
  if (day === easter.day && month === easter.month) {
    return { name: 'Domingo de Páscoa', outdoor: true, schoolClosed: true, isMajorClosure: true, decoration: 'pascoa' }
  }
  const corpus = shiftDate(year, easter.month, easter.day, 60)
  if (day === corpus.day && month === corpus.month) {
    return { name: 'Corpo de Deus', outdoor: true, schoolClosed: true, isMajorClosure: false, decoration: 'arraial' }
  }

  return null
}

/** Compatibilidade com a API v1 */
export function getHolidayInfo(
  day: number,
  month: number,
  year = new Date().getFullYear()
): { name: string; outdoor: boolean } | null {
  const info = getHolidayDetails(day, month, year)
  if (!info) return null
  return { name: info.name, outdoor: info.outdoor }
}

/** Verifica se um ano é bissexto */
export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

/** Dias reais de cada mês */
export function daysInMonth(month: number, year = 2026): number {
  const table = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return table[((month - 1) % 12 + 12) % 12]
}

/** Determina a estação do ano no hemisfério norte (Portugal) */
export function getSeason(month: number, day: number): Season {
  const md = month * 100 + day
  if (md >= 321 && md < 621) return 'primavera'
  if (md >= 621 && md < 922) return 'verao'
  if (md >= 922 && md < 1221) return 'outono'
  return 'inverno'
}

/** Horários aproximados de nascer e pôr do sol em Portugal conforme a estação */
function getSolarBounds(
  season: Season,
  realSunriseHour?: number | null,
  realSunsetHour?: number | null
): { sunrise: number; sunset: number } {
  if (
    typeof realSunriseHour === 'number' &&
    typeof realSunsetHour === 'number' &&
    realSunsetHour > realSunriseHour
  ) {
    return { sunrise: Math.floor(realSunriseHour), sunset: Math.ceil(realSunsetHour) }
  }
  switch (season) {
    case 'verao':
      return { sunrise: 6, sunset: 21 }
    case 'primavera':
      return { sunrise: 7, sunset: 20 }
    case 'outono':
      return { sunrise: 7, sunset: 19 }
    case 'inverno':
      return { sunrise: 8, sunset: 17 }
  }
}

/** Calcula fase do dia, luz ambiente (0..1) e progresso solar (0..1) */
export function computeLighting(
  hour: number,
  season: Season,
  realSunriseHour?: number | null,
  realSunsetHour?: number | null
): {
  dayPhase: DayPhase
  ambientLight: number
  sunProgress: number
} {
  const { sunrise, sunset } = getSolarBounds(season, realSunriseHour, realSunsetHour)

  if (hour >= sunrise && hour < sunrise + 2) {
    const t = (hour - sunrise) / 2
    return {
      dayPhase: 'amanhecer',
      ambientLight: clamp(0.35 + t * 0.55, 0, 1),
      sunProgress: clamp((hour - sunrise) / (sunset - sunrise), 0, 1),
    }
  }
  if (hour >= sunrise + 2 && hour < sunset - 1) {
    const sunProgress = (hour - sunrise) / (sunset - sunrise)
    const arch = Math.sin(sunProgress * Math.PI)
    return {
      dayPhase: 'dia',
      ambientLight: clamp(0.82 + arch * 0.18, 0, 1),
      sunProgress,
    }
  }
  if (hour >= sunset - 1 && hour <= sunset) {
    const t = hour - (sunset - 1)
    return {
      dayPhase: 'por_do_sol',
      ambientLight: clamp(0.72 - t * 0.35, 0, 1),
      sunProgress: clamp((hour - sunrise) / (sunset - sunrise), 0, 1),
    }
  }
  if (hour > sunset && hour <= 23) {
    return { dayPhase: 'noite', ambientLight: 0.16, sunProgress: 0 }
  }
  return { dayPhase: 'madrugada', ambientLight: 0.12, sunProgress: 0 }
}

/** Cria o relógio inicial ancorado à data atual (ou a uma data fornecida em testes) */
export function createInitialClock(referenceDate?: Date): SimClock {
  const d = referenceDate ?? new Date(2025, 4, 1, 7, 0)
  const year = d.getFullYear()
  const month = d.getMonth() + 1
  const day = d.getDate()
  const hour = d.getHours()
  const weekday = d.getDay()
  const season = getSeason(month, day)
  const lighting = computeLighting(hour, season)
  const holiday = getHolidayDetails(day, month, year)
  return {
    totalTicks: 0,
    hour,
    day,
    weekday,
    month,
    year,
    season,
    ...lighting,
    activeHoliday: holiday?.name ?? null,
    holidayDecoration: holiday?.decoration ?? null,
    holidayPostponed: false,
  }
}

/** Avança o relógio em exatamente 1 hora simulada */
export function advanceClock(
  clock: SimClock,
  isSevereStorm = false,
  realSunriseHour?: number | null,
  realSunsetHour?: number | null
): {
  newDay: boolean
  newMonth: boolean
  newYear: boolean
  holidayStarted: string | null
  holidayPostponedNow: boolean
} {
  let { totalTicks, hour, day, weekday, month, year } = clock
  let newDay = false
  let newMonth = false
  let newYear = false

  totalTicks += 1
  hour += 1

  if (hour >= 24) {
    hour = 0
    weekday = (weekday + 1) % 7
    day += 1
    newDay = true
    if (day > daysInMonth(month, year)) {
      day = 1
      month += 1
      newMonth = true
      if (month > 12) {
        month = 1
        year += 1
        newYear = true
      }
    }
  }

  const season = getSeason(month, day)
  const lighting = computeLighting(hour, season, realSunriseHour, realSunsetHour)
  const holidayInfo = getHolidayDetails(day, month, year)
  const activeHoliday = holidayInfo?.name ?? null
  const holidayPostponed = Boolean(holidayInfo?.outdoor && isSevereStorm)

  const holidayStarted = newDay && activeHoliday ? activeHoliday : null
  const holidayPostponedNow = Boolean(
    holidayInfo?.outdoor && isSevereStorm && !clock.holidayPostponed
  )

  clock.totalTicks = totalTicks
  clock.hour = hour
  clock.day = day
  clock.weekday = weekday
  clock.month = month
  clock.year = year
  clock.season = season
  clock.dayPhase = lighting.dayPhase
  clock.ambientLight = lighting.ambientLight
  clock.sunProgress = lighting.sunProgress
  clock.activeHoliday = activeHoliday
  clock.holidayDecoration = holidayInfo?.decoration ?? null
  clock.holidayPostponed = holidayPostponed

  return { newDay, newMonth, newYear, holidayStarted, holidayPostponedNow }
}

/** Formata hora HH:00 */
export function formatHour(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`
}

/** Formata data curta em português */
export function formatDateShort(clock: Pick<SimClock, 'day' | 'month' | 'year'>): string {
  return `${String(clock.day).padStart(2, '0')}/${String(clock.month).padStart(2, '0')}/${clock.year}`
}

/** Formata data por extenso */
export function formatDateFull(clock: Pick<SimClock, 'weekday' | 'day' | 'month' | 'year'>): string {
  return `${WEEKDAY_NAMES[clock.weekday]}, ${clock.day} de ${MONTH_NAMES[clock.month - 1]} de ${clock.year}`
}
