// Ponte de comunicação com o Web Worker (com fallback síncrono automático caso Workers falhem)

import type { SimSpeed, SimulationConfig, WorldState } from '../types/simulation'
import { createInitialWorld, stepTick, stepTicks } from './simulation'

export class SimulationBridge {
  private worker: Worker | null = null
  private fallbackWorld: WorldState | null = null
  private fallbackTimer: ReturnType<typeof setInterval> | null = null
  private speed: SimSpeed = 1
  private onState: (state: WorldState) => void

  constructor(onState: (state: WorldState) => void) {
    this.onState = onState
  }

  init(initialState: WorldState | null, config?: Partial<SimulationConfig>, seed?: number): void {
    try {
      this.worker = new Worker(new URL('./simWorker.ts', import.meta.url), { type: 'module' })
      this.worker.onmessage = (event: MessageEvent<{ type: 'STATE'; state: WorldState }>) => {
        if (event.data?.type === 'STATE') {
          this.onState(event.data.state)
        }
      }
      this.worker.onerror = () => {
        // Fallback silencioso para execução na thread principal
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
    this.fallbackWorld = initialState ?? createInitialWorld(config, seed)
    this.onState({ ...this.fallbackWorld })
    this.restartFallbackTimer()
  }

  private restartFallbackTimer(): void {
    if (this.fallbackTimer !== null) {
      clearInterval(this.fallbackTimer)
      this.fallbackTimer = null
    }
    if (!this.fallbackWorld || this.speed === 0) return
    const baseMs = Math.max(250, this.fallbackWorld.config.tickIntervalMs)
    const intervalMs = Math.max(70, Math.floor(baseMs / this.speed))
    this.fallbackTimer = setInterval(() => {
      if (!this.fallbackWorld) return
      stepTick(this.fallbackWorld)
      this.onState({ ...this.fallbackWorld })
    }, intervalMs)
  }

  setSpeed(speed: SimSpeed): void {
    this.speed = speed
    if (this.worker) {
      this.worker.postMessage({ type: 'SET_SPEED', speed })
    } else {
      this.restartFallbackTimer()
    }
  }

  stepHours(hours: number): void {
    if (this.worker) {
      this.worker.postMessage({ type: 'STEP_HOURS', hours })
    } else if (this.fallbackWorld) {
      stepTicks(this.fallbackWorld, hours)
      this.onState({ ...this.fallbackWorld })
    }
  }

  reset(config?: Partial<SimulationConfig>, seed?: number): void {
    if (this.worker) {
      this.worker.postMessage({ type: 'RESET', config, seed })
    } else {
      this.fallbackWorld = createInitialWorld(config, seed ?? Date.now())
      this.onState({ ...this.fallbackWorld })
      this.restartFallbackTimer()
    }
  }

  importState(state: WorldState): void {
    if (this.worker) {
      this.worker.postMessage({ type: 'IMPORT', state })
    } else {
      this.fallbackWorld = state
      this.onState({ ...this.fallbackWorld })
      this.restartFallbackTimer()
    }
  }

  updateConfig(config: Partial<SimulationConfig>): void {
    if (this.worker) {
      this.worker.postMessage({ type: 'UPDATE_CONFIG', config })
    } else if (this.fallbackWorld) {
      this.fallbackWorld.config = { ...this.fallbackWorld.config, ...config }
      this.onState({ ...this.fallbackWorld })
      this.restartFallbackTimer()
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
