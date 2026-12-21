// Ciclo de vida completo: aniversários, doenças, gravidez, nascimento, crescimento, profissão, reforma, morte, luto e herança

import type { Resident, WorldState } from '../types/simulation'
import { getLifeStage } from '../agents/initialResidents'
import { addMemory } from '../agents/memory'
import { applyAgingPersonalityDrift, driftPersonality, shiftMood } from '../agents/personality'
import { adjustRelationship } from '../agents/relationships'
import { addDiaryEntry } from './diary'
import { chance, nextInt, pickOne } from './prng'

const FEMALE_NAMES = [
  'Matilde', 'Leonor', 'Carolina', 'Clara', 'Margarida', 'Alice', 'Joana', 'Marta', 'Diana', 'Catarina', 'Laura', 'Rita',
]
const MALE_NAMES = [
  'Francisco', 'Afonso', 'Tomás', 'Miguel', 'Guilherme', 'Martim', 'Pedro', 'Rafael', 'Gonçalo', 'Diogo', 'João', 'Henrique',
]
const HAIR_COLORS = ['#2d1f18', '#4a321f', '#6d3f22', '#8d5524', '#3b2f2f', '#543525']
const SKIN_TONES = ['#f0cbb0', '#e7be9c', '#dfb08a', '#d9a47e']
const SHIRT_COLORS = ['#2563a6', '#c96f3a', '#2f6f55', '#b54c3b', '#e0a938', '#486581', '#c26e75']

/** Executa a lógica horária e diária de saúde, envelhecimento, natalidade e mortalidade */
export function stepLifecycle(state: WorldState, newDay: boolean, newMonth: boolean): void {
  const { clock, weather } = state

  // 1. Saúde e doenças (avaliação horária)
  for (const r of state.residents) {
    if (!r.alive || r.emigrated) continue

    if (r.isSick) {
      r.sicknessTicksLeft -= 1
      if (r.sicknessTicksLeft <= 0) {
        r.isSick = false
        r.sicknessSeverity = 0
        shiftMood(r, 10)
        addMemory(state, r, {
          type: 'doenca',
          summary: 'Recuperei da doença e voltei à vida normal.',
          importance: 5,
          valence: 5,
          locationId: r.homeId,
        })
      } else if (r.age >= 72 && r.sicknessSeverity >= 3 && chance(state, 0.0025)) {
        // Risco raro de complicação grave em idosos
        handleDeath(state, r, 'complicações de saúde')
        continue
      }
    } else {
      const ageRisk = r.age >= 70 ? 2.6 : r.age >= 55 ? 1.4 : r.lifeStage === 'bebe' ? 1.2 : 0.8
      const p = state.config.illnessProbability * weather.illnessRiskMultiplier * ageRisk
      if (chance(state, p)) {
        r.isSick = true
        r.sicknessSeverity = nextInt(state, 1, r.age >= 68 ? 3 : 2)
        r.sicknessTicksLeft = nextInt(state, 18, 48)
        shiftMood(r, -12)
        addMemory(state, r, {
          type: 'doenca',
          summary: 'Fiquei doente e tive de abrandar o ritmo.',
          importance: 5,
          valence: -5,
          locationId: r.homeId,
        })
        addDiaryEntry(state, {
          category: 'saude',
          title: `${r.firstName} adoeceu`,
          text: `${r.name} não se sentiu bem e precisa de descanso ou visita ao Centro de Saúde.`,
          residentIds: [r.id],
          locationId: r.homeId,
        })
      }
    }
  }

  // 2. Eventos diários: aniversários, mortalidade natural por velhice
  if (newDay) {
    for (const r of [...state.residents]) {
      if (!r.alive || r.emigrated) continue

      if (r.birthMonth === clock.month && r.birthDay === clock.day) {
        handleBirthday(state, r)
        if (!r.alive) continue
      }

      // Mortalidade natural gradual a partir dos 78 anos
      if (r.age >= 78) {
        const yearlyProb = r.age >= 92 ? 0.35 : r.age >= 85 ? 0.16 : 0.06
        if (chance(state, yearlyProb / 365)) {
          handleDeath(state, r, 'causas naturais')
        }
      }
    }
  }

  // 3. Eventos mensais: gravidez e nascimentos
  if (newMonth) {
    handlePregnanciesAndBirths(state)
  }
}

/** Processa aniversário, mudanças de fase de vida, escolha de emprego e reforma */
function handleBirthday(state: WorldState, r: Resident): void {
  const prevStage = r.lifeStage
  r.age += 1
  r.lifeStage = getLifeStage(r.age)
  applyAgingPersonalityDrift(r, state.config.traitDriftRate)
  shiftMood(r, 12)

  // Transição para a escola (aos 6 anos)
  if (r.age === 6 && !r.workplaceServiceId) {
    r.workplaceServiceId = 'srv_escola'
    r.profession = 'Estudante'
    addDiaryEntry(state, {
      category: 'evolucao',
      title: `${r.firstName} entrou na Escola Básica`,
      text: `${r.name} começou a frequentar as aulas com o Prof. Carlos.`,
      residentIds: [r.id],
      locationId: 'escola',
      isMilestone: true,
    })
  }

  // Transição de jovem/estudante para adulto trabalhador (aos 19 anos)
  if (prevStage !== 'adulto' && r.lifeStage === 'adulto' && r.profession === 'Estudante') {
    assignAdultCareer(state, r)
  }

  // Reforma aos 66 anos (exceto o Padre Joaquim se continuar ativo até aos 75)
  if (r.age === 66 && r.workplaceServiceId && r.workplaceServiceId !== 'srv_igreja') {
    const srv = state.services.find((s) => s.id === r.workplaceServiceId)
    if (srv) {
      srv.employeeIds = srv.employeeIds.filter((id) => id !== r.id)
      if (srv.ownerId === r.id) {
        // Passar o negócio para um filho adulto ou funcionário disponível
        const heir = findHeir(state, r)
        if (heir) {
          srv.ownerId = heir.id
          heir.workplaceServiceId = srv.id
          heir.profession = `Responsável (${srv.name})`
          addDiaryEntry(state, {
            category: 'evolucao',
            title: `${r.firstName} reformou-se e passou ${srv.name} a ${heir.firstName}`,
            text: `Após uma vida de dedicação, ${r.name} passou o testemunho a ${heir.name}.`,
            residentIds: [r.id, heir.id],
            locationId: srv.locationId,
            isMilestone: true,
          })
        } else {
          srv.ownerId = null
        }
      }
    }
    r.workplaceServiceId = null
    r.profession = 'Reformado(a)'
    addMemory(state, r, {
      type: 'trabalho',
      summary: 'Chegou o dia da minha reforma em Valadares.',
      importance: 9,
      valence: 5,
      locationId: r.homeId,
    })
  }

  // Aviso discreto apenas para idades redondas
  if (r.age % 10 === 0 || r.age === 18) {
    addDiaryEntry(state, {
      category: 'evento',
      title: `Aniversário de ${r.firstName} (${r.age} anos)`,
      text: `A família e os amigos cantaram os parabéns a ${r.name}.`,
      residentIds: [r.id],
      locationId: r.homeId,
    })
  }
}

/** Atribui profissão a um jovem que chegou à idade adulta */
function assignAdultCareer(state: WorldState, r: Resident): void {
  const needsStaff = state.services.find(
    (s) => !s.permanentlyClosed && !s.ownerId && s.type !== 'igreja'
  )
  if (needsStaff) {
    needsStaff.ownerId = r.id
    r.workplaceServiceId = needsStaff.id
    r.profession = `Gestor(a) (${needsStaff.name})`
  } else {
    const hiring = state.services.filter(
      (s) => !s.permanentlyClosed && s.type !== 'igreja' && s.type !== 'escola' && s.employeeIds.length < 3
    )
    const chosen = hiring.length > 0 ? pickOne(state, hiring) : state.services[0]
    chosen.employeeIds.push(r.id)
    r.workplaceServiceId = chosen.id
    r.profession = `Colaborador(a) (${chosen.name})`
  }

  driftPersonality(r, { conscienciosidade: 3, extroversao: 1 }, state.config.traitDriftRate)
  addDiaryEntry(state, {
    category: 'evolucao',
    title: `${r.firstName} iniciou carreira profissional`,
    text: `${r.name} começou a trabalhar como ${r.profession}.`,
    residentIds: [r.id],
    isMilestone: true,
  })
}

/** Evolui gravidezes e gera conceções entre casais estáveis em idade fértil */
function handlePregnanciesAndBirths(state: WorldState): void {
  const living = state.residents.filter((r) => r.alive && !r.emigrated)

  // Avançar gravidezes em curso
  for (const mother of [...living]) {
    if (!mother.pregnancy) continue
    mother.pregnancy.monthsRemaining -= 1
    if (mother.pregnancy.monthsRemaining <= 0) {
      const father = state.residents.find((r) => r.id === mother.pregnancy!.partnerId)
      mother.pregnancy = null
      spawnBaby(state, mother, father)
    }
  }

  // Avaliar novas conceções (evitar superpopulação descontrolada > 40)
  if (living.length >= 40) return
  const baseMonthlyChance = 0.028 * state.config.birthRateMultiplier

  for (const r of living) {
    if (r.gender !== 'F' || !r.isMarried || !r.partnerId || r.pregnancy) continue
    if (r.age < 20 || r.age > 41) continue
    if (r.childIds.length >= 3) continue
    const partner = living.find((p) => p.id === r.partnerId)
    if (!partner) continue
    if (chance(state, baseMonthlyChance)) {
      r.pregnancy = {
        partnerId: partner.id,
        monthsRemaining: 9,
        conceivedTick: state.clock.totalTicks,
      }
      addDiaryEntry(state, {
        category: 'nascimento',
        title: `${r.firstName} e ${partner.firstName} esperam um bebé`,
        text: `Boas notícias em Valadares: ${r.name} está grávida!`,
        residentIds: [r.id, partner.id],
        locationId: r.homeId,
        isMilestone: true,
      })
    }
  }
}

/** Cria um novo residente bebé ligado à árvore genealógica */
export function spawnBaby(state: WorldState, mother: Resident, father?: Resident): Resident {
  state.counters.resident += 1
  const gender: 'F' | 'M' = chance(state, 0.5) ? 'F' : 'M'
  const firstName = gender === 'F' ? pickOne(state, FEMALE_NAMES) : pickOne(state, MALE_NAMES)
  const lastName = father?.lastName ?? mother.lastName
  const home = state.locations.find((l) => l.id === mother.homeId)

  const baby: Resident = {
    id: `res_${state.counters.resident}`,
    name: `${firstName} ${lastName}`,
    firstName,
    lastName,
    gender,
    age: 0,
    birthMonth: state.clock.month,
    birthDay: state.clock.day,
    birthYear: state.clock.year,
    alive: true,
    emigrated: false,
    lifeStage: 'bebe',
    profession: 'Bebé',
    homeId: mother.homeId,
    workplaceServiceId: null,
    money: 0,
    mood: 40,
    personality: {
      abertura: nextInt(state, 35, 85),
      conscienciosidade: nextInt(state, 35, 80),
      extroversao: nextInt(state, 35, 85),
      amabilidade: nextInt(state, 45, 90),
      neuroticismo: nextInt(state, 25, 65),
    },
    temperament: 'alegre',
    values: ['Família', 'Afecto'],
    likes: ['Colo dos pais', 'Som das ondas'],
    fears: ['Barulhos altos'],
    lifeGoal: 'Crescer feliz em Valadares',
    needs: {
      fome: 85,
      sono: 85,
      energia: 85,
      saude: 96,
      dinheiro: 50,
      socializacao: 80,
      diversao: 75,
      proposito: 60,
    },
    isSick: false,
    sicknessSeverity: 0,
    sicknessTicksLeft: 0,
    griefTicksLeft: 0,
    pregnancy: null,
    parentIds: father ? [mother.id, father.id] : [mother.id],
    partnerId: null,
    isMarried: false,
    childIds: [],
    locationId: mother.homeId,
    targetLocationId: mother.homeId,
    x: home?.doorX ?? mother.x,
    y: home?.doorY ?? mother.y,
    currentPath: [],
    currentAction: 'A dormir no berço',
    statusIcon: 'sleeping',
    relationships: {},
    memories: [],
    knownRumorIds: [],
    workStreak: 0,
    appearance: {
      skinTone: pickOne(state, SKIN_TONES),
      hairColor: pickOne(state, HAIR_COLORS),
      shirtColor: pickOne(state, SHIRT_COLORS),
      pantsColor: '#374151',
      hairStyle: gender === 'F' ? 'comprido' : 'curto',
    },
    educationLevel: 0,
  }

  state.residents.push(baby)
  if (home) {
    if (!home.residentIds) home.residentIds = []
    home.residentIds.push(baby.id)
  }

  mother.childIds.push(baby.id)
  adjustRelationship(mother, baby, state.clock.totalTicks, { friendship: 92 })
  mother.relationships[baby.id].familyRole = gender === 'F' ? 'filha' : 'filho'
  baby.relationships[mother.id].familyRole = 'mae'
  shiftMood(mother, 30)
  addMemory(state, mother, {
    type: 'familia',
    summary: `Nasceu o(a) meu/minha filho(a) ${baby.firstName}!`,
    importance: 10,
    valence: 10,
    relatedResidentId: baby.id,
    locationId: mother.homeId,
  })

  if (father) {
    father.childIds.push(baby.id)
    adjustRelationship(father, baby, state.clock.totalTicks, { friendship: 92 })
    father.relationships[baby.id].familyRole = gender === 'F' ? 'filha' : 'filho'
    baby.relationships[father.id].familyRole = 'pai'
    shiftMood(father, 30)
    addMemory(state, father, {
      type: 'familia',
      summary: `Nasceu o(a) meu/minha filho(a) ${baby.firstName}!`,
      importance: 10,
      valence: 10,
      relatedResidentId: baby.id,
      locationId: mother.homeId,
    })
  }

  addDiaryEntry(state, {
    category: 'nascimento',
    title: `Nascimento de ${baby.firstName} ${baby.lastName}`,
    text: `Valadares deu as boas-vindas a ${baby.name}, filho(a) de ${mother.name}${father ? ` e ${father.name}` : ''}.`,
    residentIds: [baby.id, mother.id, ...(father ? [father.id] : [])],
    locationId: mother.homeId,
    isMilestone: true,
  })

  return baby
}

/** Encontra o herdeiro principal de um residente (cônjuge → filho adulto → amigo próximo) */
function findHeir(state: WorldState, r: Resident): Resident | null {
  const living = state.residents.filter((x) => x.alive && !x.emigrated && x.id !== r.id)
  if (r.partnerId) {
    const partner = living.find((x) => x.id === r.partnerId)
    if (partner) return partner
  }
  const adultChildren = living.filter((x) => r.childIds.includes(x.id) && x.age >= 18)
  if (adultChildren.length > 0) return adultChildren[0]
  const anyChild = living.filter((x) => r.childIds.includes(x.id))
  if (anyChild.length > 0) return anyChild[0]
  return living.find((x) => x.homeId === r.homeId) ?? living[0] ?? null
}

/** Trata morte, funeral na igreja/cemitério, luto com deriva de personalidade e herança de casa/negócio */
export function handleDeath(state: WorldState, r: Resident, cause: string): void {
  if (!r.alive) return
  r.alive = false
  r.deathYear = state.clock.year
  r.deathCause = cause
  r.currentAction = 'Falecido(a)'
  r.statusIcon = 'none'
  r.locationId = 'cemiterio'

  // Libertar casa
  const home = state.locations.find((l) => l.id === r.homeId)
  if (home?.residentIds) {
    home.residentIds = home.residentIds.filter((id) => id !== r.id)
  }

  // Herança de dinheiro e negócio
  const heir = findHeir(state, r)
  let inheritanceText = ''
  if (heir && r.money > 0) {
    heir.money = Math.round((heir.money + r.money) * 100) / 100
    inheritanceText = ` ${heir.name} herdou ${Math.round(r.money)}€.`
    r.money = 0
  }

  for (const srv of state.services) {
    srv.employeeIds = srv.employeeIds.filter((id) => id !== r.id)
    if (srv.ownerId === r.id) {
      if (heir && heir.age >= 18) {
        srv.ownerId = heir.id
        if (!heir.workplaceServiceId) {
          heir.workplaceServiceId = srv.id
          heir.profession = `Responsável (${srv.name})`
        }
        inheritanceText += ` Passou também a gestão de ${srv.name}.`
      } else {
        srv.ownerId = null
      }
    }
  }

  // Libertar cônjuge e iniciar luto em familiares e amigos
  if (r.partnerId) {
    const partner = state.residents.find((x) => x.id === r.partnerId)
    if (partner) {
      partner.isMarried = false
      partner.partnerId = null
    }
  }

  for (const other of state.residents) {
    if (!other.alive || other.emigrated) continue
    const rel = other.relationships[r.id]
    const isFamily = Boolean(rel?.familyRole)
    const isFriend = Boolean(rel && rel.friendship >= 45)
    if (isFamily || isFriend) {
      other.griefTicksLeft = isFamily ? 96 : 36
      shiftMood(other, isFamily ? -36 : -18)
      driftPersonality(
        other,
        isFamily ? { extroversao: -3.5, neuroticismo: 4.0 } : { neuroticismo: 1.5 },
        state.config.traitDriftRate
      )
      addMemory(state, other, {
        type: 'luto',
        summary: `Faleceu ${r.name} (${cause}). Fui ao funeral na Igreja Matriz.`,
        importance: isFamily ? 10 : 7,
        valence: isFamily ? -10 : -6,
        relatedResidentId: r.id,
        locationId: 'cemiterio',
      })
    }
  }

  if (state.juntaPresidentId === r.id) {
    state.juntaPresidentId = null
  }

  addDiaryEntry(state, {
    category: 'morte',
    title: `Falecimento de ${r.name}`,
    text: `Com pesar, a aldeia despediu-se de ${r.name} (${r.age} anos), vítima de ${cause}. O funeral realizou-se na Igreja Matriz e Cemitério Paroquial.${inheritanceText}`,
    residentIds: [r.id, ...(heir ? [heir.id] : [])],
    locationId: 'cemiterio',
    isMilestone: true,
  })
}
