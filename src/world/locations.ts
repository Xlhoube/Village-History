// Mapa 2D de Valadares (Vila Nova de Gaia), locais, estradas e pathfinding BFS

import type { BiomeId, GridPoint, Location, PathEdge } from '../types/simulation'

/** Locais iniciais de Valadares distribuídos pela costa (oeste) até ao interior (este) */
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

/** Impressão digital do desenho da aldeia (posições+ cores). */
export function layoutFingerprint(locations: Location[]): string {
  const raw = locations.map((l) => `${l.id}:${l.x},${l.y},${l.facadeColor ?? ''}`).join('|')
  let h1 = 0x811c9dc5, h2 = 0x01000193
  for (let i = 0; i < raw.length; i++) { h1 = Math.imul(h1 ^ raw.charCodeAt(i), 0x01000193); h2 = Math.imul(h2 + raw.charCodeAt(i), 0x85ebca6b) }
  return `lay_${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`
}

const FACADE_PALETTES: Record<string, string[]> = {
  costa: ['#f6ead2', '#ffffff', '#e8dec8', '#f3e2c7', '#eaf2f5'],
  montanha: ['#e8e0d0', '#d9cfc0', '#f0e6d6', '#e2d5c3', '#efe9dc'],
  planicie: ['#fdf6e0', '#f7ead0', '#fffaf0', '#f3e5c8', '#fbf3df'],
  floresta: ['#eef0e2', '#e4ead8', '#f2efe4', '#e9e4d2', '#f5f0e6'],
}
const FIXED = new Set(['praia', 'pesca', 'cais', 'praca'])

/** Plano de lotes por zona (aprovado pelo Silvio, 2026-12-24): ruas e
 *  lotes definidos ANTES de construir — cada edifício só nasce no lote
 *  da sua zona, com respiro entre edifícios e porta virada para a rua.
 *  Centro comercial à volta da praça; habitação em fileiras norte/sul/
 *  oeste/este; saúde+escola juntas; trabalho a sul dos serviços;
 *  utilidades e transportes (estação + paragem) na saída este;
 *  cemitério encostado à igreja; horta afastada; apartamentos SÓ nos
 *  dois lotes das pontas norte/sul (nunca no centro nem frente ao mar,
 *  para não taparem as vistas) e só com os lotes de casas esgotados.
 *  Avenida central (Silvio + Mia, 2026-12-24): eixo cívico curto e
 *  direito da praça para este, com o edifício da Junta a fechar a
 *  ponta este e a praça na outra; a faixa da avenida (y 20–22) é
 *  corredor reservado — nenhum edifício nasce nem fica em cima dela
 *  (a praça, espaço aberto, é atravessada por ela). Hierarquia de
 *  estradas: avenida larga e direita, ruas principais direitas
 *  (passeio oeste, rua da estação, horizontais entre fileiras) e
 *  vielas estreitas entre casas, com cantos suaves no desenho.
 *  A semente escolhe o desenho das ruas (base / espelho norte-sul /
 *  centro deslocado a oeste), a ordem de ocupação dos lotes de casa e
 *  as cores — cada aldeia única, mas sempre organizada. Aldeias já
 *  existentes são reorganizadas para este plano na migração
 *  (reorganizeLocationsToLotPlan, pedido do Silvio 2026-12-24:
 *  «Sim em todas»), sem perder habitantes nem serviços. */
export type LotZone = 'centro' | 'comercio' | 'igreja-cemiterio' | 'servicos-publicos'
  | 'trabalho' | 'utilidades' | 'transportes' | 'habitacao' | 'apartamentos' | 'horta' | 'junta'

/** Corredor reservado da avenida central: faixa horizontal pelo meio
 *  da aldeia, do passeio oeste (x 12,5) à saída este (estação, x 56),
 *  com a praça a atravessá-la como espaço aberto e a Junta a fechar
 *  a ponta este. Nenhum edifício pode sobrepor esta faixa — lotes,
 *  reorganização e terrenos livres contornam-na sempre. */
export const AVENUE_CORRIDOR = { x: 12.5, y: 20, w: 43.5, h: 2 }
export const AVENUE_Y = 21
export interface VillageLot {
  id: string; zone: LotZone
  x: number; y: number; w: number; h: number; doorX: number; doorY: number
}

const LOT = (id: string, zone: LotZone, x: number, y: number, w: number, h: number, doorX: number, doorY: number): VillageLot =>
  ({ id, zone, x, y, w, h, doorX, doorY })

/** Lotes-base (desenho 0). Casas 4×4 em lotes de fileira; serviços nos
 *  lotes da zona. Portas viradas para a rua mais próxima. */
const BASE_LOTS: VillageLot[] = [
  LOT('praca', 'centro', 27, 17, 9, 7, 31, 20),
  LOT('padaria', 'comercio', 25, 10, 5, 4, 27, 14),
  LOT('mercado', 'comercio', 32, 10, 6, 4, 35, 14),
  LOT('cafe', 'comercio', 25, 26, 5, 4, 27, 26),
  LOT('igreja', 'igreja-cemiterio', 32, 26, 6, 6, 35, 26),
  LOT('cemiterio', 'igreja-cemiterio', 39, 26, 6, 6, 39, 29),
  LOT('centro_saude', 'servicos-publicos', 41, 9, 6, 5, 44, 14),
  LOT('escola', 'servicos-publicos', 48, 9, 7, 5, 51, 14),
  // Junta: fecha a ponta este da avenida central, porta virada para
  // ela (sul no desenho base, norte no espelho) — eixo praça↔Junta.
  LOT('junta', 'junta', 47, 15, 7, 5, 50, 20),
  LOT('oficina_grafica', 'trabalho', 47, 26, 7, 5, 50, 26),
  LOT('deposito_agua', 'utilidades', 56, 8, 5, 4, 56, 10),
  LOT('posto_luz', 'utilidades', 56, 14, 5, 4, 56, 16),
  // Estação/paragem a sul da avenida (nunca em cima dela), juntas na
  // saída este, com a porta da estação virada para a avenida.
  LOT('estacao_comboio', 'transportes', 56, 23, 6, 4, 56, 24),
  LOT('paragem_autocarro', 'transportes', 56, 29, 5, 3, 56, 30),
  LOT('horta_comunitaria', 'horta', 42, 33, 6, 4, 42, 35),
  LOT('lote_apartamentos_norte', 'apartamentos', 56, 1, 6, 5, 56, 3),
  LOT('lote_apartamentos_sul', 'apartamentos', 56, 35, 6, 5, 56, 37),
  // Habitação: fileira norte, oeste (casas fundadoras), este e sul.
  LOT('lote_casa_1', 'habitacao', 14, 2, 4, 4, 16, 6),
  LOT('lote_casa_2', 'habitacao', 20, 2, 4, 4, 22, 6),
  LOT('lote_casa_3', 'habitacao', 27, 2, 4, 4, 29, 6),
  LOT('lote_casa_4', 'habitacao', 34, 2, 4, 4, 36, 6),
  LOT('lote_casa_5', 'habitacao', 41, 2, 4, 4, 43, 6),
  LOT('lote_casa_6', 'habitacao', 48, 2, 4, 4, 50, 6),
  LOT('lote_casa_7', 'habitacao', 15, 9, 4, 4, 19, 11),
  LOT('lote_casa_8', 'habitacao', 15, 27, 4, 4, 19, 29),
  // Casa este encostada à avenida pelo norte (sem a invadir) e casa
  // oeste a meio caminho da praça: a faixa y 20–22 fica sempre livre.
  LOT('lote_casa_9', 'habitacao', 42, 16, 4, 4, 42, 18),
  LOT('lote_casa_10', 'habitacao', 15, 15, 4, 4, 19, 17),
  LOT('lote_casa_11', 'habitacao', 14, 36, 4, 4, 16, 36),
  LOT('lote_casa_12', 'habitacao', 20, 36, 4, 4, 22, 36),
  LOT('lote_casa_13', 'habitacao', 27, 36, 4, 4, 29, 36),
  LOT('lote_casa_14', 'habitacao', 34, 36, 4, 4, 36, 36),
]
/** Lotes das 2 casas fundadoras (oeste, perto da praça e do mar/bioma). */
const FOUNDING_HOUSE_LOTS = ['lote_casa_7', 'lote_casa_8']
const CENTRO_LOTS = new Set(['praca', 'padaria', 'mercado', 'cafe', 'igreja', 'cemiterio'])

/** Desenho das ruas escolhido pela semente: 0 base, 1 espelho
 *  norte-sul, 2 centro deslocado a oeste. */
export function lotPlanVariant(layoutSeed?: number): 0 | 1 | 2 {
  if (layoutSeed === undefined) return 0
  const r = mulberry32(layoutSeed ^ 0x4c4f5453)()
  return r < 0.34 ? 0 : r < 0.67 ? 1 : 2
}

/** Catálogo completo de lotes da aldeia (semente = desenho próprio). */
export function villageLotPlan(layoutSeed?: number): VillageLot[] {
  const variant = lotPlanVariant(layoutSeed)
  return BASE_LOTS.map((lot) => {
    if (variant === 1) {
      return { ...lot, y: 42 - lot.y - lot.h, doorY: 42 - lot.doorY }
    }
    if (variant === 2 && CENTRO_LOTS.has(lot.id)) {
      return { ...lot, x: lot.x - 2, doorX: lot.doorX - 2 }
    }
    return { ...lot }
  })
}

const rectsOverlap = (
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }, margin = 0,
) => a.x - margin < b.x + b.w && a.x + a.w + margin > b.x
  && a.y - margin < b.y + b.h && a.y + a.h + margin > b.y

/** Lote de apartamentos livre numa das pontas (norte primeiro), ou null
 *  se as duas pontas já tiverem prédio/edifício. */
export function findFreeApartmentTip(
  locations: Location[], layoutSeed?: number,
): VillageLot | null {
  for (const lot of villageLotPlan(layoutSeed).filter((l) => l.zone === 'apartamentos')) {
    if (!locations.some((l) => rectsOverlap(lot, l))) return lot
  }
  return null
}

/** O retângulo invade a faixa reservada da avenida central? A praça
 *  é a única exceção (espaço aberto atravessado pela avenida). */
export function overlapsAvenue(
  rect: { x: number; y: number; w: number; h: number },
): boolean {
  return rectsOverlap(rect, AVENUE_CORRIDOR)
}

export const JUNTA_ID = 'junta'

/** Edifício da Junta: existe sempre (também na fundação — é a sede
 *  do Governo Local, não um serviço), a fechar a ponta este da
 *  avenida central, com a praça na outra ponta. Saves antigos sem
 *  ele ganham-no no lote; quem o tiver fora do sítio é levado para
 *  lá pela reorganização da migração. */
export function ensureJuntaLocation(
  locations: Location[], layoutSeed?: number,
): boolean {
  if (locations.some((l) => l.id === JUNTA_ID)) return false
  const lot = villageLotPlan(layoutSeed).find((l) => l.id === JUNTA_ID)!
  locations.push({
    id: JUNTA_ID, name: 'Edifício da Junta', type: 'junta',
    x: lot.x, y: lot.y, w: lot.w, h: lot.h,
    doorX: lot.doorX, doorY: lot.doorY, capacity: 20,
    facadeColor: '#f3ead6', accentColor: '#2e5e4e', isOutdoor: false,
    description: 'Sede do Governo Local, a fechar a avenida central com a praça na outra ponta: é aqui que os pedidos dos habitantes são apresentados e deliberados.',
  })
  return true
}

/** Locais de paisagem que nunca se mexem (oeste: mar/bioma). */
const LANDSCAPE_IDS = new Set(['praia', 'pesca', 'cais'])

export interface ReorganizeResult {
  /** Edifícios cuja posição/tamanho/porta mudou. */
  moved: number
  movedIds: string[]
}

/**
 * Reorganiza uma aldeia JÁ EXISTENTE para o plano de lotes (Silvio,
 * 2026-12-24: «Sim em todas»): cada edifício vai para o lote da sua
 * zona — comércio à volta da praça, cemitério ao lado da igreja,
 * estação+paragem na saída este, casas nas fileiras de habitação,
 * apartamentos nas pontas. Só mudam x/y/w/h/porta: ids, nomes,
 * moradores (residentIds/homeId), serviços, cores, capacidade e
 * história ficam intactos — ninguém perde casa nem emprego.
 * Casas fundadoras (casa_1/casa_2) vão para os lotes fundadores;
 * as restantes para o lote livre mais perto de onde já estavam.
 * Edifícios a mais para os lotes (aldeia antiga com casas/prédios
 * além do plano) ficam num terreno livre fora dos lotes reservados,
 * sem sobrepor nada — nunca são apagados. Idempotente: correr outra
 * vez sobre uma aldeia já organizada move 0 edifícios.
 */
export function reorganizeLocationsToLotPlan(
  locations: Location[], layoutSeed?: number,
): ReorganizeResult {
  const plan = villageLotPlan(layoutSeed)
  const lotById = new Map(plan.map((l) => [l.id, l]))
  const placed: { x: number; y: number; w: number; h: number }[] = []
  const movedIds: string[] = []

  const applyRect = (
    loc: Location,
    rect: { x: number; y: number; w: number; h: number; doorX: number; doorY: number },
  ) => {
    if (loc.x !== rect.x || loc.y !== rect.y || loc.w !== rect.w || loc.h !== rect.h
      || loc.doorX !== rect.doorX || loc.doorY !== rect.doorY) {
      loc.x = rect.x; loc.y = rect.y; loc.w = rect.w; loc.h = rect.h
      loc.doorX = rect.doorX; loc.doorY = rect.doorY
      movedIds.push(loc.id)
    }
    placed.push({ x: loc.x, y: loc.y, w: loc.w, h: loc.h })
  }

  // Terreno livre para excedentes/desconhecidos: fora de todos os
  // lotes do plano (não rouba lotes futuros), sem sobrepor o já
  // colocado, o mais perto possível de onde o edifício estava.
  const freePlotFor = (loc: Location) => {
    const praca = locations.find((l) => l.id === 'praca')
    const pcx = praca ? praca.x + praca.w / 2 : 31
    for (const margin of [1, 0.5, 0]) {
      let best: { x: number; y: number; score: number } | null = null
      for (let x = 13; x + loc.w <= 63; x++) {
        for (let y = 1; y + loc.h <= 41; y++) {
          const rect = { x, y, w: loc.w, h: loc.h }
          if (placed.some((p) => rectsOverlap(rect, p, margin))) continue
          if (plan.some((l) => rectsOverlap(rect, l))) continue
          if (overlapsAvenue(rect)) continue // nunca em cima da avenida
          const score = Math.hypot(x - loc.x, y - loc.y)
          if (!best || score < best.score) best = { x, y, score }
        }
      }
      if (best) {
        return {
          x: best.x, y: best.y, w: loc.w, h: loc.h,
          doorX: pcx < best.x + loc.w / 2 ? best.x : best.x + loc.w,
          doorY: best.y + Math.floor(loc.h / 2),
        }
      }
    }
    // Sem terreno livre (aldeia absurdamente cheia): fica onde está,
    // nunca é apagado nem sobreposto à força.
    return { x: loc.x, y: loc.y, w: loc.w, h: loc.h, doorX: loc.doorX, doorY: loc.doorY }
  }

  // 1) Paisagem fica; edifícios com lote próprio vão para o seu lote.
  for (const loc of locations) {
    if (LANDSCAPE_IDS.has(loc.id)) {
      placed.push({ x: loc.x, y: loc.y, w: loc.w, h: loc.h })
    }
  }
  const handled = new Set<string>(LANDSCAPE_IDS)
  for (const loc of locations) {
    if (handled.has(loc.id) || loc.type === 'casa') continue
    const lot = lotById.get(loc.id)
    if (!lot) continue
    applyRect(loc, lot)
    handled.add(loc.id)
  }

  // 2) Apartamentos existentes: pontas norte/sul (a mais perto de
  //    onde cada prédio estava); excedentes em terreno livre.
  const tips = plan.filter((l) => l.zone === 'apartamentos')
  const apartments = locations
    .filter((l) => !handled.has(l.id) && l.type === 'casa' && l.housingKind === 'apartamentos')
    .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }))
  for (const loc of apartments) {
    const free = tips.filter((t) => !placed.some((p) => rectsOverlap(t, p)))
    if (free.length > 0) {
      const nearest = free.sort((a, b) =>
        Math.hypot(a.x - loc.x, a.y - loc.y) - Math.hypot(b.x - loc.x, b.y - loc.y))[0]
      applyRect(loc, nearest)
    } else {
      applyRect(loc, freePlotFor({ ...loc, w: 6, h: 5 }))
    }
    handled.add(loc.id)
  }

  // 3) Casas: fundadoras nos lotes fundadores, restantes no lote de
  //    habitação livre mais perto; excedentes em terreno livre.
  const houseLots = plan.filter((l) => l.zone === 'habitacao')
  const houses = locations
    .filter((l) => !handled.has(l.id) && l.type === 'casa')
    .sort((a, b) => {
      const rank = (id: string) => (id === 'casa_1' ? 0 : id === 'casa_2' ? 1 : 2)
      return rank(a.id) - rank(b.id)
        || a.id.localeCompare(b.id, undefined, { numeric: true })
    })
  for (const loc of houses) {
    const free = houseLots.filter((t) => !placed.some((p) => rectsOverlap(t, p)))
    let lot: VillageLot | undefined
    if (loc.id === 'casa_1' || loc.id === 'casa_2') {
      lot = free.find((t) => t.id === FOUNDING_HOUSE_LOTS[loc.id === 'casa_1' ? 0 : 1])
    }
    lot ??= free.sort((a, b) =>
      Math.hypot(a.x - loc.x, a.y - loc.y) - Math.hypot(b.x - loc.x, b.y - loc.y))[0]
    if (lot) applyRect(loc, lot)
    else applyRect(loc, freePlotFor({ ...loc, w: 4, h: 4 }))
    handled.add(loc.id)
  }

  // 4) Qualquer outro local sem lote conhecido: terreno livre, sem
  //    sobrepor edifícios nem roubar lotes do plano.
  for (const loc of locations) {
    if (handled.has(loc.id)) continue
    const clash = placed.some((p) => rectsOverlap(loc, p))
      || plan.some((l) => rectsOverlap(loc, l))
      || overlapsAvenue(loc)
    applyRect(loc, clash ? freePlotFor(loc)
      : { x: loc.x, y: loc.y, w: loc.w, h: loc.h, doorX: loc.doorX, doorY: loc.doorY })
    handled.add(loc.id)
  }

  return { moved: movedIds.length, movedIds }
}

/** Depois de reorganizar, quem estava num edifício movido passa para
 *  a porta nova desse edifício (sem caminho antigo a atravessar a
 *  aldeia nova). Só toca em quem estava num local movido. */
export function snapPeopleToMovedLocations(
  locations: Location[], movedIds: string[],
  people: { locationId: string; x: number; y: number; currentPath?: GridPoint[] }[],
): void {
  if (movedIds.length === 0) return
  const moved = new Set(movedIds)
  const byId = new Map(locations.map((l) => [l.id, l]))
  for (const person of people) {
    if (!moved.has(person.locationId)) continue
    const loc = byId.get(person.locationId)
    if (!loc) continue
    person.x = loc.doorX
    person.y = loc.doorY
    if (person.currentPath) person.currentPath = []
  }
}

/**
 * Layout procedural único por aldeia: mesma estrutura funcional (ids,
 * serviços, caminhos), desenho diferente — posições e cores geradas da
 * seed+bioma. Sem seed, o desenho clássico de Valadares (saves/testes).
 */
export function createInitialLocations(layoutSeed?: number, biome: BiomeId = 'costa'): { locations: Location[]; edges: PathEdge[] } {
  const locations: Location[] = [
    // Zona balnear e piscatória (Oeste / Atlântico)
    {
      id: 'praia',
      name: 'Praia da Aldeia',
      type: 'praia',
      x: 4,
      y: 13,
      w: 8,
      h: 18,
      doorX: 12,
      doorY: 22,
      capacity: 30,
      isOutdoor: true,
      description: 'Areal extenso e passeio marítimo batido pela brisa atlântica.',
    },
    {
      id: 'pesca',
      name: 'Cais do Zé Manel',
      type: 'pesca',
      x: 7,
      y: 33,
      w: 6,
      h: 5,
      doorX: 13,
      doorY: 34,
      capacity: 6,
      serviceId: 'srv_pesca',
      isOutdoor: true,
      description: 'Pequeno abrigo de barcos e redes onde chega o peixe fresco.',
    },

    // Centro cívico e praça (Meio)
    {
      id: 'praca',
      name: 'Praça da Aldeia',
      type: 'praca',
      x: 26,
      y: 18,
      w: 9,
      h: 7,
      doorX: 30,
      doorY: 21,
      capacity: 35,
      isOutdoor: true,
      description: 'Jardim central com coreto, bancos de madeira e candeeiros antigos.',
    },
    {
      id: 'cafe',
      name: 'Café Atlântico',
      type: 'cafe',
      x: 25,
      y: 26,
      w: 5,
      h: 4,
      doorX: 27,
      doorY: 26,
      capacity: 16,
      serviceId: 'srv_cafe',
      facadeColor: '#e8dec8',
      accentColor: '#2563a6',
      isOutdoor: false,
      description: 'Esplanada soalheira, café de balcão e o ponto quente das notícias da aldeia.',
    },
    {
      id: 'padaria',
      name: 'Padaria do Largo',
      type: 'padaria',
      x: 25,
      y: 10,
      w: 5,
      h: 4,
      doorX: 27,
      doorY: 14,
      capacity: 10,
      serviceId: 'srv_padaria',
      facadeColor: '#f6efe2',
      accentColor: '#c96f3a',
      isOutdoor: false,
      description: 'Pão quente ao raiar do dia, broa de milho e pastéis de nata.',
    },
    {
      id: 'mercado',
      name: 'Mercado da Maré',
      type: 'mercado',
      x: 33,
      y: 10,
      w: 6,
      h: 4,
      doorX: 36,
      doorY: 14,
      capacity: 14,
      serviceId: 'srv_mercado',
      facadeColor: '#efe7d6',
      accentColor: '#2f6f55',
      isOutdoor: false,
      description: 'Mercearia e bancas de frescos abastecidas pela terra e pelo mar.',
    },
    {
      id: 'igreja',
      name: 'Igreja Matriz',
      type: 'igreja',
      x: 32,
      y: 26,
      w: 6,
      h: 6,
      doorX: 35,
      doorY: 26,
      capacity: 30,
      serviceId: 'srv_igreja',
      facadeColor: '#faf7f2',
      accentColor: '#22558f',
      isOutdoor: false,
      description: 'Igreja branca com azulejos azuis e sino que marca as festas e despedidas.',
    },
    {
      id: 'cemiterio',
      name: 'Cemitério Paroquial',
      type: 'cemiterio',
      x: 39,
      y: 26,
      w: 6,
      h: 6,
      doorX: 39,
      doorY: 29,
      capacity: 18,
      isOutdoor: true,
      description: 'Espaço sereno de ciprestes onde a aldeia recorda os seus antepassados.',
    },

    // Serviços públicos e indústria local (Norte / Este)
    {
      id: 'escola',
      name: 'Escola Básica',
      type: 'escola',
      x: 48,
      y: 9,
      w: 7,
      h: 5,
      doorX: 51,
      doorY: 14,
      capacity: 18,
      serviceId: 'srv_escola',
      facadeColor: '#f5efe6',
      accentColor: '#b54c3b',
      isOutdoor: false,
      description: 'Salas cheias de luz onde crescem as novas gerações da aldeia.',
    },
    {
      id: 'centro_saude',
      name: 'Centro de Saúde',
      type: 'centro_saude',
      x: 41,
      y: 9,
      w: 6,
      h: 5,
      doorX: 44,
      doorY: 14,
      capacity: 12,
      serviceId: 'srv_saude',
      facadeColor: '#f7fafc',
      accentColor: '#2b7a78',
      isOutdoor: false,
      description: 'Posto médico comunitário para consultas, receitas e emergências.',
    },
    {
      id: 'oficina_grafica',
      name: 'Oficina Gráfica',
      type: 'oficina_grafica',
      x: 47,
      y: 26,
      w: 7,
      h: 5,
      doorX: 50,
      doorY: 26,
      capacity: 12,
      serviceId: 'srv_grafica',
      facadeColor: '#dfd8cd',
      accentColor: '#3f536e',
      isOutdoor: false,
      description: 'Tipografia e impressão tradicional com encomendas de todo o concelho.',
    },
    {
      id: 'paragem_autocarro',
      name: 'Paragem de Autocarro',
      type: 'paragem_autocarro',
      x: 56,
      y: 29,
      w: 5,
      h: 3,
      doorX: 56,
      doorY: 30,
      capacity: 12,
      serviceId: 'srv_autocarro',
      isOutdoor: true,
      description: 'Ligação horária de autocarro à cidade vizinha.',
    },

    { id:'estacao_comboio', name:'Estação Ferroviária', type:'estacao_comboio', x:56,y:23,w:6,h:4,doorX:56,doorY:24,capacity:20,isOutdoor:false,facadeColor:'#e9e2d4',accentColor:'#7a4a21',description:'Comboios para a cidade vizinha; chegadas às 09:00 e 15:00.' },
    { id:'cais', name:'Cais / Embarcadouro', type:'cais', x:5,y:5,w:6,h:4,doorX:11,doorY:7,capacity:16,isOutdoor:true,description:'Barcos de passageiros; chegadas às 11:00 e 17:00, suspensos com temporal.' },
    {
      id: 'junta',
      name: 'Edifício da Junta',
      type: 'junta',
      x: 47,
      y: 15,
      w: 7,
      h: 5,
      doorX: 50,
      doorY: 20,
      capacity: 20,
      facadeColor: '#f3ead6',
      accentColor: '#2e5e4e',
      isOutdoor: false,
      description: 'Sede do Governo Local, a fechar a avenida central com a praça na outra ponta: é aqui que os pedidos dos habitantes são apresentados e deliberados.',
    },
    // Casas residenciais típicas (paredes caiadas, barra de cor, telhado terracota)
    {
      id: 'casa_1',
      name: 'Casa do Pescador',
      type: 'casa',
      x: 16,
      y: 28,
      w: 4,
      h: 4,
      doorX: 18,
      doorY: 28,
      capacity: 4,
      residentIds: [],
      facadeColor: '#f3eee4',
      accentColor: '#2b6cb0',
      builtYear: 1968,
      isOutdoor: false,
      description: 'Moradia junto ao caminho do mar com cheiro a sal e redes na varanda.',
    },
    {
      id: 'casa_2',
      name: 'Casa das Camélias',
      type: 'casa',
      x: 17,
      y: 9,
      w: 4,
      h: 4,
      doorX: 19,
      doorY: 13,
      capacity: 5,
      residentIds: [],
      facadeColor: '#faf3e0',
      accentColor: '#c05621',
      builtYear: 1974,
      isOutdoor: false,
      description: 'Casa acolhedora rodeada de camélias cor-de-rosa e quintal de horta.',
    },
    {
      id: 'casa_3',
      name: 'Casa do Moinho',
      type: 'casa',
      x: 24,
      y: 3,
      w: 4,
      h: 4,
      doorX: 26,
      doorY: 7,
      capacity: 5,
      residentIds: [],
      facadeColor: '#f7f2ea',
      accentColor: '#2f855a',
      builtYear: 1982,
      isOutdoor: false,
      description: 'Vivenda familiar próxima da padaria.',
    },
    {
      id: 'casa_4',
      name: 'Casa da Azinheira',
      type: 'casa',
      x: 33,
      y: 3,
      w: 4,
      h: 4,
      doorX: 35,
      doorY: 7,
      capacity: 5,
      residentIds: [],
      facadeColor: '#f2e8dc',
      accentColor: '#b83227',
      builtYear: 1988,
      isOutdoor: false,
      description: 'Casa de varandim pintada em tom ocre claro.',
    },
    {
      id: 'casa_5',
      name: 'Casa dos Azulejos',
      type: 'casa',
      x: 21,
      y: 34,
      w: 4,
      h: 4,
      doorX: 23,
      doorY: 34,
      capacity: 5,
      residentIds: [],
      facadeColor: '#eef4f8',
      accentColor: '#1e4e8c',
      builtYear: 1962,
      isOutdoor: false,
      description: 'Fachada forrada a azulejos azuis e brancos tradicionais.',
    },
    {
      id: 'casa_6',
      name: 'Casa do Pinhal',
      type: 'casa',
      x: 41,
      y: 36,
      w: 4,
      h: 4,
      doorX: 43,
      doorY: 36,
      capacity: 5,
      residentIds: [],
      facadeColor: '#f5f0e6',
      accentColor: '#8c5a32',
      builtYear: 1996,
      isOutdoor: false,
      description: 'Moradia tranquila perto da saída para a estrada principal.',
    },
    {
      id: 'casa_7',
      name: 'Casa da Fonte',
      type: 'casa',
      x: 48,
      y: 2,
      w: 4,
      h: 4,
      doorX: 50,
      doorY: 6,
      capacity: 4,
      residentIds: [],
      facadeColor: '#f9f3e7',
      accentColor: '#3b6ea5',
      builtYear: 2004,
      isOutdoor: false,
      description: 'Casa moderna de traça tradicional junto à escola e à gráfica.',
    },
  ]

  if (biome !== 'costa') {
    const byId = (id: string) => locations.find((l) => l.id === id)!
    const variants = {
      floresta: { praia: ['Clareira do Bosque', 'Clareira de relva entre pinheiros, com bancos e sombra fresca.'],
        pesca: ['Serraria do Pinhal', 'Madeira cortada, cogumelos e mel do bosque.'],
        cais: ['Paragem da Floresta', 'Autocarros e boleias pela estrada do bosque.'],
        cafe: 'Café da Clareira', mercado: 'Mercado do Bosque', casa_1: 'Casa do Lenhador' },
      montanha: { praia: ['Miradouro da Serra', 'Terraço de pedra sobre os pastos e as vacas.'],
        pesca: ['Queijaria da Serra', 'Leite das vacas e queijo curado nas prateleiras.'],
        cais: ['Paragem da Serra', 'Autocarros pela estrada da montanha.'],
        cafe: 'Café da Serra', mercado: 'Mercado da Serra', casa_1: 'Casa do Pastor' },
      planicie: { praia: ['Largo da Feira', 'Terreiro amplo para feiras, jogos e convívio.'],
        pesca: ['Celeiro da Terra Boa', 'Cereais, hortícolas e azeite da planície.'],
        cais: ['Paragem do Campo', 'Autocarros pela estrada da planície.'],
        cafe: 'Café da Terra Boa', mercado: 'Mercado do Campo', casa_1: 'Casa do Agricultor' },
    }[biome]
    const praia = byId('praia'); praia.name = variants.praia[0]; praia.description = variants.praia[1]; praia.type = 'praca'
    const pesca = byId('pesca'); pesca.name = variants.pesca[0]; pesca.description = variants.pesca[1]
    const cais = byId('cais'); cais.name = variants.cais[0]; cais.description = variants.cais[1]; cais.type = 'paragem_autocarro'
    byId('cafe').name = variants.cafe; byId('mercado').name = variants.mercado; byId('casa_1').name = variants.casa_1
  }

  if (layoutSeed !== undefined) {
    // Plano de lotes: cada edifício nasce no lote da sua zona (nada
    // sorteado em qualquer parte, nada encostado). A semente escolhe o
    // desenho das ruas, a ordem dos lotes das casas não fundadoras e
    // as cores das fachadas. Mesma semente = mesmo desenho, por isso
    // os edifícios que nascem depois (via template) caem no seu lote.
    const rand = mulberry32(layoutSeed)
    const palette = FACADE_PALETTES[biome] ?? FACADE_PALETTES.costa
    const plan = villageLotPlan(layoutSeed)
    const lotById = new Map(plan.map((l) => [l.id, l]))
    const houseLots = plan.filter((l) => l.zone === 'habitacao')
    const foundingLots = FOUNDING_HOUSE_LOTS.map((id) => lotById.get(id)!)
    const otherHouseLots = houseLots.filter((l) => !FOUNDING_HOUSE_LOTS.includes(l.id))
    for (let i = otherHouseLots.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1)); [otherHouseLots[i], otherHouseLots[j]] = [otherHouseLots[j], otherHouseLots[i]]
    }
    let nextHouseLot = 0
    for (const loc of locations) {
      if (FIXED.has(loc.id) && loc.id !== 'praca') continue
      let lot: VillageLot | undefined
      if (loc.id === 'casa_1' || loc.id === 'casa_2') {
        lot = foundingLots[loc.id === 'casa_1' ? 0 : 1]
      } else if (loc.type === 'casa') {
        lot = otherHouseLots[nextHouseLot++]
      } else {
        lot = lotById.get(loc.id)
      }
      if (!lot) continue
      loc.x = lot.x; loc.y = lot.y; loc.w = lot.w; loc.h = lot.h
      loc.doorX = lot.doorX; loc.doorY = lot.doorY
      if (loc.facadeColor) loc.facadeColor = palette[Math.floor(rand() * palette.length)]
    }
  }
  const edges = buildPathNetwork(locations, biome)
  return { locations, edges }
}


/**
 * Linhas das ruas do plano de lotes, derivadas da praça (valem para os
 * três desenhos: base, espelho norte-sul e centro deslocado): ruas
 * horizontais entre as fileiras de lotes e verticais no passeio oeste,
 * a oeste da praça e na saída este (estação/paragem/utilidades).
 * A avenida central (y 21, faixa reservada y 20–22) é a linha
 * principal: da praça à Junta/estação, direita e larga.
 */
export function streetGridLines(locations: Location[]): { x: number[]; y: number[] } {
  const praca = locations.find((l) => l.id === 'praca')
  const px = praca?.x ?? 27, py = praca?.y ?? 17
  const ph = praca?.h ?? 7
  return {
    x: [12.5, px - 3.5, 54.5],
    y: [py - 10, py - 1.5, AVENUE_Y, py + ph + 1, py + ph + 8.5],
  }
}

/** Hierarquia das estradas (proposta da Mia aprovada na conversa):
 *  avenida central larga e direita; ruas principais direitas
 *  (passeio oeste, rua da estação e horizontais entre fileiras);
 *  vielas estreitas entre casas, só para peões. Os mapas desenham
 *  cada classe com a sua largura — vielas com cantos suaves. */
export type RoadClass = 'avenida' | 'principal' | 'viela'

export function roadClassOfSegment(
  a: GridPoint, b: GridPoint, locations: Location[],
): RoadClass {
  const horizontal = Math.abs(a.y - b.y) <= 0.01
  const vertical = Math.abs(a.x - b.x) <= 0.01
  if (horizontal && Math.abs(a.y - AVENUE_Y) <= 0.76
    && Math.max(a.x, b.x) > AVENUE_CORRIDOR.x
    && Math.min(a.x, b.x) < AVENUE_CORRIDOR.x + AVENUE_CORRIDOR.w) {
    return 'avenida'
  }
  const streets = streetGridLines(locations)
  if (horizontal && streets.y.some((sy) => Math.abs(a.y - sy) <= 0.76)) return 'principal'
  if (vertical && streets.x.some((sx) => Math.abs(a.x - sx) <= 0.76)) return 'principal'
  return 'viela'
}

const ROAD_HALF_WIDTH: Record<RoadClass, number> = {
  avenida: 1.0,
  principal: 0.65,
  viela: 0.45,
}

/** Verifica se um ponto (x, y) em coordenadas de grelha cai em cima de um caminho/estrada (ou da estrada do autocarro). */
export function isPointOnRoad(
  x: number,
  y: number,
  edges: PathEdge[],
  locations: Location[],
  margin = 0.9,
): boolean {
  const stop = locations.find((l) => l.type === 'paragem_autocarro')
  if (stop) {
    const busRoadY = stop.y + stop.h + 1.55
    if (Math.abs(y - busRoadY) < 1.35 + margin) return true
  }
  for (const edge of edges) {
    const pts = edge.waypoints
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1]
      const dx = b.x - a.x, dy = b.y - a.y
      const len2 = dx * dx + dy * dy
      const t = len2 > 1e-6 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2)) : 0
      const dist = Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy))
      const halfW = ROAD_HALF_WIDTH[roadClassOfSegment(a, b, locations)]
      if (dist < halfW + margin) return true
    }
  }
  return false
}

/** A rede ainda tem troços diagonais longos (traçado antigo, anterior
 *  às ruas direitas)? Serve para o servidor regenerar a rede uma vez. */
export function hasDiagonalStreets(edges: PathEdge[]): boolean {
  return edges.some((e) => e.waypoints.some((p, i) => {
    if (i === 0) return false
    const a = e.waypoints[i - 1]
    return Math.abs(p.x - a.x) > 0.01 && Math.abs(p.y - a.y) > 0.01
      && Math.hypot(p.x - a.x, p.y - a.y) > 1.5
  }))
}

/**
 * Rede de estradas e caminhos da aldeia, gerada das posições REAIS dos
 * edifícios (cada aldeia tem layout próprio): cada local liga à praça e
 * ao vizinho mais próximo, com o traçado calculado por A* ortogonal
 * (só horizontal/vertical, penalização por virar) numa grelha de meio
 * tile que contorna edifícios fechados, a fonte da praça e o mar
 * (costa). Desde o plano de lotes (Silvio, 2026-12-24: «estradas e
 * caminhos mais direitos») as ruas são direitas e alinhadas aos lotes:
 * cantos a 90°, corredores de rua entre fileiras com desconto forte de
 * custo e troços já abertos reutilizados — ruas-tronco partilhadas em
 * vez de uma teia de atalhos diagonais. Os colonos andam por estes
 * waypoints (findPath), logo nunca atravessam telhados nem o mar.
 */
export function buildPathNetwork(
  locations: Location[], biome: BiomeId = 'costa', existing: PathEdge[] = [],
): PathEdge[] {
  if (locations.length < 2) return []
  const praca = locations.find((l) => l.id === 'praca') ?? locations[0]
  const STEP = 0.5
  const GW = Math.round(64 / STEP) + 1
  const GH = Math.round(42 / STEP) + 1
  const obstacles = locations.filter((l) =>
    !l.isOutdoor || l.type === 'cemiterio' || l.type === 'estacao_comboio' ||
    l.type === 'pesca' || l.type === 'cais')
  const fountain = praca.type === 'praca'
    ? { cx: praca.x + praca.w / 2, cy: praca.y + praca.h / 2 }
    : null

  const blocked = (x: number, y: number): boolean => {
    if (x < 0.4 || y < 0.4 || x > 63.6 || y > 41.6) return true
    if (biome === 'costa' && x < 10.3) return true // mar: só areal/passeio a este
    if (fountain && ((x - fountain.cx) / 2.7) ** 2 + ((y - fountain.cy) / 2.0) ** 2 < 1) return true
    return obstacles.some((l) =>
      x > l.x - 0.55 && x < l.x + l.w + 0.55 && y > l.y - 0.55 && y < l.y + l.h + 0.55)
  }
  const nearWall = (x: number, y: number): boolean =>
    obstacles.some((l) =>
      x > l.x - 1.35 && x < l.x + l.w + 1.35 && y > l.y - 1.35 && y < l.y + l.h + 1.35)
  // Ruas do plano de lotes: corredores definidos antes dos edifícios
  // (passeio oeste, ruas horizontais entre fileiras, saída este),
  // derivados da praça para acompanharem o desenho da aldeia. O A*
  // prefere-os fortemente, por isso os caminhos formam ruas direitas
  // entre lotes em vez de atalhos entre prédios.
  const streets = streetGridLines(locations)
  const onStreet = (x: number, y: number): boolean =>
    streets.y.some((sy) => Math.abs(y - sy) <= 0.75)
    || streets.x.some((sx) => Math.abs(x - sx) <= 0.75)
  // Avenida central: o corredor mais barato de todos — o eixo
  // praça↔Junta/estação forma-se direito pela faixa reservada, e as
  // ruas principais ligam a ele; as vielas são o resto (porta→rua).
  const onAvenue = (x: number, y: number): boolean =>
    Math.abs(y - AVENUE_Y) <= 0.75
    && x >= AVENUE_CORRIDOR.x && x <= AVENUE_CORRIDOR.x + AVENUE_CORRIDOR.w

  // Grelhas pré-calculadas: o A* consulta células, não a lista de edifícios.
  const blockedGrid = new Uint8Array(GW * GH)
  const nearGrid = new Uint8Array(GW * GH)
  const streetGrid = new Uint8Array(GW * GH)
  const avenueGrid = new Uint8Array(GW * GH)
  for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
    if (blocked(gx * STEP, gy * STEP)) blockedGrid[gy * GW + gx] = 1
    else if (nearWall(gx * STEP, gy * STEP)) nearGrid[gy * GW + gx] = 1
    if (onStreet(gx * STEP, gy * STEP)) streetGrid[gy * GW + gx] = 1
    if (onAvenue(gx * STEP, gy * STEP)) avenueGrid[gy * GW + gx] = 1
  }

  /** Pontos de chegada ao caminho: fora do edifício, junto à porta,
   *  ordenados por preferência. Vários candidatos porque o melhor pode
   *  cair numa bolsa fechada entre edifícios vizinhos — aí tenta-se o
   *  seguinte até o A* encontrar saída. */
  const approachCandidates = (loc: Location, toward: GridPoint): GridPoint[] => {
    if (loc.type === 'praca' && fountain) {
      // Chegadas em cruz à volta da fonte (norte/sul/este/oeste),
      // alinhadas com as ruas — nada de anel diagonal à volta dela.
      const cross = [
        { x: fountain.cx, y: fountain.cy - 2.5 },
        { x: fountain.cx, y: fountain.cy + 2.5 },
        { x: fountain.cx - 3.5, y: fountain.cy },
        { x: fountain.cx + 3.5, y: fountain.cy },
      ]
      return cross
        .filter((c) => !blocked(c.x, c.y))
        .sort((a, b) => Math.hypot(a.x - toward.x, a.y - toward.y)
          - Math.hypot(b.x - toward.x, b.y - toward.y))
    }
    if (loc.isOutdoor && loc.type !== 'cemiterio' && loc.type !== 'pesca' && loc.type !== 'cais') {
      return [{ x: loc.doorX, y: loc.doorY }]
    }
    // Margem de 1 tile: candidatos sobre a grelha de meio tile, para o
    // troço da porta à rua sair direito (horizontal ou vertical).
    const x0 = loc.x - 1, x1 = loc.x + loc.w + 1
    const y0 = loc.y - 1, y1 = loc.y + loc.h + 1
    const candidates: GridPoint[] = []
    for (let x = x0; x <= x1; x += 0.5) { candidates.push({ x, y: y0 }, { x, y: y1 }) }
    for (let y = y0; y <= y1; y += 0.5) { candidates.push({ x: x0, y }, { x: x1, y }) }
    const scored = candidates
      .filter((c) => !blocked(c.x, c.y))
      .map((c) => ({
        c,
        score: Math.hypot(c.x - loc.doorX, c.y - loc.doorY)
          + 0.3 * Math.hypot(c.x - toward.x, c.y - toward.y),
      }))
      .sort((a, b) => a.score - b.score)
    // candidatos espaçados entre si (lados diferentes do edifício)
    const picked: GridPoint[] = []
    for (const { c } of scored) {
      if (picked.every((q) => Math.hypot(q.x - c.x, q.y - c.y) > 2.2)) picked.push(c)
      if (picked.length >= 6) break
    }
    return picked.length > 0 ? picked : [{ x: loc.doorX, y: loc.doorY }]
  }

  // Células já servidas por um caminho aberto: reutilizar sai mais barato.
  const served = new Set<number>()
  const markServed = (pts: GridPoint[]) => {
    for (let i = 1; i < pts.length; i++) {
      const steps = Math.ceil(Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) / 0.25)
      for (let k = 0; k <= steps; k++) {
        const x = pts[i - 1].x + ((pts[i].x - pts[i - 1].x) * k) / steps
        const y = pts[i - 1].y + ((pts[i].y - pts[i - 1].y) * k) / steps
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
          const gx = Math.round(x / STEP) + dx, gy = Math.round(y / STEP) + dy
          if (gx >= 0 && gy >= 0 && gx < GW && gy < GH) served.add(gy * GW + gx)
        }
      }
    }
  }

  // A* ortogonal: só passos horizontais/verticais e penalização por
  // mudar de direção — o traçado sai em ruas direitas com cantos a
  // 90°, nunca em escadinhas nem diagonais. Estado = célula + direção
  // de chegada (4), para a penalização de viragem ser exata.
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const
  const TURN_PENALTY = 0.45
  const astar = (from: GridPoint, to: GridPoint): GridPoint[] | null => {
    const sx = Math.round(from.x / STEP), sy = Math.round(from.y / STEP)
    const tx = Math.round(to.x / STEP), ty = Math.round(to.y / STEP)
    const goalCell = ty * GW + tx
    const N = GW * GH * 4
    const gScore = new Float64Array(N).fill(Infinity)
    const fScore = new Float64Array(N).fill(Infinity)
    const prev = new Int32Array(N).fill(-1)
    const closed = new Uint8Array(N)
    const heap: number[] = []
    const push = (n: number) => {
      heap.push(n)
      let i = heap.length - 1
      while (i > 0) {
        const parent = (i - 1) >> 1
        if (fScore[heap[parent]] <= fScore[heap[i]]) break
        ;[heap[parent], heap[i]] = [heap[i], heap[parent]]
        i = parent
      }
    }
    const pop = (): number => {
      const top = heap[0]
      const last = heap.pop()!
      if (heap.length > 0) {
        heap[0] = last
        let i = 0
        for (;;) {
          const l = i * 2 + 1, r = l + 1
          let m = i
          if (l < heap.length && fScore[heap[l]] < fScore[heap[m]]) m = l
          if (r < heap.length && fScore[heap[r]] < fScore[heap[m]]) m = r
          if (m === i) break
          ;[heap[m], heap[i]] = [heap[i], heap[m]]
          i = m
        }
      }
      return top
    }
    // Heurística admissível: Manhattan ao preço mais barato por tile
    // (rua já aberta), sem contar viragens.
    const heuristic = (cx: number, cy: number) =>
      (Math.abs(tx - cx) + Math.abs(ty - cy)) * STEP * 0.3
    for (let d = 0; d < 4; d++) {
      const s0 = (sy * GW + sx) * 4 + d
      gScore[s0] = 0
      fScore[s0] = heuristic(sx, sy)
      push(s0)
    }
    let goalState = -1
    while (heap.length > 0) {
      const cur = pop()
      if (closed[cur]) continue
      closed[cur] = 1
      const cell = Math.floor(cur / 4)
      const dir = cur % 4
      if (cell === goalCell) { goalState = cur; break }
      const cx = cell % GW, cy = Math.floor(cell / GW)
      for (let d = 0; d < 4; d++) {
        const nx = cx + DIRS[d][0], ny = cy + DIRS[d][1]
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue
        const nCell = ny * GW + nx
        if (nCell !== goalCell && blockedGrid[nCell]) continue
        const n = nCell * 4 + d
        if (closed[n]) continue
        let cost = STEP
        if (avenueGrid[nCell]) cost *= 0.22
        else if (served.has(nCell)) cost *= 0.3
        else if (streetGrid[nCell]) cost *= 0.38
        else if (nearGrid[nCell]) cost *= 1.6
        if (d !== dir) cost += TURN_PENALTY
        const g = gScore[cur] + cost
        if (g < gScore[n]) {
          gScore[n] = g
          prev[n] = cur
          fScore[n] = g + heuristic(nx, ny)
          push(n)
        }
      }
    }
    if (goalState === -1) return null
    const pts: GridPoint[] = []
    for (let cur = goalState; cur !== -1; cur = prev[cur]) {
      const cell = Math.floor(cur / 4)
      const pt = { x: (cell % GW) * STEP, y: Math.floor(cell / GW) * STEP }
      if (!pts.length || pts[0].x !== pt.x || pts[0].y !== pt.y) pts.unshift(pt)
    }
    return pts
  }

  const segmentFree = (a: GridPoint, b: GridPoint): boolean => {
    const steps = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.25))
    for (let k = 1; k < steps; k++) {
      const x = a.x + ((b.x - a.x) * k) / steps
      const y = a.y + ((b.y - a.y) * k) / steps
      if (blocked(x, y)) return false
    }
    return true
  }

  /**
   * Simplifica a polilinha da grelha SEM criar diagonais: funde troços
   * colineares e substitui escadinhas por um único canto a 90° (L)
   * sempre que os dois troços do L estão livres e não alongam o
   * caminho. O resultado são ruas direitas: troços horizontais e
   * verticais longos, alinhados aos lotes.
   */
  const simplify = (pts: GridPoint[]): GridPoint[] => {
    // 1) Sem duplicados nem pontos colineares intermédios.
    let out: GridPoint[] = []
    for (const pt of pts) {
      const last = out[out.length - 1]
      if (last && Math.abs(last.x - pt.x) < 0.001 && Math.abs(last.y - pt.y) < 0.001) continue
      out.push(pt)
      while (out.length >= 3) {
        const a = out[out.length - 3], b = out[out.length - 2], c = out[out.length - 1]
        const collinear = (Math.abs(a.x - b.x) < 0.001 && Math.abs(b.x - c.x) < 0.001)
          || (Math.abs(a.y - b.y) < 0.001 && Math.abs(b.y - c.y) < 0.001)
        if (!collinear) break
        out.splice(out.length - 2, 1)
      }
    }
    // 2) Atalhos em L: de pts[i] a pts[j] por um canto, se livre e sem
    //    alongar (comprimento Manhattan <= troço atual). Maior salto
    //    primeiro, repetir até não haver mais cantos para endireitar.
    const segLen = (a: GridPoint, b: GridPoint) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
    let changed = true
    while (changed && out.length > 2) {
      changed = false
      outer: for (let i = 0; i < out.length - 2; i++) {
        let current = 0
        for (let j = i + 2; j < out.length; j++) {
          current += segLen(out[j - 1], out[j])
          const a = out[i], b = out[j]
          if (Math.abs(a.x - b.x) < 0.001 || Math.abs(a.y - b.y) < 0.001) {
            if (segmentFree(a, b)) { out.splice(i + 1, j - i - 1); changed = true; break outer }
            continue
          }
          if (segLen(a, b) > current + 0.001) continue
          for (const corner of [{ x: b.x, y: a.y }, { x: a.x, y: b.y }]) {
            if (segmentFree(a, corner) && segmentFree(corner, b)) {
              out.splice(i + 1, j - i - 1, corner)
              changed = true
              break outer
            }
          }
        }
      }
    }
    return out
  }

  /**
   * Garante que nenhum troço final é diagonal: onde a porta/ponto de
   * chegada não está alinhado com a rua, insere o canto a 90° (o que
   * estiver livre). Só fica diagonal se os dois cantos estiverem
   * tapados (bolsa fechada) — aí o troço curto é o mal menor.
   */
  const orthogonalize = (pts: GridPoint[]): GridPoint[] => {
    const out: GridPoint[] = []
    for (const pt of pts) {
      const last = out[out.length - 1]
      if (last && Math.abs(last.x - pt.x) > 0.001 && Math.abs(last.y - pt.y) > 0.001) {
        const corners = [{ x: pt.x, y: last.y }, { x: last.x, y: pt.y }]
        const corner = corners.find((c) => segmentFree(last, c) && segmentFree(c, pt))
        if (corner) out.push(corner)
      }
      if (!last || Math.abs(last.x - pt.x) > 0.001 || Math.abs(last.y - pt.y) > 0.001) out.push(pt)
    }
    return out
  }

  // Com rede existente (casa/serviço novo), só se ligam os locais que
  // ainda não têm rua — sem recalcular a aldeia inteira a cada obra.
  const edges: PathEdge[] = [...existing]
  const seen = new Set<string>(existing.map((e) => [e.from, e.to].sort().join('|')))
  const connected = new Set<string>()
  for (const e of existing) { connected.add(e.from); connected.add(e.to); markServed(e.waypoints) }
  const connect = (a: Location, b: Location) => {
    const key = [a.id, b.id].sort().join('|')
    if (a.id === b.id || seen.has(key)) return
    seen.add(key)
    const starts = approachCandidates(a, { x: b.doorX, y: b.doorY })
    const ends = approachCandidates(b, { x: a.doorX, y: a.doorY })
    let start = starts[0], end = ends[0]
    let raw: GridPoint[] | null = null
    outer: for (const st of starts) {
      for (const en of ends) {
        raw = astar(st, en)
        if (raw) { start = st; end = en; break outer }
      }
    }
    if (!raw) raw = [start, end]
    const waypoints = orthogonalize(simplify([start, ...raw.slice(1, -1), end]))
      .map((p) => ({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 }))
    let distance = 0
    for (let i = 1; i < waypoints.length; i++) {
      distance += Math.hypot(waypoints[i].x - waypoints[i - 1].x, waypoints[i].y - waypoints[i - 1].y)
    }
    edges.push({ from: a.id, to: b.id, waypoints, distance })
    markServed(waypoints)
  }

  // Ruas da praça para cada local (perto primeiro: troncos partilhados)
  const others = locations.filter((l) => l.id !== praca.id && !connected.has(l.id))
    .sort((a, b) => Math.hypot(a.doorX - praca.doorX, a.doorY - praca.doorY)
      - Math.hypot(b.doorX - praca.doorX, b.doorY - praca.doorY))
  for (const loc of others) connect(loc, praca)
  // Atalhos entre vizinhos próximos: a aldeia não obriga a passar sempre
  // pela praça para ir à casa/serviço do lado.
  if (locations.length > 6) {
    for (const loc of locations) {
      if (connected.size > 0 && connected.has(loc.id)) continue
      let nearest: Location | null = null
      let best = Infinity
      for (const other of locations) {
        if (other.id === loc.id || other.id === praca.id) continue
        const d = Math.hypot(other.doorX - loc.doorX, other.doorY - loc.doorY)
        if (d < best) { best = d; nearest = other }
      }
      if (nearest && best <= 16) connect(loc, nearest)
    }
  }
  return edges
}


/** Constrói lista de adjacência bidirecional */
function buildAdjacency(edges: PathEdge[]): Map<string, { to: string; waypoints: GridPoint[]; distance: number }[]> {
  const adj = new Map<string, { to: string; waypoints: GridPoint[]; distance: number }[]>()
  for (const edge of edges) {
    if (!adj.has(edge.from)) adj.set(edge.from, [])
    if (!adj.has(edge.to)) adj.set(edge.to, [])
    adj.get(edge.from)!.push({ to: edge.to, waypoints: edge.waypoints, distance: edge.distance })
    adj.get(edge.to)!.push({ to: edge.from, waypoints: [...edge.waypoints].reverse(), distance: edge.distance })
  }
  return adj
}

// Cache da adjacência: as arestas só mudam quando nasce uma casa nova.
// Chave = array de arestas + comprimento (push invalida).
const adjacencyCache = new WeakMap<PathEdge[], { len: number; adj: ReturnType<typeof buildAdjacency> }>()
function cachedAdjacency(edges: PathEdge[]) {
  const hit = adjacencyCache.get(edges)
  if (hit && hit.len === edges.length) return hit.adj
  const adj = buildAdjacency(edges)
  adjacencyCache.set(edges, { len: edges.length, adj })
  return adj
}

const pathCache = new WeakMap<PathEdge[], { len: number; paths: Map<string, GridPoint[]> }>()
function cachedPath(edges: PathEdge[], fromId: string, toId: string): GridPoint[] | null {
  const hit = pathCache.get(edges)
  if (!hit || hit.len !== edges.length) return null
  return hit.paths.get(`${fromId}>${toId}`) ?? null
}
function storePath(edges: PathEdge[], fromId: string, toId: string, path: GridPoint[]): void {
  let hit = pathCache.get(edges)
  if (!hit || hit.len !== edges.length) {
    hit = { len: edges.length, paths: new Map() }
    pathCache.set(edges, hit)
  }
  if (hit.paths.size < 4000) hit.paths.set(`${fromId}>${toId}`, path)
}

/** Encontra o caminho mais curto entre dois locais pela rede de ruas e devolve waypoints */
export function findPath(
  locations: Location[],
  edges: PathEdge[],
  fromId: string,
  toId: string
): GridPoint[] {
  const dest = locations.find((l) => l.id === toId)
  if (!dest) return []
  if (fromId === toId) return [{ x: dest.doorX, y: dest.doorY }]
  const cached = cachedPath(edges, fromId, toId)
  if (cached) return cached

  // Dijkstra ponderado pela distância real dos caminhos: o colono segue
  // a rede de ruas pelo trajeto mais curto, não pelo menor nº de saltos.
  const adj = cachedAdjacency(edges)
  const dist = new Map<string, number>([[fromId, 0]])
  const prev = new Map<string, { from: string; waypoints: GridPoint[] }>()
  const done = new Set<string>()
  for (;;) {
    let cur: string | null = null
    let best = Infinity
    for (const [id, d] of dist) if (!done.has(id) && d < best) { best = d; cur = id }
    if (cur === null || cur === toId) break
    done.add(cur)
    for (const n of adj.get(cur) ?? []) {
      const d = best + n.distance
      if (d < (dist.get(n.to) ?? Infinity)) {
        dist.set(n.to, d)
        prev.set(n.to, { from: cur, waypoints: n.waypoints })
      }
    }
  }
  if (!prev.has(toId)) {
    // Fallback direto caso um local recém-criado não tenha aresta
    return [{ x: dest.doorX, y: dest.doorY }]
  }
  const legs: GridPoint[][] = []
  for (let cur = toId; cur !== fromId;) {
    const step = prev.get(cur)!
    legs.unshift(step.waypoints)
    cur = step.from
  }
  const path: GridPoint[] = []
  for (const leg of legs) {
    for (const pt of leg) {
      const last = path[path.length - 1]
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 0.01) path.push(pt)
    }
  }
  storePath(edges, fromId, toId, path)
  return path
}

/** Espaço reservado para novas casas construídas pela evolução da aldeia */
const NEW_HOUSE_SLOTS: { x: number; y: number; doorX: number; doorY: number; connectTo: string }[] = [
  { x: 16, y: 3, doorX: 18, doorY: 7, connectTo: 'casa_2' },
  { x: 40, y: 3, doorX: 42, doorY: 7, connectTo: 'casa_4' },
  { x: 38, y: 24, doorX: 39, doorY: 24, connectTo: 'praca' },
  { x: 56, y: 3, doorX: 56, doorY: 7, connectTo: 'casa_7' },
  { x: 15, y: 36, doorX: 18, doorY: 36, connectTo: 'casa_1' },
  { x: 56, y: 35, doorX: 56, doorY: 35, connectTo: 'paragem_autocarro' },
  { x: 58, y: 11, doorX: 58, doorY: 14, connectTo: 'casa_7' },
  { x: 28, y: 36, doorX: 30, doorY: 36, connectTo: 'igreja' },
]


export const CEMETERY_ID = 'cemiterio'
export const CEMETERY_W = 6
export const CEMETERY_H = 6

/** Cemitério: existe sempre (também na fundação e em saves antigos),
 *  num lote reservado afastado da praça, sem sobrepor edifícios.
 *  É onde se consultam os mortos da aldeia. */
export function ensureCemeteryLocation(
  locations: Location[], layoutSeed?: number,
): boolean {
  const existing = locations.find((l) => l.id === CEMETERY_ID)
  const praca = locations.find((l) => l.id === 'praca')
  const pcx = praca ? praca.x + praca.w / 2 : 30
  const pcy = praca ? praca.y + praca.h / 2 : 21
  const clashing = existing && locations.some((l) => l.id !== CEMETERY_ID
    && existing.x < l.x + l.w && existing.x + existing.w > l.x
    && existing.y < l.y + l.h && existing.y + existing.h > l.y)
  const tooClose = existing
    && Math.hypot(existing.x + existing.w / 2 - pcx, existing.y + existing.h / 2 - pcy) < 11
  if (existing && !clashing && !tooClose) return false
  // Plano de lotes: cemitério encostado à igreja (lote vizinho, muro
  // partilhado). Aqui só para cemitério em falta ou a recolocar; um
  // cemitério antigo longe da igreja é movido para o lote pela
  // reorganização da migração (reorganizeLocationsToLotPlan).
  const igreja = locations.find((l) => l.id === 'igreja')
  const planLot = villageLotPlan(layoutSeed).find((l) => l.id === CEMETERY_ID)
  const adjacentSpots = [
    ...(planLot ? [{ x: planLot.x, y: planLot.y }] : []),
    ...(igreja ? [
      { x: igreja.x + igreja.w + 1, y: igreja.y },
      { x: igreja.x - CEMETERY_W - 1, y: igreja.y },
      { x: igreja.x, y: igreja.y + igreja.h + 1 },
      { x: igreja.x, y: igreja.y - CEMETERY_H - 1 },
    ] : []),
  ]
  for (const spot of adjacentSpots) {
    if (spot.x < 13 || spot.y < 1 || spot.x + CEMETERY_W > 63 || spot.y + CEMETERY_H > 41) continue
    const rect = { ...spot, w: CEMETERY_W, h: CEMETERY_H }
    if (locations.some((l) => l.id !== CEMETERY_ID && rectsOverlap(rect, l, 0.5))) continue
    const cem: Location = {
      id: CEMETERY_ID, name: 'Cemitério', type: 'cemiterio',
      x: spot.x, y: spot.y, w: CEMETERY_W, h: CEMETERY_H,
      doorX: igreja && igreja.x + igreja.w <= spot.x ? spot.x : spot.x + CEMETERY_W,
      doorY: spot.y + CEMETERY_H / 2, capacity: 40, isOutdoor: true,
      description: 'Espaço sereno de ciprestes ao lado da igreja, onde a aldeia recorda os seus mortos. Toca para consultar quem cá está sepultado e a sua história.',
    }
    if (existing) Object.assign(existing, cem)
    else locations.push(cem)
    return true
  }
  const rand = mulberry32((layoutSeed ?? 20250501) ^ 0x43454d49)
  const reserved = [
    { x: 42.5, y: 36.2, w: 10.5, h: 4.6 },
    { x: 54, y: 33.4, w: 9.2, h: 7.4 },
  ]
  const overlaps = (x: number, y: number, r: { x: number; y: number; w: number; h: number }, m: number) =>
    x - m < r.x + r.w && x + CEMETERY_W + m > r.x && y - m < r.y + r.h && y + CEMETERY_H + m > r.y
  let best: { x: number; y: number; score: number } | null = null
  for (let x = 14; x + CEMETERY_W <= 63; x++) {
    for (let y = 1; y + CEMETERY_H <= 41; y++) {
      const dist = Math.hypot(x + CEMETERY_W / 2 - pcx, y + CEMETERY_H / 2 - pcy)
      if (dist < 13) continue
      const edge = Math.min(y - 1, 41 - (y + CEMETERY_H), 63 - (x + CEMETERY_W))
      if (edge > 6) continue
      if (overlapsAvenue({ x, y, w: CEMETERY_W, h: CEMETERY_H })) continue
      if (locations.some((l) => l.id !== CEMETERY_ID && overlaps(x, y, l, 1.2))) continue
      if (reserved.some((r) => overlaps(x, y, r, 0.5))) continue
      const score = Math.min(dist, 26) * 2 - edge * 1.8 + rand() * 7
      if (!best || score > best.score) best = { x, y, score }
    }
  }
  if (!best) return false
  const cem: Location = {
    id: CEMETERY_ID, name: 'Cemitério', type: 'cemiterio',
    x: best.x, y: best.y, w: CEMETERY_W, h: CEMETERY_H,
    doorX: pcx < best.x + CEMETERY_W / 2 ? best.x : best.x + CEMETERY_W,
    doorY: best.y + CEMETERY_H / 2, capacity: 40, isOutdoor: true,
    description: 'Espaço sereno de ciprestes onde a aldeia recorda os seus mortos. Toca para consultar quem cá está sepultado e a sua história.',
  }
  if (existing) Object.assign(existing, cem)
  else locations.push(cem)
  return true
}

export const COMMUNITY_GARDEN_ID = 'horta_comunitaria'
export const COMMUNITY_GARDEN_W = 6
export const COMMUNITY_GARDEN_H = 4

/** Lote próprio da horta comunitária: afastado da praça e do casario,
 *  junto a uma margem do mapa (norte, sul ou este — nunca no mar/praia
 *  nem em cima da praça), sem sobrepor locais existentes nem as zonas
 *  decorativas fixas do sudeste (hortas clássicas/campo de jogos).
 *  A semente da aldeia varia o sítio; uma vez criado, o local fica no
 *  estado e reserva o lote — casas e serviços futuros contornam-no
 *  como qualquer outro local. */
export function findCommunityGardenPlot(
  locations: Location[], layoutSeed?: number,
): { x: number; y: number; doorX: number; doorY: number } | null {
  const praca = locations.find((l) => l.id === 'praca')
  const pcx = praca ? praca.x + praca.w / 2 : 30
  const pcy = praca ? praca.y + praca.h / 2 : 21
  // Lote da horta no plano (afastado, abaixo da zona de trabalho):
  // usado sempre que estiver livre; aldeias antigas com o lote ocupado
  // caem na procura periférica de sempre.
  const planLot = villageLotPlan(layoutSeed).find((l) => l.id === COMMUNITY_GARDEN_ID)
  if (planLot && !locations.some((l) => l.id !== COMMUNITY_GARDEN_ID && rectsOverlap(planLot, l, 0.5))) {
    return { x: planLot.x, y: planLot.y, doorX: planLot.doorX, doorY: planLot.doorY }
  }
  const rand = mulberry32((layoutSeed ?? 20250501) ^ 0x484f5254)
  const reserved = [
    { x: 42.5, y: 36.2, w: 10.5, h: 4.6 }, // hortas clássicas (2D)
    { x: 54, y: 33.4, w: 9.2, h: 7.4 }, // campo de jogos (2D)
  ]
  const overlaps = (
    x: number, y: number,
    r: { x: number; y: number; w: number; h: number }, margin: number,
  ) => x - margin < r.x + r.w && x + COMMUNITY_GARDEN_W + margin > r.x
    && y - margin < r.y + r.h && y + COMMUNITY_GARDEN_H + margin > r.y
  let best: { x: number; y: number; score: number } | null = null
  for (let x = 15; x + COMMUNITY_GARDEN_W <= 63; x++) {
    for (let y = 1; y + COMMUNITY_GARDEN_H <= 41; y++) {
      const cx = x + COMMUNITY_GARDEN_W / 2
      const cy = y + COMMUNITY_GARDEN_H / 2
      const distPraca = Math.hypot(cx - pcx, cy - pcy)
      // Afastada a sério: nem encostada à praça nem no meio do casario.
      if (distPraca < 15) continue
      // Periferia: margem norte, sul ou este do mapa.
      const edge = Math.min(y - 1, 41 - (y + COMMUNITY_GARDEN_H), 63 - (x + COMMUNITY_GARDEN_W))
      if (edge > 5) continue
      if (overlapsAvenue({ x, y, w: COMMUNITY_GARDEN_W, h: COMMUNITY_GARDEN_H })) continue
      if (locations.some((l) => l.id !== COMMUNITY_GARDEN_ID && overlaps(x, y, l, 1.5))) continue
      if (reserved.some((r) => overlaps(x, y, r, 0.5))) continue
      // Folga do edifício mais próximo (não fica colada a uma casa).
      let clearance = Infinity
      for (const l of locations) {
        if (l.id === COMMUNITY_GARDEN_ID) continue
        const dx = Math.max(l.x - (x + COMMUNITY_GARDEN_W), x - (l.x + l.w), 0)
        const dy = Math.max(l.y - (y + COMMUNITY_GARDEN_H), y - (l.y + l.h), 0)
        clearance = Math.min(clearance, Math.hypot(dx, dy))
      }
      if (clearance < 2) continue
      const score = Math.min(distPraca, 26) * 2
        + Math.min(clearance, 10) * 1.6
        - edge * 1.8
        + rand() * 7 // variação própria de cada aldeia
      if (!best || score > best.score) best = { x, y, score }
    }
  }
  if (!best) return null
  return {
    x: best.x, y: best.y,
    // Porta virada para a aldeia (lado da praça), a meio do lote.
    doorX: pcx < best.x + COMMUNITY_GARDEN_W / 2 ? best.x : best.x + COMMUNITY_GARDEN_W,
    doorY: best.y + COMMUNITY_GARDEN_H / 2,
  }
}

/** Garante o local da horta no estado (cria-o no lote afastado se ainda
 *  não existir — saves de quem já a pagou recuperam-na fora da praça).
 *  Devolve true se criou/repôs o local. Um lote já criado fica onde
 *  está, mesmo que a aldeia cresça à volta: é o lote dela. */
export function ensureCommunityGardenLocation(
  locations: Location[], layoutSeed?: number,
): boolean {
  const existing = locations.find((l) => l.id === COMMUNITY_GARDEN_ID)
  const praca = locations.find((l) => l.id === 'praca')
  const tooClose = existing && praca
    && Math.hypot(
      existing.x + existing.w / 2 - (praca.x + praca.w / 2),
      existing.y + existing.h / 2 - (praca.y + praca.h / 2),
    ) < 12
  const clashing = existing && locations.some((l) => l.id !== COMMUNITY_GARDEN_ID
    && existing.x < l.x + l.w && existing.x + existing.w > l.x
    && existing.y < l.y + l.h && existing.y + existing.h > l.y)
  if (existing && !tooClose && !clashing) return false
  const plot = findCommunityGardenPlot(locations, layoutSeed)
  if (!plot) return false
  const garden: Location = {
    id: COMMUNITY_GARDEN_ID,
    name: 'Horta Comunitária',
    type: 'horta',
    x: plot.x, y: plot.y, w: COMMUNITY_GARDEN_W, h: COMMUNITY_GARDEN_H,
    doorX: plot.doorX, doorY: plot.doorY,
    capacity: 12,
    isOutdoor: true,
    description: 'Talhão comum afastado da aldeia, semeado pela Junta: leiras de legumes que retribuem em alimento todos os dias.',
  }
  if (existing) Object.assign(existing, garden)
  else locations.push(garden)
  return true
}

/** Terreno livre para um edifício w×h fora do plano (aldeia antiga com
 *  o lote da zona já ocupado): procura perto da zona certa (`prefer` =
 *  lote do plano desse edifício) e nunca rouba lotes reservados do
 *  plano (habitação, apartamentos nas pontas, horta) — só relaxa essa
 *  reserva se não houver mesmo outro terreno. Null = sem espaço. */
/** Verifica se um retângulo (edifício/quinta) sobrepõe a avenida, alguma rua principal da grelha, a estrada do autocarro ou qualquer caminho existente. */
export function overlapsAnyRoad(
  rect: { x: number; y: number; w: number; h: number },
  locations: Location[],
  edges?: PathEdge[],
): boolean {
  if (overlapsAvenue(rect)) return true
  const streets = streetGridLines(locations)
  if (streets.y.some((sy) => rect.y - 0.8 <= sy && sy <= rect.y + rect.h + 0.8)) return true
  if (streets.x.some((sx) => rect.x - 0.8 <= sx && sx <= rect.x + rect.w + 0.8)) return true
  const stop = locations.find((l) => l.type === 'paragem_autocarro')
  if (stop) {
    const busRoadY = stop.y + stop.h + 1.55
    if (rect.y - 1.5 <= busRoadY && busRoadY <= rect.y + rect.h + 1.5) return true
  }
  const station = locations.find((l) => l.type === 'estacao_comboio')
  const railX = station ? station.x + station.w + 0.2 : 60.2
  if (rect.x + rect.w > railX) return true
  if (edges && edges.length > 0) {
    // Amostra cantos e centro do retângulo contra os caminhos existentes
    const pts: [number, number][] = [
      [rect.x, rect.y],
      [rect.x + rect.w, rect.y],
      [rect.x, rect.y + rect.h],
      [rect.x + rect.w, rect.y + rect.h],
      [rect.x + rect.w / 2, rect.y + rect.h / 2],
    ]
    for (const [px, py] of pts) {
      if (isPointOnRoad(px, py, edges, locations, 0.5)) return true
    }
  }
  return false
}

export function findFreePlot(
  locations: Location[], w: number, h: number, layoutSeed?: number,
  prefer?: { x: number; y: number },
  edges?: PathEdge[],
): { x: number; y: number; doorX: number; doorY: number; connectTo: string } | null {
  const rand = mulberry32((layoutSeed ?? 20250501) ^ (locations.length * 2654435761))
  const praca = locations.find((l) => l.id === 'praca')
  const reserved = villageLotPlan(layoutSeed)
    .filter((l) => l.zone === 'habitacao' || l.zone === 'apartamentos' || l.zone === 'horta')
  const search = (step: number, respectReserved: boolean, checkEdges: boolean) => {
    const candidates: { x: number; y: number; score: number }[] = []
    for (let x = 13; x + w < 64; x += step) for (let y = 1; y + h < 42; y += step) {
      const score = prefer
        ? Math.hypot(x - prefer.x, y - prefer.y) + rand() * 6
        : rand() * 100
      candidates.push({ x, y, score })
    }
    candidates.sort((a, b) => a.score - b.score)
    for (const c of candidates) {
      const rect = { x: c.x, y: c.y, w, h }
      if (locations.some((l) => rectsOverlap(rect, l, 1))) continue
      if (overlapsAnyRoad(rect, locations, checkEdges ? edges : undefined)) continue // nunca em cima de estradas/ruas
      if (respectReserved && reserved.some((l) => rectsOverlap(rect, l))) continue
      return {
        x: c.x, y: c.y,
        doorX: praca && praca.doorX < c.x ? c.x : c.x + w,
        doorY: c.y + Math.floor(h / 2),
        connectTo: praca?.id ?? locations[0]?.id ?? 'praca',
      }
    }
    return null
  }
  return search(2, true, true) ?? search(1, true, true) ?? search(1, false, true) ?? search(1, false, false)
}

/** Encontra um lote livre destinado a habitação para uma nova moradia.
 *  Com plano (semente): só os lotes de habitação do plano, ocupados por
 *  ordem própria da aldeia (rua a rua, ordem sorteada da semente) —
 *  casas nunca nascem fora de um lote de habitação. Aldeia clássica:
 *  os lotes reservados NEW_HOUSE_SLOTS. Null só quando TODOS os lotes
 *  de habitação estão esgotados (é aí que entram os apartamentos). */
export function findAvailableHouseSlot(
  locations: Location[], layoutSeed?: number,
): { x: number; y: number; doorX: number; doorY: number; connectTo: string } | null {
  if (layoutSeed !== undefined) {
    const rand = mulberry32(layoutSeed ^ 0x43415341)
    const lots = villageLotPlan(layoutSeed).filter((l) => l.zone === 'habitacao')
    for (let i = lots.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1)); [lots[i], lots[j]] = [lots[j], lots[i]]
    }
    for (const lot of lots) {
      if (!locations.some((l) => rectsOverlap(lot, l))) {
        return { x: lot.x, y: lot.y, doorX: lot.doorX, doorY: lot.doorY, connectTo: 'praca' }
      }
    }
    return null
  }
  for (const slot of NEW_HOUSE_SLOTS) {
    const occupied = locations.some(
      (l) => slot.x < l.x + l.w && slot.x + 4 > l.x
        && slot.y < l.y + l.h && slot.y + 4 > l.y
    )
    if (!occupied) return slot
  }
  return null
}

/** Regra dos apartamentos (Silvio, 2026-12-22/24): apartamentos só
 *  quando TODOS os lotes destinados a habitação estiverem esgotados, e
 *  só nos lotes das pontas norte/sul. Esta é a única fonte de verdade
 *  — proposta, aprovação e construção consultam-na. */
export function housingLotsExhausted(locations: Location[], layoutSeed?: number): boolean {
  return findAvailableHouseSlot(locations, layoutSeed) === null
}

/** Obtém um local pelo ID */
export function getLocation(locations: Location[], id: string): Location | undefined {
  return locations.find((l) => l.id === id)
}

/** Infraestrutura de serviços mínimos (água/luz): só nasce numa aldeia de
 *  colonos quando a Junta aprova — nunca entra no mapa clássico nem é
 *  reposta pela migração em aldeias existentes. */
export function createInfrastructureLocations(layoutSeed?: number): Location[] {
  const infra: Location[] = [
    { id: 'deposito_agua', name: 'Depósito e Rede de Água', type: 'agua', x: 50, y: 8, w: 5, h: 4, doorX: 50, doorY: 10, capacity: 6, serviceId: 'srv_agua', facadeColor: '#eaf2f8', accentColor: '#2471a3', isOutdoor: false, description: 'Depósito, captação e rede de água potável da aldeia.' },
    { id: 'posto_luz', name: 'Posto de Eletricidade', type: 'luz', x: 44, y: 27, w: 5, h: 4, doorX: 44, doorY: 29, capacity: 6, serviceId: 'srv_luz', facadeColor: '#fdf6e3', accentColor: '#b7950b', isOutdoor: false, description: 'Posto de transformação e rede elétrica que ilumina casas e ruas.' },
  ]
  if (layoutSeed !== undefined) {
    // Água/luz nos lotes de utilidades do plano (periferia este).
    const plan = villageLotPlan(layoutSeed)
    for (const loc of infra) {
      const lot = plan.find((l) => l.id === loc.id)
      if (!lot) continue
      loc.x = lot.x; loc.y = lot.y; loc.w = lot.w; loc.h = lot.h
      loc.doorX = lot.doorX; loc.doorY = lot.doorY
    }
  }
  return infra
}
