// Biomas e dificuldade da aldeia — menu de configuração inicial e
// base da futura rede multi-aldeia: cada bioma produz umas coisas e
// falta-lhe outras, o que cria razão real para comércio entre aldeias
// (peixe da costa ⇄ queijo da montanha, cereais da planície, madeira
// da floresta). Sem servidor ainda: o perfil fica guardado no save.

import type { BiomeId, DifficultyId, SimulationConfig, VillageProfile, WorldState } from '../types/simulation'

export interface BiomeDef {
  id: BiomeId
  label: string
  icon: string
  description: string
  specialties: string[]
  lacks: string[]
  startingResources: Record<string, number>
  nameSuggestions: string[]
  /** Ajustes suaves ao motor (sem partir o equilíbrio auditado). */
  configPatch: Partial<SimulationConfig>
}

export const BIOMES: BiomeDef[] = [
  {
    id: 'costa', label: 'Costa', icon: '🌊',
    description: 'Mar, pesca e turistas. Peixe fresco todos os dias — mas pouco pasto e pouca madeira.',
    specialties: ['peixe', 'marisco', 'turismo'],
    lacks: ['queijo', 'leite', 'madeira'],
    startingResources: { peixe: 120, marisco: 40, sal: 30 },
    nameSuggestions: ['Valadares', 'Maré Alta', 'Porto Pequeno', 'Areia Branca'],
    configPatch: { touristsEnabled: true, visitorFrequency: 'normal' },
  },
  {
    id: 'montanha', label: 'Montanha', icon: '⛰️',
    description: 'Pastos altos, vacas e queijo curado. Invernos duros e o mar fica longe.',
    specialties: ['queijo', 'leite', 'lã'],
    lacks: ['peixe', 'marisco', 'cereais'],
    startingResources: { queijo: 90, leite: 110, lã: 50 },
    nameSuggestions: ['Alto da Serra', 'Pedra Fria', 'Vale das Vacas', 'Cume Alto'],
    configPatch: { touristsEnabled: true, visitorFrequency: 'raro', illnessProbability: 0.0003 },
  },
  {
    id: 'planicie', label: 'Planície', icon: '🌾',
    description: 'Terras de pão: cereais, hortas e feiras. Sem mar nem montanha, vive da terra.',
    specialties: ['cereais', 'hortícolas', 'azeite'],
    lacks: ['peixe', 'madeira', 'queijo'],
    startingResources: { cereais: 160, hortícolas: 90, azeite: 40 },
    nameSuggestions: ['Campo Largo', 'Terra Boa', 'Seára Nova', 'Planície Serena'],
    configPatch: { visitorFrequency: 'normal' },
  },
  {
    id: 'floresta', label: 'Floresta', icon: '🌲',
    description: 'Pinheiros, madeira e cogumelos. Sombra fresca, caminhos estreitos, poucos turistas.',
    specialties: ['madeira', 'cogumelos', 'mel'],
    lacks: ['peixe', 'cereais', 'leite'],
    startingResources: { madeira: 150, cogumelos: 45, mel: 35 },
    nameSuggestions: ['Pinhal Fundo', 'Clareira', 'Bosque Velho', 'Fonte Fria'],
    configPatch: { visitorFrequency: 'raro', circusEnabled: false },
  },
]

export const biomeById = (id: BiomeId): BiomeDef => BIOMES.find((b) => b.id === id) ?? BIOMES[0]

export interface DifficultyDef {
  id: DifficultyId
  label: string
  description: string
  /** Multiplica dinheiro inicial de residentes e caixa dos serviços. */
  moneyMultiplier: number
  /** Orçamento inicial extra da Junta (€). */
  governmentBonus: number
  configPatch: Partial<SimulationConfig>
}

export const DIFFICULTIES: DifficultyDef[] = [
  {
    id: 'tranquila', label: 'Tranquila',
    description: 'Mais recursos iniciais e menos imprevistos. Para observar sem stress.',
    moneyMultiplier: 1.4, governmentBonus: 600,
    configPatch: { eventProbability: 0.07, illnessProbability: 0.00018 },
  },
  {
    id: 'normal', label: 'Normal',
    description: 'O equilíbrio de sempre: nem fácil, nem cruel.',
    moneyMultiplier: 1, governmentBonus: 0,
    configPatch: {},
  },
  {
    id: 'desafiante', label: 'Desafiante',
    description: 'Pouco dinheiro, mais eventos e doença. A Junta vai ter de trabalhar.',
    moneyMultiplier: 0.65, governmentBonus: -200,
    configPatch: { eventProbability: 0.16, illnessProbability: 0.00038 },
  },
]

export const difficultyById = (id: DifficultyId): DifficultyDef =>
  DIFFICULTIES.find((d) => d.id === id) ?? DIFFICULTIES[1]

/** Config completa a partir das escolhas do menu de configuração. */
export function buildSetupConfig(biome: BiomeId, difficulty: DifficultyId): Partial<SimulationConfig> {
  return {
    biome, difficulty,
    ...biomeById(biome).configPatch,
    ...difficultyById(difficulty).configPatch,
  }
}

export function createVillageProfile(
  villageName: string, biome: BiomeId, difficulty: DifficultyId, nowMs = Date.now(),
): VillageProfile {
  const def = biomeById(biome)
  return {
    id: `aldeia_${villageName.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-')}_${nowMs.toString(36)}`,
    biome, difficulty, foundedAtRealMs: nowMs,
    resources: { ...def.startingResources },
    specialties: [...def.specialties],
    lacks: [...def.lacks],
    tradePartners: [],
  }
}

/**
 * Saves antigos (Valadares costeira) ganham perfil sem tocar em mais
 * nada: progresso, residentes e nome ficam exatamente como estavam.
 */
export function ensureVillageProfile(world: WorldState): VillageProfile {
  if (world.villageProfile && biomeById(world.villageProfile.biome)) {
    world.villageProfile.tradePartners ??= []
    world.villageProfile.resources ??= {}
    world.villageProfile.layoutFingerprint ??= 'lay_classico_valadares'
    return world.villageProfile
  }
  world.villageProfile = createVillageProfile(
    world.villageName ?? 'Valadares',
    world.config?.biome ?? 'costa',
    world.config?.difficulty ?? 'normal',
    world.lastRealTimestampMs || Date.now(),
  )
  return world.villageProfile
}
