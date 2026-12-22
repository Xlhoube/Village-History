// Primeiros habitantes aleatórios: nomes portugueses únicos (respeitando
// o género de cada lugar inicial) + temperamento e personalidade coerentes.
// Tudo continua editável nome a nome depois de gerar.
import type { BigFive, ResidentSetupOverride, Temperament } from '../types/simulation'

export const RANDOM_NAMES_M = [
  'Afonso', 'Álvaro', 'André', 'Artur', 'Baltazar', 'Bernardo', 'Bruno',
  'Caetano', 'Camilo', 'Daniel', 'Dinis', 'Diogo', 'Eduardo', 'Elias',
  'Filipe', 'Francisco', 'Gabriel', 'Gaspar', 'Gonçalo', 'Guilherme',
  'Henrique', 'Hugo', 'Inácio', 'João', 'Joaquim', 'Jorge', 'José',
  'Leandro', 'Leonardo', 'Lourenço', 'Luís', 'Manuel', 'Marco', 'Martim',
  'Matias', 'Miguel', 'Nuno', 'Paulo', 'Pedro', 'Rafael', 'Ricardo',
  'Rodrigo', 'Rogério', 'Salvador', 'Samuel', 'Sebastião', 'Sérgio',
  'Simão', 'Tiago', 'Tomás', 'Valentim', 'Vasco', 'Vicente', 'Vítor',
] as const

export const RANDOM_NAMES_F = [
  'Adelaide', 'Alice', 'Amélia', 'Ana', 'Beatriz', 'Benedita', 'Camila',
  'Carla', 'Carolina', 'Catarina', 'Cecília', 'Clara', 'Constança',
  'Cristina', 'Daniela', 'Diana', 'Eduarda', 'Elisa', 'Emília', 'Eva',
  'Fernanda', 'Filipa', 'Francisca', 'Gabriela', 'Graça', 'Helena',
  'Inês', 'Isabel', 'Joana', 'Josefa', 'Júlia', 'Laura', 'Leonor',
  'Lídia', 'Lúcia', 'Luísa', 'Madalena', 'Mafalda', 'Manuela', 'Margarida',
  'Maria', 'Mariana', 'Marta', 'Matilde', 'Natália', 'Olívia', 'Patrícia',
  'Paula', 'Raquel', 'Rita', 'Rosa', 'Sara', 'Sofia', 'Teresa', 'Vera',
] as const

export const RANDOM_TEMPERAMENTS: Temperament[] = [
  'calmo', 'alegre', 'sociavel', 'reservado', 'impulsivo', 'melancolico',
]

export interface RandomResidentSlot { gender: 'F' | 'M' }

type Rng = () => number

function shuffled<T>(items: readonly T[], rng: Rng): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function between(rng: Rng, min: number, max: number): number {
  return Math.round(min + rng() * (max - min))
}

/** Personalidade (Big Five) coerente com o temperamento, com variação. */
export function personalityForTemperament(temperament: Temperament, rng: Rng = Math.random): BigFive {
  const base: Record<Temperament, BigFive> = {
    calmo: { abertura: 50, conscienciosidade: 72, extroversao: 45, amabilidade: 74, neuroticismo: 30 },
    alegre: { abertura: 68, conscienciosidade: 58, extroversao: 78, amabilidade: 80, neuroticismo: 34 },
    sociavel: { abertura: 62, conscienciosidade: 60, extroversao: 88, amabilidade: 78, neuroticismo: 40 },
    reservado: { abertura: 46, conscienciosidade: 76, extroversao: 28, amabilidade: 58, neuroticismo: 52 },
    impulsivo: { abertura: 72, conscienciosidade: 38, extroversao: 70, amabilidade: 55, neuroticismo: 62 },
    melancolico: { abertura: 58, conscienciosidade: 66, extroversao: 36, amabilidade: 68, neuroticismo: 74 },
  }
  const b = base[temperament]
  const jitter = (v: number) => Math.max(5, Math.min(97, v + between(rng, -14, 14)))
  return {
    abertura: jitter(b.abertura),
    conscienciosidade: jitter(b.conscienciosidade),
    extroversao: jitter(b.extroversao),
    amabilidade: jitter(b.amabilidade),
    neuroticismo: jitter(b.neuroticismo),
  }
}

function randomTemperament(rng: Rng): Temperament {
  return RANDOM_TEMPERAMENTS[Math.floor(rng() * RANDOM_TEMPERAMENTS.length)]
}

/**
 * Gera um conjunto novo de primeiros habitantes: nome único por pessoa,
 * do género do lugar inicial, temperamento e personalidade aleatórios.
 */
export function generateRandomResidents(
  slots: readonly RandomResidentSlot[],
  rng: Rng = Math.random,
): Required<ResidentSetupOverride>[] {
  const pools = {
    M: shuffled(RANDOM_NAMES_M, rng),
    F: shuffled(RANDOM_NAMES_F, rng),
  }
  return slots.map((slot) => {
    const firstName = pools[slot.gender].pop() ?? (slot.gender === 'F' ? 'Maria' : 'Manuel')
    const temperament = randomTemperament(rng)
    return { firstName, temperament, personality: personalityForTemperament(temperament, rng) }
  })
}

/** Regera só um habitante, sem repetir os nomes dos outros. */
export function rerollResident(
  slot: RandomResidentSlot,
  takenNames: readonly string[],
  rng: Rng = Math.random,
): Required<ResidentSetupOverride> {
  const taken = new Set(takenNames.map((n) => n.trim().toLowerCase()))
  const pool = shuffled(slot.gender === 'F' ? RANDOM_NAMES_F : RANDOM_NAMES_M, rng)
  const firstName = pool.find((n) => !taken.has(n.toLowerCase())) ?? pool[0]
  const temperament = randomTemperament(rng)
  return { firstName, temperament, personality: personalityForTemperament(temperament, rng) }
}
