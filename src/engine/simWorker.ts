// Web Worker para executar o motor de simulação v2 fora da main thread

import type {
  AwaySummary,
  DestinyAction,
  NewResidentInput,
  PhotoSnapshot,
  SimSpeed,
  SimulationConfig,
  WorldState,
} from '../types/simulation'
import { MAX_PHOTOS, applySpeedChange, clockProgressAt, preserveStepProgress } from './config'
import { invokeDestiny } from './destiny'
import { resolveDecision } from './decisions'
import { addCustomResident, removeResidentById } from './lifecycle'
import { applyRealWeatherToWorld, type RealWeatherReading } from './realWeather'
import { applyOfflineCatchUp, createInitialWorld, stepTick, stepTicks } from './simulation'

export type WorkerIncomingMessage =
  | { type: 'INIT'; state: WorldState | null; config?: Partial<SimulationConfig>; seed?: number }
  | { type: 'SET_SPEED'; speed: SimSpeed }
  | { type: 'STEP_HOURS'; hours: number }
  | { type: 'RESET'; config?: Partial<SimulationConfig>; seed?: number; villageName?: string }
  | { type: 'IMPORT'; state: WorldState }
  | { type: 'UPDATE_CONFIG'; config: Partial<SimulationConfig> }
  | { type: 'APPLY_REAL_WEATHER'; reading: RealWeatherReading }
  | { type: 'SET_VILLAGE_NAME'; name: string }
  | { type: 'RENAME_RESIDENT'; id: string; firstName: string; lastName: string }
  | { type: 'ADD_RESIDENT'; input: NewResidentInput }
  | { type: 'REMOVE_RESIDENT'; id: string }
  | { type: 'INVOKE_DESTINY'; action: DestinyAction }
  | { type: 'ADD_PHOTO'; photo: PhotoSnapshot }
  | { type: 'RESOLVE_DECISION'; approve: boolean }

let world: WorldState | null = null
let timerId: ReturnType<typeof setInterval> | null = null

function emitState(awaySummary?: AwaySummary | null, toast?: string): void {
  if (!world) return
  self.postMessage({ type: 'STATE', state: world, awaySummary: awaySummary ?? null, toast })
}

function restartTimer(): void {
  if (timerId !== null) {
    clearInterval(timerId)
    clearTimeout(timerId as unknown as ReturnType<typeof setTimeout>)
    timerId = null
  }
  if (!world || world.isPaused || world.speed === 0) return

  const speed = world.speed
  const tickMs =
    world.config.timeMode === 'real_24x'
      ? Math.max(120, Math.floor(150_000 / speed))
      : world.config.timeMode === 'real_1x'
        ? Math.max(250, Math.floor(3_600_000 / speed))
        : Math.max(80, Math.floor(world.config.tickIntervalMs / speed))

  const tick = () => {
    if (!world || world.isPaused) return
    stepTick(world)
    world.clockProgressFrozen = 0
    world.lastRealTimestampMs = Date.now()
    emitState()
  }
  // Retomar a meio da hora: primeiro tick ao fim do resto, não uma hora cheia.
  const remaining = Math.max(60, Math.floor(tickMs * (1 - clockProgressAt(world, Date.now()))))
  timerId = setTimeout(() => {
    tick()
    timerId = setInterval(tick, tickMs)
  }, remaining) as unknown as ReturnType<typeof setInterval>
}

self.onmessage = (event: MessageEvent<WorkerIncomingMessage>) => {
  const msg = event.data
  switch (msg.type) {
    case 'INIT': {
      world = msg.state ?? createInitialWorld(msg.config, msg.seed, new Date())
      const away = msg.state ? applyOfflineCatchUp(world, Date.now()) : null
      world.lastRealTimestampMs = Date.now()
      emitState(away)
      restartTimer()
      break
    }
    case 'SET_SPEED':
      if (!world) return
      applySpeedChange(world, msg.speed, Date.now())
      restartTimer()
      emitState()
      break
    case 'STEP_HOURS':
      if (!world) return
      const restoreProgress = preserveStepProgress(world, Date.now())
      stepTicks(world, msg.hours)
      restoreProgress()
      emitState()
      break
    case 'RESET':
      world = createInitialWorld(msg.config, msg.seed ?? Date.now(), new Date(), msg.villageName)
      emitState()
      restartTimer()
      break
    case 'IMPORT':
      world = msg.state
      world.lastRealTimestampMs = Date.now()
      emitState()
      restartTimer()
      break
    case 'UPDATE_CONFIG':
      if (!world) return
      world.config = { ...world.config, ...msg.config }
      world.lastRealTimestampMs = Date.now()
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
    case 'INVOKE_DESTINY': {
      if (!world) return
      const res = invokeDestiny(world, msg.action, Date.now())
      emitState(null, res.message)
      break
    }
    case 'RESOLVE_DECISION': { if(!world) return; const r=resolveDecision(world,msg.approve); emitState(null,r.message); break }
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
