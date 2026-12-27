// Biomas da aldeia — menu de configuração inicial e
// base da futura rede multi-aldeia: cada bioma produz umas coisas e
// falta-lhe outras, o que cria razão real para comércio entre aldeias
// (peixe da costa ⇄ queijo da montanha, cereais da planície, madeira
// da floresta). Sem servidor ainda: o perfil fica guardado no save.

import type { BiomeId, SimulationConfig, VillageProfile, WorldState } from '../types/simulation'
import { ensureFoundedYear } from './generations'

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
    startingResources: { peixe: 145, marisco: 50, sal: 35 },
    nameSuggestions: ['Baía Clara', 'Maré Alta', 'Porto Pequeno', 'Areia Branca'],
    configPatch: { touristsEnabled: true, visitorFrequency: 'normal' },
  },
  {
    id: 'montanha', label: 'Montanha', icon: '⛰️',
    description: 'Pastos altos, vacas e queijo curado. Invernos duros e o mar fica longe.',
    specialties: ['queijo', 'leite', 'lã'],
    lacks: ['peixe', 'marisco', 'cereais'],
    startingResources: { queijo: 85, leite: 100, lã: 45 },
    nameSuggestions: ['Alto da Serra', 'Pedra Fria', 'Vale das Vacas', 'Cume Alto'],
    configPatch: { touristsEnabled: true, visitorFrequency: 'raro', illnessProbability: 0.0003 },
  },
  {
    id: 'planicie', label: 'Planície', icon: '🌾',
    description: 'Terras de pão: cereais, hortas e feiras. Sem mar nem montanha, vive da terra.',
    specialties: ['cereais', 'hortícolas', 'azeite'],
    lacks: ['peixe', 'madeira', 'queijo'],
    startingResources: { cereais: 125, hortícolas: 70, azeite: 35 },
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

/**
 * Config a partir do bioma escolhido. Não há dificuldade à escolha:
 * dinheiro, caixa dos serviços, orçamento da Junta e total de
 * recursos iniciais são iguais para todos os jogadores — muda só o
 * tipo de recursos de cada bioma, para haver comércio entre aldeias.
 */
export function buildSetupConfig(biome: BiomeId): Partial<SimulationConfig> {
  return { biome, ...biomeById(biome).configPatch }
}

export function createVillageProfile(
  villageName: string, biome: BiomeId, nowMs = Date.now(),
  demonym?: string,
): VillageProfile {
  const def = biomeById(biome)
  return {
    id: `aldeia_${villageName.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-')}_${nowMs.toString(36)}`,
    biome, foundedAtRealMs: nowMs,
    demonym: normalizeDemonym(demonym, villageName),
    resources: { ...def.startingResources },
    specialties: [...def.specialties],
    lacks: [...def.lacks],
    tradePartners: [],
  }
}

/** Aldeias fora da costa criadas antes da correção: sem praia/cais/pesca. */
export function adaptCoastalNames(world: WorldState): void {
  const biome = world.villageProfile?.biome ?? world.config?.biome ?? 'costa'
  if (biome === 'costa') return
  const names = {
    floresta: ['Clareira do Bosque', 'Serraria do Pinhal', 'Paragem da Floresta', 'Café da Clareira', 'Mercado do Bosque'],
    montanha: ['Miradouro da Serra', 'Queijaria da Serra', 'Paragem da Serra', 'Café da Serra', 'Mercado da Serra'],
    planicie: ['Largo da Feira', 'Celeiro da Terra Boa', 'Paragem do Campo', 'Café da Terra Boa', 'Mercado do Campo'],
  }[biome]
  const loc = (id: string) => world.locations?.find((l) => l.id === id)
  const praia = loc('praia'); if (praia && /praia/i.test(praia.name)) { praia.name = names[0]; praia.type = 'praca' }
  const pesca = loc('pesca'); if (pesca && /cais|pesca/i.test(pesca.name)) pesca.name = names[1]
  const cais = loc('cais'); if (cais && /cais|embarcadouro/i.test(cais.name)) { cais.name = names[2]; cais.type = 'paragem_autocarro' }
  const cafe = loc('cafe'); if (cafe && /atlântico/i.test(cafe.name)) cafe.name = names[3]
  const mercado = loc('mercado'); if (mercado && /maré/i.test(mercado.name)) mercado.name = names[4]
  for (const sv of world.services ?? []) {
    if (sv.id === 'srv_pesca' && /pesca/i.test(sv.name)) sv.name = names[1]
    if (sv.id === 'srv_cafe' && /atlântico/i.test(sv.name)) sv.name = names[3]
    if (sv.id === 'srv_mercado' && /maré/i.test(sv.name)) sv.name = names[4]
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
    // Migração: a dificuldade escolhível acabou (recursos iguais).
    delete (world.villageProfile as { difficulty?: unknown }).difficulty
    // Migração: calendário por gerações — ano de fundação estimado dos ticks.
    ensureFoundedYear(world)
    adaptCoastalNames(world)
    return world.villageProfile
  }
  world.villageProfile = createVillageProfile(
    world.villageName ?? 'Valadares',
    world.config?.biome ?? 'costa',
    world.lastRealTimestampMs || Date.now(),
  )
  ensureFoundedYear(world)
  return world.villageProfile
}
