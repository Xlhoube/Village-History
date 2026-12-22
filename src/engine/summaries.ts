// Resumos diários automáticos ("Resumo de hoje/ontem") e Jornal Semanal ("Gazeta de ...")

import type { DailySummary, NewspaperEdition, WorldState } from '../types/simulation'
import { MAX_DAILY_SUMMARIES, MAX_NEWSPAPERS } from './config'
import { WEATHER_LABELS } from './weather'

/** Gera o resumo automático para o dia que acabou de terminar */
export function generateDailySummary(state: WorldState, year: number, month: number, day: number): DailySummary {
  const dateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  const existing = state.dailySummaries.find((s) => s.dateKey === dateKey)
  if (existing) return existing

  const entries = state.diary.filter((d) => d.year === year && d.month === month && d.day === day)
  const births = entries.filter((d) => d.category === 'nascimento' && d.title.startsWith('Nascimento')).length
  const deaths = entries.filter((d) => d.category === 'morte').length
  const marriages = entries.filter((d) => d.category === 'casamento').length
  const notable = entries
    .filter((d) => d.isMilestone || d.category === 'evento' || d.category === 'relacao' || d.category === 'destino' || d.category === 'economia')
    .slice(0, 5)
    .map((d) => d.title)

  const holiday = state.clock.activeHoliday
  const weatherSummary = `${WEATHER_LABELS[state.weather.condition]}, ${Math.round(state.weather.temperature)}°C (${state.weather.source === 'open-meteo' ? 'tempo real' : 'simulado'})`

  let headline = `Dia tranquilo em ${state.villageName}`
  if (deaths > 0) headline = entries.find((d) => d.category === 'morte')?.title ?? headline
  else if (births > 0) headline = entries.find((d) => d.category === 'nascimento' && d.title.startsWith('Nascimento'))?.title ?? headline
  else if (marriages > 0) headline = entries.find((d) => d.category === 'casamento')?.title ?? headline
  else if (holiday) headline = `Celebração de ${holiday}`
  else if (notable[0]) headline = notable[0]

  const parts: string[] = []
  if (births > 0) parts.push(`${births} ${births === 1 ? 'nascimento' : 'nascimentos'}`)
  if (marriages > 0) parts.push(`${marriages} ${marriages === 1 ? 'casamento' : 'casamentos'}`)
  if (deaths > 0) parts.push(`${deaths} ${deaths === 1 ? 'despedida' : 'despedidas'}`)
  const summaryStats = parts.length > 0 ? `Marcado por ${parts.join(', ')}. ` : ''
  const narrative = `${summaryStats}Tempo: ${weatherSummary}. ${notable.length > 0 ? `Destaques: ${notable.join(' · ')}.` : 'A rotina seguiu serena entre o mar, o café e a praça.'}`

  state.counters.summary += 1
  const summary: DailySummary = {
    id: `sum_${state.counters.summary}`,
    dateKey,
    year,
    month,
    day,
    headline,
    narrative,
    weatherSummary,
    holiday,
    births,
    deaths,
    marriages,
    notableEvents: notable,
  }

  state.dailySummaries.unshift(summary)
  if (state.dailySummaries.length > MAX_DAILY_SUMMARIES) {
    state.dailySummaries = state.dailySummaries.slice(0, MAX_DAILY_SUMMARIES)
  }
  return summary
}

/** Publica uma edição semanal da Gazeta da aldeia (todos os domingos) */
export function generateWeeklyNewspaper(state: WorldState): NewspaperEdition {
  const { clock } = state
  const minTick = Math.max(0, clock.totalTicks - 24 * 7)
  const weekEntries = state.diary.filter((d) => d.tick >= minTick)
  const highlights = weekEntries
    .filter((d) => d.isMilestone || d.category === 'relacao' || d.category === 'evento' || d.category === 'destino' || d.category === 'economia')
    .slice(0, 6)
    .map((d) => `${d.title} (${String(d.day).padStart(2, '0')}/${String(d.month).padStart(2, '0')})`)

  const living = state.residents.filter((r) => r.alive && !r.emigrated)
  const avgWealth = living.length > 0 ? Math.round(living.reduce((a, r) => a + r.money, 0) / living.length) : 0
  const openCount = state.services.filter((s) => !s.permanentlyClosed).length
  const milestone = weekEntries.find((d) => d.isMilestone)

  state.counters.newspaper += 1
  const edition: NewspaperEdition = {
    id: `news_${state.counters.newspaper}`,
    editionNumber: state.counters.newspaper,
    year: clock.year,
    month: clock.month,
    day: clock.day,
    dateRange: `Semana até ${String(clock.day).padStart(2, '0')}/${String(clock.month).padStart(2, '0')}/${clock.year}`,
    villageName: state.villageName,
    leadHeadline: milestone ? milestone.title : `A vida segue firme em ${state.villageName}`,
    leadBody: milestone
      ? milestone.text
      : `Com ${living.length} moradores ativos e ${openCount} serviços em funcionamento, a comunidade manteve o pulso entre o comércio local, a pesca e o convívio na praça.`,
    highlights:
      highlights.length > 0
        ? highlights
        : ['Semana sem sobressaltos: comércio abastecido e bom ambiente no café.'],
    weatherNote: `Previsão local: ${WEATHER_LABELS[state.weather.condition]}, cerca de ${Math.round(state.weather.temperature)}°C e vento de ${Math.round(state.weather.windKmh)} km/h.`,
    economyNote: `Riqueza média por residente: ${avgWealth}€ · Serviços ativos: ${openCount}.`,
  }

  state.newspapers.unshift(edition)
  if (state.newspapers.length > MAX_NEWSPAPERS) {
    state.newspapers = state.newspapers.slice(0, MAX_NEWSPAPERS)
  }
  return edition
}
