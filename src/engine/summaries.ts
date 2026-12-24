// Resumos diários automáticos ("Resumo de hoje/ontem") e Jornal Semanal ("Gazeta de ...")

import type { DailySummary, NewspaperEdition, WorldState } from '../types/simulation'
import { MAX_DAILY_SUMMARIES, MAX_NEWSPAPERS } from './config'
import { eur } from '../format'
import { WEATHER_LABELS } from './weather'
import { demonymOf } from './biomes'
import { generationForTicks, generationLabelForDate } from './generations'

/** Gera o resumo automático para o dia que acabou de terminar */
export function generateDailySummary(state: WorldState, year: number, month: number, day: number): DailySummary {
  const dateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  const existing = state.dailySummaries.find((s) => s.dateKey === dateKey)
  if (existing) return existing

  const entries = state.diary.filter((d) => d.year === year && d.month === month && d.day === day)
  const births = entries.filter((d) => d.category === 'nascimento' && d.title.startsWith('Nascimento')).length
  const deaths = entries.filter((d) => d.category === 'morte').length
  const marriages = entries.filter((d) => d.category === 'casamento').length
  const arrivals = entries.filter((d) => d.category === 'visitante' && /chegou|chegaram|circo chegou/i.test(d.title)).length
  const departures = entries.filter((d) => d.category === 'visitante' && /partiu/i.test(d.title)).length
  const stayed = entries.filter((d) => d.category === 'visitante' && /ficou para sempre/i.test(d.title)).length
  const conversations = entries.filter((d) => d.category === 'conversa').length
  const living = state.residents.filter((r) => r.alive && !r.emigrated)
  const sick = living.filter((r) => r.isSick).length
  const visitorsNow = state.visitors?.length ?? 0
  const cashCirculation = Math.round(state.todayCashCirculation)
  // Resumo gerado à meia-noite: contar serviços em funcionamento, não os abertos nesse instante
  const openServices = state.services.filter((sv) => !sv.permanentlyClosed).length
  const notable = entries
    .filter((d) => d.isMilestone || d.category === 'evento' || d.category === 'relacao' || (d.category === 'destino' || d.category === 'governo') || d.category === 'economia' || d.category === 'visitante')
    .slice(0, 5)
    .map((d) => d.title)

  // A festividade do dia resumido vem do diário (o relógio já avançou para o dia seguinte)
  const holidayEntry = entries.find((d) => d.category === 'evento' && d.title.startsWith('Hoje celebra-se '))
  const holiday = holidayEntry ? holidayEntry.title.replace('Hoje celebra-se ', '') : null
  const weatherPlace = state.config.weatherLocation?.name ?? state.villageName
  const weatherSummary = `${WEATHER_LABELS[state.weather.condition]}, ${Math.round(state.weather.temperature)}°C, vento ${Math.round(state.weather.windKmh)} km/h (${state.weather.source === 'open-meteo' ? `tempo real de ${weatherPlace}, ajustado à estação` : 'simulado'})`

  let headline = `Dia tranquilo em ${state.villageName}`
  if (deaths > 0) headline = entries.find((d) => d.category === 'morte')?.title ?? headline
  else if (births > 0) headline = entries.find((d) => d.category === 'nascimento' && d.title.startsWith('Nascimento'))?.title ?? headline
  else if (marriages > 0) headline = entries.find((d) => d.category === 'casamento')?.title ?? headline
  else if (stayed > 0) headline = entries.find((d) => /ficou para sempre/i.test(d.title))?.title ?? headline
  else if (holiday) headline = `Celebração de ${holiday}`
  else if (notable[0]) headline = notable[0]

  const parts: string[] = []
  if (births > 0) parts.push(`${births} ${births === 1 ? 'nascimento' : 'nascimentos'}`)
  if (marriages > 0) parts.push(`${marriages} ${marriages === 1 ? 'casamento' : 'casamentos'}`)
  if (deaths > 0) parts.push(`${deaths} ${deaths === 1 ? 'despedida' : 'despedidas'}`)
  if (arrivals > 0) parts.push(`${arrivals} ${arrivals === 1 ? 'chegada de visitante' : 'chegadas de visitantes'}`)
  if (departures > 0) parts.push(`${departures} ${departures === 1 ? 'partida' : 'partidas'}`)
  if (stayed > 0) parts.push(`${stayed} ${stayed === 1 ? 'novo residente' : 'novos residentes'}`)
  const statsLine =
    `${living.length} residentes` +
    (visitorsNow > 0 ? ` e ${visitorsNow} ${visitorsNow === 1 ? 'visitante' : 'visitantes'} na aldeia` : '') +
    ` · ${openServices} ${openServices === 1 ? 'serviço em funcionamento' : 'serviços em funcionamento'}` +
    (cashCirculation > 0 ? ` · ${eur(cashCirculation)} circularam nos serviços` : '') +
    (sick > 0 ? ` · ${sick} ${sick === 1 ? 'doente' : 'doentes'}` : '') +
    (conversations > 0 ? ` · ${conversations} ${conversations === 1 ? 'conversa registada' : 'conversas registadas'}` : '')
  const narrative =
    (parts.length > 0 ? `Marcado por ${parts.join(', ')}. ` : '') +
    `${statsLine}. Tempo: ${weatherSummary}. ` +
    (notable.length > 0 ? `Destaques: ${notable.join(' · ')}.` : `A rotina seguiu serena${state.locations.some((l) => l.id === 'praia') ? ' entre o mar' : ''}${state.services.some((sv) => sv.id === 'srv_cafe' && !sv.permanentlyClosed) ? ', o café' : ''} e a praça.`)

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
    .filter((d) => d.isMilestone || d.category === 'relacao' || d.category === 'evento' || (d.category === 'destino' || d.category === 'governo') || d.category === 'economia' || d.category === 'visitante')
    .slice(0, 6)
    .map((d) => `${d.title} (${generationLabelForDate(state, d.year, d.month, d.day)})`)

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
    dateRange: `Semana até ${generationForTicks(clock.totalTicks).label} · ${String(clock.day).padStart(2, '0')}/${String(clock.month).padStart(2, '0')}/${clock.year}`,
    villageName: state.villageName,
    leadHeadline: milestone ? milestone.title : `A vida segue firme em ${state.villageName}`,
    leadBody: milestone
      ? milestone.text
      : `Com ${living.length} ${demonymOf(state)} ativos e ${openCount} serviços em funcionamento, a comunidade manteve o pulso${openCount > 0 ? ' entre os serviços locais e' : ' com'} o convívio na praça${state.services.some((sv) => sv.type === 'pesca' && !sv.permanentlyClosed) ? ' e o trabalho do mar' : ''}.`,
    highlights:
      highlights.length > 0
        ? highlights
        : [openCount > 0 ? 'Semana sem sobressaltos: serviços a funcionar e bom ambiente na praça.' : 'Semana sem sobressaltos: os colonos a tratar da terra e da praça.'],
    weatherNote: `Tempo em ${state.villageName}: ${WEATHER_LABELS[state.weather.condition]}, cerca de ${Math.round(state.weather.temperature)}°C e vento de ${Math.round(state.weather.windKmh)} km/h${state.weather.source === 'open-meteo' ? ` (tempo real de ${state.config.weatherLocation?.name ?? state.villageName}, ajustado à estação simulada)` : ''}.`,
    economyNote: `Riqueza média por ${demonymOf(state).replace(/s$/, '')}: ${eur(avgWealth)} · Serviços existentes: ${openCount} · Visitantes na aldeia: ${state.visitors?.length ?? 0}` + (state.government ? ` · Imposto local: ${Math.round((state.government.taxRate ?? 0.08) * 100)}%${state.government.lastTaxReport ? ` (última cobrança: ${eur(state.government.lastTaxReport.total)}, ${state.government.lastTaxReport.exempt} isentos)` : ''} · Orçamento da Junta: ${eur(state.government.budget)} · Satisfação fiscal: ${state.government.taxSatisfaction ?? '—'}%.` : '.'),
  }

  state.newspapers.unshift(edition)
  if (state.newspapers.length > MAX_NEWSPAPERS) {
    state.newspapers = state.newspapers.slice(0, MAX_NEWSPAPERS)
  }
  return edition
}
