// Festa na praça: uma só regra para mapa, som e habitantes.
// Há festa visual quando é feriado/festa tradicional não adiada OU
// quando está ativo um evento «festa» não adiado (Junta, arranque ou
// evento emergente). Festa adiada pelo temporal não enfeita a praça
// nem puxa ninguém para lá. (Silvio, 24 dez: «Festa na praça tem de
// ser visual» — antes só o feriado tinha decoração, e só no mapa 2D.)
import type { WorldState } from '../types/simulation'

type FestivalWorld = Pick<WorldState, 'clock' | 'activeEvents'>

export function pracaFestivalEvent(world: FestivalWorld) {
  return world.activeEvents?.find(
    (e) => e.type === 'festa' && !/adiad/i.test(e.title),
  ) ?? null
}

export function isPracaFestivalActive(world: FestivalWorld): boolean {
  if (world.clock.activeHoliday && !world.clock.holidayPostponed) return true
  return pracaFestivalEvent(world) !== null
}

/** Nome da festa a mostrar («Festa Popular na Praça», feriado…). */
export function pracaFestivalTitle(world: FestivalWorld): string | null {
  if (world.clock.activeHoliday && !world.clock.holidayPostponed) {
    return world.clock.activeHoliday
  }
  return pracaFestivalEvent(world)?.title ?? null
}
