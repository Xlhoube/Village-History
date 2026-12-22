// Residentes iniciais de Valadares (Vila Nova de Gaia)
// Inclui o pescador Zé Manel e famílias com personalidades, valores, gostos e objetivos ricos.

import type { LifeStage, Location, Relationship, Resident, ResidentAppearance } from '../types/simulation'

export function getLifeStage(age: number): LifeStage {
  if (age < 3) return 'bebe'
  if (age < 13) return 'crianca'
  if (age < 20) return 'jovem'
  if (age < 65) return 'adulto'
  return 'idoso'
}

interface ResidentSeed {
  id: string
  firstName: string
  lastName: string
  gender: 'F' | 'M'
  age: number
  birthMonth: number
  birthDay: number
  profession: string
  homeId: string
  workplaceServiceId: string | null
  money: number
  personality: Resident['personality']
  temperament: Resident['temperament']
  values: string[]
  likes: string[]
  fears: string[]
  lifeGoal: string
  partnerId?: string
  isMarried?: boolean
  isClergy?: boolean
  parentIds?: string[]
  appearance: ResidentAppearance
}

const INITIAL_SEEDS: ResidentSeed[] = [
  {
    id: 'res_1',
    firstName: 'Zé Manel',
    lastName: 'Ferreira',
    gender: 'M',
    age: 58,
    birthMonth: 6,
    birthDay: 14,
    profession: 'Pescador',
    homeId: 'casa_1',
    workplaceServiceId: 'srv_pesca',
    money: 1650,
    personality: { abertura: 52, conscienciosidade: 76, extroversao: 64, amabilidade: 78, neuroticismo: 34 },
    temperament: 'calmo',
    values: ['Honestidade', 'Respeito pelo mar', 'Tradição'],
    likes: ['Madrugadas no cais', 'Sardinha assada', 'Café quente'],
    fears: ['Temporais de inverno', 'Escassez de peixe'],
    lifeGoal: 'Manter a pesca viva em Valadares até à reforma',
    partnerId: 'res_2',
    isMarried: true,
    appearance: { skinTone: '#d9a47e', hairColor: '#6b7280', shirtColor: '#1e4e8c', pantsColor: '#374151', hairStyle: 'curto', hasHat: true },
  },
  {
    id: 'res_2',
    firstName: 'Rosa',
    lastName: 'Ferreira',
    gender: 'F',
    age: 55,
    birthMonth: 3,
    birthDay: 19,
    profession: 'Padeira',
    homeId: 'casa_1',
    workplaceServiceId: 'srv_padaria',
    money: 1850,
    personality: { abertura: 48, conscienciosidade: 88, extroversao: 74, amabilidade: 86, neuroticismo: 38 },
    temperament: 'alegre',
    values: ['Família', 'Generosidade', 'Trabalho duro'],
    likes: ['Cheiro a pão quente', 'Conversa no balcão', 'Camélias'],
    fears: ['Falta de farinha', 'Ver o marido em alto mar com tempestade'],
    lifeGoal: 'Que nunca falte pão fresco na mesa da aldeia',
    partnerId: 'res_1',
    isMarried: true,
    appearance: { skinTone: '#e7be9c', hairColor: '#5c3d2e', shirtColor: '#c96f3a', pantsColor: '#4a5568', hairStyle: 'lenco' },
  },
  {
    id: 'res_3',
    firstName: 'Tiago',
    lastName: 'Ferreira',
    gender: 'M',
    age: 26,
    birthMonth: 9,
    birthDay: 4,
    profession: 'Tipógrafo',
    homeId: 'casa_7',
    workplaceServiceId: 'srv_grafica',
    money: 1280,
    personality: { abertura: 78, conscienciosidade: 66, extroversao: 60, amabilidade: 70, neuroticismo: 44 },
    temperament: 'calmo',
    values: ['Criatividade', 'Independência', 'Amizade'],
    likes: ['Livros antigos', 'Passeio marítimo', 'Música acústica'],
    fears: ['Ficar sem futuro profissional'],
    lifeGoal: 'Modernizar a oficina gráfica e construir família',
    parentIds: ['res_1', 'res_2'],
    appearance: { skinTone: '#e2b48f', hairColor: '#2d1f18', shirtColor: '#3f536e', pantsColor: '#2b3440', hairStyle: 'caracol' },
  },
  {
    id: 'res_4',
    firstName: 'António',
    lastName: 'Sousa',
    gender: 'M',
    age: 49,
    birthMonth: 11,
    birthDay: 8,
    profession: 'Dono do Café',
    homeId: 'casa_2',
    workplaceServiceId: 'srv_cafe',
    money: 2100,
    personality: { abertura: 62, conscienciosidade: 70, extroversao: 90, amabilidade: 80, neuroticismo: 36 },
    temperament: 'sociavel',
    values: ['Convívio', 'Hospitalidade', 'Lealdade'],
    likes: ['Futebol ao domingo', 'Histórias antigas', 'Esplanada cheia'],
    fears: ['Solidão', 'Invernos vazios'],
    lifeGoal: 'Fazer do Café Atlântico o coração de Valadares',
    partnerId: 'res_5',
    isMarried: true,
    appearance: { skinTone: '#d9a47e', hairColor: '#3b2f2f', shirtColor: '#2563a6', pantsColor: '#2f3640', hairStyle: 'curto' },
  },
  {
    id: 'res_5',
    firstName: 'Helena',
    lastName: 'Sousa',
    gender: 'F',
    age: 46,
    birthMonth: 4,
    birthDay: 22,
    profession: 'Empregada de Café',
    homeId: 'casa_2',
    workplaceServiceId: 'srv_cafe',
    money: 1520,
    personality: { abertura: 58, conscienciosidade: 74, extroversao: 82, amabilidade: 84, neuroticismo: 46 },
    temperament: 'sociavel',
    values: ['Harmonia', 'Cuidar da família', 'Simpatia'],
    likes: ['Pastéis de nata', 'Festa de S. João', 'Passeios ao entardecer'],
    fears: ['Intriga maldosa', 'Doença na família'],
    lifeGoal: 'Ver os filhos felizes e bem encaminhados',
    partnerId: 'res_4',
    isMarried: true,
    appearance: { skinTone: '#ebc4a5', hairColor: '#6d3f22', shirtColor: '#d47451', pantsColor: '#3a4a5e', hairStyle: 'comprido' },
  },
  {
    id: 'res_6',
    firstName: 'Inês',
    lastName: 'Sousa',
    gender: 'F',
    age: 9,
    birthMonth: 7,
    birthDay: 12,
    profession: 'Estudante',
    homeId: 'casa_2',
    workplaceServiceId: 'srv_escola',
    money: 45,
    personality: { abertura: 82, conscienciosidade: 62, extroversao: 78, amabilidade: 80, neuroticismo: 35 },
    temperament: 'alegre',
    values: ['Curiosidade', 'Amizade'],
    likes: ['Conchas na praia', 'Desenhar', 'Gelados'],
    fears: ['Trovoadas', 'Testes de matemática'],
    lifeGoal: 'Descobrir o mundo inteiro',
    parentIds: ['res_4', 'res_5'],
    appearance: { skinTone: '#f0cbb0', hairColor: '#543525', shirtColor: '#e0a938', pantsColor: '#2c5282', hairStyle: 'comprido' },
  },
  {
    id: 'res_7',
    firstName: 'Maria',
    lastName: 'Nunes',
    gender: 'F',
    age: 52,
    birthMonth: 1,
    birthDay: 27,
    profession: 'Merceeira',
    homeId: 'casa_3',
    workplaceServiceId: 'srv_mercado',
    money: 1940,
    personality: { abertura: 44, conscienciosidade: 85, extroversao: 68, amabilidade: 62, neuroticismo: 58 },
    temperament: 'reservado',
    values: ['Rigor', 'Poupança', 'Justiça'],
    likes: ['Contas certas', 'Fruta da época', 'Jardim'],
    fears: ['Desperdício', 'Falta de abastecimento'],
    lifeGoal: 'Ter sempre o mercado abastecido com qualidade',
    appearance: { skinTone: '#e5b895', hairColor: '#443228', shirtColor: '#2f6f55', pantsColor: '#374151', hairStyle: 'caracol' },
  },
  {
    id: 'res_8',
    firstName: 'Dr.ª Sofia',
    lastName: 'Mendes',
    gender: 'F',
    age: 34,
    birthMonth: 8,
    birthDay: 18,
    profession: 'Médica',
    homeId: 'casa_4',
    workplaceServiceId: 'srv_saude',
    money: 2450,
    personality: { abertura: 76, conscienciosidade: 90, extroversao: 58, amabilidade: 88, neuroticismo: 42 },
    temperament: 'calmo',
    values: ['Compaixão', 'Ciência', 'Dever'],
    likes: ['Caminhar na areia', 'Leitura', 'Chá de cidreira'],
    fears: ['Surtos de gripe no inverno', 'Não chegar a tempo'],
    lifeGoal: 'Melhorar a saúde pública de Valadares',
    appearance: { skinTone: '#ecc5a8', hairColor: '#281d17', shirtColor: '#e8f1f2', pantsColor: '#2b7a78', hairStyle: 'comprido' },
  },
  {
    id: 'res_9',
    firstName: 'Prof. Carlos',
    lastName: 'Almeida',
    gender: 'M',
    age: 42,
    birthMonth: 2,
    birthDay: 11,
    profession: 'Professor',
    homeId: 'casa_4',
    workplaceServiceId: 'srv_escola',
    money: 1750,
    personality: { abertura: 80, conscienciosidade: 79, extroversao: 54, amabilidade: 76, neuroticismo: 48 },
    temperament: 'calmo',
    values: ['Educação', 'Cultura', 'Empatia'],
    likes: ['História de Gaia', 'Café expresso', 'Aprender coisas novas'],
    fears: ['Falta de livros', 'Ver a aldeia esvaziar-se'],
    lifeGoal: 'Inspirar as crianças de Valadares a sonhar alto',
    appearance: { skinTone: '#dfa983', hairColor: '#3f3026', shirtColor: '#b54c3b', pantsColor: '#3e4c59', hairStyle: 'curto' },
  },
  {
    id: 'res_10',
    firstName: 'Rui',
    lastName: 'Oliveira',
    gender: 'M',
    age: 37,
    birthMonth: 10,
    birthDay: 5,
    profession: 'Dono da Gráfica',
    homeId: 'casa_6',
    workplaceServiceId: 'srv_grafica',
    money: 2680,
    personality: { abertura: 68, conscienciosidade: 82, extroversao: 62, amabilidade: 66, neuroticismo: 50 },
    temperament: 'calmo',
    values: ['Ambição', 'Qualidade', 'Progresso'],
    likes: ['Máquinas bem afinadas', 'Negócios locais', 'Mar bravo'],
    fears: ['Crise económica', 'Avarias nas prensas'],
    lifeGoal: 'Tornar a oficina gráfica referência no distrito do Porto',
    partnerId: 'res_11',
    isMarried: true,
    appearance: { skinTone: '#d8a27a', hairColor: '#231c19', shirtColor: '#486581', pantsColor: '#243b53', hairStyle: 'curto' },
  },
  {
    id: 'res_11',
    firstName: 'Beatriz',
    lastName: 'Oliveira',
    gender: 'F',
    age: 33,
    birthMonth: 5,
    birthDay: 14,
    profession: 'Comercial em Gaia',
    homeId: 'casa_6',
    workplaceServiceId: 'srv_autocarro',
    money: 1620,
    personality: { abertura: 74, conscienciosidade: 72, extroversao: 76, amabilidade: 72, neuroticismo: 45 },
    temperament: 'sociavel',
    values: ['Equilíbrio', 'Família', 'Otimismo'],
    likes: ['Autocarro das oito', 'Jantares de família', 'Sol de verão'],
    fears: ['Greves de transportes', 'Atrasos'],
    lifeGoal: 'Conciliar trabalho em Gaia com a paz de Valadares',
    partnerId: 'res_10',
    isMarried: true,
    appearance: { skinTone: '#ebc09e', hairColor: '#7a4b2a', shirtColor: '#c26e75', pantsColor: '#374151', hairStyle: 'comprido' },
  },
  {
    id: 'res_12',
    firstName: 'Padre Joaquim',
    lastName: 'Costa',
    gender: 'M',
    age: 66,
    birthMonth: 12,
    birthDay: 2,
    isClergy: true,
    profession: 'Pároco',
    homeId: 'casa_5',
    workplaceServiceId: 'srv_igreja',
    money: 1420,
    personality: { abertura: 56, conscienciosidade: 84, extroversao: 60, amabilidade: 92, neuroticismo: 28 },
    temperament: 'calmo',
    values: ['Fé', 'Solidariedade', 'Perdão'],
    likes: ['Silêncio da igreja', 'Visitar idosos', 'Missa cantada'],
    fears: ['Desunião na aldeia'],
    lifeGoal: 'Apoiar cada família nos momentos bons e difíceis',
    appearance: { skinTone: '#e0b391', hairColor: '#b5bbc2', shirtColor: '#222831', pantsColor: '#1a1e24', hairStyle: 'careca' },
  },
  {
    id: 'res_13',
    firstName: 'Dona Lurdes',
    lastName: 'Ribeiro',
    gender: 'F',
    age: 74,
    birthMonth: 11,
    birthDay: 21,
    profession: 'Reformada',
    homeId: 'casa_5',
    workplaceServiceId: null,
    money: 1180,
    personality: { abertura: 40, conscienciosidade: 76, extroversao: 70, amabilidade: 72, neuroticismo: 62 },
    temperament: 'melancolico',
    values: ['Memória', 'Fé', 'Boa vizinhança'],
    likes: ['Missa matinal', 'Novidades na praça', 'Pão de ló'],
    fears: ['Frio de inverno', 'Ser esquecida'],
    lifeGoal: 'Guardar as histórias antigas de Valadares',
    appearance: { skinTone: '#e7c3a8', hairColor: '#d1d5db', shirtColor: '#5c6b73', pantsColor: '#3d405b', hairStyle: 'lenco' },
  },
  {
    id: 'res_14',
    firstName: 'Duarte',
    lastName: 'Martins',
    gender: 'M',
    age: 29,
    birthMonth: 3,
    birthDay: 8,
    profession: 'Motorista',
    homeId: 'casa_3',
    workplaceServiceId: 'srv_autocarro',
    money: 1340,
    personality: { abertura: 65, conscienciosidade: 60, extroversao: 74, amabilidade: 68, neuroticismo: 54 },
    temperament: 'impulsivo',
    values: ['Liberdade', 'Companheirismo', 'Verdade'],
    likes: ['Estrada vazia', 'Café com cheirinho', 'Surf em Valadares'],
    fears: ['Ficar preso numa rotina'],
    lifeGoal: 'Poupar para abrir uma casa de férias junto à praia',
    appearance: { skinTone: '#d9a47e', hairColor: '#4a321f', shirtColor: '#2d6a4f', pantsColor: '#2b3440', hairStyle: 'curto' },
  },
  // Residentes extra opcionais se initialResidentCount > 14
  {
    id: 'res_15',
    firstName: 'Mariana',
    lastName: 'Pereira',
    gender: 'F',
    age: 24,
    birthMonth: 6,
    birthDay: 29,
    profession: 'Ajudante de Padaria',
    homeId: 'casa_7',
    workplaceServiceId: 'srv_padaria',
    money: 980,
    personality: { abertura: 75, conscienciosidade: 64, extroversao: 70, amabilidade: 82, neuroticismo: 42 },
    temperament: 'alegre',
    values: ['Criatividade', 'Bondade'],
    likes: ['Fotografia do mar', 'Doces conventuais', 'Conversar ao sol'],
    fears: ['Ficar parada no tempo'],
    lifeGoal: 'Aprender a fazer o melhor pão da região',
    appearance: { skinTone: '#edd0b7', hairColor: '#8d5524', shirtColor: '#d98a2b', pantsColor: '#374151', hairStyle: 'comprido' },
  },
  {
    id: 'res_16',
    firstName: 'Lucas',
    lastName: 'Oliveira',
    gender: 'M',
    age: 7,
    birthMonth: 9,
    birthDay: 16,
    profession: 'Estudante',
    homeId: 'casa_6',
    workplaceServiceId: 'srv_escola',
    money: 25,
    personality: { abertura: 70, conscienciosidade: 52, extroversao: 80, amabilidade: 74, neuroticismo: 40 },
    temperament: 'alegre',
    values: ['Brincadeira', 'Coragem'],
    likes: ['Futebol', 'Onda na praia', 'Histórias de pescadores'],
    fears: ['Escuro'],
    lifeGoal: 'Ser capitão de barco ou futebolista',
    parentIds: ['res_10', 'res_11'],
    appearance: { skinTone: '#e3b896', hairColor: '#382519', shirtColor: '#3b82f6', pantsColor: '#1f2937', hairStyle: 'curto' },
  },
]

function makeBaseRelationship(targetId: string, friendship: number, romance = 0, familyRole?: Relationship['familyRole']): Relationship {
  return {
    targetId,
    friendship,
    romance,
    rivalry: 0,
    familyRole,
    pendingPromise: null,
    lastInteractionTick: 0,
  }
}

/** Constrói a população inicial de residentes (entre 12 e 16 por omissão) e liga às casas */
export function createInitialResidents(
  locations: Location[],
  startYear: number,
  targetCount: number
): Resident[] {
  const count = Math.max(12, Math.min(INITIAL_SEEDS.length, targetCount))
  const chosen = INITIAL_SEEDS.slice(0, count)
  const locMap = new Map(locations.map((l) => [l.id, l]))

  // Limpar lista de moradores nas casas
  for (const loc of locations) {
    if (loc.type === 'casa') loc.residentIds = []
  }

  const residents: Resident[] = chosen.map((s) => {
    const home = locMap.get(s.homeId) ?? locations.find((l) => l.type === 'casa')!
    if (!home.residentIds) home.residentIds = []
    home.residentIds.push(s.id)

    return {
      id: s.id,
      name: `${s.firstName} ${s.lastName}`,
      firstName: s.firstName,
      lastName: s.lastName,
      gender: s.gender,
      age: s.age,
      birthMonth: s.birthMonth,
      birthDay: s.birthDay,
      birthYear: startYear - s.age,
      alive: true,
      emigrated: false,
      isClergy: Boolean(s.isClergy),
      lifeStage: getLifeStage(s.age),
      profession: s.profession,
      homeId: home.id,
      workplaceServiceId: s.workplaceServiceId,
      money: s.money,
      mood: 28,
      personality: { ...s.personality },
      temperament: s.temperament,
      values: [...s.values],
      likes: [...s.likes],
      fears: [...s.fears],
      lifeGoal: s.lifeGoal,
      needs: {
        fome: 72,
        sono: 78,
        energia: 76,
        saude: s.age >= 70 ? 74 : 92,
        dinheiro: Math.min(100, Math.round(s.money / 24)),
        socializacao: 62,
        diversao: 58,
        proposito: 68,
      },
      isSick: false,
      sicknessSeverity: 0,
      sicknessTicksLeft: 0,
      griefTicksLeft: 0,
      pregnancy: null,
      parentIds: [...(s.parentIds ?? [])],
      partnerId: s.partnerId && chosen.some((c) => c.id === s.partnerId) ? s.partnerId : null,
      isMarried: Boolean(s.isMarried && s.partnerId && chosen.some((c) => c.id === s.partnerId)),
      childIds: [],
      locationId: home.id,
      targetLocationId: home.id,
      x: home.doorX,
      y: home.doorY,
      currentPath: [],
      currentAction: 'Em casa a preparar o dia',
      statusIcon: 'none',
      relationships: {},
      memories: [],
      knownRumorIds: [],
      workStreak: 4,
      appearance: { ...s.appearance },
      educationLevel: s.age >= 18 ? 75 : s.age * 6,
    }
  })

  const resMap = new Map(residents.map((r) => [r.id, r]))

  // Ligar cônjuges, pais e filhos + criar amizades de vizinhança iniciais
  for (const r of residents) {
    if (r.partnerId && resMap.has(r.partnerId)) {
      r.relationships[r.partnerId] = makeBaseRelationship(r.partnerId, 82, 86, 'conjuge')
    }
    for (const pid of r.parentIds) {
      const parent = resMap.get(pid)
      if (!parent) continue
      if (!parent.childIds.includes(r.id)) parent.childIds.push(r.id)
      r.relationships[pid] = makeBaseRelationship(
        pid,
        78,
        0,
        parent.gender === 'F' ? 'mae' : 'pai'
      )
      parent.relationships[r.id] = makeBaseRelationship(
        r.id,
        85,
        0,
        r.gender === 'F' ? 'filha' : 'filho'
      )
    }
  }

  // Conhecidos iniciais da pequena aldeia de Valadares
  for (let i = 0; i < residents.length; i++) {
    for (let j = i + 1; j < residents.length; j++) {
      const a = residents[i]
      const b = residents[j]
      if (!a.relationships[b.id]) {
        const sameWork = a.workplaceServiceId && a.workplaceServiceId === b.workplaceServiceId
        const sameHome = a.homeId === b.homeId
        const baseFriend = sameWork ? 44 : sameHome ? 55 : 22
        a.relationships[b.id] = makeBaseRelationship(b.id, baseFriend)
        b.relationships[a.id] = makeBaseRelationship(a.id, baseFriend)
      }
    }
  }

  return residents
}

/** Primeiros habitantes mostrados/editáveis no menu de configuração. */
export const INITIAL_RESIDENT_PREVIEW = INITIAL_SEEDS.slice(0, 8).map((s) => ({
  firstName: s.firstName, lastName: s.lastName, profession: s.profession,
  temperament: s.temperament, age: s.age, gender: s.gender,
  personality: { ...s.personality },
}))

/** Dois casais colonos que fundam uma aldeia nova. */
export const COLONIST_PREVIEW = [INITIAL_SEEDS[0], INITIAL_SEEDS[1], INITIAL_SEEDS[3], INITIAL_SEEDS[4]].map((s) => ({
  firstName: s.firstName, lastName: s.lastName, profession: 'Colono', temperament: s.temperament,
  age: s.id === 'res_1' ? 31 : s.id === 'res_2' ? 29 : s.id === 'res_4' ? 34 : 32,
  gender: s.gender, personality: { ...s.personality },
}))
