// Visitantes externos (v3): chegadas de comboio/barco, consequências e partidas.
// Visitantes são tempero, não a refeição: teto configurável e frequência sazonal.
import type { Resident, Visitor, VisitorKind, WorldState } from '../types/simulation'
import { getLifeStage } from '../agents/initialResidents'
import { addMemory } from '../agents/memory'
import { addDiaryEntry } from './diary'
import { chance, nextInt, pickOne, weightedPick } from './prng'
import { assignLodging, ensureVisitorLodging, stepLodgingNight } from './lodging'
import { nextResidentId } from './lifecycle'
import { eur } from '../format'
import { makeArrival } from './arrivals'

const FEMALE = ['Ana','Beatriz','Clara','Diana','Filipa','Helena','Joana','Leonor','Mariana','Sofia']
const MALE = ['André','Bruno','Diogo','Filipe','Gonçalo','Hugo','João','Miguel','Pedro','Rui']
const SURNAMES = ['Almeida','Costa','Ferreira','Lopes','Marques','Oliveira','Pereira','Ribeiro','Santos','Silva','Teixeira','Vieira']
const ORIGINS = ['Vale Verde','Porto Claro','Serra Branca','Ribeira Alta','Monte Azul','Vila do Rio','Pedra Clara','Campos do Sul','Baía Serena','Pinhal Novo']
const KIND_LABEL: Record<VisitorKind,string> = { parente:'parente', turista:'turista', circo:'artista de circo', feirante:'feirante', musico:'músico de rua', emigrante:'emigrante de férias', tecnico:'técnico', noivo:'noivo(a) de fora' }
export const visitorKindLabel = (k: VisitorKind) => KIND_LABEL[k]

function freqFactor(state: WorldState) {
  return state.config.visitorFrequency === 'raro' ? 0.45 : state.config.visitorFrequency === 'frequente' ? 1.8 : 1
}
function seasonFactor(state: WorldState) {
  const m = state.clock.month
  let f = m >= 6 && m <= 8 ? 1.9 : m === 12 || m === 5 ? 1.35 : m >= 11 || m <= 2 ? 0.55 : 1
  if (state.clock.activeHoliday) f *= 1.6
  if (state.weather.condition === 'temporal') f *= 0.35
  return f
}

export type VisitorTransport = Visitor['transport']

/**
 * Transporte que existe mesmo nesta aldeia: comboio só com estação,
 * barco só com cais de passageiros. Sem nenhum dos dois (aldeia de
 * colonos), quem vem chega de carrinha pela estrada até à praça —
 * nunca «de comboio» para uma estação que ainda não nasceu.
 * (Auditoria da madrugada, 24 dez: visitantes chegavam/partiam de
 * comboio e barco em aldeias sem estação nem cais, e passavam o dia
 * em praia/café/mercado inexistentes.)
 */
export function resolveVisitorTransport(state: WorldState, requested: 'comboio'|'barco'): VisitorTransport {
  if (requested === 'comboio' && state.locations.some((l) => l.id === 'estacao_comboio')) return 'comboio'
  if (requested === 'barco' && state.locations.some((l) => l.id === 'cais' && l.type === 'cais')) return 'barco'
  return 'carrinha'
}

export function visitorArrivalLocationId(transport: VisitorTransport): string {
  return transport === 'comboio' ? 'estacao_comboio' : transport === 'barco' ? 'cais' : 'praca'
}

export function spawnVisitor(state: WorldState, requestedTransport: 'comboio'|'barco', forcedKind?: VisitorKind): Visitor | null {
  const transport = resolveVisitorTransport(state, requestedTransport)
  if (state.visitors.length >= state.config.maxVisitors) return null
  const alive = state.residents.filter(r => r.alive && !r.emigrated && r.age >= 18)
  if (!alive.length) return null
  const month = state.clock.month
  const entries: { item: VisitorKind; weight: number }[] = [
    { item: 'parente', weight: 26 },
    { item: 'turista', weight: state.config.touristsEnabled ? (month >= 6 && month <= 8 ? 34 : 10) : 0 },
    { item: 'circo', weight: state.config.circusEnabled && transport !== 'barco' && !state.visitors.some(v=>v.kind==='circo') ? 4 : 0 },
    { item: 'feirante', weight: state.clock.day <= 7 ? 10 : 3 },
    { item: 'musico', weight: 6 },
    { item: 'emigrante', weight: month === 8 || month === 12 ? 22 : 3 },
    { item: 'tecnico', weight: 7 },
    { item: 'noivo', weight: 5 },
  ]
  const kind = forcedKind ?? weightedPick(state, entries)
  const gender = chance(state, 0.5) ? 'F' : 'M'
  const firstName = pickOne(state, gender === 'F' ? FEMALE : MALE)
  const host = kind === 'parente' || kind === 'emigrante' || kind === 'noivo' ? pickOne(state, alive) : null
  const lastName = host && kind === 'parente' ? host.lastName : pickOne(state, SURNAMES)
  const stayDays = kind === 'circo' ? nextInt(state,2,4) : kind === 'turista' ? nextInt(state,2,7) : kind === 'tecnico' ? nextInt(state,1,3) : nextInt(state,3,14)
  const arrivalLoc = visitorArrivalLocationId(transport)
  const loc = state.locations.find(l => l.id === arrivalLoc)
  state.counters.visitor += 1
  const visitor: Visitor = {
    id: `vis_${state.counters.visitor}`, name: `${firstName} ${lastName}`, firstName, lastName, gender,
    age: nextInt(state, kind==='turista'?18:22, 72), kind,
    origin: kind === 'emigrante' ? pickOne(state, ['Terras do Norte','Vales do Leste','Costa do Sul','Ilhas Claras']) : pickOne(state, ORIGINS),
    reason: kind==='parente' ? `visitar ${host?.name ?? 'a família'}` : kind==='circo' ? 'espetáculos na praça' : kind==='turista' ? (state.locations.some((l) => l.id === 'praia') ? 'férias e praia' : 'conhecer a aldeia') : kind==='emigrante' ? 'férias na terra' : kind==='tecnico' ? (state.services.some((sv) => !sv.permanentlyClosed) ? 'tratar de um serviço' : 'visitar a aldeia') : kind==='feirante' ? 'feira mensal' : kind==='musico' ? 'tocar na praça' : 'conhecer a família',
    transport, arrivalTick: state.clock.totalTicks, departureTick: state.clock.totalTicks + stayDays*24,
    hostResidentId: host?.id ?? null, lodgingLocationId: host?.homeId ?? 'praca',
    locationId: arrivalLoc, x: loc?.doorX ?? 30, y: loc?.doorY ?? 21,
    money: nextInt(state, 80, 600), spent: 0,
    temperament: pickOne(state, ['calmo','alegre','sociavel','reservado','impulsivo'] as const),
    status: 'presente', knownFace: chance(state, kind==='turista'?0.25:0.1), promiseToReturn: false,
  }
  state.visitors.push(visitor)
  assignLodging(state, visitor)
  const transportLabel = transport
  const title = kind === 'circo' ? '🎪 O circo chegou à praça!' : `${visitor.name} chegou de ${transportLabel}`
  addDiaryEntry(state, { category:'visitante', title,
    text: `${visitor.name}, ${KIND_LABEL[kind]} vindo de ${visitor.origin} de ${transportLabel}${transport === 'carrinha' ? ' pela estrada' : ''}, chegou a ${state.villageName} para ${visitor.reason}. ${visitor.lodgingStatus==='anfitriao' ? `Dorme em casa de ${host?.name ?? 'família'}.` : visitor.lodgingStatus==='hospedado' ? 'Ficou hospedado na pensão da aldeia.' : 'Não encontrou alojamento livre e pode partir mais cedo.'}`,
    residentIds: host ? [host.id] : [], locationId: kind==='circo' ? 'praca' : arrivalLoc, isMilestone: kind==='circo' })
  state.recentNews.unshift(title); state.recentNews = state.recentNews.slice(0,8)
  if (host) addMemory(state, host, { type:'familia', summary:`${visitor.name} chegou de ${visitor.origin} para ${visitor.reason}.`, importance:7, valence:6, locationId: arrivalLoc })
  return visitor
}

function spendAt(state: WorldState, v: Visitor, serviceType: string, amount: number) {
  const svc = state.services.find(s => s.type === serviceType && !s.permanentlyClosed)
  if (!svc || !svc.isOpen || v.money < amount) return
  const highSeason = state.clock.month >= 6 && state.clock.month <= 8
  const paid = Math.round(amount * (highSeason ? 1.15 : 1) * 100)/100
  v.money -= paid; v.spent += paid; svc.cash += paid; svc.dailyRevenue += paid; svc.totalCustomers += 1
  if (!svc.todayCustomerIds.includes(v.id)) svc.todayCustomerIds.push(v.id)
  state.todayCashCirculation += paid
}

function convertToResident(state: WorldState, v: Visitor, host: Resident | null) {
  const newId = nextResidentId(state)
  const home = host?.homeId ?? state.locations.find(l=>l.type==='casa')?.id ?? 'casa_1'
  const resident: Resident = {
    id:newId, name:v.name, firstName:v.firstName, lastName:v.lastName, gender:v.gender,
    age:v.age, birthMonth:state.clock.month, birthDay:state.clock.day, birthYear:state.clock.year-v.age,
    alive:true, emigrated:false, lifeStage:getLifeStage(v.age), profession: v.kind==='circo'?'artista':v.kind==='musico'?'músico':'a procurar trabalho',
    homeId:home, workplaceServiceId:null, money:Math.max(50,v.money), mood:78,
    personality:{abertura:65,conscienciosidade:55,extroversao:65,amabilidade:70,neuroticismo:35}, temperament:v.temperament,
    values:['comunidade'], likes:['mar'], fears:['solidão'], lifeGoal:'criar raízes na aldeia',
    needs:{fome:80,sono:80,energia:80,saude:90,dinheiro:60,socializacao:80,diversao:70,proposito:70},
    isSick:false,sicknessSeverity:0,sicknessTicksLeft:0,griefTicksLeft:0,pregnancy:null,parentIds:[],
    partnerId:null,isMarried:false,childIds:[],locationId:'praca',targetLocationId:'praca',x:v.x,y:v.y,currentPath:[],
    currentAction:'a instalar-se',statusIcon:'in_love',relationships:{},memories:[],knownRumorIds:[],workStreak:0,
    appearance:{skinTone:'#e2b48f',hairColor:'#3b2f2f',shirtColor:'#2f6f55',pantsColor:'#374151',hairStyle:v.gender==='F'?'comprido':'curto'},
    educationLevel:48,
    arrival: makeArrival(state, {
      kind:'visitante', tick:v.arrivalTick, origin:v.origin,
      transport:`de ${v.transport}, como ${KIND_LABEL[v.kind]}`,
      reason:`veio para ${v.reason} e decidiu ficar para sempre`,
      companionNames: host ? [host.name] : [],
      homeName: state.locations.find(l=>l.id===home)?.name,
    }),
  }
  const romance = v.kind === 'noivo' && host && !host.isMarried && !host.isClergy ? 45 : 0
  if (host) {
    resident.relationships[host.id] = { targetId:host.id, friendship:75, romance, rivalry:0, lastInteractionTick:state.clock.totalTicks }
    host.relationships[resident.id] = { targetId:resident.id, friendship:75, romance, rivalry:0, lastInteractionTick:state.clock.totalTicks }
  }
  for (const r of state.residents) delete r.relationships[v.id]
  state.residents.push(resident)
  const homeLoc = state.locations.find(l=>l.id===home)
  if (homeLoc && !(homeLoc.residentIds ?? []).includes(resident.id)) homeLoc.residentIds = [...(homeLoc.residentIds ?? []), resident.id]
  addDiaryEntry(state,{category:'visitante',title:`${v.name} ficou para sempre`,text:`${v.name}, que viera de ${v.origin} de ${v.transport} para ${v.reason}, apaixonou-se pela aldeia${host?` e por ${host.firstName}`:''} e tornou-se residente de ${state.villageName}.`,residentIds:host?[host.id,resident.id]:[resident.id],locationId:'praca',isMilestone:true})
}

/** Infraestruturas de acesso externo em falta para receber visitantes (comboio, autocarro/estrada ou barco). */
export function visitorAccessMissing(state: WorldState): string[] {
  const missing: string[] = []
  if (!state.locations.some((l) => l.id === 'estacao_comboio')) missing.push('Estação de Comboio')
  if (
    !state.locations.some((l) => l.id === 'paragem_autocarro') &&
    !state.services.some((s) => s.id === 'srv_autocarro' && !s.permanentlyClosed)
  ) {
    missing.push('Autocarro / Estrada')
  }
  if (!state.locations.some((l) => l.id === 'cais' && l.type === 'cais')) missing.push('Cais / Barco')
  return missing
}

export function hasVisitorAccess(state: WorldState): boolean {
  return visitorAccessMissing(state).length < 3
}

/** Avança visitantes uma hora: chegadas programadas, vida diária, partidas. */
export function stepVisitors(state: WorldState, _newDay: boolean): void {
  // Aldeia de colonos ainda pequena: sem turistas, só colonos a chegar.
  if (state.villageProfile?.founding && state.residents.filter((r) => r.alive && !r.emigrated).length < 10) return
  ensureVisitorLodging(state)
  stepLodgingNight(state)
  const hour = state.clock.hour
  const arrivals: { hour:number; transport:'comboio'|'barco'; base:number }[] = [
    {hour:9,transport:'comboio',base:0.16},{hour:15,transport:'comboio',base:0.12},
    {hour:11,transport:'barco',base:0.12},{hour:17,transport:'barco',base:0.10},
  ]
  if (hasVisitorAccess(state)) {
    for (const a of arrivals) {
      if (hour !== a.hour) continue
      if (state.weather.isSevereStorm) {
        const real = resolveVisitorTransport(state, a.transport)
        if (real !== 'carrinha' && chance(state,0.5)) addDiaryEntry(state,{category:'visitante',title:real==='barco'?'Barco cancelado pelo temporal':'Comboio atrasado pelo temporal',text:`O mau tempo perturbou as chegadas a ${state.villageName}.`,locationId:visitorArrivalLocationId(real)})
        continue
      }
      if (chance(state, Math.min(0.85, a.base * freqFactor(state) * seasonFactor(state)))) spawnVisitor(state, a.transport)
    }
  }

  for (const v of [...state.visitors]) {
    // destino diurno simples por tipo
    const wanted = hour >= 22 || hour < 7 ? v.lodgingLocationId
      : v.kind==='circo' ? 'praca' : v.kind==='turista' ? (state.weather.condition==='chuva'||state.weather.condition==='temporal'?'cafe':'praia')
      : v.kind==='feirante' ? 'mercado' : v.kind==='musico' ? 'praca' : v.kind==='tecnico' ? 'oficina_grafica' : (v.hostResidentId ? 'cafe' : 'praca')
    // Sem praia/café/mercado/oficina ainda, o visitante fica na praça
    // (ou onde dorme) — nunca num local que não existe no mapa.
    v.locationId = state.locations.some((l) => l.id === wanted) ? wanted
      : state.locations.some((l) => l.id === v.lodgingLocationId) ? v.lodgingLocationId : 'praca'
    const loc = state.locations.find(l=>l.id===v.locationId)
    if (loc) { v.x = loc.doorX; v.y = loc.doorY }

    if (hour === 10) spendAt(state, v, 'padaria', 3)
    if (hour === 13) spendAt(state, v, 'cafe', v.kind==='turista'?14:8)
    if (hour === 18) spendAt(state, v, 'mercado', 9)
    if (v.kind==='circo' && hour === 21) {
      const audience = state.residents.filter(r=>r.alive && !r.emigrated && r.age>=4)
      const takings = Math.min(180, audience.length * 6)
      v.money += takings; v.spent -= 0
      addDiaryEntry(state,{category:'visitante',title:'Espetáculo do circo na praça',text:`A tenda encheu-se: ${audience.length} moradores assistiram e as crianças ficaram fascinadas. Bilheteira: ${eur(takings)}.`,locationId:'praca'})
      for (const r of audience.slice(0,5)) addMemory(state,r,{type:'evento',summary:'Vi o espetáculo do circo na praça.',importance:6,valence:8,locationId:'praca'})
    }
    // conversa/memória com anfitrião ou residente próximo (1x/dia)
    if (hour === 16) {
      const host = v.hostResidentId ? state.residents.find(r=>r.id===v.hostResidentId) : pickOne(state, state.residents.filter(r=>r.alive&&!r.emigrated))
      if (host) {
        const rel = host.relationships[v.id] ?? { targetId:v.id, friendship:20, romance:0, rivalry:0, lastInteractionTick:0 }
        rel.friendship = Math.min(100, rel.friendship + (chance(state,0.85)?6:-8)); rel.lastInteractionTick = state.clock.totalTicks
        host.relationships[v.id] = rel
        addMemory(state,host,{type:'social',summary:`Conversei com ${v.name}, ${KIND_LABEL[v.kind]} de ${v.origin}; trouxe notícias de fora.`,importance:5,valence:rel.friendship>30?6:-3,locationId:v.locationId})
        if (chance(state,0.35)) { state.recentNews.unshift(`Notícias de ${v.origin} trazidas por ${v.firstName}`); state.recentNews=state.recentNews.slice(0,8) }
      }
    }
    if (state.clock.totalTicks >= v.departureTick) {
      state.visitors = state.visitors.filter(x=>x.id!==v.id)
      const host = v.hostResidentId ? state.residents.find(r=>r.id===v.hostResidentId) ?? null : null
      const baseStay = v.kind==='noivo'?0.12:v.kind==='parente'?0.02:v.kind==='musico'?0.03:v.kind==='circo'?0.01:0.008
      // Aldeia cheia absorve menos gente nova (habitação/escala): 14->55 em 2 anos era absurdo
      const livingPop = state.residents.filter(r=>r.alive&&!r.emigrated).length
      const stayChance = baseStay * Math.min(1, Math.max(0.12, 26 / Math.max(1, livingPop)))
      if (chance(state, stayChance)) { convertToResident(state,v,host); continue }
      for (const r of state.residents) delete r.relationships[v.id]
      v.promiseToReturn = chance(state,0.55)
      addDiaryEntry(state,{category:'visitante',title:`${v.name} partiu de ${v.transport}`,
        text:`${v.name} regressou a ${v.origin} depois de gastar ${eur(v.spent)} nos serviços locais${(v.lodgingPaid??0)>0?` (inclui ${eur(v.lodgingPaid??0)} de alojamento)`:''}.${v.lodgingStatus==='sem_cama'?' Partiu desiludido por não ter encontrado cama na aldeia.':v.promiseToReturn?' Prometeu voltar — e deixou uma carta de agradecimento.':' A aldeia ficou um pouco mais vazia.'}`,
        residentIds:host?[host.id]:[],locationId:visitorArrivalLocationId(v.transport)})
      if (host) addMemory(state,host,{type:'social',summary:`${v.name} partiu para ${v.origin}${v.promiseToReturn?' e prometeu voltar':''}.`,importance:6,valence:-2})
    }
  }
}
