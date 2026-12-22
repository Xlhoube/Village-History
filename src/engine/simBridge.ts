// Ponte de comunicação com o Web Worker v2 (com fallback síncrono automático)

import type {
  AwaySummary,
  DestinyAction,
  NewResidentInput,
  PhotoSnapshot,
  SimSpeed,
  SimulationConfig,
  WorldState,
} from '../types/simulation'
import { MAX_PHOTOS, applySpeedChange, clockProgressAt, getEffectiveTickMs, preserveStepProgress } from './config'
import { invokeDestiny } from './destiny'
import { resolveDecision } from './decisions'
import { addCustomResident, removeResidentById } from './lifecycle'
import { applyRealWeatherToWorld, type RealWeatherReading } from './realWeather'
import { applyOfflineCatchUp, createInitialWorld, stepTick, stepTicks } from './simulation'

export class SimulationBridge {
  private worker: Worker | null = null
  private fallbackWorld: WorldState | null = null
  private fallbackTimer: ReturnType<typeof setInterval> | null = null
  private onState: (state: WorldState, awaySummary?: AwaySummary | null, toast?: string) => void

  constructor(onState: (state: WorldState, awaySummary?: AwaySummary | null, toast?: string) => void) {
    this.onState = onState
  }

  init(initialState: WorldState | null, config?: Partial<SimulationConfig>, seed?: number): void {
    try {
      this.worker = new Worker(new URL('./simWorker.ts', import.meta.url), { type: 'module' })
      this.worker.onmessage = (
        event: MessageEvent<{ type: 'STATE'; state: WorldState; awaySummary?: AwaySummary | null; toast?: string }>
      ) => {
        if (event.data?.type === 'STATE') {
          this.onState(event.data.state, event.data.awaySummary, event.data.toast)
        }
      }
      this.worker.onerror = () => {
        this.worker?.terminate()
        this.worker = null
        this.startFallback(initialState, config, seed)
      }
      this.worker.postMessage({ type: 'INIT', state: initialState, config, seed })
    } catch {
      this.startFallback(initialState, config, seed)
    }
  }

  private startFallback(initialState: WorldState | null, config?: Partial<SimulationConfig>, seed?: number): void {
    this.fallbackWorld = initialState ?? createInitialWorld(config, seed, new Date())
    const away = initialState ? applyOfflineCatchUp(this.fallbackWorld, Date.now()) : null
    this.fallbackWorld.lastRealTimestampMs = Date.now()
    this.onState({ ...this.fallbackWorld }, away)
    this.restartFallbackTimer()
  }

  private restartFallbackTimer(): void {
    if (this.fallbackTimer !== null) {
      clearInterval(this.fallbackTimer)
      this.fallbackTimer = null
    }
    if (!this.fallbackWorld || this.fallbackWorld.isPaused || this.fallbackWorld.speed === 0) return
    const tickMs = getEffectiveTickMs(this.fallbackWorld.config, this.fallbackWorld.speed)
    if (!tickMs) return
    const tick = () => {
      if (!this.fallbackWorld || this.fallbackWorld.isPaused) return
      stepTick(this.fallbackWorld)
      this.fallbackWorld.clockProgressFrozen = 0
      this.fallbackWorld.lastRealTimestampMs = Date.now()
      this.onState({ ...this.fallbackWorld })
    }
    const remaining = Math.max(60, Math.floor(tickMs * (1 - clockProgressAt(this.fallbackWorld, Date.now()))))
    this.fallbackTimer = setTimeout(() => {
      tick()
      this.fallbackTimer = setInterval(tick, tickMs)
    }, remaining) as unknown as ReturnType<typeof setInterval>
  }

  setSpeed(speed: SimSpeed): void {
    if (this.worker) this.worker.postMessage({ type: 'SET_SPEED', speed })
    else if (this.fallbackWorld) {
      applySpeedChange(this.fallbackWorld, speed, Date.now())
      this.restartFallbackTimer()
      this.onState({ ...this.fallbackWorld })
    }
  }

  stepHours(hours: number): void {
    if (this.worker) this.worker.postMessage({ type: 'STEP_HOURS', hours })
    else if (this.fallbackWorld) {
      const restoreProgress = preserveStepProgress(this.fallbackWorld, Date.now())
      stepTicks(this.fallbackWorld, hours)
      restoreProgress()
      this.onState({ ...this.fallbackWorld })
    }
  }

  reset(config?: Partial<SimulationConfig>, seed?: number, villageName?: string): void {
    if (this.worker) this.worker.postMessage({ type: 'RESET', config, seed, villageName })
    else {
      this.fallbackWorld = createInitialWorld(config, seed ?? Date.now(), new Date(), villageName)
      this.onState({ ...this.fallbackWorld })
      this.restartFallbackTimer()
    }
  }

  importState(state: WorldState): void {
    if (this.worker) this.worker.postMessage({ type: 'IMPORT', state })
    else {
      this.fallbackWorld = state
      this.fallbackWorld.lastRealTimestampMs = Date.now()
      this.onState({ ...this.fallbackWorld })
      this.restartFallbackTimer()
    }
  }

  updateConfig(config: Partial<SimulationConfig>): void {
    if (this.worker) this.worker.postMessage({ type: 'UPDATE_CONFIG', config })
    else if (this.fallbackWorld) {
      this.fallbackWorld.config = { ...this.fallbackWorld.config, ...config }
      this.restartFallbackTimer()
      this.onState({ ...this.fallbackWorld })
    }
  }

  applyRealWeather(reading: RealWeatherReading): void {
    if (this.worker) this.worker.postMessage({ type: 'APPLY_REAL_WEATHER', reading })
    else if (this.fallbackWorld) {
      applyRealWeatherToWorld(this.fallbackWorld, reading)
      this.onState({ ...this.fallbackWorld })
    }
  }

  setVillageName(name: string): void {
    if (this.worker) this.worker.postMessage({ type: 'SET_VILLAGE_NAME', name })
    else if (this.fallbackWorld) {
      this.fallbackWorld.villageName = name.trim() || 'Valadares'
      this.onState({ ...this.fallbackWorld })
    }
  }

  renameResident(id: string, firstName: string, lastName: string): void {
    if (this.worker) this.worker.postMessage({ type: 'RENAME_RESIDENT', id, firstName, lastName })
    else if (this.fallbackWorld) {
      const r = this.fallbackWorld.residents.find((x) => x.id === id)
      if (r) {
        r.firstName = firstName.trim() || r.firstName
        r.lastName = lastName.trim() || r.lastName
        r.name = `${r.firstName} ${r.lastName}`
        this.onState({ ...this.fallbackWorld }, null, `Residente renomeado para ${r.name}.`)
      }
    }
  }

  addResident(input: NewResidentInput): void {
    if (this.worker) this.worker.postMessage({ type: 'ADD_RESIDENT', input })
    else if (this.fallbackWorld) {
      const created = addCustomResident(this.fallbackWorld, input)
      this.onState({ ...this.fallbackWorld }, null, `${created.name} chegou à aldeia!`)
    }
  }

  removeResident(id: string): void {
    if (this.worker) this.worker.postMessage({ type: 'REMOVE_RESIDENT', id })
    else if (this.fallbackWorld) {
      removeResidentById(this.fallbackWorld, id)
      this.onState({ ...this.fallbackWorld }, null, 'Residente removido da aldeia.')
    }
  }

  invokeDestiny(action: DestinyAction): void {
    if (this.worker) this.worker.postMessage({ type: 'INVOKE_DESTINY', action })
    else if (this.fallbackWorld) {
      const res = invokeDestiny(this.fallbackWorld, action, Date.now())
      this.onState({ ...this.fallbackWorld }, null, res.message)
    }
  }

  resolveDecision(approve:boolean):void{
    if(this.worker) this.worker.postMessage({type:'RESOLVE_DECISION',approve})
    else if(this.fallbackWorld){const r=resolveDecision(this.fallbackWorld,approve);this.onState({...this.fallbackWorld},null,r.message)}
  }
  addPhoto(photo: PhotoSnapshot): void {
    if (this.worker) this.worker.postMessage({ type: 'ADD_PHOTO', photo })
    else if (this.fallbackWorld && photo.dataUrl.length>=4000 && !this.fallbackWorld.photos.some((p) => p.dateKey === photo.dateKey)) {
      this.fallbackWorld.photos.unshift(photo)
      if (this.fallbackWorld.photos.length > MAX_PHOTOS) this.fallbackWorld.photos = this.fallbackWorld.photos.slice(0, MAX_PHOTOS)
      this.onState({ ...this.fallbackWorld })
    }
  }

  dispose(): void {
    if (this.worker) {
      this.worker.terminate()
      this.worker = null
    }
    if (this.fallbackTimer !== null) {
      clearInterval(this.fallbackTimer)
      this.fallbackTimer = null
    }
  }
}
