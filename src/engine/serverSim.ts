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
import { addDiaryEntry } from './diary'
import {
  buildPathNetwork, ensureJuntaLocation, hasDiagonalStreets, layoutFingerprint,
  reorganizeLocationsToLotPlan, snapPeopleToMovedLocations,
} from '../world/locations'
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
  // Reorganização para o plano de lotes também nas aldeias que só
  // vivem no servidor (comparação/vizinhas): mesma migração do
  // cliente, idempotente, sem perder habitantes nem serviços.
  if (Array.isArray(state.locations) && state.locations.length > 0) {
    const seed = state.villageProfile?.layoutSeed ?? (() => {
      const identity = state.villageProfile?.id ?? state.villageName ?? 'aldeia'
      let h = 2166136261
      for (let i = 0; i < identity.length; i++) {
        h = Math.imul(h ^ identity.charCodeAt(i), 16777619)
      }
      return (h >>> 0) % 100000 + 1
    })()
    const juntaCreated = ensureJuntaLocation(state.locations, seed)
    const reorganized = reorganizeLocationsToLotPlan(state.locations, seed)
    if (juntaCreated && reorganized.moved === 0) reorganized.movedIds.push('junta')
    if (state.villageProfile) {
      const seedAssigned = state.villageProfile.layoutSeed === undefined
      state.villageProfile.layoutSeed ??= seed
      if (seedAssigned || juntaCreated || reorganized.moved > 0) {
        state.villageProfile.layoutFingerprint = layoutFingerprint(state.locations)
      }
    }
    // Ruas direitas também no servidor: rede antiga com troços
    // diagonais é regenerada uma vez, mesmo sem edifícios movidos.
    if (reorganized.moved === 0 && Array.isArray(state.edges)
      && (juntaCreated || hasDiagonalStreets(state.edges))) {
      state.edges = buildPathNetwork(
        state.locations, state.villageProfile?.biome ?? state.config?.biome ?? 'costa',
      )
    }
    if (reorganized.moved > 0) {
      snapPeopleToMovedLocations(state.locations, reorganized.movedIds, state.residents ?? [])
      snapPeopleToMovedLocations(state.locations, reorganized.movedIds, state.visitors ?? [])
      state.edges = buildPathNetwork(
        state.locations, state.villageProfile?.biome ?? state.config?.biome ?? 'costa',
      )
      state.diary = Array.isArray(state.diary) ? state.diary : []
      state.recentNews = Array.isArray(state.recentNews) ? state.recentNews : []
      state.counters = state.counters ?? ({} as WorldState['counters'])
      state.counters.diary ??= state.diary.length
      addDiaryEntry(state, {
        category: 'evolucao',
        title: 'Aldeia reorganizada por lotes',
        text: `A Junta reorganizou a aldeia pelo plano de lotes: ${reorganized.moved} edifício(s) mudaram para o lote da sua zona — comércio à volta da praça, casas nas fileiras de habitação, cemitério ao lado da igreja, estação e paragem juntas na saída este, apartamentos nas pontas e a Junta a fechar a avenida central com a praça na outra ponta — nenhum edifício em cima das estradas. Ninguém perdeu a casa nem o trabalho: moradores e serviços ficaram os mesmos, só o mapa ficou arrumado, com ruas e respiro entre edifícios.`,
        locationId: 'praca', isMilestone: true,
      })
    }
  }
  ensureGovernment(state)
  ensureEducation(state)
  ensureWallPosts(state)
  backfillAchievements(state)

  const owed = owedTicks(state, nowMs)
  const ticksRun = Math.min(owed, Math.max(0, Math.floor(maxTicks)))
  if (ticksRun > 0) {
    stepTicks(state, ticksRun, { skipDialoguesBeforeLast: 24 })
    // A âncora anda exatamente os ticks corridos: o resto dentro da
    // hora simulada atual (e qualquer excesso acima do teto) fica
    // devido para depois, sem perder nem inventar minutos.
    state.lastRealTimestampMs += ticksRun * REAL_MS_PER_SIMULATED_HOUR
  }
  return { ticksRun, owedBefore: owed, totalTicks: state.clock.totalTicks }
}
