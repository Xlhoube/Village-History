// Ciclo de vida completo: aniversários, doenças, gravidez, nascimento, crescimento, profissão, reforma, morte, luto e herança
// Recalibrado na v2 para ritmo visível de nascimentos, mortes, mudanças de casa e emprego + concordância de género PT-PT.

import type { NewResidentInput, Resident, WorldState } from '../types/simulation'
import { getLifeStage } from '../agents/initialResidents'
import { addMemory } from '../agents/memory'
import { applyAgingPersonalityDrift, driftPersonality, shiftMood } from '../agents/personality'
import { adjustRelationship } from '../agents/relationships'
import { addDiaryEntry } from './diary'
import { chance, nextInt, pickOne } from './prng'
import { assignGraduateCareer, enrolInCourse, findSuccessor, hasSchool, isStudent } from './education'
import { eur } from '../format'
import { makeArrival, originFor, transportFor } from './arrivals'
import { buildPathNetwork, ensureCemeteryLocation } from '../world/locations'

const FEMALE_NAMES = [
  'Matilde', 'Leonor', 'Carolina', 'Clara', 'Margarida', 'Alice', 'Joana', 'Marta', 'Diana', 'Catarina', 'Laura', 'Rita',
]
const MALE_NAMES = [
  'Francisco', 'Afonso', 'Tomás', 'Miguel', 'Guilherme', 'Martim', 'Pedro', 'Rafael', 'Gonçalo', 'Diogo', 'João', 'Henrique',
]
const HAIR_COLORS = ['#2d1f18', '#4a321f', '#6d3f22', '#8d5524', '#3b2f2f', '#543525']
const SKIN_TONES = ['#f0cbb0', '#e7be9c', '#dfb08a', '#d9a47e']
const SHIRT_COLORS = ['#2563a6', '#c96f3a', '#2f6f55', '#b54c3b', '#e0a938', '#486581', '#c26e75']

/** Helper de concordância de género em português */
function g(r: Pick<Resident, 'gender'>, masc: string, fem: string): string {
  return r.gender === 'F' ? fem : masc
}

/** Maior número N entre ids res_N existentes (0 se nenhum). */
export function maxResidentNumber(residents: Pick<Resident, 'id'>[]): number {
  return residents.reduce((max, r) => {
    const m = /^res_(\d+)$/.exec(r.id)
    return m ? Math.max(max, Number(m[1])) : max
  }, 0)
}

/**
 * Próximo id de residente, sempre único: o contador nunca fica atrás
 * do maior id existente. (Fundação: ids 1,2,4,5 com contador=len=4
 * fazia o primeiro colono novo nascer res_5 duplicado.)
 */
export function nextResidentId(state: WorldState): string {
  state.counters.resident = Math.max(state.counters.resident ?? 0, maxResidentNumber(state.residents)) + 1
  return `res_${state.counters.resident}`
}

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
          summary: 'Recuperei da doença e voltei à rotina normal.',
          importance: 5,
          valence: 5,
          locationId: r.homeId,
        })
      } else if (r.age >= 68 && r.sicknessSeverity >= 3 && chance(state, 0.004)) {
        handleDeath(state, r, 'complicações de saúde')
        continue
      }
    } else {
      const ageRisk = r.age >= 68 ? 2.8 : r.age >= 55 ? 1.5 : r.lifeStage === 'bebe' ? 1.3 : 0.85
      const p = state.config.illnessProbability * weather.illnessRiskMultiplier * ageRisk
      if (chance(state, p)) {
        r.isSick = true
        r.sicknessSeverity = nextInt(state, 1, r.age >= 66 ? 3 : 2)
        r.sicknessTicksLeft = nextInt(state, 18, 46)
        shiftMood(r, -12)
        addMemory(state, r, {
          type: 'doenca',
          summary: 'Fiquei doente e tive de abrandar o ritmo.',
          importance: 5,
          valence: -5,
          locationId: r.homeId,
        })
        // Diário só para casos notáveis (senão inunda: 200+ entradas em 2 anos)
        if (r.sicknessSeverity >= 2 || r.age >= 65 || r.lifeStage === 'bebe') addDiaryEntry(state, {
          category: 'saude',
          title: `${r.firstName} adoeceu`,
          text: `${r.name} não se sentiu bem e precisa de descanso ou visita ao Centro de Saúde.`,
          residentIds: [r.id],
          locationId: r.homeId,
        })
      }
    }
  }

  // 2. Eventos diários: aniversários, mortalidade natural e pequenas mudanças de emprego/casa de jovens
  if (newDay) {
    // Sucessão/reparação diária: dono morto/emigrado de save antigo ou
    // de ontem não fica dono fantasma; casas refletem quem lá vive.
    repairServiceOwners(state)
    for (const r of [...state.residents]) {
      if (!r.alive || r.emigrated) continue

      if (r.birthMonth === clock.month && r.birthDay === clock.day) {
        handleBirthday(state, r)
        if (!r.alive) continue
      }

      // Curva de mortalidade natural recalibrada para ser visível ao longo de 1–3 anos simulados
      if (r.age >= 72) {
        const baseYearlyProb = r.age >= 87 ? 0.50 : r.age >= 80 ? 0.28 : 0.14
        const yearlyProb = baseYearlyProb
        if (chance(state, yearlyProb / 365)) {
          handleDeath(state, r, 'causas naturais')
        }
      }
    }

    // Jovens adultos ocasionalmente mudam de emprego ou procuram casa própria
    if (chance(state, 0.012)) {
      const youngAdult = state.residents.find(
        (r) =>
          r.alive &&
          !r.emigrated &&
          !r.isClergy &&
          r.age >= 20 &&
          r.age <= 35 &&
          (!r.workplaceServiceId || r.money < 180) &&
          // Dono não «muda de emprego» deixando o seu serviço órfão.
          !state.services.some((sv) => sv.ownerId === r.id && !sv.permanentlyClosed)
      )
      if (youngAdult) {
        const targetSrv = state.services.find(
          (s) =>
            !s.permanentlyClosed &&
            s.id !== youngAdult.workplaceServiceId &&
            s.type !== 'igreja' &&
            s.type !== 'escola' &&
            s.employeeIds.length < 3
        )
        if (targetSrv) {
          if (youngAdult.workplaceServiceId) {
            const old = state.services.find((s) => s.id === youngAdult.workplaceServiceId)
            if (old) old.employeeIds = old.employeeIds.filter((id) => id !== youngAdult.id)
          }
          if (!targetSrv.employeeIds.includes(youngAdult.id)) targetSrv.employeeIds.push(youngAdult.id)
          youngAdult.workplaceServiceId = targetSrv.id
          youngAdult.profession = `${g(youngAdult, 'Colaborador', 'Colaboradora')} (${targetSrv.name})`
          addDiaryEntry(state, {
            category: 'evolucao',
            title: `${youngAdult.firstName} mudou de emprego`,
            text: `${youngAdult.name} aceitou um novo desafio em ${targetSrv.name}.`,
            residentIds: [youngAdult.id],
            locationId: targetSrv.locationId,
          })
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

  // Transição para a escola (aos 6 anos) — só há Escola Básica se ela
  // já existir; numa aldeia de colonos sem escola, aprende em casa.
  if (r.age === 6 && !r.workplaceServiceId) {
    const school = hasSchool(state)
    r.workplaceServiceId = school ? 'srv_escola' : null
    r.profession = school ? 'Estudante' : 'Criança'
    r.education = { stage: 'basico', progress: 0, completedAreas: r.education?.completedAreas ?? [] }
    addDiaryEntry(state, {
      category: 'evolucao',
      title: school ? `${r.firstName} entrou na Escola Básica` : `${r.firstName} começou o ensino básico em casa`,
      text: school
        ? `${r.name} começou a frequentar as aulas na escola da aldeia.`
        : `${r.name} fez 6 anos e começou o ensino básico em casa — a aldeia ainda não tem escola.`,
      residentIds: [r.id],
      locationId: school ? 'escola' : r.homeId,
      isMilestone: true,
    })
  }

  // Percurso académico: aos 13 termina o básico e entra no
  // secundário/profissional — não vai trabalhar a tempo inteiro.
  if (r.age === 13 && !isStudent(r)) {
    enrolInCourse(state, r)
  }
  // Aos 19, quem ainda estiver em curso conclui-o (stepEducation trata
  // da formatura e da colocação no dia seguinte).
  if (r.age === 19 && isStudent(r) && r.education) {
    r.education.progress = 100
  }
  // Adulto sem colocação e já formado: entra pela área de formação.
  if (prevStage !== 'adulto' && r.lifeStage === 'adulto' && !r.workplaceServiceId && !isStudent(r)) {
    assignAdultCareer(state, r)
  }

  // Reforma aos 66 anos (exceto clero)
  if (r.age === 66 && r.workplaceServiceId && !r.isClergy) {
    const srv = state.services.find((s) => s.id === r.workplaceServiceId)
    if (srv) {
      srv.employeeIds = srv.employeeIds.filter((id) => id !== r.id)
      if (srv.ownerId === r.id) {
        const heir = findSuccessor(state, srv, r.id) ?? findHeir(state, r)
        if (heir) {
          for (const other of state.services) other.employeeIds = other.employeeIds.filter((id) => id !== heir.id)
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
    r.profession = g(r, 'Reformado', 'Reformada')
    addMemory(state, r, {
      type: 'trabalho',
      summary: `Chegou o dia da minha reforma em ${state.villageName}.`,
      importance: 9,
      valence: 5,
      locationId: r.homeId,
    })
  }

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
  if (r.age < 18) { enrolInCourse(state, r); return }
  if ((r.education?.completedAreas.length ?? 0) > 0) {
    const placement = assignGraduateCareer(state, r)
    addDiaryEntry(state, {
      category: 'evolucao',
      title: `${r.firstName} iniciou carreira profissional`,
      text: `${r.name} ${placement}.`,
      residentIds: [r.id],
      isMilestone: true,
    })
    return
  }
  for (const sv of state.services) sv.employeeIds = sv.employeeIds.filter((id) => id !== r.id)
  const needsOwner = state.services.find(
    (s) => !s.permanentlyClosed && !s.ownerId && s.type !== 'igreja' && s.type !== 'escola'
  )
  if (needsOwner) {
    needsOwner.ownerId = r.id
    r.workplaceServiceId = needsOwner.id
    r.profession = `${g(r, 'Gestor', 'Gestora')} (${needsOwner.name})`
  } else {
    const hiring = state.services.filter(
      (s) => !s.permanentlyClosed && s.type !== 'igreja' && s.type !== 'escola' && s.employeeIds.length < 3
    )
    const chosen = hiring.length > 0 ? pickOne(state, hiring) : state.services.find((s) => !s.permanentlyClosed && s.type !== 'igreja' && s.type !== 'escola')
    if (!chosen) {
      r.workplaceServiceId = null
      r.profession = 'A procurar trabalho'
      addDiaryEntry(state, {
        category: 'evolucao',
        title: `${r.firstName} procura trabalho`,
        text: `${r.name} chegou à idade adulta, mas a aldeia ainda não tem serviços onde trabalhar — ajuda nas tarefas dos colonos enquanto espera que nasçam.`,
        residentIds: [r.id],
        locationId: r.homeId,
        isMilestone: true,
      })
      return
    }
    chosen.employeeIds.push(r.id)
    r.workplaceServiceId = chosen.id
    r.profession = `${g(r, 'Colaborador', 'Colaboradora')} (${chosen.name})`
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

/** Evolui gravidezes e gera conceções com probabilidade visível em 6–12 meses */
function handlePregnanciesAndBirths(state: WorldState): void {
  const living = state.residents.filter((r) => r.alive && !r.emigrated)

  for (const mother of [...living]) {
    if (!mother.pregnancy) continue
    mother.pregnancy.monthsRemaining -= 1
    if (mother.pregnancy.monthsRemaining <= 0) {
      const father = state.residents.find((r) => r.id === mother.pregnancy!.partnerId)
      mother.pregnancy = null
      spawnBaby(state, mother, father)
    }
  }

  if (living.length >= 42) return
  const baseMonthlyChance = 0.085

  for (const r of living) {
    if (r.gender !== 'F' || !r.isMarried || !r.partnerId || r.pregnancy || r.isClergy) continue
    if (r.age < 20 || r.age > 42) continue
    if (r.childIds.length >= 3) continue
    const partner = living.find((p) => p.id === r.partnerId && !p.isClergy)
    if (!partner) continue
    if (chance(state, baseMonthlyChance)) {
      r.pregnancy = {
        partnerId: partner.id,
        monthsRemaining: 9,
        conceivedTick: state.clock.totalTicks,
      }
      addDiaryEntry(state, {
        category: 'gravidez',
        title: `${r.firstName} e ${partner.firstName} esperam um bebé`,
        text: `Boas notícias em ${state.villageName}: ${r.name} está grávida! O bebé ainda está a caminho e deve nascer daqui a cerca de 9 meses (tempo da aldeia); até lá aparece na árvore genealógica como «bebé a caminho».`,
        residentIds: [r.id, partner.id],
        locationId: r.homeId,
        isMilestone: true,
      })
    }
  }
}

/** Cria um novo residente bebé ligado à árvore genealógica */
export function spawnBaby(state: WorldState, mother: Resident, father?: Resident): Resident {
  const babyId = nextResidentId(state)
  const gender: 'F' | 'M' = chance(state, 0.5) ? 'F' : 'M'
  const firstName = gender === 'F' ? pickOne(state, FEMALE_NAMES) : pickOne(state, MALE_NAMES)
  const lastName = father?.lastName ?? mother.lastName
  const home = state.locations.find((l) => l.id === mother.homeId)
  const childLabel = gender === 'F' ? 'a minha filha' : 'o meu filho'

  const baby: Resident = {
    id: babyId,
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
    isClergy: false,
    lifeStage: 'bebe',
    profession: 'Bebé',
    homeId: mother.homeId,
    workplaceServiceId: null,
    money: 0,
    mood: 40,
    personality: (() => {
      const inheritTrait = (key: keyof Resident['personality'], min: number, max: number) => {
        const rand = nextInt(state, min, max)
        const parentAvg = father ? (mother.personality[key] + father.personality[key]) / 2 : mother.personality[key]
        return Math.max(15, Math.min(95, Math.round(parentAvg * 0.4 + rand * 0.6)))
      }
      return {
        abertura: inheritTrait('abertura', 35, 85),
        conscienciosidade: inheritTrait('conscienciosidade', 35, 80),
        extroversao: inheritTrait('extroversao', 35, 85),
        amabilidade: inheritTrait('amabilidade', 45, 90),
        neuroticismo: inheritTrait('neuroticismo', 25, 65),
      }
    })(),
    temperament: 'alegre',
    values: ['Família', 'Afecto'],
    likes: ['Colo dos pais', 'Som das ondas'],
    fears: ['Barulhos altos'],
    lifeGoal: `Crescer feliz em ${state.villageName}`,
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
    arrival: makeArrival(state, {
      kind: 'nascimento', origin: state.villageName, transport: 'nasceu na aldeia',
      reason: 'filho/a da terra, nascido/a cá',
      companionNames: [mother.name, ...(father ? [father.name] : [])],
      homeName: home?.name,
    }),
  }

  state.residents.push(baby)
  if (home) {
    if (!home.residentIds) home.residentIds = []
    if (!home.residentIds.includes(baby.id)) home.residentIds.push(baby.id)
  }

  if (!mother.childIds.includes(baby.id)) mother.childIds.push(baby.id)
  adjustRelationship(mother, baby, state.clock.totalTicks, { friendship: 92 })
  mother.relationships[baby.id].familyRole = gender === 'F' ? 'filha' : 'filho'
  baby.relationships[mother.id].familyRole = 'mae'
  shiftMood(mother, 30)
  addMemory(state, mother, {
    type: 'familia',
    summary: `Nasceu ${childLabel} ${baby.firstName}!`,
    importance: 10,
    valence: 10,
    relatedResidentId: baby.id,
    locationId: mother.homeId,
  })

  if (father) {
    if (!father.childIds.includes(baby.id)) father.childIds.push(baby.id)
    adjustRelationship(father, baby, state.clock.totalTicks, { friendship: 92 })
    father.relationships[baby.id].familyRole = gender === 'F' ? 'filha' : 'filho'
    baby.relationships[father.id].familyRole = 'pai'
    shiftMood(father, 30)
    addMemory(state, father, {
      type: 'familia',
      summary: `Nasceu ${childLabel} ${baby.firstName}!`,
      importance: 10,
      valence: 10,
      relatedResidentId: baby.id,
      locationId: mother.homeId,
    })
  }

  addDiaryEntry(state, {
    category: 'nascimento',
    title: `Nascimento de ${baby.firstName} ${baby.lastName}`,
    text: `${state.villageName} deu as boas-vindas a ${baby.name}, ${gender === 'F' ? 'filha' : 'filho'} de ${mother.name}${father ? ` e ${father.name}` : ''}.`,
    residentIds: [baby.id, mother.id, ...(father ? [father.id] : [])],
    locationId: mother.homeId,
    isMilestone: true,
  })

  return baby
}

/** Adiciona um novo residente personalizado criado pelo utilizador */
export function addCustomResident(state: WorldState, input: NewResidentInput): Resident {
  const newId = nextResidentId(state)
  const firstName = input.firstName.trim() || 'Novo'
  const lastName = input.lastName.trim() || 'Vizinho'
  const age = Math.max(0, Math.min(95, Math.round(input.age)))
  const home =
    state.locations.find((l) => l.id === input.homeId) ??
    state.locations.find((l) => l.type === 'casa')!

  const temperamentPersonality: Record<Resident['temperament'], Resident['personality']> = {
    calmo: { abertura: 58, conscienciosidade: 76, extroversao: 52, amabilidade: 78, neuroticismo: 30 },
    impulsivo: { abertura: 68, conscienciosidade: 42, extroversao: 74, amabilidade: 56, neuroticismo: 72 },
    melancolico: { abertura: 62, conscienciosidade: 68, extroversao: 32, amabilidade: 68, neuroticismo: 74 },
    alegre: { abertura: 70, conscienciosidade: 64, extroversao: 76, amabilidade: 82, neuroticismo: 34 },
    reservado: { abertura: 54, conscienciosidade: 78, extroversao: 28, amabilidade: 64, neuroticismo: 48 },
    sociavel: { abertura: 66, conscienciosidade: 62, extroversao: 88, amabilidade: 80, neuroticismo: 40 },
  }

  const resident: Resident = {
    id: newId,
    name: `${firstName} ${lastName}`,
    firstName,
    lastName,
    gender: input.gender,
    age,
    birthMonth: state.clock.month,
    birthDay: state.clock.day,
    birthYear: state.clock.year - age,
    alive: true,
    emigrated: false,
    isClergy: false,
    lifeStage: getLifeStage(age),
    profession: input.profession.trim() || (age < 18 ? 'Estudante' : 'Artesão'),
    homeId: home.id,
    workplaceServiceId: input.workplaceServiceId,
    money: age < 18 ? 40 : 950,
    mood: 30,
    personality: { ...temperamentPersonality[input.temperament] },
    temperament: input.temperament,
    values: ['Boa vizinhança', 'Esperança'],
    likes: ['Passear na praia', 'Café quente'],
    fears: ['Ficar isolado'],
    lifeGoal: input.lifeGoal.trim() || `Fazer parte da história de ${state.villageName}`,
    needs: {
      fome: 80,
      sono: 80,
      energia: 80,
      saude: 92,
      dinheiro: age < 18 ? 40 : 58,
      socializacao: 55,
      diversao: 65,
      proposito: 68,
    },
    isSick: false,
    sicknessSeverity: 0,
    sicknessTicksLeft: 0,
    griefTicksLeft: 0,
    pregnancy: null,
    parentIds: [],
    partnerId: null,
    isMarried: false,
    childIds: [],
    locationId: home.id,
    targetLocationId: home.id,
    x: home.doorX,
    y: home.doorY,
    currentPath: [],
    currentAction: `Acabou de chegar a ${state.villageName}`,
    statusIcon: 'none',
    relationships: {},
    memories: [],
    knownRumorIds: [],
    workStreak: 0,
    appearance: {
      skinTone: pickOne(state, SKIN_TONES),
      hairColor: pickOne(state, HAIR_COLORS),
      shirtColor: pickOne(state, SHIRT_COLORS),
      pantsColor: '#374151',
      hairStyle: input.gender === 'F' ? 'comprido' : 'curto',
    },
    educationLevel: age >= 18 ? 72 : age * 6,
    arrival: makeArrival(state, {
      kind: input.arrival?.kind ?? 'mudanca',
      origin: input.arrival?.origin ?? originFor(state, newId),
      transport: input.arrival?.transport ?? transportFor(state, newId),
      reason: input.arrival?.reason ?? 'mudou-se para a aldeia em busca de vida nova',
      companionNames: input.arrival?.companionNames,
      homeName: home.name,
    }),
  }

  state.residents.push(resident)
  if (!home.residentIds) home.residentIds = []
  home.residentIds.push(resident.id)

  if (input.workplaceServiceId) {
    const srv = state.services.find((s) => s.id === input.workplaceServiceId)
    if (srv && !srv.employeeIds.includes(resident.id) && srv.ownerId !== resident.id) {
      srv.employeeIds.push(resident.id)
    }
  }

  addMemory(state, resident, {
    type: 'social',
    summary: `Cheguei a ${state.villageName} vindo/a de ${resident.arrival!.origin}, ${resident.arrival!.transport}. Instalei-me em ${home.name}.`,
    importance: 9, valence: 7, locationId: home.id,
  })
  if (!input.suppressArrivalDiary) {
    addDiaryEntry(state, {
      category: 'evolucao',
      title: `${resident.firstName} chegou a ${state.villageName}`,
      text: `${resident.name} (${resident.age} anos, ${resident.profession}) veio de ${resident.arrival!.origin}, ${resident.arrival!.transport} — ${resident.arrival!.reason}. Mudou-se para ${home.name}; agora são ${state.residents.filter((r) => r.alive && !r.emigrated).length} habitantes.`,
      residentIds: [resident.id],
      locationId: home.id,
      isMilestone: true,
    })
  }
  return resident
}

/**
 * Identidade imutável após a fundação: um colono/habitante não pode ser
 * renomeado nem removido por UI, API ou importação. Os nomes só se
 * escolhem/editam no menu de fundação, antes de a aldeia existir.
 * (Morte/emigração da simulação não removem o registo — fica na história.)
 */
export function renameResidentById(
  _state: WorldState,
  _residentId: string,
  _firstName: string,
  _lastName: string,
): boolean {
  return false
}

export function removeResidentById(_state: WorldState, _residentId: string): boolean {
  return false
}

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

/**
 * Sucessão de um serviço cujo dono saiu (morte/emigração/reforma):
 * formado da área/funcionário da casa primeiro, herdeiro adulto depois.
 * Quem assume sai de funcionário (aqui e noutro serviço) e passa a
 * trabalhar neste — dono que trabalha noutro sítio é incoerência.
 * Devolve nota para o diário, ou '' se ficou sem dono (vaga aberta).
 */
export function assignServiceSuccessor(
  state: WorldState,
  srv: WorldState['services'][number],
  former: Resident | null,
): string {
  const heir = former ? findHeir(state, former) : null
  const heirOk = heir && heir.age >= 18 && heir.id !== former?.id &&
    !state.services.some((x) => x.ownerId === heir.id && x.id !== srv.id) ? heir : null
  const successor = findSuccessor(state, srv, former?.id) ?? heirOk
  if (!successor) {
    srv.ownerId = null
    return ''
  }
  for (const other of state.services) {
    other.employeeIds = other.employeeIds.filter((id) => id !== successor.id)
  }
  srv.ownerId = successor.id
  successor.workplaceServiceId = srv.id
  successor.profession = `Responsável (${srv.name})`
  return ` ${successor.name} assumiu a gestão de ${srv.name}.`
}

/**
 * Limpa os papéis de quem sai da aldeia (morte ou emigração): sai da
 * casa, de funcionário e de dono (com sucessão), da campanha eleitoral
 * e do local de trabalho. Sem isto, emigrante continuava dono/
 * funcionário/morador fantasma e bloqueava vagas e casas.
 * Devolve notas de sucessão para o diário.
 */
export function detachResidentFromVillage(state: WorldState, r: Resident): string[] {
  const notes: string[] = []
  for (const loc of state.locations) {
    if (loc.residentIds?.includes(r.id)) {
      loc.residentIds = loc.residentIds.filter((id) => id !== r.id)
    }
  }
  for (const srv of state.services) {
    srv.employeeIds = srv.employeeIds.filter((id) => id !== r.id)
    if (srv.ownerId === r.id) {
      const note = assignServiceSuccessor(state, srv, r)
      if (note) notes.push(note.trim())
    }
  }
  r.workplaceServiceId = null
  if (state.campaign?.candidateIds.includes(r.id)) {
    state.campaign.candidateIds = state.campaign.candidateIds.filter((id) => id !== r.id)
  }
  return notes
}

/** Emigração completa: marca e limpa dono/funcionário/casa/campanha. */
export function emigrateResident(state: WorldState, r: Resident, destination: string): string[] {
  r.emigrated = true
  const notes = detachResidentFromVillage(state, r)
  r.currentAction = `A caminho de ${destination}`
  return notes
}

/**
 * Reparação diária de coerência (saves antigos incluídos):
 * - funcionário morto/emigrado/inexistente sai da equipa;
 * - dono morto/emigrado/inexistente tem sucessão (ou vaga aberta);
 * - dono válido trabalha no seu serviço;
 * - residentIds das casas = quem lá vive (vivo, não emigrado).
 */
export function repairServiceOwners(state: WorldState): void {
  const byId = new Map(state.residents.map((r) => [r.id, r]))
  const present = (id: string) => {
    const r = byId.get(id)
    return Boolean(r && r.alive && !r.emigrated)
  }
  // Ninguém é dono de dois serviços nem funcionário de vários: fica o
  // serviço onde a pessoa realmente trabalha (workplaceServiceId);
  // os outros ficam com vaga aberta / sem esse funcionário.
  for (const r of state.residents) {
    const owned = state.services.filter((sv) => sv.ownerId === r.id && !sv.permanentlyClosed)
    if (owned.length > 1) {
      const keep = owned.find((sv) => sv.id === r.workplaceServiceId) ?? owned[0]
      for (const sv of owned) if (sv.id !== keep.id) sv.ownerId = null
      r.workplaceServiceId = keep.id
    }
    const listed = state.services.filter((sv) => sv.employeeIds.includes(r.id))
    if (listed.length > 1) {
      const keep = listed.find((sv) => sv.id === r.workplaceServiceId) ?? listed[0]
      for (const sv of listed) if (sv.id !== keep.id) sv.employeeIds = sv.employeeIds.filter((id) => id !== r.id)
    }
    // Local de trabalho que já não existe (ou encerrou) não é emprego.
    if (r.workplaceServiceId
      && !state.services.some((sv) => sv.id === r.workplaceServiceId && !sv.permanentlyClosed)
      && r.workplaceServiceId !== 'srv_escola') {
      r.workplaceServiceId = null
    }
  }
  const ownerIds = new Set(state.services.map((sv) => sv.ownerId).filter(Boolean))
  for (const srv of state.services) {
    srv.employeeIds = srv.employeeIds.filter((id) => !ownerIds.has(id))
  }
  for (const srv of state.services) {
    srv.employeeIds = [...new Set(srv.employeeIds.filter((id) => present(id) && id !== srv.ownerId))]
    if (srv.permanentlyClosed) continue
    if (srv.ownerId && !present(srv.ownerId)) {
      const former = byId.get(srv.ownerId) ?? null
      const note = assignServiceSuccessor(state, srv, former)
      if (note) {
        addDiaryEntry(state, {
          category: 'evolucao',
          title: `Nova gestão em ${srv.name}`,
          text: `${former?.name ?? 'O anterior responsável'} já não está na aldeia.${note}`,
          residentIds: srv.ownerId ? [srv.ownerId] : [],
          locationId: srv.locationId,
        })
      }
    } else if (srv.ownerId) {
      const owner = byId.get(srv.ownerId)!
      if (owner.workplaceServiceId !== srv.id) {
        for (const other of state.services) {
          if (other.id !== srv.id) other.employeeIds = other.employeeIds.filter((id) => id !== owner.id)
        }
        owner.workplaceServiceId = srv.id
      }
    }
    // Funcionário presente trabalha onde está listado.
    for (const id of srv.employeeIds) {
      const emp = byId.get(id)
      if (emp && emp.workplaceServiceId !== srv.id && !state.services.some((x) => x.ownerId === id)) {
        emp.workplaceServiceId = srv.id
      }
    }
  }
  for (const loc of state.locations) {
    if (loc.type !== 'casa') continue
    loc.residentIds = state.residents
      .filter((r) => r.alive && !r.emigrated && r.homeId === loc.id)
      .map((r) => r.id)
  }
}

/** Trata morte, funeral na igreja/cemitério, luto com deriva de personalidade e herança de casa/negócio */
export function handleDeath(state: WorldState, r: Resident, cause: string): void {
  if (!r.alive) return
  r.alive = false
  r.deathYear = state.clock.year
  r.deathCause = cause
  r.currentAction = g(r, 'Falecido', 'Falecida')
  r.statusIcon = 'none'
  r.locationId = 'cemiterio'
  if (ensureCemeteryLocation(state.locations, state.villageProfile?.layoutSeed)) {
    state.edges = buildPathNetwork(state.locations, state.config.biome ?? state.villageProfile?.biome ?? 'costa', state.edges)
  }

  const heir = findHeir(state, r)
  let inheritanceText = ''
  if (heir && r.money > 0) {
    inheritanceText = ` ${heir.name} herdou ${eur(r.money)}.`
    heir.money = Math.round((heir.money + r.money) * 100) / 100
    r.money = 0
  }
  // Sai de casa/funcionário/dono com sucessão (formado > herdeiro adulto).
  for (const note of detachResidentFromVillage(state, r)) inheritanceText += ` ${note}`

  const church = state.services.find((sv) => sv.id === 'srv_igreja' && !sv.permanentlyClosed
    && state.locations.some((l) => l.id === sv.locationId))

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
        summary: `Faleceu ${r.name} (${cause}). Fui ao funeral${church ? ` na ${church.name}` : ' no cemitério da aldeia'}.`,
        importance: isFamily ? 10 : 7,
        valence: isFamily ? -10 : -6,
        relatedResidentId: r.id,
        locationId: 'cemiterio',
      })
    }
  }

  // Presidente eleito falecido: a sucessão diária (government.ts)
  // regista o interino e marca eleições — não apagar aqui em silêncio.

  addDiaryEntry(state, {
    category: 'morte',
    title: `Falecimento de ${r.name}`,
    text: `Com pesar, a aldeia despediu-se de ${r.name} (${r.age} anos), vítima de ${cause}. ${church ? `O funeral realizou-se na ${church.name} e no cemitério da aldeia.` : 'A despedida fez-se no cemitério da aldeia — ainda não há igreja.'}${inheritanceText}`,
    residentIds: [r.id, ...(heir ? [heir.id] : [])],
    locationId: 'cemiterio',
    isMilestone: true,
  })
}
