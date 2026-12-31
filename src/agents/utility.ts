// Motor de necessidades e decisão por utilidade ponderada (rotinas + personalidade + tempo + memórias)

import type { Location, Resident, Service, StatusIcon, WorldState } from '../types/simulation'
import { clamp, weightedPick } from '../engine/prng'
import { findPath } from '../world/locations'
import { locationMemoryBiasMap } from './memory'
import { updateMoodFromState } from './personality'
import { adBoostFactor } from '../engine/billboards'
import { isStudent } from '../engine/education'
import { isPracaFestivalActive, pracaFestivalTitle } from '../engine/festival'

interface ActionCandidate {
  locationId: string
  action: string
  icon: StatusIcon
  weight: number
}

/** Atualiza o decaimento/recuperação horária das 8 necessidades do residente */
export function updateNeeds(resident: Resident, state: WorldState): void {
  const n = resident.needs
  const ageFactor = resident.lifeStage === 'idoso' ? 1.25 : resident.lifeStage === 'crianca' ? 1.15 : 1.0
  const isSleeping = resident.statusIcon === 'sleeping'

  if (isSleeping) {
    n.sono = clamp(n.sono + 13.5, 0, 100)
    n.energia = clamp(n.energia + 11.5, 0, 100)
    n.fome = clamp(n.fome - 2.0, 0, 100)
  } else {
    n.sono = clamp(n.sono - 4.4 * ageFactor, 0, 100)
    n.energia = clamp(n.energia - 3.6 * ageFactor, 0, 100)
    n.fome = clamp(n.fome - 5.2, 0, 100)
  }

  // Necessidade financeira percebida depende diretamente do saldo real (€)
  n.dinheiro = clamp(Math.round(resident.money / 24), 0, 100)

  // Socialização, diversão e propósito variam com atividade atual
  if (resident.locationId === 'cafe' || resident.locationId === 'praca' || resident.locationId === 'praia') {
    n.socializacao = clamp(n.socializacao + 5.5, 0, 100)
    n.diversao = clamp(n.diversao + 6.5, 0, 100)
  } else {
    n.socializacao = clamp(n.socializacao - (resident.personality.extroversao > 60 ? 3.5 : 1.8), 0, 100)
    n.diversao = clamp(n.diversao - 2.8, 0, 100)
  }

  if (resident.statusIcon === 'working' || resident.statusIcon === 'fishing' || resident.statusIcon === 'studying') {
    n.proposito = clamp(n.proposito + 6, 0, 100)
    n.energia = clamp(n.energia - 1.6, 0, 100)
  } else if (resident.statusIcon === 'praying') {
    n.proposito = clamp(n.proposito + 7, 0, 100)
  } else {
    n.proposito = clamp(n.proposito - 1.4, 0, 100)
  }

  // Recuperação leve ao comer
  if (resident.statusIcon === 'eating') {
    n.fome = clamp(n.fome + 28, 0, 100)
    n.energia = clamp(n.energia + 6, 0, 100)
  }

  // Saúde depende de doença e idade
  if (resident.isSick) {
    n.saude = clamp(n.saude - (1.8 + resident.sicknessSeverity * 0.4), 5, 100)
  } else {
    const recovery = resident.locationId === 'centro_saude' ? 12 : isSleeping ? 3.5 : 1.5
    // Aldeia de colonos sem serviços mínimos: a saúde não recupera por
    // inteiro — sem água potável nem posto de saúde há um teto real.
    const founding = Boolean(state.villageProfile?.founding)
    const hasSvc = (id: string) => state.services.some((s) => s.id === id && !s.permanentlyClosed)
    const infraCap = founding ? (hasSvc('srv_agua') ? 0 : 18) + (hasSvc('srv_saude') ? 0 : 8) : 0
    const maxHealth = (resident.age >= 75 ? 80 : 100) - infraCap
    n.saude = clamp(n.saude + recovery, 10, maxHealth)
    // Sem eletricidade, as noites rendem menos: energia com teto.
    if (founding && !hasSvc('srv_luz')) n.energia = Math.min(n.energia, 85)
  }

  if (resident.griefTicksLeft > 0) {
    resident.griefTicksLeft -= 1
    n.diversao = clamp(n.diversao - 1.5, 0, 100)
  }

  updateMoodFromState(resident, state.weather.moodDelta)
}

/** Verifica se um serviço está aberto neste instante */
function isServiceAvailable(services: Service[], serviceId: string | null): boolean {
  if (!serviceId) return false
  const srv = services.find((s) => s.id === serviceId)
  return Boolean(srv && srv.isOpen && !srv.permanentlyClosed)
}

/** Verifica se um residente deve estar a trabalhar nesta hora */
function isWorkHourFor(resident: Resident, state: WorldState): boolean {
  if (!resident.workplaceServiceId) return false
  if (resident.lifeStage === 'bebe') return false
  const srv = state.services.find((s) => s.id === resident.workplaceServiceId)
  if (!srv || srv.permanentlyClosed) return false
  if (!srv.openDays.includes(state.clock.weekday)) return false
  // Estudantes (básico e secundário/profissional) têm horário letivo
  if (isStudent(resident)) {
    return state.clock.hour >= srv.openHour && state.clock.hour < srv.closeHour
  }
  // Mesmo se temporariamente fechado por causa do dono doente, quem trabalha lá deve saber
  return state.clock.hour >= srv.openHour && state.clock.hour < srv.closeHour
}

/** Escolhe a próxima ação e destino do residente através de utilidade ponderada */
export function decideNextAction(resident: Resident, state: WorldState): void {
  if (!resident.alive || resident.emigrated) return

  const { clock, weather, services, locations } = state
  const hour = clock.hour
  const n = resident.needs
  const p = resident.personality
  const isNight = hour >= 22 || hour < 6
  const isMorning = hour >= 6 && hour < 10
  const isLunch = hour >= 12 && hour < 14
  const isDinner = hour >= 19 && hour < 21
  const isSundayMorning = clock.weekday === 0 && hour >= 9 && hour < 12

  // Bebés ficam sempre em casa
  if (resident.lifeStage === 'bebe') {
    setDestination(resident, state, resident.homeId, 'A descansar no berço', 'sleeping')
    return
  }

  // Doente grave procura o Centro de Saúde (se aberto) ou fica de cama em casa
  if (resident.isSick && resident.sicknessSeverity >= 2) {
    if (isServiceAvailable(services, 'srv_saude') && hour >= 9 && hour < 18) {
      setDestination(resident, state, 'centro_saude', 'Em consulta no Centro de Saúde', 'sick')
      return
    }
    setDestination(resident, state, resident.homeId, 'De cama a recuperar da doença', 'sick')
    return
  }

  // Noite a sério (22h–06h): toda a gente em casa a dormir — sem rua,
  // sem café, sem conversa. Exceção: doença grave tratada acima.
  if (isNight) {
    setDestination(resident, state, resident.homeId, 'A dormir em casa', 'sleeping')
    return
  }

  // Missa ao domingo de manhã
  if (isSundayMorning && isServiceAvailable(services, 'srv_igreja') && (p.amabilidade > 60 || resident.age >= 55 || resident.id === 'res_12')) {
    setDestination(resident, state, 'igreja', 'Na missa dominical', 'praying')
    return
  }

  // Construção da lista de opções com pesos dinâmicos
  const candidates: ActionCandidate[] = []
  const memoryBias = locationMemoryBiasMap(resident)
  const biasFor = (loc: string) => memoryBias.get(loc) ?? 0

  // 1. Casa / Dormir
  const sleepNeed = 100 - n.sono
  const homeWeight =
    (isNight ? 130 : 12) +
    sleepNeed * 1.4 +
    (100 - n.energia) * 0.6 +
    (weather.isSevereStorm ? 55 : weather.condition === 'chuva' ? 20 : 0) +
    (resident.griefTicksLeft > 0 ? 28 : 0) +
    biasFor(resident.homeId)

  candidates.push({
    locationId: resident.homeId,
    action: isNight || n.sono < 45 ? 'A dormir em casa' : 'A descansar em casa',
    icon: isNight || n.sono < 45 ? 'sleeping' : 'none',
    weight: Math.max(5, homeWeight),
  })

  // 2. Trabalho / Escola (conscienciosidade aumenta assiduidade)
  if (!resident.isSick && isWorkHourFor(resident, state) && resident.workplaceServiceId) {
    const srv = services.find((s) => s.id === resident.workplaceServiceId)!
    const isFisherman = srv.type === 'pesca'
    const studentHere = isStudent(resident) && srv.type === 'escola'
    const isOwner = srv.ownerId === resident.id
    // Só crianças frequentam a escola como alunos; adultos só lá
    // entram a trabalhar (professor/dono/funcionário da escola).
    const isSchoolStaff = srv.type === 'escola' && (isOwner || srv.employeeIds.includes(resident.id) || /professor/i.test(resident.profession))
    const schoolBlocked = srv.type === 'escola' && !studentHere && !isSchoolStaff
    // Se o serviço não estiver de greve e (for o próprio dono ou funcionário de serviço aberto)
    const blockedByStorm = isFisherman && weather.isSevereStorm
    if (!schoolBlocked && !blockedByStorm && (isOwner || srv.isOpen || srv.type === 'escola' || srv.type === 'autocarro')) {
      const workWeight =
        95 +
        p.conscienciosidade * 0.55 +
        (100 - n.dinheiro) * 0.45 +
        (clock.activeHoliday && !clock.holidayPostponed && !['srv_cafe', 'srv_pesca', 'srv_igreja'].includes(srv.id) ? -60 : 0)
      const label = studentHere
        ? resident.education?.stage === 'basico'
          ? 'Nas aulas do ensino básico'
          : `Nas aulas — ${resident.education?.courseName ?? 'ensino secundário'}`
        : isStudent(resident)
          ? 'Em estágio do curso'
        : isSchoolStaff
          ? 'A dar aulas na escola'
        : isFisherman
          ? 'A pescar no mar'
          : srv.type === 'autocarro' && !isOwner
            ? 'Em trabalho na cidade'
            : `A trabalhar em ${srv.name}`
      candidates.push({
        locationId: srv.locationId,
        action: label,
        icon: studentHere || isStudent(resident) ? 'studying' : isFisherman ? 'fishing' : srv.type === 'autocarro' ? 'traveling' : 'working',
        weight: Math.max(10, workWeight),
      })
    }
  }

  // 2a. Estudar em casa: aluno numa aldeia ainda sem escola não
  // frequenta um edifício fantasma — estuda em casa em horário letivo.
  if (isStudent(resident) && !services.some((sv) => sv.id === 'srv_escola' && !sv.permanentlyClosed)
    && clock.weekday >= 1 && clock.weekday <= 5 && hour >= 9 && hour < 17) {
    candidates.push({
      locationId: resident.homeId,
      action: 'A estudar em casa (a aldeia ainda não tem escola)',
      icon: 'studying',
      weight: 85,
    })
  }

  // 2b. Comer em casa (despensa/alimentos da aldeia) quando não há café/padaria abertos
  // ou quando a fome aperta (evita fome com o inventário da aldeia cheio de frutas/legumes)
  const hasFoodInVillage = services.some(
    (s) =>
      !s.permanentlyClosed &&
      ((s.stock.mantimentos?.quantity ?? 0) > 0 ||
        (s.stock.vegetais?.quantity ?? 0) > 0 ||
        (s.stock.frutas?.quantity ?? 0) > 0 ||
        (s.stock.leite?.quantity ?? 0) > 0 ||
        (s.stock.ovos?.quantity ?? 0) > 0 ||
        (s.stock.pao?.quantity ?? 0) > 0 ||
        (s.stock.peixe?.quantity ?? 0) > 0),
  )
  const noEateryOpen = !isServiceAvailable(services, 'srv_padaria') && !isServiceAvailable(services, 'srv_cafe')
  if ((100 - n.fome) > 35 && (noEateryOpen || n.fome < 40 || hasFoodInVillage)) {
    const hungerUrgencyHome = 100 - n.fome
    candidates.push({
      locationId: resident.homeId,
      action: 'A cozinhar e comer em casa',
      icon: 'eating',
      weight: (n.fome < 35 ? 65 : 30) + hungerUrgencyHome * (n.fome < 35 ? 1.4 : 0.9),
    })
  }

  // 3. Comer / Padaria / Café
  const hungerUrgency = 100 - n.fome
  if (isServiceAvailable(services, 'srv_cafe') && (isLunch || isDinner || hungerUrgency > 32 || weather.cafeBonus > 15)) {
    const cafeWeight =
      18 +
      hungerUrgency * 0.9 +
      (100 - n.socializacao) * (0.4 + p.extroversao / 220) +
      weather.cafeBonus +
      (isLunch || isDinner ? 35 : 0) +
      biasFor('cafe')
    candidates.push({
      locationId: 'cafe',
      action: hungerUrgency > 45 ? 'A almoçar/lanchar no café' : 'A pôr a conversa em dia no café',
      icon: hungerUrgency > 45 ? 'eating' : 'socializing',
      weight: Math.max(4, cafeWeight * adBoostFactor(state,'srv_cafe')),
    })
  }

  if (isServiceAvailable(services, 'srv_padaria') && (isMorning || hungerUrgency > 40)) {
    candidates.push({
      locationId: 'padaria',
      action: 'A comprar pão quente',
      icon: 'eating',
      weight: Math.max(4, (20 + hungerUrgency * 0.75 + (isMorning ? 35 : 0)) * adBoostFactor(state,'srv_padaria')),
    })
  }

  // 4. Mercado (compras diárias)
  if (isServiceAvailable(services, 'srv_mercado') && hour >= 8 && hour < 19) {
    candidates.push({
      locationId: 'mercado',
      action: 'A fazer compras no mercado',
      icon: 'none',
      weight: Math.max(3, (12 + hungerUrgency * 0.55 + (resident.money > 40 ? 12 : -8)) * adBoostFactor(state,'srv_mercado')),
    })
  }

  // 5. Praia / Passeio Marítimo (muito sensível à meteorologia!)
  if (hour >= 8 && hour < 21 && !isNight && weather.condition !== 'chuva' && weather.condition !== 'temporal') {
    const beachWeight =
      22 +
      (100 - n.diversao) * 0.65 -
      weather.beachPenalty +
      (clock.season === 'verao' ? 28 : 0) +
      (resident.likes.some((l) => l.toLowerCase().includes('praia') || l.toLowerCase().includes('mar')) ? 18 : 0) +
      biasFor('praia')
    if (beachWeight > 4) {
      candidates.push({
        locationId: 'praia',
        action: (weather.condition === 'sol' || weather.condition === 'onda_calor') && weather.temperature >= 22 ? 'A aproveitar o sol na praia' : 'A passear junto ao mar',
        icon: 'none',
        weight: beachWeight,
      })
    }
  }

  // 6. Praça / Jardim (convívio e festas da aldeia)
  // As festas da aldeia são na Praça: feriado ou festa popular ativa
  // puxa toda a gente para lá (não para a praia/café/casa).
  const festaNaPraca = isPracaFestivalActive(state)
  if (hour >= 9 && hour < 22 && !weather.isSevereStorm) {
    const holidayBoost = festaNaPraca ? 240 : 0
    const plazaWeight =
      18 +
      (100 - n.socializacao) * 0.45 +
      p.extroversao * 0.25 +
      holidayBoost -
      (weather.condition === 'chuva' ? 28 : 0) +
      biasFor('praca')
    candidates.push({
      locationId: 'praca',
      action: holidayBoost > 0 ? `A festejar ${pracaFestivalTitle(state) ?? 'a festa popular'} na Praça da Aldeia` : weather.condition === 'chuva' ? 'De passagem pela praça, a fugir da chuva' : 'A apanhar ar na praça',
      icon: 'socializing',
      weight: Math.max(3, plazaWeight),
    })
  }

  // 6b. Horta comunitária (lote afastado): cuidar das leiras de dia
  if (locations.some((l) => l.id === 'horta_comunitaria')
    && hour >= 8 && hour < 19 && !weather.isSevereStorm && resident.age >= 10) {
    const gardenWeight = 10
      + (100 - n.fome) * 0.25
      + (resident.likes.some((l) => /horta|campo|natureza|jardim/i.test(l)) ? 16 : 0)
      + (/agricultor|horta|campo|colono/i.test(resident.profession) ? 12 : 0)
      + biasFor('horta_comunitaria')
    candidates.push({
      locationId: 'horta_comunitaria',
      action: 'A cuidar da horta comunitária',
      icon: 'working',
      weight: Math.max(3, gardenWeight),
    })
  }

  // 7. Igreja (conforto espiritual / luto)
  if (isServiceAvailable(services, 'srv_igreja') && (resident.griefTicksLeft > 0 || resident.age >= 65) && hour >= 9 && hour < 19) {
    candidates.push({
      locationId: 'igreja',
      action: resident.griefTicksLeft > 0 ? 'A rezar pelos que partiram' : 'Em recolhimento na igreja',
      icon: resident.griefTicksLeft > 0 ? 'grieving' : 'praying',
      weight: resident.griefTicksLeft > 0 ? 55 : 16,
    })
  }

  // 8. Cemitério durante luto
  if (resident.griefTicksLeft > 0 && hour >= 10 && hour < 18 && !weather.isSevereStorm) {
    candidates.push({
      locationId: 'cemiterio',
      action: 'A prestar homenagem no cemitério',
      icon: 'grieving',
      weight: 42,
    })
  }

  // 9. Paragem de autocarro (ida a Gaia para compras ou lazer)
  if (isServiceAvailable(services, 'srv_autocarro') && hour >= 9 && hour < 19 && resident.money > 150 && resident.age >= 16) {
    candidates.push({
      locationId: 'paragem_autocarro',
      action: 'A apanhar o autocarro para a cidade',
      icon: 'traveling',
      weight: 6 + (p.abertura > 68 ? 10 : 0),
    })
  }

  // B: pontuação por traços — distância, preço, lotação, novidade e medo
  for (const c of candidates) c.weight = Math.max(1, c.weight * traitScoreFactor(resident, state, c.locationId))
  const valid = candidates.filter((c) => locations.some((l) => l.id === c.locationId))
  const chosen = weightedPick(state, valid.map((c) => ({ item: c, weight: c.weight })))

  // Sobrescrever ícone com apaixonado se estiver perto do parceiro ou feliz no romance
  let finalIcon = chosen.icon
  if (resident.partnerId && finalIcon === 'none' && resident.mood > 35 && !isNight) {
    const partner = state.residents.find((r) => r.id === resident.partnerId && r.alive)
    if (partner && partner.locationId === chosen.locationId) {
      finalIcon = 'in_love'
    }
  }

  setDestination(resident, state, chosen.locationId, chosen.action, finalIcon)
}

/** Define destino, recalcula caminho BFS e atualiza o ícone de estado */
export function setDestination(
  resident: Resident,
  state: WorldState,
  locationId: string,
  action: string,
  icon: StatusIcon
): void {
  const targetLoc: Location | undefined = state.locations.find((l) => l.id === locationId)
  if (!targetLoc) return

  if (resident.locationId !== locationId || resident.targetLocationId !== locationId) {
    const path = findPath(state.locations, state.edges, resident.locationId, locationId)
    resident.currentPath = path
    resident.targetLocationId = locationId
    resident.locationId = locationId
    // Pequeno desvio orgânico para os residentes não ficarem sobrepostos no mesmo pixel
    const offsetX = ((hashString(resident.id) % 5) - 2) * 0.45
    const offsetY = ((hashString(resident.id + '_y') % 5) - 2) * 0.45
    resident.x = targetLoc.doorX + offsetX
    resident.y = targetLoc.doorY + offsetY
  }

  resident.currentAction = action
  resident.statusIcon = icon
}

function hashString(str: string): number {
  let h = 0
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) | 0
  }
  return Math.abs(h)
}

/** Fator multiplicativo por personalidade (PixelVille): perto/barato/novo atrai conforme traços. */
export function traitScoreFactor(resident:Resident,state:WorldState,locationId:string):number{
  const loc=state.locations.find(l=>l.id===locationId); if(!loc) return 1
  const here=state.locations.find(l=>l.id===resident.locationId)
  const dist=here?Math.hypot(loc.doorX-here.doorX,loc.doorY-here.doorY):0
  const p=resident.personality
  let f=1
  f-=Math.min(0.45,dist/220)*(1.25-p.abertura/160) // longe penaliza, abertura atenua
  const srv=state.services.find(s=>s.locationId===locationId)
  if(srv){ const price=srv.serviceFee||0; const thrift=(p.conscienciosidade/100)*(resident.money<250?1.4:0.7); f-=Math.min(0.4,price/60)*thrift }
  const crowd=state.residents.filter(r=>r.alive&&r.locationId===locationId&&r.id!==resident.id).length
  f+=Math.min(0.35,crowd*0.06)*((p.extroversao-50)/50) // extrovertido procura gente, reservado evita
  const visited=resident.memories.some(m=>m.locationId===locationId)
  if(!visited) f+=(p.abertura-45)/220 // novidade atrai quem é aberto
  const bad=resident.memories.filter(m=>m.locationId===locationId&&m.valence<0).reduce((a,m)=>a-m.valence,0)
  f-=Math.min(0.4,bad/40)*(0.5+p.neuroticismo/100) // medo/memória má
  const essential=locationId===resident.homeId||state.services.find(s=>s.id===resident.workplaceServiceId)?.locationId===locationId
  return essential?1+(f-1)*0.35:Math.max(0.3,Math.min(1.8,f))
}
