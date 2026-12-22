import app from '../App.tsx?raw'
import configModal from '../components/ConfigModal.tsx?raw'
import landing from '../components/LandingPage.tsx?raw'
import newspaper from '../components/NewspaperPanel.tsx?raw'
import stats from '../components/StatsPanel.tsx?raw'
import topBar from '../components/TopBar.tsx?raw'
import villageMap from '../components/VillageMap.tsx?raw'
import css from '../index.css?raw'
import fullscreenCss from '../fullscreen.css?raw'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CONFIG,
  REAL_MS_PER_SIMULATED_HOUR,
  simulatedClockProgress,
} from '../engine/config'
import { migrateWorldState } from '../engine/persistence'
import { applyOfflineCatchUp, createInitialWorld } from '../engine/simulation'
import type { WorldState } from '../types/simulation'

type LegacyWorld = WorldState & {
  isPaused?: boolean
  speed?: number
  clockProgressFrozen?: number
  config: WorldState['config'] & { timeMode?: string; tickIntervalMs?: number }
}

describe('tempo real único, sem controlos', () => {
  it('UI sem pausa, velocidades nem saltos (barra, fullscreen, definições, landing, ajuda)', () => {
    const ui = [app, configModal, landing, newspaper, stats, topBar, villageMap].join('\n')
    for (const obsolete of [
      'Pausa', 'Retomar', 'Velocidade ', 'speed-bar', 'step-bar', 'time-controls',
      'step-1h-btn', 'step-1d-btn', 'step-1w-btn', '+1h', '+1 dia', '+1 sem',
      'cfg-time-mode', 'cfg-tick', 'Modo de tempo', 'onSpeedChange', 'onStepHours',
    ]) {
      expect(ui, obsolete).not.toContain(obsolete)
    }
    expect(css).not.toContain('.speed-btn')
    expect(css).not.toContain('.step-btn')
    expect(fullscreenCss).not.toContain('aria-pressed')
    // O ritmo continua explicado onde faz sentido.
    expect(topBar).toContain('1h real = 1 dia')
    expect(landing).toContain('1 hora real = 1 dia na aldeia')
    expect(configModal).toContain('Não há pausa, velocidades nem saltos de tempo')
    expect(app).toContain('Não há pausa nem acelerar')
    // Governo continua acessível na barra.
    expect(topBar).toContain('className="government-bar"')
    expect(topBar).toContain('id="destiny-btn"')
  })

  it('mundo e config novos não trazem campos de pausa/velocidade/modo', () => {
    const world = createInitialWorld({}, 47) as LegacyWorld
    expect(REAL_MS_PER_SIMULATED_HOUR).toBe(150_000)
    expect(world.isPaused).toBeUndefined()
    expect(world.speed).toBeUndefined()
    expect(world.clockProgressFrozen).toBeUndefined()
    expect(world.config.timeMode).toBeUndefined()
    expect(world.config.tickIntervalMs).toBeUndefined()
    expect((DEFAULT_CONFIG as LegacyWorld['config']).timeMode).toBeUndefined()
  })

  it('catch-up: 1 hora real fora = 24 horas simuladas, resto preservado', () => {
    const world = createInitialWorld({}, 48)
    const now = Date.now()
    world.lastRealTimestampMs = now - 3_600_000 - 75_000
    const away = applyOfflineCatchUp(world, now)
    expect(away?.simulatedHours).toBe(24)
    expect(away?.simulatedDays).toBe(1)
    // Sobram 75s reais dentro da hora atual: relógio a meio da hora.
    expect(world.lastRealTimestampMs).toBe(now - 75_000)
    expect(simulatedClockProgress(world, now).progress).toBeCloseTo(0.5)
    // Reabrir outra vez não perde esse resto.
    const tick = world.clock.totalTicks
    expect(applyOfflineCatchUp(world, now + 10_000)).toBeNull()
    expect(world.clock.totalTicks).toBe(tick)
    expect(applyOfflineCatchUp(world, now + 75_000)).toBeNull()
    expect(world.clock.totalTicks).toBe(tick + 1)
  })

  it('save antigo pausado migra sem salto retroativo nem perda de progresso', () => {
    const old = createInitialWorld({}, 49) as LegacyWorld
    const tick = old.clock.totalTicks
    const residentIds = old.residents.map((r) => r.id)
    old.isPaused = true
    old.speed = 0
    old.clockProgressFrozen = 0.5
    old.config.timeMode = 'custom'
    old.config.tickIntervalMs = 350
    old.lastRealTimestampMs = Date.now() - 7 * 24 * 3_600_000

    const migrated = migrateWorldState(old) as LegacyWorld
    expect(migrated.clock.totalTicks).toBe(tick)
    expect(migrated.residents.map((r) => r.id)).toEqual(residentIds)
    expect(migrated.isPaused).toBeUndefined()
    expect(migrated.speed).toBeUndefined()
    expect(migrated.clockProgressFrozen).toBeUndefined()
    expect(migrated.config.timeMode).toBeUndefined()
    expect(migrated.config.tickIntervalMs).toBeUndefined()
    // Retoma a meio da hora em que ficou pausada, sem catch-up da pausa.
    expect(simulatedClockProgress(migrated, Date.now()).progress).toBeCloseTo(0.5, 1)
    expect(applyOfflineCatchUp(migrated, Date.now())).toBeNull()
    expect(migrated.clock.totalTicks).toBe(tick)
  })

  it('save antigo acelerado migra para o ritmo único no catch-up', () => {
    const old = createInitialWorld({}, 50) as LegacyWorld
    old.isPaused = false
    old.speed = 16
    old.config.timeMode = 'custom'
    old.config.tickIntervalMs = 350
    const now = Date.now()
    old.lastRealTimestampMs = now - 3_600_000

    const migrated = migrateWorldState(old) as LegacyWorld
    expect(migrated.speed).toBeUndefined()
    expect(migrated.config.timeMode).toBeUndefined()
    const away = applyOfflineCatchUp(migrated, now)
    // 1 hora real de ausência = 1 dia simulado, não 16 dias.
    expect(away?.simulatedHours).toBe(24)
  })
})
