// Interação entre aldeias: comércio entre biomas, migrações de
// habitantes e partilha de ideias/rumores.
//
// Com aldeias reais (Neon), as trocas viajam pela tabela `trocas`
// (api/trocas.ts valida token, bens, quantidades e limites). Sem rede
// ou sem parceiras reais, as vizinhas procedurais fazem de mercado
// local — a dinâmica (excedente ⇄ escassez, preços, transporte) é a
// mesma, só muda o parceiro.
//
// Regras de consentimento/limites:
// - comércio só é aceite se a aldeia recetora precisa do bem (falta-lhe
//   ou stock baixo) e a Junta tem orçamento para pagar;
// - migração só é aceite com habitação e população abaixo do teto, e
//   no máximo 1 migrante recebido por semana simulada;
// - quem sai leva memória, família (referências) e dinheiro; quem
//   chega entra como residente com casa e procura de colocação.

import type {
  BiomeId, InterVillageState, PartnerVillage, Resident, VillageExchange, WorldState,
} from '../types/simulation'
import { ensureVillageProfile } from './biomes'
import { addDiaryEntry } from './diary'
import { ensureGovernment, recordLedger } from './government'
import { generateNeighborVillages } from './neighbors'
import { chance, pickOne } from './prng'
import { emigrateResident } from './lifecycle'
import { eur } from '../format'
import { makeArrival } from './arrivals'
import { hasVisitorAccess, visitorAccessMissing } from './visitors'

/**
 * Trocas comerciais exigem pelo menos um acesso exterior funcional
 * (estação de comboio, paragem/autocarro de estrada ou cais).
 */
export function hasExternalTradeAccess(state: WorldState): boolean {
  return hasVisitorAccess(state)
}

export function externalTradeAccessMissing(state: WorldState): string[] {
  return visitorAccessMissing(state)
}

/** Catálogo de bens transacionáveis e preço base por unidade (€). */
export const GOODS: Record<string, { label: string; basePrice: number }> = {
  peixe: { label: 'peixe', basePrice: 3.2 },
  marisco: { label: 'marisco', basePrice: 6.5 },
  sal: { label: 'sal', basePrice: 1.1 },
  turismo: { label: 'pacotes de turismo', basePrice: 9 },
  queijo: { label: 'queijo', basePrice: 5.8 },
  leite: { label: 'leite', basePrice: 1.6 },
  'lã': { label: 'lã', basePrice: 4.2 },
  cereais: { label: 'cereais', basePrice: 1.9 },
  'hortícolas': { label: 'hortícolas', basePrice: 2.4 },
  frutas: { label: 'frutas', basePrice: 2.8 },
  ovos: { label: 'ovos', basePrice: 2.4 },
  azeite: { label: 'azeite', basePrice: 7.5 },
  madeira: { label: 'madeira', basePrice: 4.8 },
  pedra: { label: 'pedra e tijolo', basePrice: 4.2 },
  ferro: { label: 'minério de ferro', basePrice: 4.6 },
  ferramentas: { label: 'ferramentas e ferragens', basePrice: 16.5 },
  materiais: { label: 'materiais de obra', basePrice: 8.5 },
  ervas: { label: 'ervas medicinais', basePrice: 2.4 },
  medicamentos: { label: 'medicamentos', basePrice: 5.5 },
  roupa_la: { label: 'roupa de lã', basePrice: 15.0 },
  moveis: { label: 'móveis', basePrice: 28.0 },
  pao: { label: 'pão e broa', basePrice: 2.6 },
  farinha: { label: 'farinha', basePrice: 1.6 },
  cogumelos: { label: 'cogumelos', basePrice: 5.5 },
  mel: { label: 'mel', basePrice: 6.8 },
}

export const MAX_EXCHANGE_QUANTITY = 60
export const MAX_EXCHANGE_PRICE = 900

/** Transporte plausível entre biomas. */
export function transportBetween(
  from: BiomeId, to: BiomeId,
): 'comboio' | 'barco' | 'autocarro' {
  if (from === 'costa' && to === 'costa') return 'barco'
  if (from === 'montanha' || to === 'montanha') return 'comboio'
  return 'autocarro'
}

const transportLabel = (t: string) =>
  t === 'comboio' ? 'de comboio'
  : t === 'barco' ? 'de barco'
  : t === 'autocarro' ? 'de autocarro'
  : 'de carrinha pela estrada'

export type RealTransport = 'comboio' | 'barco' | 'autocarro' | 'carrinha'

/**
 * Transporte que existe mesmo nesta aldeia: comboio só com estação,
 * barco só com cais (e parceira costeira), autocarro só com o serviço
 * aberto. Sem nada disto, a carga/pessoa vai de carrinha pela estrada
 * — nunca «de comboio» numa aldeia sem estação.
 */
export function realTransport(
  state: WorldState, toBiome: BiomeId,
): RealTransport {
  const preferred = transportBetween(ensureVillageProfile(state).biome, toBiome)
  const hasStation = state.locations.some((l) => l.id === 'estacao_comboio')
  const hasPier = state.locations.some((l) => l.id === 'cais' && l.type === 'cais')
  const hasBus = state.services.some(
    (sv) => sv.id === 'srv_autocarro' && !sv.permanentlyClosed)
  if (preferred === 'comboio' && hasStation) return 'comboio'
  if (preferred === 'barco' && hasPier) return 'barco'
  if (hasBus) return 'autocarro'
  if (hasStation) return 'comboio'
  if (hasPier && toBiome === 'costa') return 'barco'
  return 'carrinha'
}

/** Transporte anunciado por outra aldeia, corrigido ao que cá existe. */
function plausibleArrivalTransport(
  state: WorldState, announced: string | undefined,
): RealTransport {
  if (announced === 'comboio' &&
      !state.locations.some((l) => l.id === 'estacao_comboio')) return 'carrinha'
  if (announced === 'barco' &&
      !state.locations.some((l) => l.id === 'cais' && l.type === 'cais')) return 'carrinha'
  if (announced === 'autocarro' &&
      !state.services.some((sv) => sv.id === 'srv_autocarro' && !sv.permanentlyClosed)) {
    return 'carrinha'
  }
  return (announced as RealTransport) ?? 'carrinha'
}

export interface Producer { serviceId: string; serviceName: string; workerNames: string[] }

/**
 * Quem produz mesmo um bem: o serviço primário do bioma (pesca na
 * costa, queijaria/celeiro/serraria fora dela) com dono/funcionários
 * vivos. Turismo nasce da pensão/café. Sem serviço ou sem gente,
 * não há produção nem exportação — o stock inicial dos colonos é
 * provisão trazida, não peixe pescado por ninguém.
 */
export function producerOf(state: WorldState, good: string): Producer | null {
  const profile = ensureVillageProfile(state)
  const isFarmGood = good === 'cereais' || good === 'hortícolas' || good === 'frutas'
  const isLivestockGood = good === 'leite' || good === 'lã' || good === 'ovos'
  const craftedMap: Record<string, string[]> = {
    ervas: ['srv_ervanaria'],
    medicamentos: ['srv_farmacia'],
    madeira: ['srv_serraria', 'srv_carpintaria', 'srv_pesca'],
    pedra: ['srv_pedreira'],
    ferro: ['srv_mina_ferro'],
    ferramentas: ['srv_serralharia'],
    materiais: ['srv_construcao', 'srv_serralharia'],
    roupa_la: ['srv_tear'],
    moveis: ['srv_carpintaria'],
    pao: ['srv_padaria'],
    farinha: ['srv_quinta', 'srv_mercado'],
  }
  const isCraftedGood = good in craftedMap
  if (!profile.specialties.includes(good) && !isFarmGood && !isLivestockGood && !isCraftedGood) return null
  const serviceIds = isCraftedGood
    ? craftedMap[good]
    : isFarmGood
      ? ['srv_quinta', 'srv_pesca']
      : isLivestockGood
        ? ['srv_pecuaria', 'srv_pesca']
        : good === 'turismo'
          ? ['srv_pensao', 'srv_cafe']
          : ['srv_pesca']
  for (const id of serviceIds) {
    if (id === 'srv_pesca' && !profile.specialties.includes(good)) continue
    const svc = state.services.find((sv) => sv.id === id && !sv.permanentlyClosed)
    if (!svc) continue
    const workerIds = [svc.ownerId, ...(svc.employeeIds ?? [])]
      .filter((x): x is string => Boolean(x))
    const workerNames = [...new Set(workerIds)]
      .map((id2) => state.residents.find((r) => r.id === id2))
      .filter((r) => r && r.alive && !r.emigrated)
      .map((r) => r!.name)
    if (workerNames.length > 0) return { serviceId: svc.id, serviceName: svc.name, workerNames }
  }
  return null
}

const originText = (good: string, producer: Producer): string =>
  good === 'peixe' || good === 'marisco'
    ? `pescado por ${producer.workerNames.join(' e ')} (${producer.serviceName})`
    : `produzido por ${producer.workerNames.join(' e ')} (${producer.serviceName})`

/** Preço com escassez: bem em falta na recetora vale mais. */
export function tradePrice(
  good: string, quantity: number, buyerLacks: boolean, sellerSurplus: number,
): number {
  const base = GOODS[good]?.basePrice ?? 3
  const scarcity = buyerLacks ? 1.35 : 1
  const glut = sellerSurplus > 150 ? 0.85 : 1
  return Math.min(
    MAX_EXCHANGE_PRICE,
    Math.max(5, Math.round(base * quantity * scarcity * glut)),
  )
}

export function ensureInterVillage(state: WorldState): InterVillageState {
  ensureVillageProfile(state)
  state.interVillage ??= {
    partners: [],
    processedExchangeIds: [],
    lastTradeDayKey: '',
    lastMigrationDayKey: '',
    lastIdeaDayKey: '',
    log: [],
    totalTradeRevenue: 0,
    totalTradeSpent: 0,
    migrantsIn: 0,
    migrantsOut: 0,
  }
  const iv = state.interVillage
  iv.partners ??= []
  iv.processedExchangeIds ??= []
  iv.log ??= []
  return iv
}

function dayKey(state: WorldState): string {
  return `${state.clock.year}-${state.clock.month}-${state.clock.day}`
}

function aliveResidents(state: WorldState): Resident[] {
  return state.residents.filter((r) => r.alive && !r.emigrated)
}

function logExchange(state: WorldState, text: string): void {
  const iv = ensureInterVillage(state)
  iv.log.unshift({ tick: state.clock.totalTicks, text })
  iv.log = iv.log.slice(0, 30)
}

function wallAnnouncement(state: WorldState, text: string): void {
  const adults = aliveResidents(state).filter((r) => r.age >= 18)
  if (adults.length === 0) return
  const author = [...adults].sort((a, b) => b.personality.extroversao - a.personality.extroversao)[0]
  state.wallPosts ??= []
  state.wallPosts.unshift({
    id: `wall_troca_${state.clock.totalTicks}_${author.id}`,
    tick: state.clock.totalTicks,
    residentId: author.id,
    residentName: author.name,
    text,
    mood: Math.round(author.mood),
    likes: 4,
    comments: [],
  })
  state.wallPosts = state.wallPosts.slice(0, 60)
}

/** Parceiras procedurais (fallback sem rede/sem aldeias reais). */
export function proceduralPartners(state: WorldState): PartnerVillage[] {
  return generateNeighborVillages(state.villageProfile?.layoutFingerprint, state.clock).map((n) => ({
    id: n.id, name: n.name, biome: n.biome,
    specialties: n.specialties, lacks: n.lacks,
    population: n.population, real: false,
  }))
}

function dedupePartners(partners: PartnerVillage[], excludeId?: string): PartnerVillage[] {
  const byKey = new Map<string, PartnerVillage>()
  for (const p of partners) {
    if (excludeId && p.id === excludeId) continue
    const key = `${p.name.trim().toLowerCase()}|${p.biome}`
    const existing = byKey.get(key)
    if (!existing || p.population > existing.population) {
      byKey.set(key, p)
    }
  }
  return [...byKey.values()]
}

export function knownPartners(state: WorldState): PartnerVillage[] {
  const iv = ensureInterVillage(state)
  const real = dedupePartners(
    iv.partners.filter((p) => p.real),
    state.villageProfile?.id,
  )
  if (real.length >= 4) return real
  const bots = proceduralPartners(state)
  const seenIds = new Set(real.map((p) => p.id))
  const seenNames = new Set(real.map((p) => p.name.trim().toLowerCase()))
  const combined = [...real]
  for (const bot of bots) {
    if (combined.length >= 6 && real.length > 0) break
    if (seenIds.has(bot.id) || seenNames.has(bot.name.trim().toLowerCase())) continue
    seenIds.add(bot.id)
    seenNames.add(bot.name.trim().toLowerCase())
    combined.push(bot)
  }
  return combined
}

/** Atualiza a lista de parceiras reais (vem da rede, via App). */
export function setRealPartners(state: WorldState, partners: PartnerVillage[]): void {
  const iv = ensureInterVillage(state)
  iv.partners = dedupePartners(partners, state.villageProfile?.id).slice(0, 50)
  const profile = ensureVillageProfile(state)
  profile.tradePartners = iv.partners.map((p) => p.id)
}

// ---------------------------------------------------------------------------
// Produção/consumo diário + receitas com bens importados
// ---------------------------------------------------------------------------

const RECIPES: { needs: string[]; name: string }[] = [
  { needs: ['peixe', 'azeite'], name: 'peixe grelhado com azeite novo' },
  { needs: ['queijo', 'cereais'], name: 'broa com queijo curado' },
  { needs: ['leite', 'mel'], name: 'leite com mel das colmeias' },
  { needs: ['cogumelos', 'hortícolas'], name: 'refogado de cogumelos da floresta' },
  { needs: ['marisco', 'sal'], name: 'mariscada de domingo' },
]

export function stepInterVillage(state: WorldState, newDay: boolean): void {
  if (!newDay) return
  const profile = ensureVillageProfile(state)
  const iv = ensureInterVillage(state)
  const pop = Math.max(1, aliveResidents(state).length)

  // Produção das especialidades só onde há serviço e gente a trabalhar
  // (sem pescador não nasce peixe); consumo do que falta e do resto.
  for (const good of profile.specialties) {
    const producer = producerOf(state, good)
    if (!producer) continue
    const perDay = Math.min(30, producer.workerNames.length * 7)
    profile.resources[good] = Math.min(400, (profile.resources[good] ?? 0) + perDay)
  }
  for (const good of Object.keys(GOODS)) {
    const have = profile.resources[good] ?? 0
    if (have <= 0) continue
    const use = profile.specialties.includes(good) ? pop * 0.35 : pop * 0.5
    profile.resources[good] = Math.max(0, Math.round(have - use))
  }

  // Receita com ingredientes de dois biomas: ânimo e registo.
  if (chance(state, 0.3)) {
    const recipe = RECIPES.find((r) => r.needs.every((g) => (profile.resources[g] ?? 0) >= 8))
    if (recipe) {
      for (const g of recipe.needs) profile.resources[g] -= 6
      for (const r of aliveResidents(state)) r.mood = Math.min(100, r.mood + 2)
      logExchange(state, `Receita nova na aldeia: ${recipe.name}.`)
      if (chance(state, 0.5)) {
        addDiaryEntry(state, {
          category: 'economia',
          title: `Receita nova: ${recipe.name}`,
          text: `Com produtos vindos de outras aldeias, ${state.villageName} provou ${recipe.name}. O comércio também se come.`,
        })
      }
    }
  }

  // Negociação diária autónoma entre Entrepostos (preenche carências e vende excedentes)
  stepEntrepostoTrade(state)

  // Sem parceiras reais, o mercado das vizinhas procedurais resolve
  // excedente/escassez localmente (preços piores que entre reais).
  const hasReal = iv.partners.some((p) => p.real)
  if (!hasReal && iv.lastTradeDayKey !== dayKey(state) && chance(state, 0.45)) {
    const drafts = planOutgoingExchanges(state, proceduralPartners(state))
    for (const draft of drafts) applyOutgoingSent(state, draft, `local_${draft.id}`)
  }
}

/**
 * Autonomous inter-Entreposto trade: the allocated manager communicates with
 * partner Entrepostos to import goods the village lacks (filling supply gaps)
 * and export surplus specialties. Runs at most once per simulated day.
 */
export function stepEntrepostoTrade(state: WorldState): { imported: number; exported: number } {
  if (!hasExternalTradeAccess(state)) return { imported: 0, exported: 0 }
  const iv = ensureInterVillage(state)
  const hasEntreposto =
    state.locations.some((l) => l.id === 'entreposto') ||
    state.services.some((s) => s.id === 'srv_entreposto' && !s.permanentlyClosed)
  if (!hasEntreposto || !iv.managerResidentId) return { imported: 0, exported: 0 }

  const manager = state.residents.find(
    (r) => r.id === iv.managerResidentId && r.alive && !r.emigrated,
  )
  if (!manager) return { imported: 0, exported: 0 }

  const today = dayKey(state)
  if (iv.lastTradeDayKey === today) return { imported: 0, exported: 0 }

  const profile = ensureVillageProfile(state)
  const gov = ensureGovernment(state)
  const partners = knownPartners(state).filter((p) => p.id !== profile.id)
  if (partners.length === 0) return { imported: 0, exported: 0 }

  let imported = 0
  let exported = 0

  // 1) Fill supply gaps by importing from a partner Entreposto (preserving Junta reserve for public works)
  const IMPORT_BUDGET_RESERVE = 800
  const needCandidates = Object.keys(GOODS)
    .filter((g) => (profile.lacks.includes(g) && (profile.resources[g] ?? 0) < 15) || (profile.resources[g] ?? 0) < 10)
    .sort((a, b) => (profile.resources[a] ?? 0) - (profile.resources[b] ?? 0))

  for (const good of needCandidates) {
    const partner = partners.find((p) => p.specialties.includes(good))
    if (!partner) continue
    const qty = 10
    const price = tradePrice(good, qty, true, 120)
    if (gov.budget < price + IMPORT_BUDGET_RESERVE) continue

    const label = GOODS[good]?.label ?? good
    recordLedger(state, `Entreposto — Importação (${qty} ${label} de ${partner.name})`, -price)
    profile.resources[good] = Math.round(((profile.resources[good] ?? 0) + qty) * 100) / 100
    iv.totalTradeSpent = Math.round(((iv.totalTradeSpent ?? 0) + price) * 100) / 100
    logExchange(
      state,
      `${manager.name} negociou com o Entreposto de ${partner.name}: importou ${qty} de ${label} por ${eur(price)} para suprir carência da aldeia.`,
    )
    addDiaryEntry(state, {
      category: 'economia',
      title: `Entreposto importou ${label}`,
      text: `${manager.name} contactou o Entreposto de ${partner.name} e adquiriu ${qty} unidades de ${label} por ${eur(price)}.`,
      locationId: 'entreposto',
      residentIds: [manager.id],
    })
    imported = 1
    break
  }

  // 2) Export surplus specialties to a partner Entreposto that lacks them
  for (const good of profile.specialties) {
    const stock = profile.resources[good] ?? 0
    if (stock < 45) continue
    const partner = partners.find((p) => p.lacks.includes(good))
    if (!partner) continue

    const qty = 15
    const price = tradePrice(good, qty, true, stock)
    const label = GOODS[good]?.label ?? good
    profile.resources[good] = Math.max(0, Math.round((stock - qty) * 100) / 100)
    recordLedger(state, `Entreposto — Exportação (${qty} ${label} para ${partner.name})`, price)
    iv.totalTradeRevenue = Math.round(((iv.totalTradeRevenue ?? 0) + price) * 100) / 100
    logExchange(
      state,
      `${manager.name} fechou negócio com o Entreposto de ${partner.name}: vendeu ${qty} de ${label} por ${eur(price)}.`,
    )
    exported = 1
    break
  }

  if (imported > 0 || exported > 0) {
    iv.lastTradeDayKey = today
  }

  return { imported, exported }
}

// ---------------------------------------------------------------------------
// Planear trocas a enviar (puro: não altera o estado)
// ---------------------------------------------------------------------------

let draftCounter = 0

export function planOutgoingExchanges(
  state: WorldState, partners: PartnerVillage[],
): VillageExchange[] {
  if (!hasExternalTradeAccess(state)) return []
  const profile = ensureVillageProfile(state)
  const iv = ensureInterVillage(state)
  const drafts: VillageExchange[] = []
  const today = dayKey(state)
  const others = partners.filter((p) => p.id !== profile.id)
  if (others.length === 0) return drafts

  // 1) Comércio: exportar excedente de especialidade para quem lhe falta (requer acesso exterior e gestor do Entreposto).
  const manager = iv.managerResidentId
    ? state.residents.find((r) => r.id === iv.managerResidentId && r.alive && !r.emigrated)
    : null
  if (iv.lastTradeDayKey !== today && manager) {
    outer: for (const good of profile.specialties) {
      const producer = producerOf(state, good)
      if (!producer) continue
      const stock = profile.resources[good] ?? 0
      if (stock < 70) continue
      for (const partner of others) {
        if (!partner.lacks.includes(good)) continue
        const quantity = Math.min(MAX_EXCHANGE_QUANTITY, Math.floor((stock - 40) / 2))
        if (quantity < 10) continue
        drafts.push({
          id: `rascunho_${++draftCounter}_${state.clock.totalTicks}`,
          kind: 'comercio',
          fromVillageId: profile.id, fromVillageName: state.villageName,
          fromBiome: profile.biome,
          toVillageId: partner.id, toVillageName: partner.name,
          good, quantity,
          price: tradePrice(good, quantity, true, stock),
          transport: realTransport(state, partner.biome),
          originName: manager
            ? `Entreposto de ${state.villageName} (${manager.name})`
            : originText(good, producer),
          createdTick: state.clock.totalTicks,
        })
        break outer
      }
    }
  }

  // 2) Migração: adulto sem colocação ou aventureiro procura vida nova
  //    numa aldeia maior/com falta de gente. No máximo 1 por semana.
  const lastMig = iv.lastMigrationDayKey
  const weekPassed = !lastMig ||
    (Date.parse(today) - Date.parse(lastMig)) >= 7 * 86400000
  if (weekPassed && aliveResidents(state).length >= 10) {
    const candidate = aliveResidents(state)
      .filter((r) =>
        r.age >= 19 && r.age <= 45 && !r.isClergy && !r.partnerId &&
        (!r.workplaceServiceId || r.personality.abertura > 75) &&
        r.mood < 55)
      .sort((a, b) => a.mood - b.mood)[0]
    const destination = others
      .filter((p) => p.population < 40)
      .sort((a, b) => a.population - b.population)[0]
    if (candidate && destination &&
        (!candidate.workplaceServiceId || chance(state, 0.6))) {
      drafts.push({
        id: `rascunho_${++draftCounter}_${state.clock.totalTicks}`,
        kind: 'migracao',
        fromVillageId: profile.id, fromVillageName: state.villageName,
        fromBiome: profile.biome,
        toVillageId: destination.id, toVillageName: destination.name,
        resident: structuredClone(candidate),
        transport: realTransport(state, destination.biome),
        createdTick: state.clock.totalTicks,
      })
    }
  }

  // 3) Ideia/rumor: partilhar uma notícia ou invenção da aldeia.
  if (iv.lastIdeaDayKey !== today && chance(state, 0.5)) {
    const partner = pickOne(state, others)
    const author = aliveResidents(state).filter((r) => r.age >= 16)[0]
    const news = state.recentNews?.[0]
    const ideas = [
      news ? `Contam em ${state.villageName}: ${news}` : '',
      `Em ${state.villageName} começámos a trocar ${profile.specialties[0] ?? 'produtos'} com as aldeias vizinhas. Resulta!`,
      `Ideia de ${state.villageName}: festa da praça com produtos de cada bioma. Quem alinha?`,
      `Rumor de ${state.villageName}: dizem que o próximo inverno vai ser rigoroso. Preparem lenha e queijo.`,
    ].filter(Boolean)
    drafts.push({
      id: `rascunho_${++draftCounter}_${state.clock.totalTicks}`,
      kind: 'ideia',
      fromVillageId: profile.id, fromVillageName: state.villageName,
      fromBiome: profile.biome,
      toVillageId: partner.id, toVillageName: partner.name,
      text: pickOne(state, ideas),
      authorName: author?.name ?? state.villageName,
      createdTick: state.clock.totalTicks,
    })
  }

  return drafts
}

/** Aplica localmente o envio confirmado (deduz stock, marca emigrante). */
export function applyOutgoingSent(
  state: WorldState, draft: VillageExchange, exchangeId: string,
): void {
  if (!hasExternalTradeAccess(state)) return
  const profile = ensureVillageProfile(state)
  const iv = ensureInterVillage(state)
  const today = dayKey(state)

  if (draft.kind === 'comercio' && draft.good && draft.quantity) {
    // Rascunho velho sem produtor real (ou stock entretanto gasto) não
    // sai: nada de exportar peixe que ninguém pescou.
    const producer = producerOf(state, draft.good)
    if (!producer || (profile.resources[draft.good] ?? 0) < draft.quantity) return
    profile.resources[draft.good] = Math.max(
      0, (profile.resources[draft.good] ?? 0) - draft.quantity)
    iv.lastTradeDayKey = today
    // Parceira procedural paga já; real paga ao aceitar (receita entra
    // quando a confirmação voltar — aqui regista-se a expedição).
    const isLocal = exchangeId.startsWith('local_')
    if (isLocal && draft.price) {
      // Quem vende recebe: o produtor, não a Junta.
      const producerService = state.services.find((sv) => sv.id === producer.serviceId)
      if (producerService) {
        producerService.cash = Math.round((producerService.cash + draft.price) * 100) / 100
        producerService.dailyRevenue = Math.round((producerService.dailyRevenue + draft.price) * 100) / 100
      }
      iv.totalTradeRevenue += draft.price
    }
    const text = `${state.villageName} enviou ${draft.quantity} de ${GOODS[draft.good]?.label ?? draft.good}, ${originText(draft.good, producer)}, ${transportLabel(plausibleArrivalTransport(state, draft.transport))} para ${draft.toVillageName} (${eur(draft.price ?? 0)}).`
    logExchange(state, text)
    addDiaryEntry(state, {
      category: 'economia',
      title: `Exportação para ${draft.toVillageName}`,
      text,
    })
    wallAnnouncement(state, `🚚 Saiu carga de ${GOODS[draft.good]?.label ?? draft.good} para ${draft.toVillageName}. O comércio entre aldeias está vivo!`)
  }

  if (draft.kind === 'migracao' && draft.resident) {
    const resident = state.residents.find((r) => r.id === draft.resident!.id)
    if (resident && resident.alive && !resident.emigrated) {
      // Limpa dono (com sucessão)/funcionário/casa/campanha: quem emigra
      // não fica fantasma a bloquear serviço, vaga nem habitação.
      const succession = emigrateResident(state, resident, draft.toVillageName)
      iv.lastMigrationDayKey = today
      iv.migrantsOut += 1
      const text = `${resident.name} partiu ${transportLabel(plausibleArrivalTransport(state, draft.transport))} para viver em ${draft.toVillageName}, levando memórias e saudades de ${state.villageName}.${succession.length ? ` ${succession.join(' ')}` : ''}`
      logExchange(state, text)
      addDiaryEntry(state, {
        category: 'relacao', title: `${resident.firstName} mudou-se para ${draft.toVillageName}`,
        text, residentIds: [resident.id], isMilestone: true,
      })
      wallAnnouncement(state, `🧳 ${resident.firstName} foi viver para ${draft.toVillageName}. Boa sorte — volta para visitar!`)
    }
  }

  if (draft.kind === 'ideia') {
    iv.lastIdeaDayKey = today
    logExchange(state, `Ideia partilhada com ${draft.toVillageName}: ${draft.text ?? ''}`)
  }
}

// ---------------------------------------------------------------------------
// Receber trocas (consentimento da aldeia recetora)
// ---------------------------------------------------------------------------

export interface ExchangeVerdict { accepted: boolean; reason: string }

export function applyIncomingExchange(
  state: WorldState, exchange: VillageExchange,
): ExchangeVerdict {
  const profile = ensureVillageProfile(state)
  const iv = ensureInterVillage(state)
  if (iv.processedExchangeIds.includes(exchange.id)) {
    return { accepted: true, reason: 'já aplicada' }
  }

  if (!hasExternalTradeAccess(state)) {
    return { accepted: false, reason: 'sem acessos exteriores (estrada, comboio ou cais)' }
  }

  let verdict: ExchangeVerdict = { accepted: false, reason: 'desconhecida' }

  if (exchange.kind === 'comercio' && exchange.good && exchange.quantity && exchange.price) {
    const gov = ensureGovernment(state)
    const stock = profile.resources[exchange.good] ?? 0
    const needs = profile.lacks.includes(exchange.good) || stock < 50
    if (!needs) {
      verdict = { accepted: false, reason: `já temos ${exchange.good} suficiente` }
    } else if (gov.budget < exchange.price) {
      verdict = { accepted: false, reason: 'a Junta não tem orçamento' }
    } else {
      gov.budget -= exchange.price
      recordLedger(state, `Importação de ${exchange.fromVillageName}`, -exchange.price)
      profile.resources[exchange.good] = stock + exchange.quantity
      iv.totalTradeSpent += exchange.price
      const text = `Chegou ${transportLabel(plausibleArrivalTransport(state, exchange.transport))} de ${exchange.fromVillageName}: ${exchange.quantity} de ${GOODS[exchange.good]?.label ?? exchange.good} por ${eur(exchange.price)}.`
      logExchange(state, text)
      addDiaryEntry(state, {
        category: 'economia',
        title: `Importação de ${exchange.fromVillageName}`, text,
      })
      wallAnnouncement(state, `📦 Chegou ${GOODS[exchange.good]?.label ?? exchange.good} de ${exchange.fromVillageName}! Já há na aldeia o que nos faltava.`)
      verdict = { accepted: true, reason: 'comprado' }
    }
  }

  if (exchange.kind === 'migracao' && exchange.resident) {
    const pop = aliveResidents(state).length
    const houses = state.locations.filter((l) => l.type === 'casa')
    const capacity = Math.max(
      18, houses.reduce((a, h) => a + (h.capacity ?? 4), 0))
    const recentIn = iv.log.filter((l) => l.text.includes('veio viver')).length
    if (pop >= capacity) {
      verdict = { accepted: false, reason: 'sem habitação livre' }
    } else if (iv.migrantsIn > 0 && recentIn >= 1 &&
      state.clock.totalTicks - (iv.log[0]?.tick ?? 0) < 24 * 7) {
      verdict = { accepted: false, reason: 'já recebemos um migrante esta semana' }
    } else {
      const newcomer = structuredClone(exchange.resident)
      // Identidade nova nesta aldeia, memória e família preservadas.
      const oldId = newcomer.id
      newcomer.id = `${oldId}_de_${exchange.fromVillageId.slice(-6)}`
      if (state.residents.some((r) => r.id === newcomer.id)) {
        newcomer.id = `${newcomer.id}_${state.clock.totalTicks}`
      }
      newcomer.emigrated = false
      newcomer.alive = true
      newcomer.workplaceServiceId = null
      newcomer.profession = 'À procura de colocação'
      const house = state.locations.find((l) => l.type === 'casa')
      if (house) {
        newcomer.homeId = house.id
        newcomer.locationId = house.id
        newcomer.targetLocationId = house.id
        newcomer.x = house.x
        newcomer.y = house.y
      }
      newcomer.currentAction = `Acabou de chegar de ${exchange.fromVillageName}`
      newcomer.arrival = makeArrival(state, {
        kind: 'migracao', origin: exchange.fromVillageName,
        transport: transportLabel(plausibleArrivalTransport(state, exchange.transport)),
        reason: 'em busca de vida nova',
        homeName: house?.name,
      })
      newcomer.memories = [
        ...(newcomer.memories ?? []).slice(0, 40),
        {
          id: `mem_migracao_${state.clock.totalTicks}`,
          tick: state.clock.totalTicks,
          year: state.clock.year, month: state.clock.month, day: state.clock.day,
          type: 'social' as const,
          summary: `Mudei-me de ${exchange.fromVillageName} para ${state.villageName} em busca de vida nova.`,
          importance: 9, valence: 6,
        },
      ]
      newcomer.mood = Math.min(100, newcomer.mood + 10)
      state.residents.push(newcomer)
      iv.migrantsIn += 1
      const text = `${newcomer.name} veio viver para ${state.villageName}, vindo de ${exchange.fromVillageName} ${transportLabel(plausibleArrivalTransport(state, exchange.transport))}. Traz memórias, família longe e vontade de recomeçar.`
      logExchange(state, text)
      addDiaryEntry(state, {
        category: 'relacao',
        title: `Novo habitante: ${newcomer.name}`,
        text, residentIds: [newcomer.id], isMilestone: true,
      })
      wallAnnouncement(state, `👋 Bem-vindo/a, ${newcomer.firstName}! Veio de ${exchange.fromVillageName} viver connosco.`)
      verdict = { accepted: true, reason: 'acolhido' }
    }
  }

  if (exchange.kind === 'ideia' && exchange.text) {
    const text = exchange.text.slice(0, 300)
    logExchange(state, `Ideia de ${exchange.fromVillageName}: ${text}`)
    state.recentNews.unshift(text)
    state.recentNews = state.recentNews.slice(0, 8)
    state.rumors.unshift({
      id: `rumor_${exchange.id}`,
      originTick: state.clock.totalTicks,
      originalText: text,
      currentText: text,
      distortionLevel: 0,
      knownByIds: aliveResidents(state).slice(0, 5).map((r) => r.id),
      importance: 5,
    })
    wallAnnouncement(state, `💡 De ${exchange.fromVillageName}: ${text}`)
    verdict = { accepted: true, reason: 'partilhada' }
  }

  if (verdict.accepted) {
    iv.processedExchangeIds.push(exchange.id)
    iv.processedExchangeIds = iv.processedExchangeIds.slice(-200)
  }
  return verdict
}
