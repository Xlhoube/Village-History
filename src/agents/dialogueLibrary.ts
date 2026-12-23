// Biblioteca extensa de diálogos-template em português europeu.
//
// É o repertório usado quando não há API de IA (ou quando o jogador não tem
// nenhuma chave): em vez de meia dúzia de frases fixas, há centenas de cenas
// por contexto — local, hora, tempo, bioma, estação, trabalho, profissão,
// temperamento, relação, idade, família, necessidades, estado, aldeia,
// governo, economia, notícias, eventos, gostos, objetivos e visitantes —
// combinadas com marcadores da aldeia e das pessoas.
//
// Anti-repetição: cada fragmento usado fica registado em
// state.dialogueMemory (persistido no save, com teto). A seleção evita
// fragmentos recentes em toda a aldeia e, com peso extra, no mesmo par;
// temas recentes também perdem peso. Só quando um repertório pequeno se
// esgota é que volta o fragmento usado há mais tempo.

import type { Resident, Visitor, WorldState } from '../types/simulation'
import { demonymOf } from '../engine/biomes'
import { DIALOGUE_SCENES_A } from './dialogueLibraryA'
import { DIALOGUE_SCENES_B } from './dialogueLibraryB'
import { DIALOGUE_SCENES_C } from './dialogueLibraryC'
import type { DialogueScene, DialogueSceneBook } from './dialogueLibraryTypes'

export type { DialogueScene, DialogueSceneBook } from './dialogueLibraryTypes'

export const DIALOGUE_LIBRARY: DialogueSceneBook = {
  ...DIALOGUE_SCENES_A,
  ...DIALOGUE_SCENES_B,
  ...DIALOGUE_SCENES_C,
}

export interface DialogueLibraryStats {
  categories: number
  scenes: number
  fragments: number
  combinations: number
}

export function dialogueLibraryStats(): DialogueLibraryStats {
  let scenes = 0
  let fragments = 0
  let combinations = 0
  for (const book of Object.values(DIALOGUE_LIBRARY)) {
    for (const scene of book) {
      scenes += 1
      fragments += scene.openers.length + scene.replies.length
      combinations += scene.openers.length * scene.replies.length
    }
  }
  return { categories: Object.keys(DIALOGUE_LIBRARY).length, scenes, fragments, combinations }
}

export interface PickedDialogue {
  topic: string
  category: string
  lines: [string, string]
}

type Vars = Record<string, string>

const MAX_RECENT_FRAGMENTS = 360
const MAX_RECENT_TOPICS = 48

function memoryOf(state: WorldState): { recentFragments: string[]; recentTopics: string[] } {
  if (!state.dialogueMemory) state.dialogueMemory = { recentFragments: [], recentTopics: [] }
  state.dialogueMemory.recentFragments ??= []
  state.dialogueMemory.recentTopics ??= []
  return state.dialogueMemory
}

// RNG próprio da biblioteca: escolher falas nunca consome o RNG da
// simulação, por isso mudar textos não altera nascimentos, mortes ou
// economia. Determinístico a partir de seed/contador/tick/par/categoria.
function hash01(state: WorldState, salt: string): number {
  let h = 2166136261 ^ (state.seed | 0)
  const text = `${state.counters.dialogue}|${state.clock.totalTicks}|${salt}`
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  h ^= h >>> 15
  h = Math.imul(h, 2246822519)
  h ^= h >>> 13
  return (h >>> 0) / 4294967296
}

function pickLocal<T>(state: WorldState, items: readonly T[], salt: string): T {
  return items[Math.min(items.length - 1, Math.floor(hash01(state, salt) * items.length))]
}

function weightedLocal<T>(
  state: WorldState,
  entries: readonly { item: T; weight: number }[],
  salt: string,
): T {
  const valid = entries.filter((e) => e.weight > 0)
  if (valid.length === 0) return entries[0].item
  const total = valid.reduce((acc, e) => acc + e.weight, 0)
  let roll = hash01(state, salt) * total
  for (const entry of valid) {
    roll -= entry.weight
    if (roll <= 0) return entry.item
  }
  return valid[valid.length - 1].item
}

function render(template: string, vars: Vars): string {
  return template
    .replace(/\{(\w+)\}/g, (_m, key: string) => vars[key] ?? '')
    .replace(/\s+([,.!?;:])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

const normalize = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

function rotating<T>(items: readonly T[] | undefined, seed: number, fallback: T): T {
  if (!items || items.length === 0) return fallback
  return items[Math.abs(seed) % items.length]
}

function baseVars(
  state: WorldState,
  a: Resident,
  b: { firstName: string; profession?: string; likes?: string[] },
  locId: string,
  extra: Vars = {},
): Vars {
  const location = state.locations.find((l) => l.id === locId)
  const seed = state.clock.totalTicks + state.counters.dialogue * 7
  const seasonLabel: Record<string, string> = {
    primavera: 'primavera', verao: 'verão', outono: 'outono', inverno: 'inverno',
  }
  return {
    a: a.firstName,
    b: b.firstName,
    aldeia: state.villageName,
    local: location?.name ?? state.villageName,
    profissao: (a.profession || 'habitante').toLowerCase(),
    profissaoB: (b.profession || 'habitante').toLowerCase(),
    gosto: rotating(a.likes, seed, 'um passeio sem pressas'),
    gostoB: rotating(b.likes, seed + 3, 'uma boa conversa'),
    medo: rotating(a.fears, seed + 1, 'que a aldeia perca o seu ritmo'),
    objetivo: a.lifeGoal || 'viver bem nesta aldeia',
    valor: rotating(a.values, seed + 2, 'boa vizinhança').toLowerCase(),
    noticia: (state.recentNews[0] ?? 'a vida da aldeia segue o seu ritmo').replace(/\.$/, ''),
    temperatura: `${Math.round(state.weather.temperature)}°C`,
    vento: `${Math.round(state.weather.windKmh)} km/h`,
    estacao: seasonLabel[state.clock.season] ?? state.clock.season,
    servico: 'o serviço',
    origem: 'longe daqui',
    visitante: b.firstName,
    motivo: 'Vim conhecer a aldeia.',
    gentilico: demonymOf(state),
    festa: state.clock.activeHoliday ?? 'a festa da aldeia',
    evento: state.activeEvents[0]?.title ?? 'o que se passa na aldeia',
    memoria: 'aquilo que vivemos juntos',
    anos: 'alguns',
    ...extra,
  }
}

/**
 * Escolhe um fragmento evitando os recentes. `pairKey` faz a mesma frase
 * tardar ainda mais a voltar ao mesmo par de pessoas.
 */
function pickFragment(
  state: WorldState,
  scene: DialogueScene,
  kind: 'o' | 'r',
  fragments: readonly string[],
  pairKey: string,
): { text: string; id: string } {
  const mem = memoryOf(state)
  const recent = new Set(mem.recentFragments)
  const indexed = fragments.map((text, i) => ({ text, id: `${scene.id}.${kind}${i}` }))
  const fresh = indexed.filter(
    (f) => !recent.has(f.id) && !recent.has(`${pairKey}|${f.id}`),
  )
  if (fresh.length > 0) return pickLocal(state, fresh, `${pairKey}|${scene.id}.${kind}`)
  // Repertório esgotado: volta o fragmento usado há mais tempo.
  const age = (id: string) => {
    const at = mem.recentFragments.lastIndexOf(id)
    return at === -1 ? -1 : at
  }
  return [...indexed].sort((x, y) => age(x.id) - age(y.id))[0]
}

function remember(state: WorldState, pairKey: string, topic: string, fragmentIds: string[]): void {
  const mem = memoryOf(state)
  for (const id of fragmentIds) {
    mem.recentFragments.push(id, `${pairKey}|${id}`)
  }
  if (mem.recentFragments.length > MAX_RECENT_FRAGMENTS) {
    mem.recentFragments.splice(0, mem.recentFragments.length - MAX_RECENT_FRAGMENTS)
  }
  mem.recentTopics.push(topic)
  if (mem.recentTopics.length > MAX_RECENT_TOPICS) {
    mem.recentTopics.splice(0, mem.recentTopics.length - MAX_RECENT_TOPICS)
  }
}

function topicWeight(state: WorldState, topic: string): number {
  const recent = memoryOf(state).recentTopics
  const last6 = recent.slice(-6)
  const last16 = recent.slice(-16)
  if (last6.includes(topic)) return 0.22
  if (last16.includes(topic)) return 0.55
  return 1
}

function sceneFreshness(state: WorldState, scene: DialogueScene): number {
  const recent = new Set(memoryOf(state).recentFragments)
  const total = scene.openers.length + scene.replies.length
  if (total === 0) return 0.1
  let fresh = 0
  scene.openers.forEach((_t, i) => { if (!recent.has(`${scene.id}.o${i}`)) fresh += 1 })
  scene.replies.forEach((_t, i) => { if (!recent.has(`${scene.id}.r${i}`)) fresh += 1 })
  return 0.25 + (fresh / total) * 1.5
}

// Fechos de voz por temperamento: uma segunda frase curta, de vez em quando,
// para a mesma cena soar diferente conforme quem fala. Sem género presumido.
const VOICE_CLOSINGS: Record<string, readonly string[]> = {
  calmo: [
    'Vamos com calma, que tudo se compõe.',
    'Sem pressas: a aldeia tem o seu tempo.',
    'Respira-se melhor quando não se corre.',
    'Passo a passo, chega-se lá.',
    'Não vale a pena aquecer a cabeça com isto.',
    'O importante é manter a serenidade.',
    'Devagar também se vai ao longe.',
    'Há dias para correr e dias para abrandar.',
  ],
  impulsivo: [
    'E não fico à espera de ninguém!',
    'Se é para fazer, faz-se já!',
    'Quem hesita perde a vez.',
    'Prefiro arrepender-me de tentar.',
    'A vida não espera por indecisos.',
    'Vamos a isso, sem rodeios!',
    'Parado é que não fico.',
    'Hoje ainda trato disto, vais ver.',
  ],
  melancolico: [
    'Há dias em que tudo pesa um bocadinho mais.',
    'Às vezes bate uma saudade sem nome.',
    'O tempo passa e deixa marcas.',
    'Nem sempre o coração acompanha o calendário.',
    'Fica um silêncio cá dentro, sabes?',
    'A aldeia também tem os seus dias cinzentos.',
    'Recordar também é uma forma de ficar.',
    'Há memórias que nunca largam a gente.',
  ],
  alegre: [
    'E isso já me põe o dia a brilhar!',
    'Há sempre um motivo para sorrir.',
    'A boa disposição também se partilha.',
    'Quem ri por último, ri melhor — e eu rio cedo.',
    'Um dia assim até sabe a festa.',
    'Vamos aproveitar enquanto dura!',
    'Com boa companhia, tudo sabe melhor.',
    'A alegria mora nas coisas pequenas.',
  ],
  reservado: [
    'É só o que tinha para dizer.',
    'Não sou de grandes discursos.',
    'Fica entre nós.',
    'Prefiro observar primeiro.',
    'Poucas palavras, mas sinceras.',
    'Não gosto de fazer alarido.',
  ],
  sociavel: [
    'Temos de juntar mais gente a esta conversa!',
    'Adoro quando a aldeia se encontra assim.',
    'Conta-me tudo, sem saltar pormenores.',
    'Uma boa conversa vale por meio dia de trabalho.',
    'Quem tem vizinhos assim, tem tudo.',
    'Logo à tarde continuamos, combinado?',
    'A aldeia vive destas conversas.',
    'Não há nada como pôr a conversa em dia.',
  ],
}

function maybeVoiceClosing(
  state: WorldState,
  temperament: string | undefined,
  line: string,
  pairKey: string,
  probability: number,
): { text: string; id?: string } {
  const pool = temperament ? VOICE_CLOSINGS[temperament] : undefined
  if (!pool || pool.length === 0) return { text: line }
  if (!/[.!]$/.test(line.trim())) return { text: line }
  if (hash01(state, `${pairKey}|voz-${temperament}`) >= probability) return { text: line }
  const scene: DialogueScene = { id: `voz-${temperament}`, topic: '', openers: pool, replies: [] }
  const picked = pickFragment(state, scene, 'o', pool, pairKey)
  return { text: `${line} ${picked.text}`, id: picked.id }
}

/** Escolhe uma cena de uma categoria concreta (ex.: especial_romance). */
export function pickDialogueFromCategory(
  state: WorldState,
  category: string,
  a: Resident,
  b: { id: string; firstName: string; profession?: string; likes?: string[]; temperament?: string },
  locId: string,
  extra: Vars = {},
): PickedDialogue {
  const scenes = DIALOGUE_LIBRARY[category] ?? DIALOGUE_LIBRARY.quotidiano
  const pairKey = [a.id, b.id].sort().join('|')
  const scene = weightedLocal(
    state,
    scenes.map((s) => ({
      item: s,
      weight: sceneFreshness(state, s) * topicWeight(state, s.topic),
    })),
    `${pairKey}|cena|${category}`,
  )
  const vars = baseVars(state, a, b, locId, extra)
  const opener = pickFragment(state, scene, 'o', scene.openers, pairKey)
  const reply = pickFragment(state, scene, 'r', scene.replies, pairKey)
  const ids = [opener.id, reply.id]
  let first = render(opener.text, vars)
  let second = render(reply.text, vars)
  const voiceA = maybeVoiceClosing(state, a.temperament, first, pairKey, 0.16)
  first = voiceA.text
  if (voiceA.id) ids.push(voiceA.id)
  const voiceB = maybeVoiceClosing(state, b.temperament, second, pairKey, 0.12)
  second = voiceB.text
  if (voiceB.id) ids.push(voiceB.id)
  remember(state, pairKey, scene.topic, ids)
  return { topic: scene.topic, category, lines: [first, second] }
}

function professionCategory(a: Resident): string | null {
  const p = normalize(a.profession || '')
  if (/pescador|pescadora|marinheiro|peixe/.test(p)) return 'profissao_pesca'
  if (/padeir|padaria/.test(p)) return 'profissao_padaria'
  if (/cafe|barista/.test(p)) return 'profissao_cafe'
  if (/merce|mercado|loja|comerciante/.test(p)) return 'profissao_mercado'
  if (/medic|enfermeir|saude|farmaceut/.test(p)) return 'profissao_saude'
  if (/professor|educador|ensino/.test(p)) return 'profissao_ensino'
  if (/tipograf|grafica|impress|design/.test(p)) return 'profissao_grafica'
  if (/pedreir|carpinteir|construc|canalizador|eletricista de obra/.test(p)) return 'profissao_construcao'
  if (/agricultor|pastor|lenhador|horta|campo/.test(p)) return 'profissao_agricultura'
  if (/motorista|autocarro|comboio|transport/.test(p)) return 'profissao_transportes'
  if (/agua|eletricidade|luz|tecnico de rede/.test(p)) return 'profissao_agua_luz'
  if (/comercial|vendedor|negocio/.test(p)) return 'profissao_comercio'
  if (/estudante|aluno/.test(p)) return 'profissao_estudante'
  if (/reformad|aposentad/.test(p)) return 'profissao_reformado'
  if (/desempregad|a procurar|colono|habitante/.test(p)) return 'profissao_sem_trabalho'
  return null
}

function ageCategory(r: Resident): string {
  if (r.age < 13) return 'idade_crianca'
  if (r.age < 18) return 'idade_adolescente'
  if (r.age < 30) return 'idade_jovem'
  if (r.age >= 65) return 'idade_idoso'
  return 'idade_adulto'
}

/**
 * Conversa contextual completa entre dois residentes: pondera dezenas de
 * categorias pelo momento (hora, tempo, local, bioma, estação), pelas
 * pessoas (temperamento, traços, idade, necessidades, estado, profissão,
 * gostos e objetivos) e pela relação entre elas.
 */
export function pickContextualDialogue(
  state: WorldState,
  a: Resident,
  b: Resident,
  locId: string,
): PickedDialogue {
  const rel = a.relationships[b.id]
  const location = state.locations.find((l) => l.id === locId)
  const biome = state.villageProfile?.biome ?? state.config.biome ?? 'costa'
  const hour = state.clock.hour
  const weights = new Map<string, number>()
  const add = (category: string, weight: number) => {
    if (weight <= 0 || !DIALOGUE_LIBRARY[category]?.length) return
    weights.set(category, (weights.get(category) ?? 0) + weight)
  }

  // Base de todos os dias + traços de personalidade a inclinar os temas.
  add('quotidiano', 10)
  add('planos', 5 + a.personality.abertura * 0.04)
  add('humor', 2 + a.personality.extroversao * 0.07)
  add('ajuda', 3 + a.personality.amabilidade * 0.06)
  add('aldeia', 5 + a.personality.extroversao * 0.03)
  add('economia', 3 + a.personality.conscienciosidade * 0.04)
  add('gostos', a.likes.length ? 6 : 0)
  add('objetivos', a.lifeGoal ? 4 : 0)
  add('valores', a.values.length ? 3 : 0)
  add('medos', a.fears.length ? 1.5 + a.personality.neuroticismo * 0.04 : 0)
  add('familia', 3)

  // Momento: tempo, hora, local, bioma e estação.
  add(`tempo_${state.weather.condition}`, 9)
  add(hour < 12 ? 'hora_manha' : hour < 18 ? 'hora_tarde' : hour < 21 ? 'hora_entardecer' : 'hora_noite', 7)
  if (location) add(`local_${location.type}`, 12)
  add(`bioma_${biome}`, 5)
  add(`estacao_${state.clock.season}`, 5)

  // Aldeia viva: serviços, governo, notícias, eventos e festa.
  if (state.services.some((s) => !s.permanentlyClosed)) add('servicos', 5)
  if (state.government || state.pendingDecision) {
    add('governo', state.pendingDecision ? 8 : 3.5)
  }
  if (state.recentNews.length > 0) add('noticias', 6)
  if (state.activeEvents.length > 0) add('evento', 9)
  if (state.clock.activeHoliday && !state.clock.holidayPostponed) add('festa', 8)

  // Trabalho e profissão de quem abre a conversa.
  const profCat = professionCategory(a)
  if (profCat) add(profCat, 10)
  if (a.workplaceServiceId) add('trabalho', 8)
  else if (profCat && profCat !== 'profissao_sem_trabalho') add('trabalho', 4)

  // Quem fala: temperamento, idade e estado.
  add(`temperamento_${a.temperament}`, 7)
  add(ageCategory(a), 5)
  if (Math.abs(a.age - b.age) >= 25) add('idade_intergeracional', 7)
  if (a.mood > 35 || b.mood > 45) add('estado_bem', 5)
  if (a.mood < -15) add('estado_triste', 7)
  if (a.needs.energia < 40 || a.needs.sono < 40) add('estado_cansado', 6)
  if (a.isSick || b.isSick) add('estado_doente', 8)
  if (a.griefTicksLeft > 0 || b.griefTicksLeft > 0) add('estado_luto', 7)
  if (a.pregnancy || b.pregnancy) add('estado_gravidez', 6)

  // Necessidades mais apertadas de quem fala (e, em menor grau, de quem ouve).
  const needCats: [keyof Resident['needs'], string][] = [
    ['fome', 'necessidade_fome'],
    ['sono', 'necessidade_sono'],
    ['energia', 'necessidade_energia'],
    ['saude', 'necessidade_saude'],
    ['dinheiro', 'necessidade_dinheiro'],
    ['socializacao', 'necessidade_socializacao'],
    ['diversao', 'necessidade_diversao'],
    ['proposito', 'necessidade_proposito'],
  ]
  for (const [need, category] of needCats) {
    const lowest = Math.min(a.needs[need], b.needs[need] + 12)
    if (lowest < 55) add(category, 2 + (55 - lowest) * 0.14)
  }

  // Relação entre os dois.
  const family =
    Boolean(rel?.familyRole) || a.partnerId === b.id || a.homeId === b.homeId ||
    a.parentIds.includes(b.id) || a.childIds.includes(b.id)
  if (a.partnerId === b.id || rel?.familyRole === 'conjuge') add('relacao_casal', 10)
  else if (family) add('relacao_familia', 9)
  if (rel && rel.friendship >= 35) add('relacao_amizade', 8)
  else if (!rel || (rel.friendship < 12 && rel.romance < 10 && rel.rivalry < 10)) add('relacao_nova', 7)
  if (rel && rel.rivalry >= 12) add('relacao_rivalidade', 6)
  if (family || a.childIds.length > 0 || b.childIds.length > 0) add('familia', 5)

  const entries = [...weights.entries()].map(([category, weight]) => {
    const scenes = DIALOGUE_LIBRARY[category]
    const topicFactor = Math.max(...scenes.map((s) => topicWeight(state, s.topic)))
    return { item: category, weight: weight * topicFactor }
  })
  const category = weightedLocal(state, entries, `${a.id}|${b.id}|categoria`)
  return pickDialogueFromCategory(state, category, a, b, locId)
}

/** Conversa residente ↔ visitante, por tipo de visita e anfitrião ou não. */
export function pickVisitorDialogue(
  state: WorldState,
  a: Resident,
  v: Visitor,
  locId: string,
): PickedDialogue {
  const host = v.hostResidentId === a.id
  const entries = [
    { item: 'visitante_generico', weight: 6 },
    { item: `visitante_${v.kind}`, weight: 11 },
    ...(host ? [{ item: 'visitante_anfitriao', weight: 9 }] : []),
  ].filter((e) => DIALOGUE_LIBRARY[e.item]?.length)
  const category = weightedLocal(state, entries, `${a.id}|${v.id}|visitante`)
  return pickDialogueFromCategory(
    state,
    category,
    a,
    { id: v.id, firstName: v.firstName, temperament: v.temperament },
    locId,
    { visitante: v.firstName, b: v.firstName, origem: v.origin, motivo: v.reason },
  )
}

/**
 * Frase de tempo/hora coerente (nunca «dia de sol» à noite), sorteada do
 * repertório meteorológico e sempre com a temperatura atual.
 */
export function pickWeatherLine(state: WorldState, otherName: string): string {
  const category = `tempo_${state.weather.condition}`
  const scenes = DIALOGUE_LIBRARY[category] ?? DIALOGUE_LIBRARY.quotidiano
  const pairKey = `tempo|${otherName}`
  const scene = weightedLocal(
    state,
    scenes.map((s) => ({ item: s, weight: sceneFreshness(state, s) })),
    `${pairKey}|cena-tempo`,
  )
  const opener = pickFragment(state, scene, 'o', scene.openers, pairKey)
  const dummy = state.residents[0]
  const vars = dummy
    ? baseVars(state, dummy, { firstName: otherName }, dummy.locationId)
    : { b: otherName, aldeia: state.villageName, temperatura: `${Math.round(state.weather.temperature)}°C`, vento: `${Math.round(state.weather.windKmh)} km/h` }
  let line = render(opener.text, vars)
  const temp = `${Math.round(state.weather.temperature)}°C`
  if (!line.includes(temp)) line = `${line.replace(/[.!?]+$/, '')} (${temp}).`
  const hour = state.clock.hour
  if ((hour >= 20 || hour < 6) && !/noite/i.test(line)) {
    line = `Boa noite, ${otherName}. ${line}`
  }
  remember(state, pairKey, scene.topic, [opener.id])
  return line
}
