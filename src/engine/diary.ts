// Utilitário partilhado para registar acontecimentos no Diário da Aldeia

import type { DiaryCategory, DiaryEntry, WorldState } from '../types/simulation'

/** Adiciona uma nova entrada ao diário e mantém o limite de histórico (preservando marcos) */
export function addDiaryEntry(
  state: WorldState,
  params: {
    category: DiaryCategory
    title: string
    text: string
    residentIds?: string[]
    locationId?: string
    isMilestone?: boolean
  }
): DiaryEntry {
  state.counters.diary += 1
  const entry: DiaryEntry = {
    id: `dia_${state.counters.diary}`,
    tick: state.clock.totalTicks,
    year: state.clock.year,
    month: state.clock.month,
    day: state.clock.day,
    hour: state.clock.hour,
    category: params.category,
    title: params.title,
    text: params.text,
    residentIds: params.residentIds ?? [],
    locationId: params.locationId,
    isMilestone: Boolean(params.isMilestone),
  }

  state.diary.unshift(entry)

  // Poda mantendo todos os marcos históricos (nascimentos, mortes, casamentos, novas casas...)
  const maxRecent = state.config.maxDiaryEntries
  if (state.diary.length > maxRecent + 80) {
    const milestones = state.diary.filter((d) => d.isMilestone)
    const regular = state.diary.filter((d) => !d.isMilestone).slice(0, maxRecent)
    state.diary = [...milestones, ...regular].sort((a, b) => b.tick - a.tick)
  }

  // Guardar notícia curta para os residentes comentarem nos diálogos
  if (params.isMilestone || params.category === 'evento' || params.category === 'economia') {
    state.recentNews.unshift(params.title)
    if (state.recentNews.length > 8) state.recentNews.pop()
  }

  return entry
}
