// Fundação por colonos: aldeia nova começa com 2 casais, praça e 2 casas.
// Colonos chegam ao longo das semanas; serviços nascem por necessidade
// através de pedidos à Junta (decisions.ts). Aldeias existentes não têm
// villageProfile.founding, logo nunca são tocadas por este módulo.
import type { WorldState } from '../types/simulation'
import { addCustomResident } from './lifecycle'
import { addDiaryEntry } from './diary'
import { pickOne } from './prng'
import { RANDOM_NAMES_F, RANDOM_NAMES_M, RANDOM_TEMPERAMENTS } from './randomResidents'

const SURNAMES = ['Almeida','Barbosa','Cardoso','Costa','Dias','Freitas','Gomes','Lopes','Marques','Martins','Moreira','Nogueira','Pinto','Ribeiro','Rocha','Santos','Silva','Teixeira','Vieira']
const ARRIVAL_GAP_TICKS = 24 * 7 // um casal/família por semana simulada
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
  const mk = (gender: 'F' | 'M', age: number, profession: string) => addCustomResident(state, {
    firstName: unusedName(state, gender), lastName: surname, gender, age,
    profession, homeId: home.id, workplaceServiceId: null,
    temperament: pickOne(state, RANDOM_TEMPERAMENTS),
    lifeGoal: `Ajudar ${state.villageName} a crescer desde o início`,
  })
  const a = mk('M', 26 + Math.floor(Math.abs(state.rngState) % 14), 'Colono')
  const b = mk('F', 25 + Math.floor(Math.abs(state.rngState >> 3) % 14), 'Colona')
  a.partnerId = b.id; b.partnerId = a.id; a.isMarried = true; b.isMarried = true
  a.money = 900; b.money = 900
  if (withChild) {
    const child = mk(pickOne(state, ['F', 'M'] as const), 7, 'Estudante')
    child.parentIds = [a.id, b.id]; a.childIds.push(child.id); b.childIds.push(child.id)
    child.money = 20
  }
  addDiaryEntry(state, {
    category: 'evolucao',
    title: `Novos colonos: ${a.firstName} e ${b.firstName} ${surname}`,
    text: `${a.name} e ${b.name}${withChild ? ' chegaram com o filho' : ''} para ajudar a fundar ${state.villageName}. Instalaram-se em ${home.name}; agora são ${state.residents.filter((r) => r.alive && !r.emigrated).length} habitantes.`,
    residentIds: [a.id, b.id], locationId: home.id, isMilestone: true,
  })
  return true
}

export function stepFounding(state: WorldState, newDay: boolean): void {
  const founding = state.villageProfile?.founding
  if (!founding || !newDay) return
  // Subsistência: quem ainda não tem serviço trabalha a terra/ofício em
  // casa e vende o excedente fora — economia inicial viável sem serviços.
  for (const r of state.residents) {
    if (r.alive && !r.emigrated && r.age >= 18 && !r.workplaceServiceId) {
      r.money = Math.round((r.money + 16) * 100) / 100
      r.needs.proposito = Math.min(100, r.needs.proposito + 4)
    }
  }
  const pop = state.residents.filter((r) => r.alive && !r.emigrated).length
  if (pop >= TARGET_POPULATION) return
  if (state.clock.totalTicks < founding.nextArrivalTick) return
  // A terceira família traz uma criança — é ela que um dia pede escola.
  if (arriveCouple(state, founding.arrivals === 2)) {
    founding.arrivals += 1
    founding.nextArrivalTick = state.clock.totalTicks + ARRIVAL_GAP_TICKS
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
  if (!has('srv_mercado') && pop >= 6) return { businessId: 'srv_mercado', reason: `já são ${pop} habitantes e não há onde comprar mantimentos sem sair da aldeia` }
  if (!has('srv_padaria') && (pop >= 8 || avgHunger < 45)) return { businessId: 'srv_padaria', reason: 'o pão faz falta todos os dias e ainda ninguém o coze na aldeia' }
  if (!has('srv_cafe') && pop >= 10) return { businessId: 'srv_cafe', reason: 'falta um ponto de convívio — a praça sozinha já não chega' }
  if (!has('srv_saude') && (pop >= 12 || sick >= 2)) return { businessId: 'srv_saude', reason: sick >= 2 ? 'há habitantes doentes e nenhum posto médico' : 'a aldeia cresceu e precisa de cuidados de saúde perto' }
  if (!has('srv_escola') && children >= 1 && pop >= 10) return { businessId: 'srv_escola', reason: `há ${children} criança(s) em idade escolar sem escola na aldeia` }
  if (!has('srv_igreja') && pop >= 14) return { businessId: 'srv_igreja', reason: 'a comunidade pede um lugar para celebrações e despedidas' }
  if (!has('srv_autocarro') && pop >= 14) return { businessId: 'srv_autocarro', reason: 'ligação regular à cidade faz falta a quem cá vive' }
  if (!has('srv_grafica') && pop >= 16) return { businessId: 'srv_grafica', reason: 'há procura de impressão e cartazes na aldeia' }
  return null
}
