// Fundação por colonos: aldeia nova começa com 2 casais, praça e 2 casas.
// Colonos chegam ao longo das semanas; serviços nascem por necessidade
// através de pedidos à Junta (decisions.ts). Aldeias existentes não têm
// villageProfile.founding, logo nunca são tocadas por este módulo.
import type { WorldState } from '../types/simulation'
import { addCustomResident } from './lifecycle'
import { addDiaryEntry } from './diary'
import { pickOne } from './prng'
import { RANDOM_NAMES_F, RANDOM_NAMES_M, RANDOM_TEMPERAMENTS } from './randomResidents'
import { originFor, reasonFor, transportFor } from './arrivals'

const SURNAMES = ['Almeida','Barbosa','Cardoso','Costa','Dias','Freitas','Gomes','Lopes','Marques','Martins','Moreira','Nogueira','Pinto','Ribeiro','Rocha','Santos','Silva','Teixeira','Vieira']
const ARRIVAL_GAP_TICKS = 24 * 7 // depois do arranque: um casal/família por semana
// Arranque vivo: os primeiros casais chegam em dias, não semanas —
// 2.º casal ~dia 3, 3.º ~dia 6, família com criança ~dia 10.
export const EARLY_ARRIVAL_GAPS = [24 * 2, 24 * 3, 24 * 4]
export function arrivalGapTicks(arrivalsSoFar: number): number {
  return EARLY_ARRIVAL_GAPS[arrivalsSoFar] ?? ARRIVAL_GAP_TICKS
}
const TARGET_POPULATION = 18

export function isFoundingVillage(state: WorldState): boolean {
  return Boolean(state.villageProfile?.founding)
}

function unusedName(state: WorldState, gender: 'F' | 'M'): string {
  const used = new Set(state.residents.map((r) => r.firstName))
  const pool = (gender === 'F' ? RANDOM_NAMES_F : RANDOM_NAMES_M).filter((n) => !used.has(n))
  return pickOne(state, pool.length ? [...pool] : [...(gender === 'F' ? RANDOM_NAMES_F : RANDOM_NAMES_M)])
}

function houseWithRoom(state: WorldState, needed: number) {
  return state.locations
    .filter((l) => l.type === 'casa')
    .sort((a, b) => (a.residentIds?.length ?? 0) - (b.residentIds?.length ?? 0))
    .find((h) => (h.residentIds?.length ?? 0) + needed <= h.capacity)
}

function arriveCouple(state: WorldState, withChild: boolean): boolean {
  const needed = withChild ? 3 : 2
  const home = houseWithRoom(state, needed)
  if (!home) return false // sem casa com lugar: chegadas esperam pela Junta construir
  const surname = pickOne(state, SURNAMES)
  // Quem/quando/de onde/como: a família inteira partilha a chegada.
  const familyKey = `colonos|${surname}|${state.clock.totalTicks}`
  const origin = originFor(state, familyKey)
  const transport = transportFor(state, familyKey)
  const reason = reasonFor(state, familyKey)
  const mk = (gender: 'F' | 'M', age: number, profession: string) => addCustomResident(state, {
    firstName: unusedName(state, gender), lastName: surname, gender, age,
    profession, homeId: home.id, workplaceServiceId: null,
    temperament: pickOne(state, RANDOM_TEMPERAMENTS),
    lifeGoal: `Ajudar ${state.villageName} a crescer desde o início`,
    arrival: { kind: 'colono', origin, transport, reason },
    suppressArrivalDiary: true,
  })
  const a = mk('M', 26 + Math.floor(Math.abs(state.rngState) % 14), 'Colono')
  const b = mk('F', 25 + Math.floor(Math.abs(state.rngState >> 3) % 14), 'Colona')
  a.partnerId = b.id; b.partnerId = a.id; a.isMarried = true; b.isMarried = true
  a.money = 900; b.money = 900
  a.arrival!.companionNames = [b.name]; b.arrival!.companionNames = [a.name]
  let child: ReturnType<typeof mk> | undefined
  if (withChild) {
    child = mk(pickOne(state, ['F', 'M'] as const), 7, 'Estudante')
    child.parentIds = [a.id, b.id]; a.childIds.push(child.id); b.childIds.push(child.id)
    child.money = 20
    child.arrival!.reason = 'veio com os pais, ainda criança'
    child.arrival!.companionNames = [a.name, b.name]
    a.arrival!.companionNames.push(child.name); b.arrival!.companionNames.push(child.name)
  }
  addDiaryEntry(state, {
    category: 'evolucao',
    title: child
      ? `Novos colonos: ${a.firstName}, ${b.firstName} e ${child.firstName} ${surname}`
      : `Novos colonos: ${a.firstName} e ${b.firstName} ${surname}`,
    text: `${a.name} e ${b.name}${child ? ` chegaram de fora com ${child.gender === 'F' ? 'a filha' : 'o filho'} ${child.firstName} (7 anos),` : ''} vindos de ${origin}, ${transport} — ${reason}. Instalaram-se em ${home.name}; agora são ${state.residents.filter((r) => r.alive && !r.emigrated).length} habitantes.`,
    residentIds: [a.id, b.id, ...(child ? [child.id] : [])], locationId: home.id, isMilestone: true,
  })
  return true
}

export interface FoundingInfrastructure { water: boolean; power: boolean; health: boolean; missing: string[] }

/** Serviços mínimos dos primeiros colonos: água, luz e saúde. */
export function foundingInfrastructure(state: WorldState): FoundingInfrastructure {
  const has = (id: string) => state.services.some((s) => s.id === id && !s.permanentlyClosed)
  const infra = { water: has('srv_agua'), power: has('srv_luz'), health: has('srv_saude') }
  return { ...infra, missing: [
    ...(!infra.water ? ['água'] : []), ...(!infra.power ? ['luz'] : []), ...(!infra.health ? ['saúde'] : []),
  ] }
}

/** Primeiros dias vivos: crónica diária do arranque (diário + mural),
 *  para se ver a aldeia a mexer mesmo antes de haver serviços. */
function earlyFoundingEvent(state: WorldState, infra: FoundingInfrastructure): void {
  const founding = state.villageProfile?.founding
  if (!founding) return
  const pop = state.residents.filter((r) => r.alive && !r.emigrated).length
  if (pop >= 12 || !infra.missing.length) return
  const n = founding.earlyEvents ?? 0
  if (n >= 6) return
  founding.earlyEvents = n + 1
  const first = state.residents.find((r) => r.alive && !r.emigrated && r.age >= 18)
  const scenes: Array<[string, string]> = [
    ['Primeiro conselho na praça', `Os colonos reuniram-se na praça e traçaram o plano de ${state.villageName}: primeiro água, depois luz, depois saúde — só então mercado e padaria. Os pedidos vão à Junta um a um, em dias seguidos.`],
    [!infra.water ? 'Acarretar água à mão' : 'Água a correr nas casas', !infra.water
      ? 'Sem rede de água, o dia começa a acarretar baldes. É o incómodo que mais pesa — e o primeiro pedido à Junta.'
      : 'Com a rede de água aprovada, as casas já têm água canalizada e a fonte da praça voltou a correr.'],
    [!infra.power ? 'Noites à luz de velas' : 'Primeiras luzes acesas', !infra.power
      ? 'Ao cair da noite a aldeia apaga-se: velas nas janelas e ruas às escuras. A eletricidade é o próximo serviço mínimo.'
      : 'As primeiras luzes acenderam nas casas e nos candeeiros da praça — a aldeia já se vê ao longe.'],
    [!infra.health ? 'Sem posto de saúde' : 'Posto de saúde aberto', !infra.health
      ? 'Qualquer febre obriga a sair da aldeia. Os colonos querem o posto de saúde antes de pensar em comércio.'
      : 'Com o posto de saúde aberto, os três serviços mínimos estão completos: água, luz e saúde.'],
    ['Terreno marcado para crescer', `Os colonos marcaram no terreno onde podem nascer as próximas casas e serviços de ${state.villageName}. Cada edifício novo nasce de um pedido à Junta.`],
    ['A aldeia ganha ritmo', `Já são ${pop} habitantes e a praça é o centro do dia: conversa, trabalho da terra e planos para o próximo serviço.`],
  ]
  const [title, text] = scenes[n]
  addDiaryEntry(state, {
    category: 'evolucao', title, text,
    residentIds: first ? [first.id] : [], locationId: 'praca',
  })
  if (first) {
    state.wallPosts ??= []
    state.wallPosts.unshift({
      id: `wall_founding_${state.clock.totalTicks}_${first.id}`,
      tick: state.clock.totalTicks, residentId: first.id, residentName: first.name,
      text: `${title} — ${text}`, mood: Math.round(first.mood), likes: 2, comments: [],
    })
    state.wallPosts = state.wallPosts.slice(0, 60)
  }
}

export function stepFounding(state: WorldState, newDay: boolean): void {
  const founding = state.villageProfile?.founding
  if (!founding || !newDay) return
  const infra = foundingInfrastructure(state)
  // Sem serviços mínimos a vida pesa — mas não colapsa: os colonos
  // acarretam água, vivem à luz de velas e tratam-se em casa enquanto
  // a Junta não aprova. Cada falta custa saúde/energia/ânimo e rende
  // menos na subsistência; aprovar água/luz/saúde acaba com a penalização.
  for (const r of state.residents) {
    if (!r.alive || r.emigrated) continue
    if (!infra.water) r.needs.saude = Math.max(0, r.needs.saude - 1.5)
    if (!infra.power) r.needs.energia = Math.max(0, r.needs.energia - 2)
    if (!infra.health) r.needs.saude = Math.max(0, r.needs.saude - (r.isSick ? 2 : 0.8))
    if (infra.missing.length) r.mood = Math.max(-100, r.mood - infra.missing.length * 0.7)
  }
  // Subsistência: quem ainda não tem serviço trabalha a terra/ofício em
  // casa e vende o excedente fora — economia inicial viável sem serviços,
  // mas rende menos sem água nem luz.
  const subsistence = 16 - (!infra.water ? 3 : 0) - (!infra.power ? 3 : 0)
  for (const r of state.residents) {
    if (r.alive && !r.emigrated && r.age >= 18 && !r.workplaceServiceId) {
      r.money = Math.round((r.money + subsistence) * 100) / 100
      r.needs.proposito = Math.min(100, r.needs.proposito + 4)
    }
  }
  earlyFoundingEvent(state, infra)
  const pop = state.residents.filter((r) => r.alive && !r.emigrated).length
  if (pop >= TARGET_POPULATION) return
  // Aldeias fundadas antes desta cadência: puxar a próxima chegada
  // inicial para daqui a no máximo 2 dias.
  if (founding.arrivals < EARLY_ARRIVAL_GAPS.length) {
    founding.nextArrivalTick = Math.min(founding.nextArrivalTick, state.clock.totalTicks + 24 * 2)
  }
  if (state.clock.totalTicks < founding.nextArrivalTick) return
  // A terceira família traz uma criança — é ela que um dia pede escola.
  if (arriveCouple(state, founding.arrivals === 2)) {
    founding.arrivals += 1
    founding.nextArrivalTick = state.clock.totalTicks + arrivalGapTicks(founding.arrivals)
  } else {
    founding.nextArrivalTick = state.clock.totalTicks + 24 // tenta amanhã, quando houver casa
  }
}

/** Serviço essencial em falta segundo a necessidade atual, ou null. */
export function foundingNeed(state: WorldState): { businessId: string; reason: string } | null {
  if (!isFoundingVillage(state)) return null
  const living = state.residents.filter((r) => r.alive && !r.emigrated)
  const pop = living.length
  const has = (id: string) => state.services.some((s) => s.id === id && !s.permanentlyClosed)
  const children = living.filter((r) => r.age >= 6 && r.age <= 12).length
  const sick = living.filter((r) => r.isSick).length
  const avgHunger = pop ? living.reduce((a, r) => a + r.needs.fome, 0) / pop : 100
  // 1) Sobrevivência e básicos: água, luz e saúde primeiro.
  if (!has('srv_agua')) return { businessId: 'srv_agua', reason: 'os colonos acarretam água e não há água potável canalizada — é o primeiro serviço mínimo da aldeia' }
  if (!has('srv_luz')) return { businessId: 'srv_luz', reason: 'as casas vivem à luz de velas e as ruas estão às escuras — falta eletricidade, o segundo serviço mínimo' }
  if (!has('srv_saude')) return { businessId: 'srv_saude', reason: sick >= 1 ? 'há habitantes doentes e nenhum posto de saúde — saúde é serviço mínimo, antes de mercado ou padaria' : 'sem posto de saúde, qualquer doença obriga a sair da aldeia — saúde é serviço mínimo, antes de mercado ou padaria' }
  // 2) Sustento local: mantimentos, quinta agrícola e pão.
  if (!has('srv_mercado') && pop >= 6) return { businessId: 'srv_mercado', reason: `já são ${pop} habitantes e não há onde comprar mantimentos sem sair da aldeia` }
  if (!has('srv_quinta') && pop >= 7) return { businessId: 'srv_quinta', reason: 'sem quinta agrícola não há cereais, farinha nem legumes produzidos na própria aldeia' }
  if (!has('srv_padaria') && (pop >= 7 || avgHunger < 45)) return { businessId: 'srv_padaria', reason: 'o pão faz falta todos os dias e ainda ninguém o coze na aldeia' }
  // 3) Abertura ao exterior: ligação rodoviária/autocarro antes de lazer, para desbloquear visitantes e Entreposto.
  if (!has('srv_autocarro') && pop >= 8) return { businessId: 'srv_autocarro', reason: 'sem estrada nem ligação regular de autocarro, a aldeia fica isolada, sem visitantes nem trocas comerciais no Entreposto' }
  // 4) Comunidade e qualidade de vida.
  if (!has('srv_escola') && children >= 1 && pop >= 9) return { businessId: 'srv_escola', reason: `há ${children} criança(s) em idade escolar sem escola na aldeia` }
  if (!has('srv_cafe') && pop >= 11) return { businessId: 'srv_cafe', reason: 'falta um ponto de convívio — a praça sozinha já não chega' }
  if (!has('srv_igreja') && pop >= 14) return { businessId: 'srv_igreja', reason: 'a comunidade pede um lugar para celebrações e despedidas' }
  if (!has('srv_grafica') && pop >= 16) return { businessId: 'srv_grafica', reason: 'há procura de impressão e cartazes na aldeia' }
  return null
}
