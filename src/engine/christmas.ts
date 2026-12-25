// 🎄 Época de Natal VISUAL (só desenho, sem economia nem eventos):
// de 1 de dezembro a 6 de janeiro pela data REAL — o relógio da
// aldeia anda mais depressa (1 hora real = 1 dia), por isso a
// decoração segue o calendário de quem joga, não o da aldeia.
// Assim a aldeia que já existe acende-se no Natal verdadeiro sem
// migração de save: é render-level, entra e sai sozinha.
// (Silvio, 24 dez, ao ver o cartão da Consoada: «Ficava muito giro»
// — avenida iluminada, árvore na praça, Junta de janelas quentes.)
import type { Location } from '../types/simulation'
import { AVENUE_CORRIDOR, AVENUE_Y } from '../world/locations'

/** Cores quentes das luzes de Natal (nunca escurecem o mapa). */
export const CHRISTMAS_LIGHT_COLORS = ['#ffd98a', '#f6b352', '#e4572e', '#fff3d6'] as const
export const CHRISTMAS_TREE_GREEN = '#2f6b3a'
export const CHRISTMAS_STAR = '#facc15'

/** Época festiva: 1 dez – 6 jan (Reis), pela data real. */
export function isChristmasSeason(date: Date = new Date()): boolean {
  const month = date.getMonth() + 1
  const day = date.getDate()
  return month === 12 || (month === 1 && day <= 6)
}

export interface ChristmasSpot { x: number; y: number }

/**
 * Sítio da árvore na praça: canto nordeste, dentro da praça e a
 * norte da faixa da avenida (que atravessa a praça a sul) — nunca
 * em cima da estrada nem de um edifício, nos três desenhos do plano
 * de lotes (base, espelho norte-sul e centro deslocado).
 */
export function christmasTreeSpot(praca: Location): ChristmasSpot {
  return {
    x: praca.x + praca.w - 1.7,
    y: Math.min(praca.y + 1.5, AVENUE_CORRIDOR.y - 1.35),
  }
}

/** Raio da copa maior da árvore (tiles) — cabe sem invadir a avenida. */
export const CHRISTMAS_TREE_RADIUS = 1.15

/**
 * X das grinaldas de luzes que atravessam a avenida central, da
 * praça à Junta: postes nas duas bermas (fora da faixa reservada),
 * sem nascer dentro de nenhum edifício.
 */
export function avenueGarlandXs(locations: Location[]): number[] {
  const praca = locations.find((l) => l.id === 'praca')
  const junta = locations.find((l) => l.id === 'junta')
  if (!praca || !junta) return []
  const poleYs = [AVENUE_Y - 1.55, AVENUE_Y + 1.55]
  const insideBuilding = (x: number, y: number) => locations.some((l) => !l.isOutdoor
    && x > l.x - 0.4 && x < l.x + l.w + 0.4 && y > l.y - 0.4 && y < l.y + l.h + 0.4)
  const xs: number[] = []
  for (let x = praca.x + praca.w + 3; x < junta.x - 0.5; x += 7.2) {
    if (poleYs.some((y) => insideBuilding(x, y))) continue
    xs.push(x)
  }
  return xs
}
