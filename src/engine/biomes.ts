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

/** Gentílicos conhecidos (nome normalizado → plural). */
const KNOWN_DEMONYMS: Record<string, string> = {
  valadares: 'valadarenses',
  'alto da serra': 'serranos',
  'campo largo': 'campo-larguenses',
  'pinhal fundo': 'pinhalenses',
  'mare alta': 'maré-altenses',
  'porto pequeno': 'porto-pequenenses',
  'areia branca': 'areia-branquenses',
  'pedra fria': 'pedra-frienses',
  'vale das vacas': 'vale-vacenses',
  'cume alto': 'cume-altenses',
  'terra boa': 'terra-boenses',
  'seara nova': 'seara-novenses',
  'planicie serena': 'planície-serenenses',
  clareira: 'clareirenses',
  'bosque velho': 'bosque-velhenses',
  'fonte fria': 'fonte-frienses',
}

const normalizeName = (name: string) =>
  name.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ')

/**
 * Sugere o gentílico (plural, minúsculas) a partir do nome da aldeia.
 * É só uma sugestão editável no menu de fundação: Valadares →
 * valadarenses, Pinhal → pinhalenses, Clareira → clareirenses…
 */
export function suggestDemonym(villageName: string): string {
  const clean = villageName.trim().replace(/\s+/g, ' ')
  if (!clean) return 'aldeões'
  const known = KNOWN_DEMONYMS[normalizeName(clean)]
  if (known) return known
  // Nomes compostos: o gentílico nasce da última palavra significativa.
  const words = clean.split(' ').filter((w) => !/^(de|da|do|das|dos|e)$/i.test(w))
  let base = (words[words.length - 1] ?? clean).toLowerCase()
  if (base.endsWith('ão')) base = `${base.slice(0, -2)}on`
  else if (base.endsWith('es')) base = base.slice(0, -1) // Valadares → valadare + nses
  else if (/[aeo]$/.test(base)) base = base.slice(0, -1)
  if (base.endsWith('g')) base = `${base}u` // Largo → larguenses
  if (base.endsWith('c')) base = `${base.slice(0, -1)}qu`
  return base.endsWith('e') ? `${base}nses` : `${base}enses`
}

/** Limpa um gentílico escrito pelo utilizador (plural, minúsculas). */
export function normalizeDemonym(raw: string | undefined, villageName: string): string {
  const clean = (raw ?? '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 40)
  return clean || suggestDemonym(villageName)
}

/** Gentílico da aldeia (plural); saves antigos ganham a sugestão. */
export function demonymOf(world: Pick<WorldState, 'villageName' | 'villageProfile'>): string {
  return normalizeDemonym(world.villageProfile?.demonym, world.villageName ?? 'Valadares')
}

export const biomeById = (id: BiomeId): BiomeDef => BIOMES.find((b) => b.id === id) ?? BIOMES[0]

/** Profissão costeira adaptada ao bioma (sem Pescador longe do mar). */
export function professionForBiome(profession: string, biome: BiomeId): string {
  if (profession !== 'Pescador' || biome === 'costa') return profession
  return biome === 'montanha' ? 'Pastor' : biome === 'planicie' ? 'Agricultor' : 'Lenhador'
}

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
  demonym?: string,
): VillageProfile {
  const def = biomeById(biome)
  return {
    id: `aldeia_${villageName.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-')}_${nowMs.toString(36)}`,
    biome, difficulty, foundedAtRealMs: nowMs,
    demonym: normalizeDemonym(demonym, villageName),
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
    // Migração: aldeias existentes ganham gentílico sugerido do nome.
    world.villageProfile.demonym = normalizeDemonym(
      world.villageProfile.demonym, world.villageName ?? 'Valadares')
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
