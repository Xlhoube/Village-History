// Parâmetros globais afináveis da simulação "Aldeia Viva" (v2)
// Altere estes valores aqui ou através do painel de Definições na interface.

import type { SimulationConfig } from '../types/simulation'

/** Nome por omissão da aldeia (editável nas Definições) */
export const DEFAULT_VILLAGE_NAME = 'Valadares'

export const DEFAULT_CONFIG: SimulationConfig = {
  biome: 'costa',
  /** Número inicial de residentes (entre 12 e 16 por omissão) */
  initialResidentCount: 14,
  /** Multiplicador de fertilidade para casais casados/estáveis */
  birthRateMultiplier: 1.0,
  /** Multiplicador da mortalidade natural em idades avançadas */
  mortalityRateMultiplier: 1.0,
  /** Probabilidade horária base de um residente adoecer (ajustada por tempo/idade) */
  illnessProbability: 0.00025,
  /** Probabilidade diária de surgir um evento emergente na aldeia */
  eventProbability: 0.11,
  /** Probabilidade de um rumor se distorcer ao passar de boca em boca */
  rumorDistortionChance: 0.28,
  /** Intensidade da deriva dos traços Big Five em eventos marcantes */
  traitDriftRate: 1.0,
  /** Localização da meteorologia real (Open-Meteo, grátis e sem chave API) */
  weatherLocation: {
    name: 'Valadares, Vila Nova de Gaia',
    lat: 41.0958,
    lon: -8.6367,
  },
  /** Por defeito, a Mão do Destino tem cooldown semanal real */
  destinyCooldownDisabled: false,
  /** Limite de entradas recentes (não-marcos) guardadas no diário */
  maxDiaryEntries: 500,
  /** Limite de memórias episódicas guardadas por residente */
  maxMemoriesPerResident: 45,
  visitorFrequency: 'normal',
  maxVisitors: 8,
  circusEnabled: true,
  touristsEnabled: true,
}

/**
 * Ritmo único e imutável da aldeia: 1 hora real = 1 dia simulado.
 * Cada tick (1 hora simulada) dura 150 segundos reais; não há pausa,
 * velocidades nem saltos de tempo na interface.
 */
export const REAL_MS_PER_SIMULATED_HOUR = 150_000

type LegacySimulationConfig = Partial<SimulationConfig> & {
  timeMode?: unknown
  tickIntervalMs?: unknown
  /** Dificuldade escolhível removida: recursos iguais para todos. */
  difficulty?: unknown
}

/**
 * Normaliza uma config vinda de um save antigo ou das Definições,
 * removendo os campos obsoletos de modo/velocidade de tempo sem tocar
 * nos restantes parâmetros da aldeia.
 */
export function normalizeSimulationConfig(
  config: LegacySimulationConfig = {},
): SimulationConfig {
  const { timeMode: _timeMode, tickIntervalMs: _tickIntervalMs, difficulty: _difficulty, ...rest } = config
  return {
    ...DEFAULT_CONFIG,
    ...rest,
    weatherLocation: config.weatherLocation
      ? { ...config.weatherLocation }
      : { ...DEFAULT_CONFIG.weatherLocation },
  }
}

type LegacyTimeState = {
  lastRealTimestampMs: number
  isPaused?: unknown
  speed?: unknown
  clockProgressFrozen?: unknown
}

/**
 * Retira pausa/velocidade de um save antigo sem perder progresso.
 * Se a aldeia estava pausada, o relógio retoma dos minutos em que ficou
 * (sem catch-up retroativo pelo tempo em pausa); se estava a correr, a
 * âncora real mantém-se para o catch-up converter a ausência ao ritmo
 * único de 1 hora real = 1 dia simulado.
 */
export function normalizeLegacyTimeState<T extends { lastRealTimestampMs: number }>(
  world: T,
  nowMs = Date.now(),
): T {
  const legacy = world as T & LegacyTimeState
  const wasPaused = legacy.isPaused === true || legacy.speed === 0
  if (wasPaused) {
    const frozen = typeof legacy.clockProgressFrozen === 'number'
      ? Math.min(0.999, Math.max(0, legacy.clockProgressFrozen))
      : 0
    world.lastRealTimestampMs = nowMs - Math.round(frozen * REAL_MS_PER_SIMULATED_HOUR)
  } else if (!Number.isFinite(world.lastRealTimestampMs) || world.lastRealTimestampMs <= 0) {
    world.lastRealTimestampMs = nowMs
  }
  delete legacy.isPaused
  delete legacy.speed
  delete legacy.clockProgressFrozen
  return world
}

/** Versão do esquema de persistência JSON/IndexedDB */
export const WORLD_SCHEMA_VERSION = 3

/** Limite de pontos guardados para os gráficos históricos */
export const MAX_STATS_HISTORY = 2000

/** Limite de fotos diárias guardadas no álbum (para manter o IndexedDB leve) */
export const MAX_PHOTOS = 30

/** Limite de resumos diários */
export const MAX_DAILY_SUMMARIES = 120

/** Limite de edições do jornal semanal */
export const MAX_NEWSPAPERS = 60

/** Dimensões lógicas do mapa 2D de Valadares (em tiles) */
export const MAP_WIDTH = 64
export const MAP_HEIGHT = 42

/**
 * Minuto simulado dentro da hora atual, a partir do tempo real decorrido
 * desde o último tick. Cada minuto simulado são 2,5s reais — o relógio
 * mexe visivelmente ao ritmo único de 1 hora real = 1 dia na aldeia.
 */
type ClockWorld = {
  clock: { hour: number }
  lastRealTimestampMs: number
}

/** Progresso atual (0..1) dentro da hora simulada. */
export function clockProgressAt(world: ClockWorld, nowMs: number): number {
  if (!Number.isFinite(world.lastRealTimestampMs) || world.lastRealTimestampMs <= 0) return 0
  const elapsed = Math.min(
    Math.max(0, nowMs - world.lastRealTimestampMs),
    REAL_MS_PER_SIMULATED_HOUR - 1,
  )
  return elapsed / REAL_MS_PER_SIMULATED_HOUR
}

export function simulatedClockProgress(
  world: ClockWorld,
  nowMs: number,
): { hour: number; minute: number; progress: number; label: string } {
  const progress = clockProgressAt(world, nowMs)
  const minute = Math.min(59, Math.floor(progress * 60 + 1e-9))
  const hour = world.clock.hour
  return {
    hour, minute, progress,
    label: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  }
}
