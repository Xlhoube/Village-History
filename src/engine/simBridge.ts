// Ponte de comunicação com o Web Worker v2 (com fallback síncrono automático)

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

export class SimulationBridge {
  private worker: Worker | null = null
  private fallbackWorld: WorldState | null = null
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null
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
    // Catch-up ao ritmo único; a âncora guarda o resto dentro da hora
    // atual, por isso não se repõe para «agora» (perdia minutos).
    const away = initialState ? applyOfflineCatchUp(this.fallbackWorld, Date.now()) : null
    this.onState({ ...this.fallbackWorld }, away)
    this.restartFallbackTimer()
  }

  /**
   * Temporizador do ritmo único (150s reais por hora simulada). Se o
   * aparelho dormir ou a aba ficar suspensa, ao acordar avança de uma
   * vez as horas devidas — a aldeia não fica atrasada em relação ao
   * tempo real.
   */
  private restartFallbackTimer(): void {
    if (this.fallbackTimer !== null) {
      clearTimeout(this.fallbackTimer)
      this.fallbackTimer = null
    }
    if (!this.fallbackWorld) return
    const schedule = () => {
      if (!this.fallbackWorld) return
      const elapsed = Date.now() - this.fallbackWorld.lastRealTimestampMs
      const remaining = elapsed >= REAL_MS_PER_SIMULATED_HOUR
        ? 60
        : Math.min(REAL_MS_PER_SIMULATED_HOUR, Math.max(60, REAL_MS_PER_SIMULATED_HOUR - elapsed))
      this.fallbackTimer = setTimeout(run, remaining)
    }
    const run = () => {
      if (!this.fallbackWorld) return
      const now = Date.now()
      const elapsed = now - this.fallbackWorld.lastRealTimestampMs
      const due = Math.floor(elapsed / REAL_MS_PER_SIMULATED_HOUR)
      if (due >= 1) {
        const maxTicks = 24 * 365
        const ticks = Math.min(maxTicks, due)
        stepTicks(this.fallbackWorld, ticks)
        this.fallbackWorld.lastRealTimestampMs = due > maxTicks
          ? now - (elapsed % REAL_MS_PER_SIMULATED_HOUR)
          : this.fallbackWorld.lastRealTimestampMs + ticks * REAL_MS_PER_SIMULATED_HOUR
        this.onState({ ...this.fallbackWorld })
      }
      schedule()
    }
    schedule()
  }

  reset(config?: Partial<SimulationConfig>, seed?: number, villageName?: string, setup?: VillageSetup): void {
    if (this.worker) this.worker.postMessage({ type: 'RESET', config, seed, villageName, setup })
    else {
      this.fallbackWorld = createInitialWorld(config, seed ?? Date.now(), new Date(), villageName, setup)
      this.onState({ ...this.fallbackWorld })
      this.restartFallbackTimer()
    }
  }

  importState(state: WorldState): void {
    if (this.worker) this.worker.postMessage({ type: 'IMPORT', state })
    else {
      this.fallbackWorld = state
      normalizeLegacyTimeState(this.fallbackWorld, Date.now())
      this.fallbackWorld.config = normalizeSimulationConfig(this.fallbackWorld.config)
      // Importar retoma o instantâneo: só se mantém a âncora se ainda
      // estiver dentro da hora simulada atual (preserva os minutos).
      const now = Date.now()
      const elapsed = now - this.fallbackWorld.lastRealTimestampMs
      if (elapsed < 0 || elapsed >= REAL_MS_PER_SIMULATED_HOUR) {
        this.fallbackWorld.lastRealTimestampMs = now
      }
      this.onState({ ...this.fallbackWorld })
      this.restartFallbackTimer()
    }
  }

  updateConfig(config: Partial<SimulationConfig>): void {
    if (this.worker) this.worker.postMessage({ type: 'UPDATE_CONFIG', config })
    else if (this.fallbackWorld) {
      this.fallbackWorld.config = normalizeSimulationConfig({ ...this.fallbackWorld.config, ...config })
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

  setTaxRate(rate:number):void{
    if(this.worker) this.worker.postMessage({type:'SET_TAX_RATE',rate})
    else if(this.fallbackWorld){const r=setTaxRate(this.fallbackWorld,rate);this.onState({...this.fallbackWorld},null,r.message)}
  }
  resolveDecision(approve:boolean):void{
    if(this.worker) this.worker.postMessage({type:'RESOLVE_DECISION',approve})
    else if(this.fallbackWorld){const r=resolveDecision(this.fallbackWorld,approve);this.onState({...this.fallbackWorld},null,r.message)}
  }
  applyExchanges(
    partners: PartnerVillage[],
    incoming: VillageExchange[],
    sent: { draft: VillageExchange; exchangeId: string }[],
  ): void {
    if (this.worker) {
      this.worker.postMessage({ type: 'APPLY_EXCHANGES', partners, incoming, sent })
    } else if (this.fallbackWorld) {
      setRealPartners(this.fallbackWorld, partners)
      for (const s of sent) applyOutgoingSent(this.fallbackWorld, s.draft, s.exchangeId)
      for (const ex of incoming) applyIncomingExchange(this.fallbackWorld, ex)
      this.onState({ ...this.fallbackWorld })
    }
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
      clearTimeout(this.fallbackTimer)
      this.fallbackTimer = null
    }
  }
}
