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
      name: 'Praia de Valadares',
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
      x: 18,
      y: 19,
      w: 5,
      h: 4,
      doorX: 20,
      doorY: 23,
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
      x: 28,
      y: 28,
      w: 6,
      h: 6,
      doorX: 31,
      doorY: 28,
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
      x: 37,
      y: 31,
      w: 6,
      h: 6,
      doorX: 37,
      doorY: 33,
      capacity: 18,
      isOutdoor: true,
      description: 'Espaço sereno de ciprestes onde a aldeia recorda os seus antepassados.',
    },

    // Serviços públicos e indústria local (Norte / Este)
    {
      id: 'escola',
      name: 'Escola Básica',
      type: 'escola',
      x: 42,
      y: 8,
      w: 7,
      h: 5,
      doorX: 45,
      doorY: 13,
      capacity: 18,
      serviceId: 'srv_escola',
      facadeColor: '#f5efe6',
      accentColor: '#b54c3b',
      isOutdoor: false,
      description: 'Salas cheias de luz onde crescem as novas gerações de Valadares.',
    },
    {
      id: 'centro_saude',
      name: 'Centro de Saúde',
      type: 'centro_saude',
      x: 44,
      y: 19,
      w: 6,
      h: 5,
      doorX: 44,
      doorY: 21,
      capacity: 12,
      serviceId: 'srv_saude',
      facadeColor: '#f7fafc',
      accentColor: '#2b7a78',
      isOutdoor: false,
      description: 'Posto médico comunitário para consultas, receitas e emergências.',
    },
    {
      id: 'oficina_grafica',
      name: 'Oficina Gráfica Gaia',
      type: 'oficina_grafica',
      x: 52,
      y: 18,
      w: 7,
      h: 5,
      doorX: 52,
      doorY: 21,
      capacity: 12,
      serviceId: 'srv_grafica',
      facadeColor: '#dfd8cd',
      accentColor: '#3f536e',
      isOutdoor: false,
      description: 'Tipografia e impressão tradicional com encomendas de todo o concelho.',
    },
    {
      id: 'paragem_autocarro',
      name: 'Paragem para Gaia',
      type: 'paragem_autocarro',
      x: 53,
      y: 28,
      w: 5,
      h: 3,
      doorX: 53,
      doorY: 29,
      capacity: 12,
      serviceId: 'srv_autocarro',
      isOutdoor: true,
      description: 'Ligação horária de autocarro ao centro de Vila Nova de Gaia e Porto.',
    },

    { id:'estacao_comboio', name:'Estação de Valadares', type:'estacao_comboio', x:56,y:24,w:6,h:4,doorX:56,doorY:26,capacity:20,isOutdoor:false,facadeColor:'#e9e2d4',accentColor:'#7a4a21',description:'Comboios para Gaia e Porto; chegadas às 09:00 e 15:00.' },
    { id:'cais', name:'Cais / Embarcadouro', type:'cais', x:5,y:5,w:6,h:4,doorX:11,doorY:7,capacity:16,isOutdoor:true,description:'Barcos de passageiros; chegadas às 11:00 e 17:00, suspensos com temporal.' },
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
      description: 'Fachada forrada a azulejos azuis e brancos típicos de Gaia.',
    },
    {
      id: 'casa_6',
      name: 'Casa do Pinhal',
      type: 'casa',
      x: 45,
      y: 30,
      w: 4,
      h: 4,
      doorX: 47,
      doorY: 30,
      capacity: 5,
      residentIds: [],
      facadeColor: '#f5f0e6',
      accentColor: '#8c5a32',
      builtYear: 1996,
      isOutdoor: false,
      description: 'Moradia tranquila perto da saída para a estrada de Gaia.',
    },
    {
      id: 'casa_7',
      name: 'Casa da Fonte',
      type: 'casa',
      x: 52,
      y: 9,
      w: 4,
      h: 4,
      doorX: 52,
      doorY: 11,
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
    // Layout a sério diferente por aldeia: cada edifício nasce num
    // terreno sorteado da semente (não um desvio de ±2 casas), sem
    // sobreposições. Costa/mar e cais ficam a ocidente; a praça fica
    // na zona central (mas não sempre no mesmo sítio); café/padaria/
    // mercado e as 2 primeiras casas ficam perto da praça, o resto
    // espalha-se pela aldeia. Mesma semente = mesmo desenho (os
    // edifícios que nascem depois, via template, caem no seu terreno).
    const rand = mulberry32(layoutSeed)
    const palette = FACADE_PALETTES[biome] ?? FACADE_PALETTES.costa
    const praca = locations.find((l) => l.id === 'praca')!
    praca.x = 22 + Math.floor(rand() * 10) // 22..31
    praca.y = 14 + Math.floor(rand() * 8) // 14..21
    praca.doorX = praca.x + Math.floor(praca.w / 2)
    praca.doorY = praca.y + Math.floor(praca.h / 2)
    const placed: Location[] = locations.filter((l) => FIXED.has(l.id))
    const overlaps = (x: number, y: number, w: number, h: number, margin: number) =>
      placed.some((l) => x - margin < l.x + l.w && x + w + margin > l.x
        && y - margin < l.y + l.h && y + h + margin > l.y)
    const NEAR_PRACA = new Set(['cafe', 'padaria', 'mercado', 'casa_1', 'casa_2'])
    const movable = locations.filter((l) => !FIXED.has(l.id))
    // Ordem sorteada: quem escolhe primeiro varia com a semente.
    for (let i = movable.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1)); [movable[i], movable[j]] = [movable[j], movable[i]]
    }
    for (const loc of movable) {
      const maxDist = NEAR_PRACA.has(loc.id) ? 17 : 40
      let done = false
      for (const margin of [1, 0]) {
        for (let tries = 0; tries < 600 && !done; tries++) {
          const minX = loc.id === 'estacao_comboio' || loc.id === 'paragem_autocarro' ? 44 : 13
          const x = minX + Math.floor(rand() * (64 - minX - loc.w))
          const y = 1 + Math.floor(rand() * (42 - 1 - loc.h))
          const cx = x + loc.w / 2, cy = y + loc.h / 2
          if (Math.hypot(cx - praca.doorX, cy - praca.doorY) > maxDist) continue
          if (overlaps(x, y, loc.w, loc.h, margin)) continue
          loc.x = x; loc.y = y; done = true
        }
        if (done) break
      }
      // Porta virada para a praça (lado mais próximo do centro).
      loc.doorX = praca.doorX < loc.x ? loc.x : praca.doorX > loc.x + loc.w ? loc.x + loc.w : loc.x + Math.floor(loc.w / 2)
      loc.doorY = praca.doorY < loc.y ? loc.y : praca.doorY > loc.y + loc.h ? loc.y + loc.h : loc.y + Math.floor(loc.h / 2)
      if (loc.facadeColor) loc.facadeColor = palette[Math.floor(rand() * palette.length)]
      placed.push(loc)
    }
  }
  const edges = buildPathNetwork(locations, biome)
  return { locations, edges }
}


/**
 * Rede de caminhos da aldeia, gerada das posições REAIS dos edifícios
 * (cada aldeia tem layout próprio): cada local liga à praça e ao vizinho
 * mais próximo, com o traçado calculado por A* numa grelha de meio tile
 * que contorna edifícios fechados, a fonte da praça e o mar (costa).
 * Caminhos novos preferem seguir os já abertos (desconto de custo), por
 * isso formam-se ruas-tronco partilhadas em vez de uma teia de atalhos.
 * Os colonos andam por estes waypoints (findPath), logo nunca atravessam
 * telhados nem o mar para chegar a um edifício.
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

  // Grelhas pré-calculadas: o A* consulta células, não a lista de edifícios.
  const blockedGrid = new Uint8Array(GW * GH)
  const nearGrid = new Uint8Array(GW * GH)
  for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
    if (blocked(gx * STEP, gy * STEP)) blockedGrid[gy * GW + gx] = 1
    else if (nearWall(gx * STEP, gy * STEP)) nearGrid[gy * GW + gx] = 1
  }

  /** Pontos de chegada ao caminho: fora do edifício, junto à porta,
   *  ordenados por preferência. Vários candidatos porque o melhor pode
   *  cair numa bolsa fechada entre edifícios vizinhos — aí tenta-se o
   *  seguinte até o A* encontrar saída. */
  const approachCandidates = (loc: Location, toward: GridPoint): GridPoint[] => {
    if (loc.type === 'praca' && fountain) {
      const base = Math.atan2(toward.y - fountain.cy, toward.x - fountain.cx)
      return [0, 0.5, -0.5, 1.1, -1.1, 1.8, -1.8, Math.PI].map((off) => ({
        x: fountain.cx + Math.cos(base + off) * 3.1,
        y: fountain.cy + Math.sin(base + off) * 2.4,
      })).filter((c) => !blocked(c.x, c.y))
    }
    if (loc.isOutdoor && loc.type !== 'cemiterio' && loc.type !== 'pesca' && loc.type !== 'cais') {
      return [{ x: loc.doorX, y: loc.doorY }]
    }
    const x0 = loc.x - 0.9, x1 = loc.x + loc.w + 0.9
    const y0 = loc.y - 0.9, y1 = loc.y + loc.h + 0.9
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

  const astar = (from: GridPoint, to: GridPoint): GridPoint[] | null => {
    const sx = Math.round(from.x / STEP), sy = Math.round(from.y / STEP)
    const tx = Math.round(to.x / STEP), ty = Math.round(to.y / STEP)
    const start = sy * GW + sx, goal = ty * GW + tx
    const gScore = new Float64Array(GW * GH).fill(Infinity)
    const prev = new Int32Array(GW * GH).fill(-1)
    const closed = new Uint8Array(GW * GH)
    // heap binário simples por f-score
    const heap: number[] = []
    const fScore = new Float64Array(GW * GH).fill(Infinity)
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
    gScore[start] = 0
    fScore[start] = Math.hypot(tx - sx, ty - sy) * STEP
    push(start)
    while (heap.length > 0) {
      const cur = pop()
      if (cur === goal) break
      if (closed[cur]) continue
      closed[cur] = 1
      const cx = cur % GW, cy = Math.floor(cur / GW)
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        if (dx === 0 && dy === 0) continue
        const nx = cx + dx, ny = cy + dy
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue
        const n = ny * GW + nx
        if (closed[n]) continue
        if (n !== goal && blockedGrid[n]) continue
        // sem cortar esquinas na diagonal através de paredes
        if (dx !== 0 && dy !== 0
          && (blockedGrid[cy * GW + cx + dx] || blockedGrid[(cy + dy) * GW + cx])) continue
        let cost = Math.hypot(dx, dy) * STEP
        if (served.has(n)) cost *= 0.42
        else if (nearGrid[n]) cost *= 1.7
        const g = gScore[cur] + cost
        if (g < gScore[n]) {
          gScore[n] = g
          prev[n] = cur
          fScore[n] = g + Math.hypot(tx - nx, ty - ny) * STEP * 0.99
          push(n)
        }
      }
    }
    if (!Number.isFinite(gScore[goal])) return null
    const pts: GridPoint[] = []
    for (let cur = goal; cur !== -1; cur = prev[cur]) {
      pts.unshift({ x: (cur % GW) * STEP, y: Math.floor(cur / GW) * STEP })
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

  /** Simplifica a polilinha da grelha: atalhos em linha reta onde é livre. */
  const simplify = (pts: GridPoint[]): GridPoint[] => {
    if (pts.length <= 2) return pts
    const out: GridPoint[] = [pts[0]]
    let i = 0
    while (i < pts.length - 1) {
      let j = pts.length - 1
      while (j > i + 1 && !segmentFree(pts[i], pts[j])) j--
      out.push(pts[j])
      i = j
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
    const waypoints = simplify([start, ...raw.slice(1, -1), end])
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

/** Terreno livre para um edifício w×h, sorteado da semente (ordem dos
 *  candidatos varia por aldeia); null quando já não há espaço.
 *  A primeira passagem usa a grelha de 2 em 2 (terrenos alinhados);
 *  se nenhum servir, uma segunda passagem exaustiva de 1 em 1 garante
 *  que null significa mesmo «não há terreno» — nunca se declara o
 *  espaço esgotado havendo um lote livre fora da grelha par. */
export function findFreePlot(
  locations: Location[], w: number, h: number, layoutSeed?: number,
): { x: number; y: number; doorX: number; doorY: number; connectTo: string } | null {
  const rand = mulberry32((layoutSeed ?? 20250501) ^ (locations.length * 2654435761))
  const praca = locations.find((l) => l.id === 'praca')
  const search = (step: number, offset: number) => {
    const candidates: { x: number; y: number }[] = []
    for (let x = 13 + offset; x + w < 64; x += step) for (let y = 1 + offset; y + h < 42; y += step) candidates.push({ x, y })
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1)); [candidates[i], candidates[j]] = [candidates[j], candidates[i]]
    }
    for (const c of candidates) {
      const clash = locations.some((l) => c.x - 1 < l.x + l.w && c.x + w + 1 > l.x
        && c.y - 1 < l.y + l.h && c.y + h + 1 > l.y)
      if (clash) continue
      return {
        x: c.x, y: c.y,
        doorX: praca && praca.doorX < c.x ? c.x : c.x + w,
        doorY: c.y + Math.floor(h / 2),
        connectTo: praca?.id ?? locations[0]?.id ?? 'praca',
      }
    }
    return null
  }
  return search(2, 0) ?? search(1, 0)
}

/** Encontra um lote livre destinado a habitação para uma nova moradia.
 *  Aldeia clássica: os lotes reservados NEW_HOUSE_SLOTS, ocupados se
 *  qualquer edifício os sobrepuser (mesmo parcialmente). Com semente,
 *  a ordem dos lotes é própria de cada aldeia e a procura é exaustiva.
 *  Null só quando TODOS os lotes de habitação estão esgotados. */
export function findAvailableHouseSlot(
  locations: Location[], layoutSeed?: number,
): { x: number; y: number; doorX: number; doorY: number; connectTo: string } | null {
  if (layoutSeed !== undefined) return findFreePlot(locations, 4, 4, layoutSeed)
  for (const slot of NEW_HOUSE_SLOTS) {
    const occupied = locations.some(
      (l) => slot.x < l.x + l.w && slot.x + 4 > l.x
        && slot.y < l.y + l.h && slot.y + 4 > l.y
    )
    if (!occupied) return slot
  }
  return null
}

/** Regra dos apartamentos (Silvio, 2026-12-22): uma habitação só se
 *  transforma em prédio de apartamentos quando TODOS os lotes
 *  destinados a habitação estiverem esgotados. Esta é a única fonte
 *  de verdade — proposta, aprovação e construção consultam-na. */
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
    // Água/luz também nascem em sítios próprios de cada aldeia.
    const rand = mulberry32(layoutSeed ^ 0x9e3779b9)
    for (const loc of infra) {
      loc.x = 16 + Math.floor(rand() * (60 - loc.w - 16))
      loc.y = 2 + Math.floor(rand() * (38 - loc.h - 2))
      loc.doorX = loc.x; loc.doorY = loc.y + Math.floor(loc.h / 2)
    }
  }
  return infra
}
