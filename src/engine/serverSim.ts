// Simulação no servidor (sempre ativa): o mesmo motor puro do cliente,
// empacotado para a função serverless (api/_engine.mjs, gerado por
// `npm run build:engine` a partir deste ficheiro).
//
// Regra de ouro anti-duplo-avanço: só se avança o tempo REAL devido
// desde a âncora (lastRealTimestampMs) ao ritmo único de
// 1 hora real = 1 dia simulado (150s reais por tick). Disparar o
// endpoint cedo/repetido nunca inventa tempo: a segunda corrida no
// mesmo instante tem 0 ticks devidos. Se um aparelho estiver aberto,
// a âncora está fresca e o servidor não tem nada para avançar.

import type { WorldState } from '../types/simulation'
import {
  normalizeLegacyTimeState,
  normalizeSimulationConfig,
  REAL_MS_PER_SIMULATED_HOUR,
} from './config'
import { ensureGovernment } from './government'
import { ensureEducation } from './education'
import { ensureVillageProfile } from './biomes'
import { ensureWallPosts } from './wall'
import { backfillAchievements } from './achievements'
import { stepTicks } from './simulation'

export { createInitialWorld } from './simulation'

/**
 * Teto por corrida e por aldeia: 31 dias simulados (31 horas reais
 * devidas). Se o agendamento falhar mais tempo, o resto fica devido
 * para a corrida seguinte — a âncora só anda os ticks corridos.
 * Mantém cada invocação curta e dentro dos limites gratuitos.
 */
export const SERVER_SIM_MAX_TICKS_PER_RUN = 24 * 31

/** Ticks devidos desde a âncora real (0 se a aldeia está «em dia»). */
export function owedTicks(state: WorldState, nowMs: number): number {
  const anchor = state.lastRealTimestampMs
  if (!Number.isFinite(anchor) || anchor <= 0) return 0
  const elapsed = nowMs - anchor
  if (elapsed < REAL_MS_PER_SIMULATED_HOUR) return 0
  return Math.floor(elapsed / REAL_MS_PER_SIMULATED_HOUR)
}

export interface ServerAdvanceResult {
  ticksRun: number
  owedBefore: number
  totalTicks: number
}

/**
 * Avança a aldeia no servidor até `nowMs` (com teto por corrida).
 * Muta `state` (cópia vinda da Neon) e devolve o que correu.
 * Sem browser: nada aqui toca em window/document/localStorage.
 */
export function advanceVillageOnServer(
  state: WorldState,
  nowMs: number,
  maxTicks: number = SERVER_SIM_MAX_TICKS_PER_RUN,
): ServerAdvanceResult {
  // Saves da nuvem já vêm migrados pelo cliente, mas garantir os
  // campos que o motor espera sem depender da persistência local.
  state.visitors = Array.isArray(state.visitors) ? state.visitors : []
  state.wallPosts = Array.isArray(state.wallPosts) ? state.wallPosts : []
  state.newspapers = Array.isArray(state.newspapers) ? state.newspapers : []
  state.dailySummaries = Array.isArray(state.dailySummaries) ? state.dailySummaries : []
  state.statsHistory = Array.isArray(state.statsHistory) ? state.statsHistory : []
  state.achievements = Array.isArray(state.achievements) ? state.achievements : []
  state.billboards = Array.isArray(state.billboards) ? state.billboards : []
  state.photos = []
  state.config = normalizeSimulationConfig(state.config)
  normalizeLegacyTimeState(state, nowMs)
  ensureVillageProfile(state)
  ensureGovernment(state)
  ensureEducation(state)
  ensureWallPosts(state)
  backfillAchievements(state)

  const owed = owedTicks(state, nowMs)
  const ticksRun = Math.min(owed, Math.max(0, Math.floor(maxTicks)))
  if (ticksRun > 0) {
    stepTicks(state, ticksRun)
    // A âncora anda exatamente os ticks corridos: o resto dentro da
    // hora simulada atual (e qualquer excesso acima do teto) fica
    // devido para depois, sem perder nem inventar minutos.
    state.lastRealTimestampMs += ticksRun * REAL_MS_PER_SIMULATED_HOUR
  }
  return { ticksRun, owedBefore: owed, totalTicks: state.clock.totalTicks }
}
