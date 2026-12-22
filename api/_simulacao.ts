// Aldeia Viva — simulação no servidor (sempre ativa), núcleo testável.
//
// Uma corrida (agendada de hora em hora, ver vercel.json "schedules")
// avança TODAS as aldeias da nuvem pelo tempo real devido desde a âncora
// do estado: 1 hora real = 1 dia simulado. O motor é o mesmo do
// cliente, empacotado em api/_engine.mjs (src/engine/serverSim.ts).
//
// Anti-duplo-avanço (aparelho + servidor):
//  - Só avança tempo devido: aparelho aberto mantém a âncora fresca,
//    por isso o servidor encontra ~0 ticks devidos e não toca em nada.
//  - Lock por aldeia (token + expiração) reclamado atomicamente:
//    duas corridas do servidor nunca avançam a mesma aldeia juntas.
//  - A gravação final é condicional à revisão reclamada + lock: se um
//    aparelho gravou entretanto (revisão nova), o resultado do
//    servidor é descartado — o aparelho manda, nada avança a dobrar.
//  - No cliente, guardar com revisão antiga e ticks <= nuvem devolve
//    409 e o aparelho adota a versão do servidor (api/aldeias.ts).
//
// Limites gratuitos: poucas aldeias por corrida, teto de ticks por
// aldeia, orçamento de tempo da invocação, push com o anti-spam já
// existente. Não há opt-in nem interruptor: a aldeia está sempre viva
// e a evoluir, mesmo com a app fechada durante dias.

import { randomUUID } from 'node:crypto'
import { isRecord, type EnvLike } from './_brain.js'
import {
  isPlausibleWorldState,
  populationOf,
  publicSnapshot,
  type SqlRunner,
} from './_db.js'
import { notifyVillageDiaryEvents, type PushSender } from './_push.js'
import { advanceVillageOnServer } from './_engine.mjs'

/** Aldeias avançadas por corrida (a mais «atrasada» primeiro). */
export const SERVER_SIM_MAX_VILLAGES_PER_RUN = 20
/** Abaixo disto a aldeia está «em dia» (aparelho aberto/fechou há pouco). */
export const SERVER_SIM_MIN_OWED_TICKS = 8
/** Âncora mais fresca que isto nem é candidata (20 min reais). */
export const SERVER_SIM_MIN_IDLE_MS = SERVER_SIM_MIN_OWED_TICKS * 150_000
export const SERVER_SIM_LOCK_MINUTES = 10
/** Orçamento suave da invocação; o resto fica para a próxima hora. */
export const SERVER_SIM_TIME_BUDGET_MS = 50_000

export interface ServerSimVillageResult {
  villageId: string
  outcome: 'advanced' | 'up_to_date' | 'locked' | 'conflict' | 'error'
  ticksRun: number
  totalTicks: number | null
  pushSent: number
}

export interface ServerSimRunResult {
  examined: number
  advanced: number
  ticksRun: number
  pushSent: number
  results: ServerSimVillageResult[]
}

interface Candidate {
  id: string
  revision: number
}

/** Estado leve para guardar (mesma poda do cliente: fotos ficam fora). */
function prunedState(state: Record<string, unknown>): Record<string, unknown> {
  const slice = (v: unknown, n: number) => (Array.isArray(v) ? v.slice(0, n) : [])
  const tail = (v: unknown, n: number) => (Array.isArray(v) ? v.slice(-n) : [])
  return {
    ...state,
    photos: [],
    diary: slice(state.diary, 3000),
    wallPosts: slice(state.wallPosts, 200),
    newspapers: slice(state.newspapers, 30),
    dailySummaries: slice(state.dailySummaries, 120),
    statsHistory: tail(state.statsHistory, 400),
  }
}

async function releaseLock(
  run: SqlRunner, villageId: string, lockToken: string,
): Promise<void> {
  await run(
    `UPDATE aldeias SET sim_lock_token = NULL, sim_lock_until = NULL
      WHERE id = $1 AND sim_lock_token = $2`,
    [villageId, lockToken],
  ).catch(() => undefined)
}

export type AdvanceFn = (
  state: Record<string, unknown>,
  nowMs: number,
) => { ticksRun: number; totalTicks: number }

async function advanceOne(
  run: SqlRunner,
  candidate: Candidate,
  nowMs: number,
  deps: { sender?: PushSender; env?: EnvLike; advance?: AdvanceFn },
): Promise<ServerSimVillageResult> {
  const base: ServerSimVillageResult = {
    villageId: candidate.id, outcome: 'error', ticksRun: 0,
    totalTicks: null, pushSent: 0,
  }
  const lockToken = randomUUID()
  // Reclamar o lock atomicamente (só uma corrida ganha; lock expirado
  // de uma corrida morta pode ser reclamado).
  const claimed = (await run(
    `UPDATE aldeias
        SET sim_lock_token = $2,
            sim_lock_until = now() + ($3 || ' minutes')::interval
      WHERE id = $1 AND revision = $4
        AND (sim_lock_until IS NULL OR sim_lock_until < now())
      RETURNING id, name, revision, state`,
    [candidate.id, lockToken, String(SERVER_SIM_LOCK_MINUTES), candidate.revision],
  )).rows[0]
  if (!claimed) return { ...base, outcome: 'locked' }

  try {
    const state = claimed.state
    if (!isPlausibleWorldState(state)) {
      await releaseLock(run, candidate.id, lockToken)
      return base
    }
    const villageName = String(state.villageName).slice(0, 60)
    const knownDiaryIds = new Set(
      (Array.isArray(state.diary) ? state.diary : [])
        .filter(isRecord)
        .map((d) => d.id)
        .filter((id): id is string => typeof id === 'string'),
    )
    const advance = deps.advance ?? advanceVillageOnServer
    const { ticksRun, totalTicks } = advance(state, nowMs)
    if (ticksRun < SERVER_SIM_MIN_OWED_TICKS) {
      // Aparelho aberto ou fechou há pouco: não vale a gravação.
      await releaseLock(run, candidate.id, lockToken)
      return { ...base, outcome: 'up_to_date', totalTicks }
    }

    const stored = prunedState(state)
    const snapshot = publicSnapshot(stored)
    const anchor = typeof state.lastRealTimestampMs === 'number'
      ? Math.floor(state.lastRealTimestampMs)
      : null
    // Gravação condicional: revisão reclamada + lock nosso. Se um
    // aparelho gravou entretanto, descartar.
    const saved = (await run(
      `UPDATE aldeias SET
         name = $3, population = $4, state = $5::jsonb,
         public_snapshot = $6::jsonb, total_ticks = $7,
         last_real_ts = $8, revision = revision + 1, updated_at = now(),
         last_server_sim_at = now(),
         sim_lock_token = NULL, sim_lock_until = NULL
       WHERE id = $1 AND revision = $2 AND sim_lock_token = $9
       RETURNING revision`,
      [
        candidate.id,
        candidate.revision,
        villageName,
        populationOf(stored),
        JSON.stringify(stored),
        JSON.stringify(snapshot),
        totalTicks,
        anchor,
        lockToken,
      ],
    )).rows[0]
    if (!saved) return { ...base, outcome: 'conflict', totalTicks }

    // Eventos especiais do avanço -> push (app fechada incluída),
    // com o dedupe/anti-spam do push de servidor.
    const push = await notifyVillageDiaryEvents(
      run, candidate.id, villageName, knownDiaryIds, stored, deps,
    )
    return {
      villageId: candidate.id, outcome: 'advanced', ticksRun,
      totalTicks, pushSent: push.sent,
    }
  } catch {
    await releaseLock(run, candidate.id, lockToken)
    return base
  }
}

/**
 * Uma corrida completa. Nunca lança: cada aldeia falha sozinha e o
 * resto continua (fallback: o catch-up do aparelho cobre o atraso).
 */
export async function runServerSimulation(
  run: SqlRunner,
  deps: {
    nowMs?: number
    sender?: PushSender
    env?: EnvLike
    maxVillages?: number
    timeBudgetMs?: number
    advance?: AdvanceFn
  } = {},
): Promise<ServerSimRunResult> {
  const nowMs = deps.nowMs ?? Date.now()
  const startedAt = Date.now()
  const budget = deps.timeBudgetMs ?? SERVER_SIM_TIME_BUDGET_MS
  const maxVillages = Math.max(
    1, Math.min(50, Math.floor(deps.maxVillages ?? SERVER_SIM_MAX_VILLAGES_PER_RUN)),
  )
  const result: ServerSimRunResult = {
    examined: 0, advanced: 0, ticksRun: 0, pushSent: 0, results: [],
  }

  // Migração suave das aldeias antigas: quem nunca ligou o antigo
  // opt-in pode não ter âncora em last_real_ts — repô-la do estado e
  // marcar a coluna legada como ativa. Best-effort: se falhar, as
  // aldeias com âncora avançam na mesma e a próxima corrida repete.
  try {
    await run(
      `UPDATE aldeias SET server_sim_enabled = true,
              last_real_ts = COALESCE(last_real_ts,
                CASE WHEN state->>'lastRealTimestampMs' ~ '^[0-9]{10,}$'
                     THEN (state->>'lastRealTimestampMs')::bigint END)
        WHERE server_sim_enabled = false OR last_real_ts IS NULL`,
    )
  } catch { /* próxima corrida tenta outra vez */ }

  let candidates: Candidate[] = []
  try {
    const { rows } = await run(
      `SELECT id, revision FROM aldeias
        WHERE last_real_ts IS NOT NULL
          AND last_real_ts < $1
          AND (sim_lock_until IS NULL OR sim_lock_until < now())
        ORDER BY last_real_ts ASC
        LIMIT $2`,
      [nowMs - SERVER_SIM_MIN_IDLE_MS, maxVillages],
    )
    candidates = rows
      .filter((r) => typeof r.id === 'string')
      .map((r) => ({ id: String(r.id), revision: Number(r.revision) || 0 }))
  } catch {
    return result
  }

  for (const candidate of candidates) {
    if (Date.now() - startedAt > budget) break
    result.examined += 1
    const one = await advanceOne(run, candidate, nowMs, deps)
    result.results.push(one)
    if (one.outcome === 'advanced') {
      result.advanced += 1
      result.ticksRun += one.ticksRun
      result.pushSent += one.pushSent
    }
  }
  return result
}
