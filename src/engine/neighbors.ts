// Aldeias vizinhas visitáveis (só leitura, por agora).
// Sem servidor ainda, são geradas proceduralmente com seed+bioma
// próprios — cada uma com layout único garantido por fingerprint.
// Quando houver rede multi-aldeia (Neon), esta mesma forma passa a
// vir das aldeias reais de outros utilizadores.

import type { BiomeId, Location } from '../types/simulation'
import { createInitialLocations, layoutFingerprint } from '../world/locations'
import { biomeById, suggestDemonym } from './biomes'

export interface NeighborVillage {
  id: string
  name: string
  biome: BiomeId
  layoutSeed: number
  layoutFingerprint: string
  population: number
  /** Gentílico dos habitantes (ex.: serranos). */
  demonym: string
  specialties: string[]
  lacks: string[]
  locations: Location[]
  /** Habitantes visíveis no mapa de visita (só leitura). */
  residents?: { id: string; name: string; x: number; y: number; gender: string; age: number; action: string; status: string; president: boolean }[]
  hour?: number
  phase?: string
  weather?: string
  generation?: string
  wallPosts: { author: string; text: string; likes: number }[]
  newspaper: { headline: string; lines: string[] }
}

const NEIGHBORS: { name: string; biome: BiomeId; seed: number; population: number;
  specialties?: string[]; lacks?: string[];
  posts: [string, string, number][]; headline: string; lines: string[] }[] = [
  {
    name: 'Alto da Serra', biome: 'montanha', seed: 7101, population: 18,
    posts: [
      ['Marta Queijeira', 'O queijo de cabra desta semana ficou no ponto. Quem descer à costa leva recados?', 9],
      ['Rui Pastor', 'Nevoeiro outra vez. As vacas nem se veem do curral.', 6],
      ['Dona Amélia', 'Troco lã fiada por peixe seco, se alguém vier da costa.', 12],
    ],
    headline: 'Queijo da serra esgota na feira de sábado',
    lines: ['A cooperativa vendeu 40 queijos numa manhã.', 'A Junta discute arranjar o caminho da fonte antes do inverno.'],
  },
  {
    name: 'Campo Largo', biome: 'planicie', seed: 7202, population: 23,
    posts: [
      ['Joaquim Seara', 'Milho alto este ano. Se o vento não deitar, há broa para todos.', 11],
      ['Lúcia Horta', 'Tomates a mais outra vez — passem pela horta, levem de graça.', 14],
      ['Tomé Azeite', 'O lagar abre na segunda. Tragam a azeitona limpa, por favor.', 5],
    ],
    headline: 'Colheita promete ser a melhor da década',
    lines: ['Os agricultores pedem um celeiro novo à Junta.', 'Feira de domingo com banca de queijo vinda da serra.'],
  },
  {
    name: 'Pinhal Fundo', biome: 'floresta', seed: 7303, population: 12,
    posts: [
      ['Sílvia Lenha', 'Cogumelos por todo o lado depois da chuva. Não apanhem os vermelhos!', 8],
      ['André Mel', 'As colmeias deram o dobro. Mel novo na mercearia.', 10],
      ['Velho Firmino', 'Ouvi um mocho a noite toda. Bom sinal, dizem os antigos.', 7],
    ],
    headline: 'Madeira do pinhal vai para obras na costa',
    lines: ['A serraria contratou dois jovens da aldeia.', 'Trilho da fonte foi limpo pelos escuteiros.'],
  },
  {
    name: 'Maré Alta', biome: 'costa', seed: 7404, population: 16,
    posts: [
      ['Capitão Nuno', 'Robalo a entrar. Amanhã saímos às cinco, quem vem?', 13],
      ['Beatriz Rede', 'Redes novas cosidas. Falta é quem as saiba lançar como o meu avô.', 6],
      ['Hotelaria da Praia', 'Quartos cheios no fim de semana. Precisamos de ajuda na cozinha!', 9],
    ],
    headline: 'Barco novo chega ao cais entre aplausos',
    lines: ['Pescadores pedem gelo mais barato à câmara.', 'Turistas elogiam o passeio marítimo renovado.'],
  },
  {
    name: 'Vale do Trigo', biome: 'planicie', seed: 7505, population: 21,
    specialties: ['cereais', 'hortícolas', 'frutas'], lacks: ['peixe', 'leite', 'ovos', 'lã'],
    posts: [
      ['António Seara', 'Os cereais deste mês já deram para encher dois celeiros.', 10],
      ['Inês Pomar', 'Temos frutas maduras prontas para trocar por leite ou peixe.', 12],
      ['Tiago Horta', 'Os vegetais da várzea estão frescos e viçosos.', 8],
    ],
    headline: 'Excedente de cereais e frutas impulsiona trocas regionais',
    lines: ['A cooperativa agrícola quer abastecer padarias e mercados vizinhos.', 'Falta leite fresco e ovos para o consumo semanal.'],
  },
  {
    name: 'Prado das Ovelhas', biome: 'montanha', seed: 7606, population: 17,
    specialties: ['leite', 'lã', 'ovos'], lacks: ['cereais', 'frutas', 'hortícolas', 'peixe'],
    posts: [
      ['Beatriz Rebanho', 'A tosquia rendeu lã macia de primeira qualidade.', 11],
      ['Henrique Leiteiro', 'As vacas deram bom leite hoje de manhã.', 9],
      ['Catarina Capoeira', 'Cestos cheios de ovos caseiros à espera de comprador.', 13],
    ],
    headline: 'Produtores de leite, lã e ovos procuram novos mercados',
    lines: ['A quinta pecuária aumentou o rebanho para responder à procura.', 'Os moradores pedem mais cereais e frutas frescas.'],
  },
  {
    name: 'Ribeira Nova', biome: 'floresta', seed: 7707, population: 15,
    specialties: ['madeira', 'mel', 'frutas'], lacks: ['leite', 'ovos', 'cereais', 'sal'],
    posts: [
      ['Duarte Serraria', 'Pranchas de pinho secas e prontas a seguir viagem.', 7],
      ['Rita Pomar', 'Maçãs e peras da ribeira com sabor doce.', 9],
      ['Mário Colmeia', 'O mel da primavera esgotou em duas tardes.', 11],
    ],
    headline: 'Ribeira Nova reforça ligações comerciais com aldeias do vale',
    lines: ['A estrada florestal foi limpa para facilitar as entregas.', 'Há procura constante de ovos, leite e cereais.'],
  },
  {
    name: 'Porto Seguro', biome: 'costa', seed: 7808, population: 19,
    specialties: ['peixe', 'marisco', 'sal'], lacks: ['hortícolas', 'frutas', 'lã', 'cereais'],
    posts: [
      ['Mestre Álvaro', 'Mar calmo e redes cheias de sardinha fresca.', 14],
      ['Sofía Salina', 'O sal das marés de verão ficou bem seco.', 8],
      ['Vasco Cais', 'Alguém tem lã ou vegetais frescos para enviar para a costa?', 10],
    ],
    headline: 'Porto Seguro abre rota regular de pescado fresco',
    lines: ['Duas embarcações garantem entregas diárias às aldeias vizinhas.', 'A população local precisa de hortícolas, frutas e cereais.'],
  },
]

function phaseOfHour(hour: number): string {
  if (hour < 6) return 'madrugada'
  if (hour < 12) return 'manha'
  if (hour < 19) return 'tarde'
  return 'noite'
}

/** Gera as vizinhas garantindo fingerprints distintos entre si e do excluído. */
export function generateNeighborVillages(
  excludeFingerprint?: string,
  clock?: { year: number; month: number; day: number; hour: number },
): NeighborVillage[] {
  const seen = new Set<string>(excludeFingerprint ? [excludeFingerprint] : [])
  return NEIGHBORS.map((n, idx) => {
    let seed = n.seed
    let { locations } = createInitialLocations(seed, n.biome)
    let fp = layoutFingerprint(locations)
    while (seen.has(fp)) {
      seed += 1
      locations = createInitialLocations(seed, n.biome).locations
      fp = layoutFingerprint(locations)
    }
    seen.add(fp)
    const def = biomeById(n.biome)
    const hour = clock ? ((clock.hour % 24) + 24) % 24 : 10
    const yearDelta = clock ? Math.max(0, clock.year - 2026) : 0
    const popOffset = clock ? ((clock.day + idx + yearDelta) % 3) - 1 + Math.min(6, yearDelta) : 0
    const population = Math.max(6, n.population + popOffset)
    const generation = clock ? `Ano ${clock.year}, dia ${clock.day}` : '1ª Gen, dia 1 ano 1'
    return {
      id: `vizinha_${seed}`, name: n.name, biome: n.biome,
      layoutSeed: seed, layoutFingerprint: fp, population, demonym: suggestDemonym(n.name),
      specialties: n.specialties ?? def.specialties, lacks: n.lacks ?? def.lacks, locations,
      residents: n.posts.map(([author], i) => {
        const spot = locations.find((l) => l.id === ['praca', 'cafe', 'mercado'][i % 3]) ?? locations[0]
        return {
          id: `viz_${seed}_${i}`, name: author.split(' ')[0],
          x: spot.doorX + (i - 1), y: spot.doorY + 1,
          gender: i % 2 ? 'F' : 'M', age: 30 + i * 7,
          action: 'A passear pela aldeia', status: '🙂', president: i === 0,
        }
      }),
      hour, phase: phaseOfHour(hour), weather: 'sol', generation,
      wallPosts: n.posts.map(([author, text, likes]) => ({ author, text, likes })),
      newspaper: { headline: n.headline, lines: n.lines },
    }
  })
}

/** Seed de layout única face a fingerprints conhecidos (nunca igual a existente). */
export function uniqueLayoutSeed(
  baseSeed: number, biome: BiomeId, knownFingerprints: string[] = [],
): { layoutSeed: number; fingerprint: string } {
  const seen = new Set(knownFingerprints)
  let seed = baseSeed >>> 0
  for (let i = 0; i < 10000; i++) {
    const fp = layoutFingerprint(createInitialLocations(seed, biome).locations)
    if (!seen.has(fp)) return { layoutSeed: seed, fingerprint: fp }
    seed = (seed + 1) >>> 0
  }
  throw new Error('Não foi possível gerar um layout único')
}
