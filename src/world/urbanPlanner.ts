// Motor de Planeamento Urbano: fonte única de verdade para slots de construção,
// corredores de estradas (avenida, ruas principais, estrada do autocarro, caminhos)
// e corredor do caminho de ferro. Garante que nenhum edifício ou quinta nasce
// sobre vias de circulação e repara sobreposições em saves antigos.

import type { Location, PathEdge, WorldState } from '../types/simulation'
import {
  AVENUE_CORRIDOR,
  buildPathNetwork,
  findFreePlot,
  isPointOnRoad,
  streetGridLines,
} from './locations'

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface UrbanCorridors {
  avenue: Rect
  streetsX: number[]
  streetsY: number[]
  busRoadY: number | null
  railwayCorridor: Rect | null
}

export interface SlotValidation {
  valid: boolean
  reason?: 'out_of_bounds' | 'overlaps_building' | 'overlaps_avenue' | 'overlaps_street' | 'overlaps_bus_road' | 'overlaps_railway' | 'overlaps_path'
}

const MAP_MIN_X = 13
const MAP_MAX_X = 63
const MAP_MIN_Y = 1
const MAP_MAX_Y = 41

function rectsIntersect(a: Rect, b: Rect, pad = 0): boolean {
  return (
    a.x - pad < b.x + b.w
    && a.x + a.w + pad > b.x
    && a.y - pad < b.y + b.h
    && a.y + a.h + pad > b.y
  )
}

/** Calcula todos os corredores protegidos atuais da aldeia (estradas, autocarro e caminho de ferro). */
export function getUrbanCorridors(locations: Location[]): UrbanCorridors {
  const streets = streetGridLines(locations)
  const stop = locations.find((l) => l.type === 'paragem_autocarro')
  const busRoadY = stop ? stop.y + stop.h + 1.55 : null

  // Corredor ferroviário: faixa vertical ao longo da estação de comboio (ou borda este x >= 59.5)
  const station = locations.find((l) => l.type === 'estacao_comboio')
  const railwayCorridor: Rect | null = station
    ? { x: station.x + station.w + 0.2, y: 0, w: 3.4, h: 42 }
    : { x: 60.2, y: 0, w: 3.8, h: 42 }

  return {
    avenue: AVENUE_CORRIDOR,
    streetsX: streets.x,
    streetsY: streets.y,
    busRoadY,
    railwayCorridor,
  }
}

/** Valida se um slot de construção respeita limites do mapa, edifícios existentes, estradas e caminho de ferro. */
export function validateBuildingSlot(
  rect: Rect,
  locations: Location[],
  edges?: PathEdge[],
  ignoreLocationId?: string,
): SlotValidation {
  if (rect.x < MAP_MIN_X || rect.x + rect.w > MAP_MAX_X || rect.y < MAP_MIN_Y || rect.y + rect.h > MAP_MAX_Y) {
    return { valid: false, reason: 'out_of_bounds' }
  }
  const others = ignoreLocationId ? locations.filter((l) => l.id !== ignoreLocationId) : locations
  if (others.some((l) => rectsIntersect(rect, l, 1))) {
    return { valid: false, reason: 'overlaps_building' }
  }

  const corridors = getUrbanCorridors(others)
  if (rectsIntersect(rect, corridors.avenue)) {
    return { valid: false, reason: 'overlaps_avenue' }
  }
  if (corridors.streetsY.some((sy) => rect.y - 0.8 <= sy && sy <= rect.y + rect.h + 0.8)) {
    return { valid: false, reason: 'overlaps_street' }
  }
  if (corridors.streetsX.some((sx) => rect.x - 0.8 <= sx && sx <= rect.x + rect.w + 0.8)) {
    return { valid: false, reason: 'overlaps_street' }
  }
  if (corridors.busRoadY !== null && rect.y - 1.5 <= corridors.busRoadY && corridors.busRoadY <= rect.y + rect.h + 1.5) {
    return { valid: false, reason: 'overlaps_bus_road' }
  }
  if (corridors.railwayCorridor && rectsIntersect(rect, corridors.railwayCorridor)) {
    return { valid: false, reason: 'overlaps_railway' }
  }
  const relevantEdges = ignoreLocationId
    ? (edges ?? []).filter((e) => e.from !== ignoreLocationId && e.to !== ignoreLocationId)
    : (edges ?? [])
  if (relevantEdges.length > 0) {
    const pts: [number, number][] = [
      [rect.x, rect.y],
      [rect.x + rect.w, rect.y],
      [rect.x, rect.y + rect.h],
      [rect.x + rect.w, rect.y + rect.h],
      [rect.x + rect.w / 2, rect.y + rect.h / 2],
    ]
    for (const [px, py] of pts) {
      if (isPointOnRoad(px, py, relevantEdges, others, 0.5)) {
        return { valid: false, reason: 'overlaps_path' }
      }
    }
  }
  return { valid: true }
}

/** Aloca um slot de construção seguro (fora de estradas, caminho de ferro e edifícios). */
export function allocateBuildingSlot(
  locations: Location[],
  w: number,
  h: number,
  layoutSeed?: number,
  prefer?: { x: number; y: number },
  edges?: PathEdge[],
): { x: number; y: number; doorX: number; doorY: number; connectTo: string } | null {
  const plot = findFreePlot(locations, w, h, layoutSeed, prefer, edges)
  if (!plot) return null
  const check = validateBuildingSlot({ x: plot.x, y: plot.y, w, h }, locations, edges)
  return check.valid ? plot : null
}

const FIXED_ANCHOR_TYPES = new Set(['praca', 'praia', 'cais', 'estacao_comboio', 'paragem_autocarro'])

/**
 * Repara automaticamente saves onde qualquer casa, quinta ou edifício tenha nascido
 * sobre uma estrada, avenida ou corredor ferroviário, movendo-o para um slot livre
 * válido e reconstruindo a rede de caminhos.
 */
export function repairUrbanOverlaps(state: WorldState): number {
  let moved = 0
  for (const loc of state.locations) {
    if (FIXED_ANCHOR_TYPES.has(loc.type)) continue
    const check = validateBuildingSlot(loc, state.locations, state.edges, loc.id)
    if (check.valid) continue
    const others = state.locations.filter((l) => l.id !== loc.id)
    const fresh = findFreePlot(others, loc.w, loc.h, state.villageProfile?.layoutSeed, { x: loc.x, y: loc.y }, state.edges)
    if (!fresh) continue
    loc.x = fresh.x
    loc.y = fresh.y
    loc.doorX = fresh.doorX
    loc.doorY = fresh.doorY
    moved++
  }
  if (moved > 0) {
    const biome = state.config?.biome ?? state.villageProfile?.biome ?? 'costa'
    state.edges = buildPathNetwork(state.locations, biome, state.edges)
  }
  return moved
}
