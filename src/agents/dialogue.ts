// Motor de diálogos contextuais ricos (v2)
// Nunca diz "belo dia de sol" à noite nem conversa com quem está a dormir.
// Inclui memória longa (anos anteriores), promessas cumpridas/falhadas, ciúmes, rumores distorcidos e templates por hora/local/tempo real.

import type { ActiveDialogue, Resident, Rumor, Visitor, WorldState } from '../types/simulation'
import { addDiaryEntry } from '../engine/diary'
import { chance, pickOne, weightedPick } from '../engine/prng'
import { WEATHER_LABELS } from '../engine/weather'
import { demonymOf } from '../engine/biomes'
import { addMemory, recallMemories } from './memory'
import { driftPersonality, shiftMood } from './personality'
import {
  adjustRelationship,
  canStartRomance,
  celebrateMarriage,
  ensureRelationship,
  handleJealousyIfApplicable,
} from './relationships'

const DISTORTION_SUFFIXES = [
  '— mas ouvi dizer que ainda é maior do que contam!',
  '— e parece que metade de Gaia já comenta isto.',
  '— segundo consta, tudo começou por causa de uma aposta antiga.',
  '— dizem até que vai mudar a rotina da aldeia esta semana.',
]

const LOCATION_FLAVOR: Record<string, string[]> = {
  cafe: ['no balcão do café', 'nesta esplanada', 'entre um café e um pastel de nata'],
  praia: ['junto à rebentação', 'aqui no passeio marítimo', 'com este cheiro a maresia'],
  padaria: ['com o cheiro a pão quente', 'logo pela fresca na padaria'],
  mercado: ['entre as bancas de fruta fresca', 'aqui no mercado'],
  praca: ['à sombra dos bancos da praça', 'aqui no centro da aldeia'],
  igreja: ['no adro tranquilo da igreja', 'antes de tocar o sino'],
  pesca: ['ao lado das redes de pesca', 'a olhar o horizonte no cais'],
  oficina_grafica: ['entre o barulho das máquinas de impressão'],
}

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

/** Verifica promessas pendentes: cumpridas se se reencontrarem no local, falhadas após 48h */
function checkPendingPromises(state: WorldState): void {
  const tick = state.clock.totalTicks
  for (const r of state.residents) {
    if (!r.alive || r.emigrated) continue
    for (const rel of Object.values(r.relationships)) {
      if (!rel.pendingPromise || !rel.promiseTick) continue
      const other = state.residents.find((x) => x.id === rel.targetId && x.alive && !x.emigrated)
      if (!other || r.id > other.id) continue

      // Cumprida!
      if (rel.promiseLocationId && r.locationId === rel.promiseLocationId && other.locationId === rel.promiseLocationId) {
        const promiseText = rel.pendingPromise
        adjustRelationship(r, other, tick, { friendship: 10, romance: rel.romance > 10 ? 8 : 0, promise: null })
        shiftMood(r, 8)
        shiftMood(other, 8)
        addMemory(state, r, {
          type: 'social',
          summary: `Cumprimos a promessa com ${other.firstName}: ${promiseText}.`,
          importance: 6,
          valence: 7,
          relatedResidentId: other.id,
          locationId: r.locationId,
        })
        addDiaryEntry(state, {
          category: 'relacao',
          title: `Promessa cumprida: ${r.firstName} e ${other.firstName}`,
          text: `${r.firstName} e ${other.firstName} encontraram-se como combinado (${promiseText}).`,
          residentIds: [r.id, other.id],
          locationId: r.locationId,
        })
      } else if (tick - rel.promiseTick > 48) {
        // Falhada
        const promiseText = rel.pendingPromise
        adjustRelationship(r, other, tick, { friendship: -6, rivalry: 6, promise: null })
        shiftMood(r, -5)
        shiftMood(other, -5)
        addDiaryEntry(state, {
          category: 'relacao',
          title: `Promessa falhada entre ${r.firstName} e ${other.firstName}`,
          text: `O encontro combinado (${promiseText}) acabou por não acontecer.`,
          residentIds: [r.id, other.id],
        })
      }
    }
  }
}

/** Constrói comentário meteorológico 100% coerente com a hora do dia */
export function buildTimeAndWeatherLine(state: WorldState, otherName: string): string {
  const { weather, clock } = state
  const temp = Math.round(weather.temperature)
  const isNight = clock.hour >= 20 || clock.hour < 6
  const isMorning = clock.hour >= 6 && clock.hour < 12
  const isAfternoon = clock.hour >= 12 && clock.hour < 18
  const label = WEATHER_LABELS[weather.condition].toLowerCase()

  if (isNight) {
    if (weather.condition === 'chuva' || weather.condition === 'temporal') {
      return `Boa noite, ${otherName}. Com esta ${label} lá fora (${temp}°C), só apetece ficar quentinho em casa.`
    }
    if (weather.condition === 'nevoeiro') {
      return `Que noite cerrada de nevoeiro, ${otherName}. Nem se veem as luzes do mar (${temp}°C).`
    }
    if (weather.condition === 'onda_frio') {
      return `Está um frio de rachar esta noite (${temp}°C), ${otherName}!`
    }
    return `Boa noite, ${otherName}. O céu está sereno e a rondar os ${temp}°C.`
  }

  const greeting = isMorning ? 'Bom dia' : isAfternoon ? 'Boa tarde' : 'Fim de tarde tranquilo'
  switch (weather.condition) {
    case 'sol':
      return isMorning
        ? `${greeting}, ${otherName}! Que manhã luminosa (${temp}°C) em ${state.villageName}.`
        : isAfternoon
          ? `${greeting}, ${otherName}! Belo sol com ${temp}°C para dar um passeio.`
          : `${greeting}, ${otherName}! Um pôr do sol dourado com ${temp}°C.`
    case 'nublado':
      return `${greeting}, ${otherName}. O céu está nublado hoje, por volta dos ${temp}°C.`
    case 'chuva':
      return `${greeting}, ${otherName}. Que chuva hoje (${temp}°C)! Não há praia para ninguém.`
    case 'temporal':
      return `${greeting}, ${otherName}! Este temporal (${Math.round(weather.windKmh)} km/h) mete mesmo respeito no mar.`
    case 'nevoeiro':
      return `${greeting}, ${otherName}. Baixou o nevoeiro da costa outra vez (${temp}°C).`
    case 'onda_calor':
      return `${greeting}, ${otherName}! Que calor abafado (${temp}°C), quase não se aguenta sem sombra.`
    case 'onda_frio':
      return `${greeting}, ${otherName}! Que friaca (${temp}°C), até gela os dedos!`
  }
}

/** Cooldown mínimo entre conversas do mesmo par (ticks = horas simuladas) */
export const PAIR_DIALOGUE_COOLDOWN = 14
/** Cooldown mínimo para a mesma pessoa voltar a conversar (com qualquer parceiro) */
export const PERSON_DIALOGUE_COOLDOWN = 4

/** Última conversa de um residente (pares e visitantes, via relações/memórias sociais) */
function lastTalkTick(r: Resident): number {
  return Math.max(
    0,
    ...Object.values(r.relationships).map((x) => x.lastInteractionTick),
    ...r.memories.filter((m) => m.type === 'social').map((m) => m.tick)
  )
}

interface DialogueCandidate {
  a: Resident
  b: Resident | null
  visitor: Visitor | null
  locId: string
  weight: number
}

/**
 * Peso de um par residente-residente. Favorece quem está há muito sem falar
 * (com este par e em geral), quem precisa de socializar e relações vivas,
 * mas penaliza fortemente quem já conversou há pouco — para os diálogos
 * rodarem por toda a aldeia em vez de ficarem presos aos mesmos dois.
 */
function residentPairWeight(state: WorldState, a: Resident, b: Resident, locId: string): number {
  const tick = state.clock.totalTicks
  const rel = a.relationships[b.id]
  const sincePair = rel ? tick - rel.lastInteractionTick : 999
  if (sincePair < PAIR_DIALOGUE_COOLDOWN) return 0

  const recentPartners = (r: Resident) =>
    Object.values(r.relationships).filter((x) => tick - x.lastInteractionTick < 24).length
  if (tick - lastTalkTick(a) < PERSON_DIALOGUE_COOLDOWN && lastTalkTick(a) > 0) return 0
  if (tick - lastTalkTick(b) < PERSON_DIALOGUE_COOLDOWN && lastTalkTick(b) > 0) return 0

  let w = 10
  // Novidade do par: quanto mais tempo sem falarem, mais provável o reencontro
  w += Math.min(30, sincePair * 0.6)
  // Quem anda calado há muito / com pouca socialização entra na conversa
  w += Math.max(0, 60 - a.needs.socializacao) * 0.25 + Math.max(0, 60 - b.needs.socializacao) * 0.25
  w += Math.min(20, (tick - lastTalkTick(a)) * 0.4) + Math.min(20, (tick - lastTalkTick(b)) * 0.4)
  // Extroversão ajuda, mas não domina
  w += (a.personality.extroversao + b.personality.extroversao) * 0.08
  // Relações vivas conversam mais: amizade, romance, família, até rivalidade
  if (rel) {
    w += Math.max(0, rel.friendship) * 0.12 + Math.max(0, rel.romance) * 0.2
    w += Math.max(0, rel.rivalry) * 0.08
    if (rel.familyRole || a.homeId === b.homeId) w += 4
    if (rel.pendingPromise) w += 10
  }
  // Quem já falou com muita gente hoje cede a vez
  w *= 1 / (1 + recentPartners(a) * 0.55)
  w *= 1 / (1 + recentPartners(b) * 0.55)
  // Locais sociais puxam conversa
  if (locId === 'cafe' || locId === 'praca') w *= 1.6
  else if (locId === 'praia') w *= 1.3
  return w
}

/** Diálogo curto e coerente entre um residente e um visitante presente */
function generateVisitorDialogue(state: WorldState, a: Resident, v: Visitor, locId: string): ActiveDialogue {
  const host = v.hostResidentId === a.id
  const lines = host
    ? [
        { speakerId: a.id, text: `Então, ${v.firstName}, estás a gostar de ${state.villageName}? ${v.reason}` },
        { speakerId: v.id, text: `Estou a adorar, ${a.firstName}! Vim de ${v.origin} e já me sinto em casa.` },
      ]
    : [
        { speakerId: a.id, text: `Olá! É a primeira vez em ${state.villageName}? Sou ${a.firstName}, ${a.profession.toLowerCase()}.` },
        { speakerId: v.id, text: `Olá, ${a.firstName}! Sou ${v.firstName}, vim de ${v.origin}. ${v.reason}` },
      ]
  a.needs.socializacao = Math.min(100, a.needs.socializacao + 10)
  addMemory(state, a, {
    type: 'social',
    summary: `Conversei com ${v.firstName}, visitante de ${v.origin}.`,
    importance: 3,
    valence: 4,
    locationId: locId,
  })
  state.counters.dialogue += 1
  return {
    id: `dlg_${state.counters.dialogue}`,
    tick: state.clock.totalTicks,
    ttlTicks: 3,
    locationId: locId,
    x: (a.x + v.x) / 2,
    y: (a.y + v.y) / 2,
    speakerId: a.id,
    speakerName: a.firstName,
    listenerId: v.id,
    listenerName: v.firstName,
    lines,
    topic: 'Visita',
    consequence: host ? 'Anfitrião e visitante conversaram' : 'Conheceram-se na aldeia',
  }
}

/** Seleciona pares acordados no mesmo local e gera conversas com consequências reais */
export function stepDialogues(state: WorldState): void {
  checkPendingPromises(state)

  // À noite as conversas acabam: quem dorme não fica na rua a conversar,
  // e diálogos antigos não sobrevivem à entrada da noite nem a um
  // participante que entretanto foi dormir.
  const awake = new Set(state.residents.filter((r) => r.alive && !r.emigrated && r.statusIcon !== 'sleeping').map((r) => r.id))
  for (const v of state.visitors) if (v.status === 'presente') awake.add(v.id)
  state.activeDialogues = state.activeDialogues
    .map((d) => ({ ...d, ttlTicks: d.ttlTicks - 1 }))
    .filter((d) => d.ttlTicks > 0 && awake.has(d.speakerId) && awake.has(d.listenerId))

  if (state.clock.hour >= 22 || state.clock.hour < 6) {
    state.activeDialogues = []
    return
  }

  const byLocation = new Map<string, Resident[]>()
  for (const r of state.residents) {
    if (!r.alive || r.emigrated || r.statusIcon === 'sleeping' || r.lifeStage === 'bebe') continue
    if (!byLocation.has(r.locationId)) byLocation.set(r.locationId, [])
    byLocation.get(r.locationId)!.push(r)
  }

  // Todos os pares possíveis em todos os locais, pontuados — sem a ordem
  // dos residentes/locais decidir quem fala (era isso que concentrava os
  // diálogos sempre nos mesmos, ex.: Rosa e Zé Manel).
  const candidates: DialogueCandidate[] = []
  for (const [locId, group] of byLocation.entries()) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const weight = residentPairWeight(state, group[i], group[j], locId)
        if (weight > 0) candidates.push({ a: group[i], b: group[j], visitor: null, locId, weight })
      }
    }
    // Visitantes presentes conversam com quem está no mesmo local
    for (const v of state.visitors) {
      if (v.status !== 'presente' || v.locationId !== locId) continue
      for (const r of group) {
        const tick = state.clock.totalTicks
        const lastTalk = lastTalkTick(r)
        if (lastTalk > 0 && tick - lastTalk < PERSON_DIALOGUE_COOLDOWN) continue
        // O mesmo visitante não monopoliza: se já conversou há pouco, espera
        if (state.activeDialogues.some((d) => d.speakerId === v.id || d.listenerId === v.id)) continue
        // Cooldown do par residente-visitante (registado na memória social)
        const lastWithVisitor = Math.max(
          0,
          ...r.memories
            .filter((m) => m.type === 'social' && m.summary.startsWith(`Conversei com ${v.firstName},`))
            .map((m) => m.tick)
        )
        if (lastWithVisitor > 0 && tick - lastWithVisitor < PAIR_DIALOGUE_COOLDOWN) continue
        candidates.push({
          a: r,
          b: null,
          visitor: v,
          locId,
          weight: 16 + (v.hostResidentId === r.id ? 14 : 0) + Math.max(0, 60 - r.needs.socializacao) * 0.2,
        })
      }
    }
  }
  if (candidates.length === 0) return

  const maxPerTick = 2
  const usedPeople = new Set<string>()
  const usedLocations = new Set<string>()
  // Quem já está numa conversa ativa não entra noutra ao mesmo tempo
  for (const d of state.activeDialogues) {
    usedPeople.add(d.speakerId)
    usedPeople.add(d.listenerId)
  }

  for (let n = 0; n < maxPerTick; n++) {
    const pool = candidates.filter(
      (c) => !usedPeople.has(c.a.id) && !usedPeople.has(c.b?.id ?? c.visitor!.id) && !usedLocations.has(c.locId)
    )
    if (pool.length === 0) break
    // Probabilidade global de haver conversa neste tick (antes era por local)
    if (!chance(state, n === 0 ? 0.85 : 0.55)) break
    const chosen = weightedPick(state, pool.map((c) => ({ item: c, weight: c.weight })))
    // Quem abre a conversa roda: nem sempre o mesmo a falar primeiro
    const flip = chosen.b !== null && chance(state, 0.5)
    const dialogue = chosen.visitor
      ? generateVisitorDialogue(state, chosen.a, chosen.visitor, chosen.locId)
      : generateContextualDialogue(
          state,
          flip ? chosen.b! : chosen.a,
          flip ? chosen.a : chosen.b!,
          chosen.locId
        )
    state.activeDialogues.unshift(dialogue)
    if (state.activeDialogues.length > 6) state.activeDialogues.pop()
    usedPeople.add(chosen.a.id)
    usedPeople.add(chosen.b?.id ?? chosen.visitor!.id)
    usedLocations.add(chosen.locId)
  }
}

/** Gera um diálogo rico adaptado à hora, tempo real, local, relação, memórias longas e personalidade */
export function generateContextualDialogue(
  state: WorldState,
  a: Resident,
  b: Resident,
  locId: string
): ActiveDialogue {
  const { clock, services } = state
  const rel = ensureRelationship(a, b)
  const closedSrv = services.find((s) => !s.isOpen && s.closedReason && s.closedReason !== 'Fora de horário')
  const sharedMem = recallMemories(a, { relatedResidentId: b.id, limit: 1 })[0]
  const oldMem = a.memories.find((m) => m.year < clock.year && m.importance >= 6)
  const rumorToShare = state.rumors.find(
    (rum) => a.knownRumorIds.includes(rum.id) && !b.knownRumorIds.includes(rum.id)
  )

  let topic = 'Conversa'
  let consequence: string | undefined
  let lines: { speakerId: string; text: string }[] = []

  // 1. Pedido de casamento (nunca permite clero)
  if (canStartRomance(a, b) && rel.romance >= 78 && !a.isMarried && !b.isMarried) {
    topic = 'Pedido de casamento'
    lines = [
      { speakerId: a.id, text: `${b.firstName}, já não imagino os meus dias em ${state.villageName} sem ti. Queres casar comigo?` },
      { speakerId: b.id, text: `Oh, ${a.firstName}! Claro que sim! Vamos preparar tudo na Igreja Matriz.` },
    ]
    celebrateMarriage(state, a, b)
    consequence = `${a.firstName} e ${b.firstName} casaram-se!`
  }
  // 2. Reconciliação
  else if (rel.rivalry >= 28 && a.personality.amabilidade + b.personality.amabilidade >= 132 && chance(state, 0.45)) {
    topic = 'Reconciliação'
    lines = [
      { speakerId: a.id, text: `Olha ${b.firstName}, desculpa lá o outro dia. Não vale a pena estarmos de costas voltadas.` },
      { speakerId: b.id, text: `Também me exaltei, ${a.firstName}. Ficamos de bem — vamos beber um café?` },
    ]
    adjustRelationship(a, b, clock.totalTicks, { rivalry: -26, friendship: 16 })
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
    addDiaryEntry(state, {
      category: 'relacao',
      title: `Reconciliação entre ${a.firstName} e ${b.firstName}`,
      text: `${a.firstName} e ${b.firstName} pediram desculpa e fizeram as pazes.`,
      residentIds: [a.id, b.id],
      locationId: locId,
    })
    consequence = 'Fizeram as pazes (-rivalidade, +amizade)'
  }
  // 3. Zanga / discussão
  else if ((rel.rivalry >= 20 || (a.mood < -20 && b.mood < -10)) && chance(state, 0.36)) {
    topic = 'Zanga'
    lines = [
      { speakerId: a.id, text: `Outra vez essa teimosia, ${b.firstName}? Nem sempre tens razão!` },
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
    createRumor(state, `Diz-se que ${a.firstName} e ${b.firstName} tiveram uma discussão acesa.`, a.id, a.id, 5)
    addDiaryEntry(state, {
      category: 'conversa',
      title: `Zanga entre ${a.firstName} e ${b.firstName}`,
      text: `Uma conversa aqueceu demais e deixou ${a.firstName} e ${b.firstName} ressentidos.`,
      residentIds: [a.id, b.id],
      locationId: locId,
    })
    consequence = 'Rivalidade aumentou e nasceu um rumor'
  }
  // 4. Rumor (com distorção possível)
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
        text: distorted ? `A sério?! Aqui na aldeia cada vez se conta uma história maior...` : `Não me digas! Vou estar atento.`,
      },
    ]
    adjustRelationship(a, b, clock.totalTicks, { friendship: 4 })
    consequence = distorted ? 'Rumor espalhado e distorcido' : 'Rumor espalhado'
  }
  // 5. Romance / apaixonamento + verificação de ciúmes!
  else if (canStartRomance(a, b) && rel.friendship >= 28 && chance(state, 0.30)) {
    topic = 'Romance'
    lines = [
      {
        speakerId: a.id,
        text: `Sabes, ${b.firstName}, cada vez gosto mais de dar dois dedos de conversa contigo ${pickOne(state, LOCATION_FLAVOR[locId] ?? ['por aqui'])}.`,
      },
      {
        speakerId: b.id,
        text: `Também sinto o mesmo, ${a.firstName}. Amanhã passamos pelo Café Atlântico?`,
      },
    ]
    adjustRelationship(a, b, clock.totalTicks, {
      romance: 6,
      friendship: 6,
      promise: 'Encontro no Café Atlântico',
      promiseLocationId: 'cafe',
    })
    shiftMood(a, 12)
    shiftMood(b, 12)
    const jealousy = handleJealousyIfApplicable(state, a, b, locId)
    if (rel.romance >= 30 && rel.romance < 45) {
      addDiaryEntry(state, {
        category: 'relacao',
        title: `Nasce um carinho entre ${a.firstName} e ${b.firstName}`,
        text: `Todos já reparam nos sorrisos trocados entre ${a.firstName} e ${b.firstName}.`,
        residentIds: [a.id, b.id],
        locationId: locId,
      })
    }
    consequence = jealousy ? 'Romance +6 (despertou ciúmes!)' : 'Romance +6 e promessa de encontro'
  }
  // 6. Memória longa (acontecimentos de há anos simulados!)
  else if (oldMem && chance(state, 0.35)) {
    topic = 'Memória antiga'
    const yearsAgo = clock.year - oldMem.year
    lines = [
      {
        speakerId: a.id,
        text: `Ainda te lembras, há ${yearsAgo} ${yearsAgo === 1 ? 'ano' : 'anos'} (${oldMem.year})? "${oldMem.summary}"`,
      },
      {
        speakerId: b.id,
        text: `Como passa o tempo, ${a.firstName}! Nós, ${demonymOf(state)}, nunca esquecemos essas histórias.`,
      },
    ]
    adjustRelationship(a, b, clock.totalTicks, { friendship: 5 })
    shiftMood(a, oldMem.valence >= 0 ? 4 : -2)
    consequence = `Recordaram acontecimentos de ${oldMem.year}`
  }
  // 7. Serviço fechado
  else if (closedSrv && chance(state, 0.45)) {
    topic = 'Serviço fechado'
    lines = [
      {
        speakerId: a.id,
        text: `Reparaste que ${closedSrv.name} está fechado (${closedSrv.closedReason})? Faz falta à rotina.`,
      },
      {
        speakerId: b.id,
        text: `Pois faz, ${a.firstName}. Oxalá volte tudo ao normal depressa.`,
      },
    ]
    adjustRelationship(a, b, clock.totalTicks, { friendship: 3 })
    consequence = 'Comentaram o fecho do serviço'
  }
  // 8. Memória partilhada recente
  else if (sharedMem && chance(state, 0.38)) {
    topic = 'Memória partilhada'
    lines = [
      { speakerId: a.id, text: `Lembro-me bem disto, ${b.firstName}: "${sharedMem.summary}"` },
      { speakerId: b.id, text: `É verdade, ${a.firstName}! São momentos que nos ligam.` },
    ]
    adjustRelationship(a, b, clock.totalTicks, { friendship: sharedMem.valence >= 0 ? 5 : 2 })
  }
  // 9. Festa / Feriado real português
  else if (clock.activeHoliday) {
    topic = clock.activeHoliday
    lines = [
      {
        speakerId: a.id,
        text: clock.holidayPostponed
          ? `Que pena o temporal ter adiado ${clock.activeHoliday}...`
          : `Olá ${b.firstName}, feliz ${clock.activeHoliday}! Já sentes o ambiente na aldeia?`,
      },
      {
        speakerId: b.id,
        text: clock.holidayPostponed
          ? `O mar não perdoa, ${a.firstName}. Quando abonar fazemos a festa!`
          : `Está lindo! Nós, ${demonymOf(state)}, sabemos festejar como ninguém.`,
      },
    ]
    adjustRelationship(a, b, clock.totalTicks, { friendship: 5 })
    shiftMood(a, clock.holidayPostponed ? -2 : 7)
    shiftMood(b, clock.holidayPostponed ? -2 : 7)
  }
  // 10. Contexto de trabalho ou tempo real + hora exata
  else if (a.workplaceServiceId && clock.hour >= 8 && clock.hour <= 18 && chance(state, 0.38)) {
    topic = 'Trabalho e quotidiano'
    const flavor = pickOne(state, LOCATION_FLAVOR[locId] ?? ['por aqui'])
    lines = [
      {
        speakerId: a.id,
        text: `Aqui ${flavor}, ${b.firstName}, hoje o trabalho como ${a.profession.toLowerCase()} está puxado.`,
      },
      {
        speakerId: b.id,
        text: `Força nisso, ${a.firstName}! Cada um faz a sua parte em ${state.villageName}.`,
      },
    ]
    adjustRelationship(a, b, clock.totalTicks, { friendship: 3 })
  } else {
    topic = 'Tempo e quotidiano'
    const opening = buildTimeAndWeatherLine(state, b.firstName)
    const reply =
      state.recentNews[0] && chance(state, 0.5)
        ? `Verdade, ${a.firstName}. E soubeste da última? ${state.recentNews[0]}.`
        : `É bem verdade, ${a.firstName}! Vai-se vivendo um dia de cada vez.`

    lines = [
      { speakerId: a.id, text: opening },
      { speakerId: b.id, text: reply },
    ]
    adjustRelationship(a, b, clock.totalTicks, { friendship: 3 })
  }

  a.needs.socializacao = Math.min(100, a.needs.socializacao + 12)
  b.needs.socializacao = Math.min(100, b.needs.socializacao + 12)
  // Todos os ramos marcam a interação (cooldown do par/pessoa depende disto)
  ensureRelationship(a, b).lastInteractionTick = clock.totalTicks
  ensureRelationship(b, a).lastInteractionTick = clock.totalTicks

  if (!consequence && topic !== 'Tempo e quotidiano' && chance(state, 0.2)) {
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
