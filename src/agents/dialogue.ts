// Motor de diálogos contextuais ricos.
// Nunca diz "belo dia de sol" à noite nem conversa com quem está a dormir.
// Inclui memória longa (anos anteriores), promessas cumpridas/falhadas,
// ciúmes e rumores distorcidos. As falas vêm da biblioteca extensa de
// templates pt-PT (dialogueLibrary), que é também o modo sem API de IA:
// centenas de cenas por contexto/personalidade com anti-repetição.

import type { ActiveDialogue, Resident, Rumor, Visitor, WorldState } from '../types/simulation'
import { addDiaryEntry } from '../engine/diary'
import { chance, pickOne, weightedPick } from '../engine/prng'
import { addMemory, recallMemories } from './memory'
import {
  pickContextualDialogue,
  pickDialogueFromCategory,
  pickVisitorDialogue,
  pickWeatherLine,
} from './dialogueLibrary'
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
  '— e parece que metade da vizinhança já comenta isto.',
  '— segundo consta, tudo começou por causa de uma aposta antiga.',
  '— dizem até que vai mudar a rotina da aldeia esta semana.',
  '— e há quem jure que viu tudo com os próprios olhos.',
  '— pelo menos é o que se sussurra de porta em porta.',
  '— mas cada pessoa acrescenta um bocadinho, já se sabe.',
  '— dizem que nem a Junta sabe ao certo o que se passou.',
  '— e parece que isto ainda vai dar que falar.',
  '— segundo uma fonte muito bem informada, claro.',
  '— há quem diga que foi tudo planeado ao pormenor.',
  '— e o melhor é que ninguém confirma nem desmente.',
  '— contam que até houve quem ficasse de boca aberta.',
  '— dizem que a história já chegou às aldeias vizinhas.',
  '— mas isto sou eu a ouvir, não a inventar.',
  '— e há versões para todos os gostos, imagina.',
]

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

/** Comentário meteorológico coerente com a hora, do repertório extenso. */
export function buildTimeAndWeatherLine(state: WorldState, otherName: string): string {
  return pickWeatherLine(state, otherName)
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

/** Diálogo entre residente e visitante, do repertório por tipo de visita. */
function generateVisitorDialogue(state: WorldState, a: Resident, v: Visitor, locId: string): ActiveDialogue {
  const host = v.hostResidentId === a.id
  const picked = pickVisitorDialogue(state, a, v, locId)
  const lines = [
    { speakerId: a.id, text: picked.lines[0] },
    { speakerId: v.id, text: picked.lines[1] },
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
    topic: picked.topic,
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

/** Gera um diálogo adaptado ao momento, às pessoas e à relação entre elas. */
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
  let category = 'quotidiano'
  let consequence: string | undefined
  let lines: { speakerId: string; text: string }[] = []
  const applyPicked = (picked: { topic: string; category: string; lines: [string, string] }) => {
    topic = picked.topic
    category = picked.category
    lines = [
      { speakerId: a.id, text: picked.lines[0] },
      { speakerId: b.id, text: picked.lines[1] },
    ]
  }

  // 1. Pedido de casamento (nunca permite clero)
  if (canStartRomance(a, b) && rel.romance >= 78 && !a.isMarried && !b.isMarried) {
    applyPicked(pickDialogueFromCategory(state, 'especial_casamento', a, b, locId))
    topic = 'Pedido de casamento'
    celebrateMarriage(state, a, b)
    consequence = `${a.firstName} e ${b.firstName} casaram-se!`
  }
  // 2. Reconciliação
  else if (rel.rivalry >= 28 && a.personality.amabilidade + b.personality.amabilidade >= 132 && chance(state, 0.45)) {
    applyPicked(pickDialogueFromCategory(state, 'especial_reconciliacao', a, b, locId))
    topic = 'Reconciliação'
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
    applyPicked(pickDialogueFromCategory(state, 'especial_zanga', a, b, locId))
    topic = 'Zanga'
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
    const picked = pickDialogueFromCategory(state, 'especial_rumor_resposta', a, b, locId)
    applyPicked(picked)
    topic = 'Rumor da aldeia'
    lines[0] = {
      speakerId: a.id,
      text: `${picked.lines[0].replace(/\s+$/, '')} ${sharedText}`.replace(/\s{2,}/g, ' '),
    }
    adjustRelationship(a, b, clock.totalTicks, { friendship: 4 })
    consequence = distorted ? 'Rumor espalhado e distorcido' : 'Rumor espalhado'
  }
  // 5. Romance / apaixonamento + verificação de ciúmes!
  else if (canStartRomance(a, b) && rel.friendship >= 28 && chance(state, 0.30)) {
    applyPicked(pickDialogueFromCategory(state, 'especial_romance', a, b, locId))
    topic = 'Romance'
    const meetingPlace = state.locations.some((l) => l.id === 'praca') ? 'praca' : locId
    adjustRelationship(a, b, clock.totalTicks, {
      romance: 6,
      friendship: 6,
      promise: 'Encontro combinado na aldeia',
      promiseLocationId: meetingPlace,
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
    const yearsAgo = clock.year - oldMem.year
    applyPicked(pickDialogueFromCategory(state, 'especial_memoria_antiga', a, b, locId, {
      memoria: oldMem.summary.replace(/\.$/, ''),
      anos: `${yearsAgo}`,
    }))
    topic = 'Memória antiga'
    adjustRelationship(a, b, clock.totalTicks, { friendship: 5 })
    shiftMood(a, oldMem.valence >= 0 ? 4 : -2)
    consequence = `Recordaram acontecimentos de ${oldMem.year}`
  }
  // 7. Serviço fechado
  else if (closedSrv && chance(state, 0.45)) {
    applyPicked(pickDialogueFromCategory(state, 'especial_servico_fechado', a, b, locId, {
      servico: closedSrv.name,
      noticia: closedSrv.closedReason ?? 'está fechado',
    }))
    topic = 'Serviço fechado'
    adjustRelationship(a, b, clock.totalTicks, { friendship: 3 })
    consequence = 'Comentaram o fecho do serviço'
  }
  // 8. Memória partilhada recente
  else if (sharedMem && chance(state, 0.38)) {
    applyPicked(pickDialogueFromCategory(state, 'especial_memoria', a, b, locId, {
      memoria: sharedMem.summary.replace(/\.$/, ''),
    }))
    topic = 'Memória partilhada'
    adjustRelationship(a, b, clock.totalTicks, { friendship: sharedMem.valence >= 0 ? 5 : 2 })
  }
  // 9. Festa / feriado (adiada pelo temporal vira conversa de evento)
  else if (clock.activeHoliday && (state.counters.dialogue + clock.totalTicks) % 3 !== 0) {
    if (clock.holidayPostponed) {
      applyPicked(pickDialogueFromCategory(state, 'evento', a, b, locId, {
        evento: `${clock.activeHoliday} adiado pelo temporal`,
      }))
    } else {
      applyPicked(pickDialogueFromCategory(state, 'festa', a, b, locId, {
        festa: clock.activeHoliday.replace(/\s*\([^)]*\)\s*$/, ''),
      }))
    }
    topic = clock.activeHoliday
    adjustRelationship(a, b, clock.totalTicks, { friendship: 5 })
    shiftMood(a, clock.holidayPostponed ? -2 : 7)
    shiftMood(b, clock.holidayPostponed ? -2 : 7)
  }
  // 10. Tudo o resto: biblioteca contextual completa (local, hora, tempo,
  // bioma, estação, trabalho, personalidade, relação, necessidades…).
  else {
    applyPicked(pickContextualDialogue(state, a, b, locId))
    adjustRelationship(a, b, clock.totalTicks, { friendship: 3 })
  }

  a.needs.socializacao = Math.min(100, a.needs.socializacao + 12)
  b.needs.socializacao = Math.min(100, b.needs.socializacao + 12)
  // Todos os ramos marcam a interação (cooldown do par/pessoa depende disto)
  ensureRelationship(a, b).lastInteractionTick = clock.totalTicks
  ensureRelationship(b, a).lastInteractionTick = clock.totalTicks

  const diaryWorthy = !category.startsWith('tempo_') && !category.startsWith('hora_')
  if (!consequence && diaryWorthy && chance(state, 0.1)) {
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
