// Ponte React <-> mapa Godot (iframe /godot/, mesma origem).
// O motor continua em TypeScript; o Godot só desenha este resumo e
// devolve cliques por postMessage. Sem dados sensíveis: só o que o
// mapa clássico já mostra (nomes, posições, edifícios, hora, tempo).
import type { WorldState } from '../types/simulation'
import { generationOf } from './generations'
import { juntaPresidentIdOf } from './government'
import type { NeighborVillage } from './neighbors'

export interface GodotLocation {
  id: string; name: string; type: string
  x: number; y: number; w: number; h: number
  doorX: number; doorY: number
  open: boolean | null; facade: string | null; outdoor: boolean
  housingKind: string | null; floors: number; units: number
}
export interface GodotResident {
  id: string; name: string; x: number; y: number
  action: string; status: string; gender: string; age: number; president: boolean
}
export interface GodotState {
  name: string; generation: string; hour: number; phase: string
  weather: string; biome: string; mapWidth: number; mapHeight: number
  locations: GodotLocation[]; residents: GodotResident[]
}

export function buildGodotState(world: WorldState): GodotState {
  const presidentId = juntaPresidentIdOf(world)
  const serviceByLocation = new Map(world.services.map((s) => [s.locationId, s]))
  return {
    name: world.villageName,
    generation: generationOf(world).label,
    hour: world.clock.hour,
    phase: world.clock.dayPhase,
    weather: world.weather.condition,
    biome: world.villageProfile?.biome ?? world.config.biome ?? 'costa',
    mapWidth: world.mapWidth || 64,
    mapHeight: world.mapHeight || 42,
    locations: world.locations.map((l) => {
      const svc = l.serviceId ? world.services.find((s) => s.id === l.serviceId)
        : serviceByLocation.get(l.id)
      return {
        id: l.id, name: l.name, type: l.type,
        x: l.x, y: l.y, w: l.w, h: l.h, doorX: l.doorX, doorY: l.doorY,
        open: svc ? svc.isOpen && !svc.permanentlyClosed : null,
        facade: l.facadeColor ?? null, outdoor: l.isOutdoor,
        housingKind: l.housingKind ?? null, floors: l.floors ?? 0, units: l.units ?? 0,
      }
    }),
    residents: world.residents
      .filter((r) => r.alive && !r.emigrated)
      .map((r) => ({
        id: r.id, name: r.firstName, x: r.x, y: r.y,
        action: r.currentAction, status: r.statusIcon,
        gender: r.gender, age: r.age, president: r.id === presidentId,
      })),
  }
}

export type GodotMessage =
  | { type: 'ready' }
  | { type: 'boot' }
  | { type: 'error'; message: string }
  | { type: 'context-lost' }
  | { type: 'context-restored' }
  | { type: 'click'; kind: 'resident' | 'location'; id: string }
  | { type: 'photo'; dataUrl: string }

/** Valida mensagens vindas do iframe Godot (nunca confiar no payload). */
export function parseGodotMessage(data: unknown): GodotMessage | null {
  if (!data || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  if (d.type === 'aldeia-godot-ready') return { type: 'ready' }
  if (d.type === 'aldeia-godot-boot') return { type: 'boot' }
  if (d.type === 'aldeia-godot-context-lost') return { type: 'context-lost' }
  if (d.type === 'aldeia-godot-context-restored') return { type: 'context-restored' }
  if (d.type === 'aldeia-godot-error' && typeof d.message === 'string') return { type: 'error', message: d.message.slice(0, 200) }
  if (d.type === 'aldeia-godot-photo' && typeof d.dataUrl === 'string'
    && d.dataUrl.startsWith('data:image/png;base64,') && d.dataUrl.length < 900_000) {
    return { type: 'photo', dataUrl: d.dataUrl }
  }
  if (d.type === 'aldeia-godot-click'
    && (d.kind === 'resident' || d.kind === 'location')
    && typeof d.id === 'string' && d.id.length > 0 && d.id.length < 80) {
    return { type: 'click', kind: d.kind, id: d.id }
  }
  return null
}

/** O mesmo mapa Godot da nossa aldeia, para visitar uma vizinha:
 *  edifícios e habitantes reais dela, só leitura. */
export function buildGodotStateFromNeighbor(village: NeighborVillage): GodotState {
  return {
    name: village.name,
    generation: village.generation ?? '1ª Gen, dia 1 ano 1',
    hour: village.hour ?? 10,
    phase: village.phase ?? 'manha',
    weather: village.weather ?? 'sol',
    biome: village.biome,
    mapWidth: 64,
    mapHeight: 42,
    locations: village.locations.map((l) => {
      const raw = l as unknown as Record<string, unknown>
      return {
        id: l.id, name: l.name, type: l.type,
        x: l.x, y: l.y, w: l.w, h: l.h,
        doorX: typeof raw.doorX === 'number' ? raw.doorX : l.x + l.w / 2,
        doorY: typeof raw.doorY === 'number' ? raw.doorY : l.y + l.h,
        open: typeof raw.open === 'boolean' ? raw.open : null,
        facade: l.facadeColor ?? null,
        outdoor: typeof raw.isOutdoor === 'boolean' ? raw.isOutdoor : false,
        housingKind: typeof raw.housingKind === 'string' ? raw.housingKind : null,
        floors: typeof raw.floors === 'number' ? raw.floors : 0,
        units: typeof raw.units === 'number' ? raw.units : 0,
      }
    }),
    residents: (village.residents ?? []).map((r) => ({ ...r })),
  }
}
