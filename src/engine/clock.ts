// Sistema de relógio, ciclo dia/noite, estações e calendário próprio da aldeia
// Inclui feriados fixos e móveis originais (fictícios), sem ligações a países reais.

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

/** Feriados próprios da aldeia indexados ao dia do ano (1..365) */
const VILLAGE_DAY_HOLIDAYS: Record<number, HolidayDetails> = {
  1: { name: 'Dia do Novo Ciclo', outdoor: false, schoolClosed: true, isMajorClosure: true, decoration: 'ano_novo' },
  45: { name: 'Festival das Máscaras', outdoor: true, schoolClosed: true, isMajorClosure: false, decoration: 'carnaval' },
  80: { name: 'Festa do Despertar', outdoor: true, schoolClosed: true, isMajorClosure: false, decoration: 'arraial' },
  105: { name: 'Dia da Partilha', outdoor: false, schoolClosed: true, isMajorClosure: false, decoration: 'pascoa' },
  110: { name: 'Festa da Renovação', outdoor: true, schoolClosed: true, isMajorClosure: true, decoration: 'pascoa' },
  135: { name: 'Dia dos Ofícios', outdoor: true, schoolClosed: true, isMajorClosure: false, decoration: 'arraial' },
  172: { name: 'Noite das Fogueiras', outdoor: true, schoolClosed: true, isMajorClosure: false, decoration: 'sao_joao' },
  200: { name: 'Dia da Harmonia', outdoor: true, schoolClosed: true, isMajorClosure: false, decoration: 'arraial' },
  230: { name: 'Grande Feira da Aldeia', outdoor: true, schoolClosed: true, isMajorClosure: false, decoration: 'arraial' },
  265: { name: 'Festa das Colheitas', outdoor: true, schoolClosed: true, isMajorClosure: false, decoration: 'arraial' },
  305: { name: 'Dia da Memória', outdoor: true, schoolClosed: true, isMajorClosure: false, decoration: null },
  355: { name: 'Solstício de Inverno', outdoor: false, schoolClosed: true, isMajorClosure: false, decoration: 'natal' },
  359: { name: 'Véspera das Luzes', outdoor: false, schoolClosed: true, isMajorClosure: false, decoration: 'natal' },
  360: { name: 'Festa das Luzes de Inverno', outdoor: false, schoolClosed: true, isMajorClosure: true, decoration: 'natal' },
  365: { name: 'Noite da Passagem', outdoor: true, schoolClosed: true, isMajorClosure: false, decoration: 'ano_novo' },
}

/** Calcula o dia do ano (1..365/366) */
export function dayOfYear(day: number, month: number, year: number): number {
  let total = day
  for (let m = 1; m < month; m += 1) {
    total += daysInMonth(m, year)
  }
  return total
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

/** Devolve os detalhes completos do feriado/festividade para o dia do ano da aldeia */
export function getHolidayDetails(day: number, month: number, year: number): HolidayDetails | null {
  const doy = dayOfYear(day, month, year)
  const key = Math.min(365, Math.max(1, doy))
  return VILLAGE_DAY_HOLIDAYS[key] ?? null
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
