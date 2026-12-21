// Sistema de relógio, ciclo dia/noite, estações e calendário português (Valadares)

import type { DayPhase, Season, SimClock } from '../types/simulation'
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

/** Calendário de feriados nacionais e festas típicas de Valadares/Gaia */
const HOLIDAYS: Record<string, { name: string; outdoor: boolean }> = {
  '1-1': { name: 'Dia de Ano Novo', outdoor: false },
  '25-4': { name: 'Dia da Liberdade (25 de Abril)', outdoor: true },
  '1-5': { name: 'Dia do Trabalhador', outdoor: true },
  '10-6': { name: 'Dia de Portugal', outdoor: true },
  '24-6': { name: 'Festa de São João', outdoor: true },
  '15-8': { name: 'Festas de Valadares', outdoor: true },
  '5-10': { name: 'Implantação da República', outdoor: false },
  '1-11': { name: 'Dia de Todos os Santos', outdoor: true },
  '25-12': { name: 'Natal', outdoor: false },
  '31-12': { name: 'Passagem de Ano', outdoor: true },
}

/** Dias de cada mês (ano não bissexto simplificado para consistência) */
export function daysInMonth(month: number): number {
  const table = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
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
function getSolarBounds(season: Season): { sunrise: number; sunset: number } {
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
export function computeLighting(hour: number, season: Season): {
  dayPhase: DayPhase
  ambientLight: number
  sunProgress: number
} {
  const { sunrise, sunset } = getSolarBounds(season)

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

/** Devolve informação sobre feriado/festa da aldeia no dia indicado */
export function getHolidayInfo(day: number, month: number): { name: string; outdoor: boolean } | null {
  return HOLIDAYS[`${day}-${month}`] ?? null
}

/** Cria o relógio inicial: 1 de Maio de 2025, 07:00 (Quinta-feira, Primavera) */
export function createInitialClock(): SimClock {
  const season = getSeason(5, 1)
  const lighting = computeLighting(7, season)
  const holiday = getHolidayInfo(1, 5)
  return {
    totalTicks: 0,
    hour: 7,
    day: 1,
    weekday: 4, // Quinta-feira (1 Maio 2025)
    month: 5,
    year: 2025,
    season,
    ...lighting,
    activeHoliday: holiday?.name ?? null,
    holidayPostponed: false,
  }
}

/** Avança o relógio em exatamente 1 hora simulada */
export function advanceClock(clock: SimClock, isSevereStorm = false): {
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
    if (day > daysInMonth(month)) {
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
  const lighting = computeLighting(hour, season)
  const holidayInfo = getHolidayInfo(day, month)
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
