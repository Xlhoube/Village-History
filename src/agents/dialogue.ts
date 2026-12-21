// Motor de diálogos contextuais em PT-PT com consequências reais e rumores que se distorcem

import type { ActiveDialogue, Resident, Rumor, WorldState } from '../types/simulation'
import { addDiaryEntry } from '../engine/diary'
import { chance, pickOne } from '../engine/prng'
import { WEATHER_LABELS } from '../engine/weather'
import { addMemory, recallMemories } from './memory'
import { driftPersonality, shiftMood } from './personality'
import { adjustRelationship, canStartRomance, celebrateMarriage, ensureRelationship } from './relationships'

const DISTORTION_SUFFIXES = [
  '— mas ouvi dizer que ainda é pior do que contam!',
  '— e parece que metade de Gaia já sabe disto.',
  '— segundo consta, tudo aconteceu por causa de uma aposta antiga.',
  '— dizem até que vai mudar tudo na aldeia esta semana.',
]

/** Cria um novo rumor/notícia na aldeia */
export function createRumor(
  state: WorldState,
  text: string,
  knowerId: string,
  subjectResidentId?: string,
  importance = 4
): Rumor {
  state.counters.rumor += 1
  const rumor: Rumor = {
    id: `rum_${state.counters.rumor}`,
    originTick: state.clock.totalTicks,
    subjectResidentId,
    originalText: text,
    currentText: text,
    distortionLevel: 0,
    knownByIds: [knowerId],
    importance,
  }
  state.rumors.unshift(rumor)
  if (state.rumors.length > 24) state.rumors.pop()
  const knower = state.residents.find((r) => r.id === knowerId)
  if (knower && !knower.knownRumorIds.includes(rumor.id)) {
    knower.knownRumorIds.push(rumor.id)
  }
  return rumor
}

/** Seleciona pares de residentes no mesmo local e gera conversas com consequências reais */
export function stepDialogues(state: WorldState): void {
  // Diminuir TTL dos balões ativos
  state.activeDialogues = state.activeDialogues
    .map((d) => ({ ...d, ttlTicks: d.ttlTicks - 1 }))
    .filter((d) => d.ttlTicks > 0)

  // À noite ou durante temporal intenso há muito menos conversa na rua
  if (state.clock.hour < 7 || state.clock.hour > 22) return

  // Agrupar residentes acordados por local
  const byLocation = new Map<string, Resident[]>()
  for (const r of state.residents) {
    if (!r.alive || r.emigrated || r.statusIcon === 'sleeping' || r.lifeStage === 'bebe') continue
    if (!byLocation.has(r.locationId)) byLocation.set(r.locationId, [])
    byLocation.get(r.locationId)!.push(r)
  }

  let dialoguesCreated = 0
  const maxPerTick = 2

  for (const [locId, group] of byLocation.entries()) {
    if (group.length < 2 || dialoguesCreated >= maxPerTick) continue
    // Mais socialização em locais comunitários
    const socialChance = locId === 'cafe' || locId === 'praca' ? 0.55 : locId === 'praia' ? 0.42 : 0.25
    if (!chance(state, socialChance)) continue

    const a = pickOne(state, group)
    const others = group.filter((r) => r.id !== a.id)
    const b = pickOne(state, others)
    const rel = ensureRelationship(a, b)

    // Evitar repetir conversa no mesmo par a cada hora
    if (state.clock.totalTicks - rel.lastInteractionTick < 3) continue

    const dialogue = generateContextualDialogue(state, a, b, locId)
    state.activeDialogues.unshift(dialogue)
    if (state.activeDialogues.length > 6) state.activeDialogues.pop()
    dialoguesCreated += 1
  }
}

/** Gera um diálogo rico adaptado ao contexto, memórias, tempo e relação, aplicando efeitos */
export function generateContextualDialogue(
  state: WorldState,
  a: Resident,
  b: Resident,
  locId: string
): ActiveDialogue {
  const { weather, clock, services } = state
  const rel = ensureRelationship(a, b)
  const closedSrv = services.find((s) => !s.isOpen && s.closedReason && s.closedReason !== 'Fora de horário')
  const sharedMem = recallMemories(a, { relatedResidentId: b.id, limit: 1 })[0]
  const rumorToShare = state.rumors.find(
    (rum) => a.knownRumorIds.includes(rum.id) && !b.knownRumorIds.includes(rum.id)
  )

  let topic = 'conversa'
  let consequence: string | undefined
  let lines: { speakerId: string; text: string }[] = []

  // Prioridade 1: Pedido de casamento se romance >= 78 e ainda não casados
  if (canStartRomance(a, b) && rel.romance >= 78 && !a.isMarried && !b.isMarried) {
    topic = 'Pedido de casamento'
    lines = [
      { speakerId: a.id, text: `${b.firstName}, já não imagino os meus dias em Valadares sem ti. Queres casar comigo?` },
      { speakerId: b.id, text: `Oh, ${a.firstName}! Claro que sim! Vamos falar com o Padre Joaquim.` },
    ]
    celebrateMarriage(state, a, b)
    consequence = `${a.firstName} e ${b.firstName} casaram-se!`
  }
  // Prioridade 2: Reconciliação se havia rivalidade mas ambos têm boa amabilidade
  else if (rel.rivalry >= 30 && a.personality.amabilidade + b.personality.amabilidade >= 135 && chance(state, 0.45)) {
    topic = 'Reconciliação'
    lines = [
      { speakerId: a.id, text: `Olha ${b.firstName}, desculpa lá o outro dia. Não vale a pena estarmos de costas voltadas.` },
      { speakerId: b.id, text: `Também me exaltei, ${a.firstName}. Deixemos isso para trás — um café?` },
    ]
    adjustRelationship(a, b, clock.totalTicks, { rivalry: -28, friendship: 18 })
    shiftMood(a, 10)
    shiftMood(b, 10)
    addMemory(state, a, {
      type: 'social',
      summary: `Fiz as pazes com ${b.firstName}.`,
      importance: 7,
      valence: 7,
      relatedResidentId: b.id,
      locationId: locId,
    })
    addMemory(state, b, {
      type: 'social',
      summary: `Reconciliei-me com ${a.firstName}.`,
      importance: 7,
      valence: 7,
      relatedResidentId: a.id,
      locationId: locId,
    })
    addDiaryEntry(state, {
      category: 'relacao',
      title: `Reconciliação entre ${a.firstName} e ${b.firstName}`,
      text: `${a.firstName} e ${b.firstName} pediram desculpa e fizeram as pazes em Valadares.`,
      residentIds: [a.id, b.id],
      locationId: locId,
    })
    consequence = 'Fizeram as pazes (-rivalidade, +amizade)'
  }
  // Prioridade 3: Zanga / discussão se houver choque de temperamentos ou rivalidade
  else if ((rel.rivalry >= 20 || (a.mood < -20 && b.mood < -10)) && chance(state, 0.35)) {
    topic = 'Zanga'
    lines = [
      { speakerId: a.id, text: `Outra vez essa conversa, ${b.firstName}? Nem sempre tens razão!` },
      { speakerId: b.id, text: `Olha que bem falas, ${a.firstName}! Vai mas é tratar da tua vida.` },
    ]
    adjustRelationship(a, b, clock.totalTicks, { rivalry: 16, friendship: -12, romance: -8 })
    shiftMood(a, -9)
    shiftMood(b, -9)
    driftPersonality(a, { neuroticismo: 0.8 }, state.config.traitDriftRate)
    addMemory(state, a, {
      type: 'conflito',
      summary: `Discuti seriamente com ${b.firstName}.`,
      importance: 6,
      valence: -6,
      relatedResidentId: b.id,
      locationId: locId,
    })
    addMemory(state, b, {
      type: 'conflito',
      summary: `Tive uma troca de palavras azeda com ${a.firstName}.`,
      importance: 6,
      valence: -6,
      relatedResidentId: a.id,
      locationId: locId,
    })
    createRumor(state, `Diz-se que ${a.firstName} e ${b.firstName} andaram às turras.`, a.id, a.id, 5)
    addDiaryEntry(state, {
      category: 'conversa',
      title: `Zanga entre ${a.firstName} e ${b.firstName}`,
      text: `Uma conversa aqueceu demais e deixou ${a.firstName} e ${b.firstName} ressentidos.`,
      residentIds: [a.id, b.id],
      locationId: locId,
    })
    consequence = 'Rivalidade aumentou e nasceu um rumor'
  }
  // Prioridade 4: Espalhar rumor (com possível distorção!)
  else if (rumorToShare && chance(state, 0.55)) {
    topic = 'Rumor da aldeia'
    let sharedText = rumorToShare.currentText
    let distorted = false
    if (chance(state, state.config.rumorDistortionChance)) {
      rumorToShare.distortionLevel += 1
      if (rumorToShare.distortionLevel <= 2) {
        sharedText = `${rumorToShare.originalText.replace(/\.$/, '')} ${pickOne(state, DISTORTION_SUFFIXES)}`
        rumorToShare.currentText = sharedText
        distorted = true
      }
    }
    rumorToShare.knownByIds.push(b.id)
    b.knownRumorIds.push(rumorToShare.id)
    lines = [
      { speakerId: a.id, text: `Já soubeste, ${b.firstName}? ${sharedText}` },
      {
        speakerId: b.id,
        text: distorted
          ? `A sério?! Em Valadares corre tudo depressa...`
          : `Não me digas! Tenho de prestar atenção a isso.`,
      },
    ]
    adjustRelationship(a, b, clock.totalTicks, { friendship: 4 })
    consequence = distorted ? 'Rumor espalhado e distorcido' : 'Rumor espalhado'
  }
  // Prioridade 5: Romance / apaixonamento
  else if (canStartRomance(a, b) && rel.friendship >= 28 && chance(state, 0.28)) {
    topic = 'Romance'
    lines = [
      {
        speakerId: a.id,
        text: `Sabes, ${b.firstName}, cada vez gosto mais de dar dois dedos de conversa contigo junto ao mar.`,
      },
      {
        speakerId: b.id,
        text: `Também sinto o mesmo, ${a.firstName}. Qualquer dia vamos lanchar ao Café Atlântico só os dois.`,
      },
    ]
    adjustRelationship(a, b, clock.totalTicks, {
      romance: 14,
      friendship: 7,
      promise: 'Encontro no Café Atlântico',
    })
    shiftMood(a, 12)
    shiftMood(b, 12)
    if (rel.romance >= 30 && rel.romance < 44) {
      addDiaryEntry(state, {
        category: 'relacao',
        title: `Nasce um carinho entre ${a.firstName} e ${b.firstName}`,
        text: `Todos já reparam nos sorrisos trocados entre ${a.firstName} e ${b.firstName}.`,
        residentIds: [a.id, b.id],
        locationId: locId,
      })
    }
    addMemory(state, a, {
      type: 'romance',
      summary: `Momento especial com ${b.firstName}; prometemos encontrar-nos no café.`,
      importance: 7,
      valence: 8,
      relatedResidentId: b.id,
      locationId: locId,
    })
    consequence = 'Romance +14 e convite feito'
  }
  // Prioridade 6: Serviço fechado afeta a conversa
  else if (closedSrv && chance(state, 0.45)) {
    topic = 'Serviço fechado'
    lines = [
      {
        speakerId: a.id,
        text: `Viste que ${closedSrv.name} fechou? (${closedSrv.closedReason}). Faz mesmo falta à aldeia!`,
      },
      {
        speakerId: b.id,
        text: `Pois faz, ${a.firstName}. Espero que reabra depressa, senão complica a vida de todos.`,
      },
    ]
    adjustRelationship(a, b, clock.totalTicks, { friendship: 4 })
    createRumor(state, `${closedSrv.name} esteve fechado (${closedSrv.closedReason}).`, a.id, undefined, 4)
    consequence = 'Comentaram o fecho do serviço'
  }
  // Prioridade 7: Recordar memória partilhada
  else if (sharedMem && chance(state, 0.4)) {
    topic = 'Memória partilhada'
    lines = [
      { speakerId: a.id, text: `Lembras-te disto, ${b.firstName}? "${sharedMem.summary}"` },
      { speakerId: b.id, text: `Como esquecer, ${a.firstName}! Essas coisas ficam na memória.` },
    ]
    adjustRelationship(a, b, clock.totalTicks, { friendship: sharedMem.valence >= 0 ? 6 : 2 })
    shiftMood(a, sharedMem.valence >= 0 ? 4 : -2)
    consequence = 'Recordaram o passado (+amizade)'
  }
  // Prioridade 8: Festa da aldeia / notícia recente / meteorologia
  else if (clock.activeHoliday) {
    topic = clock.activeHoliday
    lines = [
      {
        speakerId: a.id,
        text: clock.holidayPostponed
          ? `Que pena o temporal ter adiado ${clock.activeHoliday}...`
          : `Olá ${b.firstName}, feliz ${clock.activeHoliday}! Já foste ver a praça?`,
      },
      {
        speakerId: b.id,
        text: clock.holidayPostponed
          ? `O mar não perdoa, ${a.firstName}. Assim que abonar fazemos a festa!`
          : `Ainda agora passei por lá, está tudo com um ambiente lindo!`,
      },
    ]
    adjustRelationship(a, b, clock.totalTicks, { friendship: 6 })
    shiftMood(a, clock.holidayPostponed ? -2 : 8)
    shiftMood(b, clock.holidayPostponed ? -2 : 8)
  } else {
    topic = 'Tempo e quotidiano'
    const weatherLabel = WEATHER_LABELS[weather.condition].toLowerCase()
    const temp = Math.round(weather.temperature)
    const opening =
      weather.condition === 'sol'
        ? `Que belo dia de ${weatherLabel} com ${temp}°C em Valadares!`
        : weather.condition === 'chuva' || weather.condition === 'temporal'
          ? `Que ${weatherLabel} hoje (${temp}°C)! Até mete respeito o mar.`
          : weather.condition === 'nublado'
            ? `Hoje o céu está nublado, a rondar os ${temp}°C.`
            : `Hoje o tempo traz ${weatherLabel}, a rondar os ${temp}°C.`

    const reply =
      state.recentNews[0] && chance(state, 0.5)
        ? `Verdade, ${a.firstName}. E ouviste falar? ${state.recentNews[0]}.`
        : `É bem verdade, ${a.firstName}! Vai tudo andando por aqui.`

    lines = [
      { speakerId: a.id, text: opening },
      { speakerId: b.id, text: reply },
    ]
    adjustRelationship(a, b, clock.totalTicks, { friendship: 3 })
  }

  // Oportunidade rara de mudança de emprego se um jovem/adulto estiver insatisfeito com o dinheiro
  if (!consequence && a.age >= 20 && a.age < 60 && a.money < 120 && !a.workplaceServiceId && chance(state, 0.15)) {
    const openJob = state.services.find((s) => !s.permanentlyClosed && s.employeeIds.length < 2 && s.type !== 'igreja' && s.type !== 'escola')
    if (openJob) {
      openJob.employeeIds.push(a.id)
      a.workplaceServiceId = openJob.id
      a.profession = `Colaborador (${openJob.name})`
      consequence = `${a.firstName} arranjou emprego em ${openJob.name}`
      addDiaryEntry(state, {
        category: 'economia',
        title: `${a.firstName} começou a trabalhar em ${openJob.name}`,
        text: `Após uma conversa com ${b.firstName}, ${a.firstName} decidiu aceitar trabalho em ${openJob.name}.`,
        residentIds: [a.id, b.id],
        locationId: openJob.locationId,
      })
    }
  }

  // Recuperação social por conversar
  a.needs.socializacao = Math.min(100, a.needs.socializacao + 12)
  b.needs.socializacao = Math.min(100, b.needs.socializacao + 12)

  // Registar apenas conversas com impacto significativo no diário para não poluir
  if (!consequence && topic !== 'Tempo e quotidiano' && chance(state, 0.22)) {
    addDiaryEntry(state, {
      category: 'conversa',
      title: `${a.firstName} e ${b.firstName} conversaram (${topic})`,
      text: `${a.firstName}: "${lines[0].text}" ${b.firstName}: "${lines[1].text}"`,
      residentIds: [a.id, b.id],
      locationId: locId,
    })
  }

  state.counters.dialogue += 1
  return {
    id: `dlg_${state.counters.dialogue}`,
    tick: clock.totalTicks,
    ttlTicks: 3,
    locationId: locId,
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    speakerId: a.id,
    speakerName: a.firstName,
    listenerId: b.id,
    listenerName: b.firstName,
    lines,
    topic,
    consequence,
  }
}
