// Parâmetros globais afináveis da simulação "Aldeia Viva" (v2)
// Altere estes valores aqui ou através do painel de Definições na interface.

import type { SimSpeed, SimulationConfig } from '../types/simulation'

/** Nome por omissão da aldeia (editável nas Definições) */
export const DEFAULT_VILLAGE_NAME = 'Valadares'

export const DEFAULT_CONFIG: SimulationConfig = {
  /** Número inicial de residentes (entre 12 e 16 por omissão) */
  initialResidentCount: 14,
  /**
   * Modo de tempo por defeito:
   * - 'real_24x': 1 hora real = 1 dia simulado (150 000 ms por hora simulada)
   * - 'real_1x': tempo real 1:1 (3 600 000 ms por hora simulada)
   * - 'custom': usa tickIntervalMs (ótimo para teste rápido)
   */
  timeMode: 'real_24x',
  /** Duração de 1 hora simulada no modo 'custom' à velocidade 1x */
  tickIntervalMs: 1800,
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

/** Calcula o intervalo real em milissegundos para avançar 1 hora simulada */
export function getEffectiveTickMs(config: SimulationConfig, speed: SimSpeed): number | null {
  if (speed === 0) return null
  if (config.timeMode === 'real_24x') {
    // 1 hora real (3 600 000 ms) = 24 horas simuladas -> 150 000 ms por tick a 1x
    return Math.max(120, Math.floor(150_000 / speed))
  }
  if (config.timeMode === 'real_1x') {
    return Math.max(250, Math.floor(3_600_000 / speed))
  }
  return Math.max(80, Math.floor(config.tickIntervalMs / speed))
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
 * desde o último tick. A 1x (1h real = 1 dia), cada minuto simulado são
 * 2,5s reais — o relógio mexe visivelmente sem mudar o ritmo base.
 */
export function simulatedClockProgress(
  world: { clock: { hour: number }; config: SimulationConfig; speed: SimSpeed; isPaused: boolean; lastRealTimestampMs: number },
  nowMs: number,
): { hour: number; minute: number; progress: number; label: string } {
  const tickMs = world.isPaused ? null : getEffectiveTickMs(world.config, world.speed)
  const elapsed = tickMs && world.lastRealTimestampMs > 0
    ? Math.min(Math.max(0, nowMs - world.lastRealTimestampMs), tickMs - 1)
    : 0
  const progress = tickMs ? elapsed / tickMs : 0
  const minute = Math.min(59, Math.floor(progress * 60))
  const hour = world.clock.hour
  return {
    hour, minute, progress,
    label: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  }
}
