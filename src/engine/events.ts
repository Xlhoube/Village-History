// Sistema de eventos emergentes da aldeia (festas, avarias, surtos, greves, peixe escasso, turistas, eleições)

import type { VillageEvent, VillageEventType, WorldState } from '../types/simulation'
import { addMemory } from '../agents/memory'
import { shiftMood } from '../agents/personality'
import { addDiaryEntry } from './diary'
import { chance, nextInt, pickOne, weightedPick } from './prng'
import { electionDue, ensureGovernment, recordElectionWinner } from './government'

/** Atualiza eventos ativos e sorteia novos eventos emergentes diariamente */
export function stepEvents(state: WorldState, newDay: boolean): void {
  // Diminuir duração de eventos ativos
  const expired: VillageEvent[] = []
  state.activeEvents = state.activeEvents.filter((ev) => {
    ev.remainingTicks -= 1
    if (ev.remainingTicks <= 0) {
      expired.push(ev)
      return false
    }
    return true
  })

  for (const ev of expired) {
    addDiaryEntry(state, {
      category: 'evento',
      title: `Fim de "${ev.title}"`,
      text: `O acontecimento "${ev.title}" chegou ao fim e a rotina regressou a Valadares.`,
    })
  }

  if (!newDay) return

  // Eleições para a Junta: primeira no outubro seguinte à fundação,
  // depois de 4 em 4 anos; sucessão (morte/emigração do eleito) marca
  // o próximo outubro. Têm prioridade sobre o teto de eventos e, se o
  // dia 12 passar sem eleição, realizam-se no dia seguinte possível —
  // nunca se perdem por haver outros eventos ativos.
  ensureGovernment(state)
  if (electionDue(state) && !state.activeEvents.some((e) => e.type === 'eleicoes_junta')) {
    if (triggerEvent(state, 'eleicoes_junta')) return
  }

  // Sortear novo evento apenas uma vez por dia, se não houver demasiados simultâneos
  if (state.activeEvents.length >= 2) return

  // Probabilidade configurável de evento emergente diário
  if (!chance(state, state.config.eventProbability)) return

  const isSummer = state.clock.season === 'verao'
  const isWinter = state.clock.season === 'inverno'

  const pool: { item: VillageEventType; weight: number }[] = [
    { item: 'festa', weight: 16 },
    { item: 'avaria', weight: 16 },
    { item: 'greve_autocarro', weight: 13 },
    { item: 'peixe_escasso', weight: 16 },
    { item: 'surto_doenca', weight: isWinter ? 24 : 8 },
    { item: 'turistas_verao', weight: isSummer ? 36 : 2 },
    { item: 'temporal_maritimo', weight: isWinter ? 18 : 6 },
  ]

  const chosen = weightedPick(state, pool)
  if (state.activeEvents.some((e) => e.type === chosen)) return
  triggerEvent(state, chosen)
}

/** Dispara um evento emergente concreto com efeitos no mundo */
export function triggerEvent(state: WorldState, type: VillageEventType): VillageEvent | null {
  state.counters.event += 1
  const id = `evt_${state.counters.event}`
  const startTick = state.clock.totalTicks

  let ev: VillageEvent
  switch (type) {
    case 'festa': {
      const postponed = state.weather.isSevereStorm
      ev = {
        id,
        type,
        title: postponed ? 'Festa na Praça adiada' : 'Festa Popular na Praça',
        description: postponed
          ? 'O temporal obrigou a adiar os festejos para quando o mar acalmar.'
          : 'Música popular, sardinha assada e arraial na Praça da Aldeia.',
        startTick,
        durationTicks: nextInt(state, 18, 36),
        remainingTicks: 24,
      }
      if (!postponed) {
        for (const r of state.residents) {
          if (r.alive && !r.emigrated) shiftMood(r, 12)
        }
      }
      break
    }
    case 'avaria': {
      const candidates = state.services.filter((s) => !s.permanentlyClosed && ['padaria', 'oficina_grafica', 'cafe'].includes(s.type))
      const target = candidates.length > 0 ? pickOne(state, candidates) : undefined
      ev = {
        id,
        type,
        title: target ? `Avaria em ${target.name}` : 'Corte elétrico local',
        description: target
          ? `Uma avaria nas máquinas obrigou ${target.name} a parar para reparação.`
          : 'Equipa técnica a reparar a rede da aldeia.',
        startTick,
        durationTicks: nextInt(state, 12, 24),
        remainingTicks: 18,
        affectedServiceId: target?.id,
      }
      break
    }
    case 'greve_autocarro': {
      ev = {
        id,
        type,
        title: 'Greve do autocarro para Gaia',
        description: 'A ligação a Vila Nova de Gaia está suspensa e o abastecimento do mercado abranda.',
        startTick,
        durationTicks: nextInt(state, 18, 36),
        remainingTicks: 24,
        affectedServiceId: 'srv_autocarro',
      }
      break
    }
    case 'peixe_escasso': {
      ev = {
        id,
        type,
        title: 'Peixe escasso na costa',
        description: 'As correntes atlânticas afastaram os cardumes de Valadares; a pesca rende menos.',
        startTick,
        durationTicks: nextInt(state, 48, 96),
        remainingTicks: 72,
        affectedServiceId: 'srv_pesca',
      }
      break
    }
    case 'turistas_verao': {
      ev = {
        id,
        type,
        title: 'Onda de turistas na praia',
        description: 'Veraneantes enchem o areal e o Café Atlântico, trazendo receita extra à aldeia.',
        startTick,
        durationTicks: nextInt(state, 48, 96),
        remainingTicks: 72,
      }
      break
    }
    case 'surto_doenca': {
      ev = {
        id,
        type,
        title: 'Surto sazonal de gripe',
        description: 'Vários moradores apresentaram sintomas e o Centro de Saúde está mais movimentado.',
        startTick,
        durationTicks: nextInt(state, 36, 72),
        remainingTicks: 48,
      }
      const healthy = state.residents.filter((r) => r.alive && !r.emigrated && !r.isSick && r.lifeStage !== 'bebe')
      const count = Math.min(2, healthy.length)
      for (let i = 0; i < count; i++) {
        const victim = pickOne(state, healthy)
        victim.isSick = true
        victim.sicknessSeverity = nextInt(state, 1, 3)
        victim.sicknessTicksLeft = nextInt(state, 24, 54)
      }
      break
    }
    case 'temporal_maritimo': {
      ev = {
        id,
        type,
        title: 'Agitação marítima em Valadares',
        description: 'Ondas altas no passeio marítimo impedem a saída dos barcos de pesca.',
        startTick,
        durationTicks: 18,
        remainingTicks: 18,
        affectedServiceId: 'srv_pesca',
      }
      state.weather.condition = 'temporal'
      state.weather.rainIntensity = 0.92
      state.weather.windKmh = Math.max(state.weather.windKmh, 48)
      state.weather.isSevereStorm = true
      state.weather.durationLeft = 8
      break
    }
    case 'eleicoes_junta': {
      const adults = state.residents.filter((r) => r.alive && !r.emigrated && r.age >= 25)
      if (adults.length === 0) return null
      const pool=(state.campaign?.candidateIds?.length?adults.filter(a=>state.campaign!.candidateIds.includes(a.id)):adults)
      const winner=weightedPick(state,(pool.length?pool:adults).map(a=>({item:a,weight:10+a.personality.amabilidade/4+Object.values(a.relationships).reduce((x,r)=>x+Math.max(0,r.friendship),0)/20})))
      recordElectionWinner(state, winner.id)
      ev = {
        id,
        type,
        title: `Eleições para a Junta: ${winner.firstName} venceu`,
        description: `${winner.name} foi eleito(a) representante da Junta de Freguesia de Valadares.`,
        startTick,
        durationTicks: 36,
        remainingTicks: 36,
        electedPresidentId: winner.id,
      }
      shiftMood(winner, 20)
      addMemory(state, winner, {
        type: 'evento',
        summary: 'Fui eleito(a) Presidente da Junta de Freguesia de Valadares!',
        importance: 10,
        valence: 10,
        locationId: 'praca',
      })
      break
    }
    default:
      return null
  }

  state.activeEvents.push(ev)
  addDiaryEntry(state, {
    category: 'evento',
    title: ev.title,
    text: ev.description,
    residentIds: ev.electedPresidentId ? [ev.electedPresidentId] : [],
    locationId: 'praca',
    isMilestone: type === 'eleicoes_junta',
  })
  return ev
}
