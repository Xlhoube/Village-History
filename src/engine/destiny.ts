// Mão do Destino — intervenções limitadas e éticas do utilizador
// Apenas cria circunstâncias (temporal, turistas, lotaria, avaria). Nunca mata/ressuscita residentes nem força casamentos.

import type { DestinyAction, WorldState } from '../types/simulation'
import { addMemory } from '../agents/memory'
import { shiftMood } from '../agents/personality'
import { addDiaryEntry } from './diary'
import { triggerEvent } from './events'
import { pickOne } from './prng'
import { spawnVisitor } from './visitors'

const REGEN_INTERVAL_MS = 24 * 60 * 60 * 1000 // +1 ponto de destino a cada 24h reais
const WEEKLY_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000 // 1 intervenção por semana real

export interface DestinyMeta {
  action: DestinyAction
  title: string
  description: string
  cost: number
}

export const DESTINY_ACTIONS: DestinyMeta[] = [
  {
    action: 'turistas',
    title: 'Onda de turistas',
    description: 'Traz visitantes à praia e ao café, animando a economia local.',
    cost: 1,
  },
  {
    action: 'visita',
    title: 'Uma visita inesperada',
    description: 'Provoca a chegada de um visitante de comboio ou barco (conta como intervenção).',
    cost: 1,
  },
  {
    action: 'lotaria',
    title: 'Prémio da lotaria',
    description: 'Um residente adulto ganha um prémio inesperado de 600€.',
    cost: 1,
  },
  {
    action: 'temporal',
    title: 'Temporal no mar',
    description: 'Chuva forte e vento intenso — o mar fecha e as festas podem ser adiadas.',
    cost: 1,
  },
  {
    action: 'avaria',
    title: 'Avaria num serviço',
    description: 'Uma máquina avaria e desafia a adaptação dos moradores.',
    cost: 1,
  },
]

/** Regenera pontos de destino com base no tempo real decorrido */
export function regenerateDestinyPoints(state: WorldState, nowMs = Date.now()): void {
  const d = state.destiny
  if (d.points >= d.maxPoints) {
    d.lastRegenRealMs = nowMs
    return
  }
  const elapsed = Math.max(0, nowMs - d.lastRegenRealMs)
  const gained = Math.floor(elapsed / REGEN_INTERVAL_MS)
  if (gained > 0) {
    d.points = Math.min(d.maxPoints, d.points + gained)
    d.lastRegenRealMs += gained * REGEN_INTERVAL_MS
  }
}

/** Verifica se o utilizador pode invocar uma intervenção do destino agora */
export function canInvokeDestiny(
  state: WorldState,
  action: DestinyAction,
  nowMs = Date.now()
): { allowed: boolean; reason?: string } {
  regenerateDestinyPoints(state, nowMs)
  const meta = DESTINY_ACTIONS.find((a) => a.action === action)
  if (!meta) return { allowed: false, reason: 'Ação inválida.' }

  if (!state.config.destinyCooldownDisabled && nowMs < state.destiny.cooldownUntilRealMs) {
    const hoursLeft = Math.ceil((state.destiny.cooldownUntilRealMs - nowMs) / (60 * 60 * 1000))
    return {
      allowed: false,
      reason: `Aguarda ${hoursLeft}h reais até à próxima intervenção (1 por semana real).`,
    }
  }
  if (!state.config.destinyCooldownDisabled && state.destiny.points < meta.cost) {
    return { allowed: false, reason: 'Sem pontos de destino suficientes (regenera 1 por dia real).' }
  }
  return { allowed: true }
}

/** Aplica uma intervenção circunstancial e regista como "mão do destino" no diário */
export function invokeDestiny(
  state: WorldState,
  action: DestinyAction,
  nowMs = Date.now()
): { ok: boolean; message: string } {
  const check = canInvokeDestiny(state, action, nowMs)
  if (!check.allowed) {
    return { ok: false, message: check.reason ?? 'Indisponível.' }
  }

  let message = ''
  if (action === 'temporal') {
    triggerEvent(state, 'temporal_maritimo')
    message = 'Mão do destino: um temporal aproximou-se da costa.'
  } else if (action === 'turistas') {
    triggerEvent(state, 'turistas_verao')
    message = 'Mão do destino: uma vaga de turistas animou a aldeia.'
  } else if (action === 'avaria') {
    triggerEvent(state, 'avaria')
    message = 'Mão do destino: uma avaria inesperada atingiu um serviço local.'
  } else if (action === 'visita') {
    const v = spawnVisitor(state, 'comboio')
    message = v ? `Mão do destino: ${v.name} chegou de comboio.` : 'Mão do destino: a aldeia está cheia de visitantes.'
  } else if (action === 'lotaria') {
    const eligible = state.residents.filter((r) => r.alive && !r.emigrated && r.age >= 18)
    if (eligible.length === 0) return { ok: false, message: 'Sem residentes elegíveis.' }
    const winner = pickOne(state, eligible)
    winner.money = Math.round((winner.money + 600) * 100) / 100
    shiftMood(winner, 26)
    addMemory(state, winner, {
      type: 'evento',
      summary: 'Ganhei um prémio de 600€ na lotaria!',
      importance: 9,
      valence: 9,
      locationId: winner.homeId,
    })
    addDiaryEntry(state, {
      category: 'destino',
      title: `Mão do destino: ${winner.firstName} ganhou a lotaria!`,
      text: `Por obra do acaso, ${winner.name} recebeu um prémio inesperado de 600€ em ${state.villageName}.`,
      residentIds: [winner.id],
      locationId: winner.homeId,
      isMilestone: true,
    })
    message = `Mão do destino: ${winner.firstName} ganhou 600€ na lotaria!`
  }

  if (action !== 'lotaria') {
    addDiaryEntry(state, {
      category: 'destino',
      title: message,
      text: 'Uma reviravolta circunstancial agitou a rotina — as decisões continuam nas mãos dos residentes.',
      locationId: 'praca',
    })
  }

  state.destiny.totalInterventions += 1
  if (!state.config.destinyCooldownDisabled) {
    state.destiny.points = Math.max(0, state.destiny.points - 1)
    state.destiny.cooldownUntilRealMs = nowMs + WEEKLY_COOLDOWN_MS
  }
  return { ok: true, message }
}
