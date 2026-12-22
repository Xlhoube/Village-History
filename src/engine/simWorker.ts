// Web Worker para executar o motor de simulação v2 fora da main thread

import type {
  AwaySummary,
  NewResidentInput,
  PartnerVillage,
  PhotoSnapshot,
  SimulationConfig,
  VillageExchange,
  VillageSetup,
  WorldState,
} from '../types/simulation'
import {
  applyIncomingExchange, applyOutgoingSent, setRealPartners,
} from './interactions'
import {
  MAX_PHOTOS,
  normalizeLegacyTimeState,
  normalizeSimulationConfig,
  REAL_MS_PER_SIMULATED_HOUR,
} from './config'
import { resolveDecision } from './decisions'
import { setTaxRate } from './government'
import { addCustomResident, removeResidentById } from './lifecycle'
import { applyRealWeatherToWorld, type RealWeatherReading } from './realWeather'
import { applyOfflineCatchUp, createInitialWorld, stepTicks } from './simulation'

export type WorkerIncomingMessage =
  | { type: 'INIT'; state: WorldState | null; config?: Partial<SimulationConfig>; seed?: number }
  | { type: 'RESET'; config?: Partial<SimulationConfig>; seed?: number; villageName?: string; setup?: VillageSetup }
  | { type: 'IMPORT'; state: WorldState }
  | { type: 'UPDATE_CONFIG'; config: Partial<SimulationConfig> }
  | { type: 'APPLY_REAL_WEATHER'; reading: RealWeatherReading }
  | { type: 'SET_VILLAGE_NAME'; name: string }
  | { type: 'RENAME_RESIDENT'; id: string; firstName: string; lastName: string }
  | { type: 'ADD_RESIDENT'; input: NewResidentInput }
  | { type: 'REMOVE_RESIDENT'; id: string }
  | { type: 'ADD_PHOTO'; photo: PhotoSnapshot }
  | { type: 'RESOLVE_DECISION'; approve: boolean }
  | { type: 'SET_TAX_RATE'; rate: number }
  | { type: 'APPLY_EXCHANGES'; partners: PartnerVillage[]; incoming: VillageExchange[]; sent: { draft: VillageExchange; exchangeId: string }[] }

let world: WorldState | null = null
let timerId: ReturnType<typeof setTimeout> | null = null

function emitState(awaySummary?: AwaySummary | null, toast?: string): void {
  if (!world) return
  self.postMessage({ type: 'STATE', state: world, awaySummary: awaySummary ?? null, toast })
}

/**
 * Temporizador do ritmo único (150s reais por hora simulada). Se o
 * aparelho dormir ou o worker ficar suspenso, ao acordar avança de uma
 * vez as horas devidas — a aldeia não fica atrasada em relação ao
 * tempo real.
 */
function restartTimer(): void {
  if (timerId !== null) {
    clearTimeout(timerId)
    timerId = null
  }
  if (!world) return
  const schedule = () => {
    if (!world) return
    const elapsed = Date.now() - world.lastRealTimestampMs
    const remaining = elapsed >= REAL_MS_PER_SIMULATED_HOUR
      ? 60
      : Math.min(REAL_MS_PER_SIMULATED_HOUR, Math.max(60, REAL_MS_PER_SIMULATED_HOUR - elapsed))
    timerId = setTimeout(run, remaining)
  }
  const run = () => {
    if (!world) return
    const now = Date.now()
    const elapsed = now - world.lastRealTimestampMs
    const due = Math.floor(elapsed / REAL_MS_PER_SIMULATED_HOUR)
    if (due >= 1) {
      const maxTicks = 24 * 365
      const ticks = Math.min(maxTicks, due)
      stepTicks(world, ticks)
      world.lastRealTimestampMs = due > maxTicks
        ? now - (elapsed % REAL_MS_PER_SIMULATED_HOUR)
        : world.lastRealTimestampMs + ticks * REAL_MS_PER_SIMULATED_HOUR
      emitState()
    }
    schedule()
  }
  schedule()
}

self.onmessage = (event: MessageEvent<WorkerIncomingMessage>) => {
  const msg = event.data
  switch (msg.type) {
    case 'INIT': {
      world = msg.state ?? createInitialWorld(msg.config, msg.seed, new Date())
      // Catch-up ao ritmo único; a âncora guarda o resto dentro da hora
      // atual, por isso não se repõe para «agora» (perdia minutos).
      const away = msg.state ? applyOfflineCatchUp(world, Date.now()) : null
      emitState(away)
      restartTimer()
      break
    }
    case 'RESET':
      world = createInitialWorld(msg.config, msg.seed ?? Date.now(), new Date(), msg.villageName, msg.setup)
      emitState()
      restartTimer()
      break
    case 'IMPORT': {
      world = msg.state
      normalizeLegacyTimeState(world, Date.now())
      world.config = normalizeSimulationConfig(world.config)
      // Importar retoma o instantâneo: só se mantém a âncora se ainda
      // estiver dentro da hora simulada atual (preserva os minutos).
      const now = Date.now()
      const elapsed = now - world.lastRealTimestampMs
      if (elapsed < 0 || elapsed >= REAL_MS_PER_SIMULATED_HOUR) {
        world.lastRealTimestampMs = now
      }
      emitState()
      restartTimer()
      break
    }
    case 'UPDATE_CONFIG':
      if (!world) return
      world.config = normalizeSimulationConfig({ ...world.config, ...msg.config })
      restartTimer()
      emitState()
      break
    case 'APPLY_REAL_WEATHER':
      if (!world) return
      applyRealWeatherToWorld(world, msg.reading)
      emitState()
      break
    case 'SET_VILLAGE_NAME':
      if (!world) return
      world.villageName = msg.name.trim() || 'Valadares'
      emitState()
      break
    case 'RENAME_RESIDENT': {
      if (!world) return
      const res = world.residents.find((r) => r.id === msg.id)
      if (!res) return
      res.firstName = msg.firstName.trim() || res.firstName
      res.lastName = msg.lastName.trim() || res.lastName
      res.name = `${res.firstName} ${res.lastName}`
      emitState(null, `Residente renomeado para ${res.name}.`)
      break
    }
    case 'ADD_RESIDENT': {
      if (!world) return
      const created = addCustomResident(world, msg.input)
      emitState(null, `${created.name} chegou à aldeia!`)
      break
    }
    case 'REMOVE_RESIDENT': {
      if (!world) return
      removeResidentById(world, msg.id)
      emitState(null, 'Residente removido da aldeia.')
      break
    }
    case 'RESOLVE_DECISION': { if(!world) return; const r=resolveDecision(world,msg.approve); emitState(null,r.message); break }
    case 'SET_TAX_RATE': { if(!world) return; const r=setTaxRate(world,msg.rate); emitState(null,r.message); break }
    case 'APPLY_EXCHANGES': {
      if (!world) return
      setRealPartners(world, msg.partners)
      for (const s of msg.sent) applyOutgoingSent(world, s.draft, s.exchangeId)
      let accepted = 0
      for (const ex of msg.incoming) {
        if (applyIncomingExchange(world, ex).accepted) accepted += 1
      }
      emitState(null, accepted > 0 ? `Chegaram ${accepted} troca(s) de aldeias vizinhas.` : undefined)
      break
    }
    case 'ADD_PHOTO': {
      if (!world) return
      if (msg.photo.dataUrl.length>=4000 && !world.photos.some((p) => p.dateKey === msg.photo.dateKey)) {
        world.photos.unshift(msg.photo)
        if (world.photos.length > MAX_PHOTOS) world.photos = world.photos.slice(0, MAX_PHOTOS)
        emitState()
      }
      break
    }
  }
}
