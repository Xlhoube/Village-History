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
  posts: [string, string, number][]; headline: string; lines: string[] }[] = [
  {
    name: 'Alto da Serra', biome: 'montanha', seed: 7101, population: 18,
    posts: [
      ['Marta Queijeira', 'O queijo de cabra desta semana ficou no ponto. Quem descer à costa leva recados?', 9],
      ['Rui Pastor', 'Nevoeiro outra vez. As vacas nem se veem do curral.', 6],
      ['Dona Amélia', 'Troco lã fiada por peixe seco, se alguém vier de Valadares.', 12],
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
]

/** Gera as vizinhas garantindo fingerprints distintos entre si e do excluído. */
export function generateNeighborVillages(excludeFingerprint?: string): NeighborVillage[] {
  const seen = new Set<string>(excludeFingerprint ? [excludeFingerprint] : [])
  return NEIGHBORS.map((n) => {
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
    return {
      id: `vizinha_${seed}`, name: n.name, biome: n.biome,
      layoutSeed: seed, layoutFingerprint: fp, population: n.population, demonym: suggestDemonym(n.name),
      specialties: def.specialties, lacks: def.lacks, locations,
      residents: n.posts.map(([author], i) => {
        const spot = locations.find((l) => l.id === ['praca', 'cafe', 'mercado'][i % 3]) ?? locations[0]
        return {
          id: `viz_${seed}_${i}`, name: author.split(' ')[0],
          x: spot.doorX + (i - 1), y: spot.doorY + 1,
          gender: i % 2 ? 'F' : 'M', age: 30 + i * 7,
          action: 'A passear pela aldeia', status: '🙂', president: i === 0,
        }
      }),
      hour: 10, phase: 'manha', weather: 'sol', generation: '1ª Gen, dia 1 ano 1',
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
