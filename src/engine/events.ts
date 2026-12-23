// Sistema de eventos emergentes da aldeia (festas, avarias, surtos, greves, peixe escasso, turistas, eleições)

import type { VillageEvent, VillageEventType, WorldState } from '../types/simulation'
import { addMemory } from '../agents/memory'
import { shiftMood } from '../agents/personality'
import { addDiaryEntry } from './diary'
import { chance, nextInt, pickOne, weightedPick } from './prng'
import { electionDue, ensureGovernment, recordElectionWinner } from './government'

const liveService = (state: WorldState, id: string) =>
  state.services.find((sv) => sv.id === id && !sv.permanentlyClosed)
const biomeOf = (state: WorldState) => state.villageProfile?.biome ?? state.config?.biome ?? 'costa'

/**
 * Um evento só pode acontecer se aquilo de que fala já existir na aldeia:
 * sem autocarro não há greve do autocarro, sem pesca/costa não há peixe
 * escasso nem agitação marítima, sem padaria/café/gráfica/luz não há
 * avaria. (Silvio, 23 dez: «apareceu uma greve no autocarro de Gaia e o
 * autocarro de Gaia ainda nem sequer existe».)
 */
export function eventPossible(state: WorldState, type: VillageEventType): boolean {
  switch (type) {
    case 'greve_autocarro': return Boolean(liveService(state, 'srv_autocarro'))
    case 'peixe_escasso': return biomeOf(state) === 'costa' && Boolean(liveService(state, 'srv_pesca'))
    case 'temporal_maritimo': return biomeOf(state) === 'costa'
    case 'turistas_verao': return biomeOf(state) === 'costa' && state.config.touristsEnabled !== false
    case 'avaria': return state.services.some((sv) => !sv.permanentlyClosed && ['padaria', 'oficina_grafica', 'cafe', 'luz'].includes(sv.type))
    case 'eleicoes_junta': return state.residents.some((r) => r.alive && !r.emigrated && r.age >= 25)
    default: return true // festa (praça) e surto de doença não dependem de serviço
  }
}

/** Atualiza eventos ativos e sorteia novos eventos emergentes diariamente */
export function stepEvents(state: WorldState, newDay: boolean): void {
  // Eventos fantasma de saves antigos (ex.: greve sem autocarro) saem já,
  // sem anúncio de fim — nunca deviam ter começado.
  state.activeEvents = state.activeEvents.filter((ev) => eventPossible(state, ev.type))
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
      text: `O acontecimento "${ev.title}" chegou ao fim e a rotina regressou a ${state.villageName}.`,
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
  if (!chance(state, 0.11)) return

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

  const possible = pool.filter((c) => eventPossible(state, c.item))
  if (!possible.length) return
  const chosen = weightedPick(state, possible)
  if (state.activeEvents.some((e) => e.type === chosen)) return
  triggerEvent(state, chosen)
}

/** Dispara um evento emergente concreto com efeitos no mundo */
export function triggerEvent(state: WorldState, type: VillageEventType): VillageEvent | null {
  if (!eventPossible(state, type)) return null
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
      const candidates = state.services.filter((s) => !s.permanentlyClosed && ['padaria', 'oficina_grafica', 'cafe', 'luz'].includes(s.type))
      const target = pickOne(state, candidates) // eventPossible garante ≥1
      ev = {
        id,
        type,
        title: `Avaria em ${target.name}`,
        description: `Uma avaria obrigou ${target.name} a parar para reparação.`,
        startTick,
        durationTicks: nextInt(state, 12, 24),
        remainingTicks: 18,
        affectedServiceId: target.id,
      }
      break
    }
    case 'greve_autocarro': {
      const bus = liveService(state, 'srv_autocarro')! // eventPossible garante
      const mercado = liveService(state, 'srv_mercado')
      ev = {
        id,
        type,
        title: `Greve do ${bus.name.toLowerCase()}`,
        description: mercado
          ? `A ligação está suspensa e o abastecimento de ${mercado.name} abranda.`
          : 'A ligação está suspensa e quem precisa de sair da aldeia fica a pé.',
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
        description: `As correntes atlânticas afastaram os cardumes de ${state.villageName}; a pesca rende menos.`,
        startTick,
        durationTicks: nextInt(state, 48, 96),
        remainingTicks: 72,
        affectedServiceId: 'srv_pesca',
      }
      break
    }
    case 'turistas_verao': {
      const cafe = liveService(state, 'srv_cafe')
      ev = {
        id,
        type,
        title: 'Onda de turistas na praia',
        description: cafe
          ? `Veraneantes enchem o areal e ${cafe.name}, trazendo receita extra à aldeia.`
          : 'Veraneantes enchem o areal, trazendo receita extra à aldeia.',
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
        description: liveService(state, 'srv_saude')
          ? `Vários moradores apresentaram sintomas e ${liveService(state, 'srv_saude')!.name} está mais movimentado.`
          : 'Vários moradores apresentaram sintomas e tratam-se em casa, sem posto de saúde na aldeia.',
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
        title: `Agitação marítima em ${state.villageName}`,
        description: liveService(state, 'srv_pesca')
          ? 'Ondas altas no passeio marítimo impedem a saída dos barcos de pesca.'
          : 'Ondas altas no passeio marítimo e vento forte junto à costa.',
        startTick,
        durationTicks: 18,
        remainingTicks: 18,
        affectedServiceId: liveService(state, 'srv_pesca')?.id,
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
        description: `${winner.name} foi eleito(a) representante da Junta de Freguesia de ${state.villageName}.`,
        startTick,
        durationTicks: 36,
        remainingTicks: 36,
        electedPresidentId: winner.id,
      }
      shiftMood(winner, 20)
      addMemory(state, winner, {
        type: 'evento',
        summary: `Fui eleito(a) Presidente da Junta de Freguesia de ${state.villageName}!`,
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
