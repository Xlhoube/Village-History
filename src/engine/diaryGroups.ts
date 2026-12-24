// Agrupamento visual do Diário: chegadas/partidas de visitantes do mesmo dia
// numa só entrada expansível. Só apresentação — as entradas originais ficam
// intactas no save, nos filtros e nos resumos do dia.

import type { DiaryEntry } from '../types/simulation'

export type VisitorMovement = 'chegada' | 'partida'

/**
 * Classifica uma entrada como movimento rotineiro de visitante.
 * Marcos (circo, «ficou para sempre»), temporal e espetáculos ficam individuais.
 */
export function visitorMovement(entry: DiaryEntry): VisitorMovement | null {
  if (entry.category !== 'visitante' || entry.isMilestone) return null
  if (/ chegou de (comboio|barco|carrinha)$/.test(entry.title)) return 'chegada'
  if (/ partiu de (comboio|barco|carrinha)$/.test(entry.title)) return 'partida'
  return null
}

export interface DiaryVisitorGroup {
  kind: 'visitantes'
  id: string
  year: number
  month: number
  day: number
  /** Movimentos do dia, do mais recente para o mais antigo (ordem da crónica). */
  entries: DiaryEntry[]
  arrivals: number
  departures: number
}

export type DiaryListItem =
  | { kind: 'entrada'; entry: DiaryEntry }
  | DiaryVisitorGroup

const dayKey = (e: DiaryEntry) => `${e.year}-${e.month}-${e.day}`

/**
 * Agrupa movimentos de visitantes por dia (2+); um movimento sozinho fica
 * como entrada normal. O grupo ocupa a posição do movimento mais recente
 * desse dia; as restantes entradas mantêm a ordem original.
 */
export function groupDiaryEntries(entries: DiaryEntry[]): DiaryListItem[] {
  const byDay = new Map<string, DiaryEntry[]>()
  for (const entry of entries) {
    if (!visitorMovement(entry)) continue
    const list = byDay.get(dayKey(entry)) ?? []
    list.push(entry)
    byDay.set(dayKey(entry), list)
  }

  const items: DiaryListItem[] = []
  const placed = new Set<string>()
  for (const entry of entries) {
    const movement = visitorMovement(entry)
    const sameDay = movement ? byDay.get(dayKey(entry))! : null
    if (!movement || !sameDay || sameDay.length < 2) {
      items.push({ kind: 'entrada', entry })
      continue
    }
    const key = dayKey(entry)
    if (placed.has(key)) continue
    placed.add(key)
    items.push({
      kind: 'visitantes',
      id: `grupo-visitantes-${key}`,
      year: entry.year,
      month: entry.month,
      day: entry.day,
      entries: sameDay,
      arrivals: sameDay.filter((e) => visitorMovement(e) === 'chegada').length,
      departures: sameDay.filter((e) => visitorMovement(e) === 'partida').length,
    })
  }
  return items
}

/** «2 chegadas e 1 partida» / «3 partidas» — resumo curto do grupo. */
export function visitorGroupSummary(group: DiaryVisitorGroup): string {
  const parts: string[] = []
  if (group.arrivals > 0) parts.push(`${group.arrivals} ${group.arrivals === 1 ? 'chegada' : 'chegadas'}`)
  if (group.departures > 0) parts.push(`${group.departures} ${group.departures === 1 ? 'partida' : 'partidas'}`)
  return parts.join(' e ')
}
