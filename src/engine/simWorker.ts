// Web Worker para executar o motor de simulação fora da main thread (mantém 60fps no canvas)

import type { SimSpeed, SimulationConfig, WorldState } from '../types/simulation'
import { createInitialWorld, stepTick, stepTicks } from './simulation'

type IncomingMessage =
  | { type: 'INIT'; state: WorldState | null; config?: Partial<SimulationConfig>; seed?: number }
  | { type: 'SET_SPEED'; speed: SimSpeed }
  | { type: 'STEP_HOURS'; hours: number }
  | { type: 'RESET'; config?: Partial<SimulationConfig>; seed?: number }
  | { type: 'IMPORT'; state: WorldState }
  | { type: 'UPDATE_CONFIG'; config: Partial<SimulationConfig> }

let world: WorldState | null = null
let speed: SimSpeed = 1
let timerId: ReturnType<typeof setInterval> | null = null

function emitState(): void {
  if (!world) return
  self.postMessage({ type: 'STATE', state: world })
}

function restartTimer(): void {
  if (timerId !== null) {
    clearInterval(timerId)
    timerId = null
  }
  if (!world || speed === 0) return

  const baseMs = Math.max(250, world.config.tickIntervalMs)
  const intervalMs = Math.max(70, Math.floor(baseMs / speed))
  timerId = setInterval(() => {
    if (!world) return
    stepTick(world)
    emitState()
  }, intervalMs)
}

self.onmessage = (event: MessageEvent<IncomingMessage>) => {
  const msg = event.data
  switch (msg.type) {
    case 'INIT':
      world = msg.state ?? createInitialWorld(msg.config, msg.seed)
      emitState()
      restartTimer()
      break
    case 'SET_SPEED':
      speed = msg.speed
      restartTimer()
      break
    case 'STEP_HOURS':
      if (!world) return
      stepTicks(world, msg.hours)
      emitState()
      break
    case 'RESET':
      world = createInitialWorld(msg.config, msg.seed ?? Date.now())
      emitState()
      restartTimer()
      break
    case 'IMPORT':
      world = msg.state
      emitState()
      restartTimer()
      break
    case 'UPDATE_CONFIG':
      if (!world) return
      world.config = { ...world.config, ...msg.config }
      restartTimer()
      emitState()
      break
  }
}
