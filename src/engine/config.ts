// Parâmetros globais afináveis da simulação "Aldeia Viva"
// Altere estes valores aqui ou através do painel de Definições na interface.

import type { SimulationConfig } from '../types/simulation'

export const DEFAULT_CONFIG: SimulationConfig = {
  /** Número inicial de residentes (entre 12 e 16 por omissão) */
  initialResidentCount: 14,
  /** Duração de 1 hora simulada em milissegundos à velocidade 1x */
  tickIntervalMs: 1200,
  /** Multiplicador de fertilidade para casais casados/estáveis */
  birthRateMultiplier: 1.0,
  /** Probabilidade horária base de um residente adoecer (ajustada por tempo/idade) */
  illnessProbability: 0.00045,
  /** Probabilidade diária de surgir um evento emergente na aldeia */
  eventProbability: 0.09,
  /** Probabilidade de um rumor se distorcer ao passar de boca em boca */
  rumorDistortionChance: 0.28,
  /** Intensidade da deriva dos traços Big Five em eventos marcantes */
  traitDriftRate: 1.0,
  /** Limite de entradas recentes (não-marcos) guardadas no diário */
  maxDiaryEntries: 500,
  /** Limite de memórias episódicas guardadas por residente */
  maxMemoriesPerResident: 40,
}

/** Versão do esquema de persistência JSON/IndexedDB */
export const WORLD_SCHEMA_VERSION = 1

/** Limite de pontos guardados para os gráficos históricos */
export const MAX_STATS_HISTORY = 2000

/** Dimensões lógicas do mapa 2D de Valadares (em tiles) */
export const MAP_WIDTH = 64
export const MAP_HEIGHT = 42
