// Evolução dinâmica de personalidade (Big Five), temperamento e humor dos residentes

import type { BigFive, Resident, Temperament } from '../types/simulation'
import { clamp } from '../engine/prng'

export const TEMPERAMENT_LABELS: Record<Temperament, string> = {
  calmo: 'Calmo',
  impulsivo: 'Impulsivo',
  melancolico: 'Melancólico',
  alegre: 'Alegre',
  reservado: 'Reservado',
  sociavel: 'Sociável',
}

/** Recalcula o temperamento dominante com base no Big Five e estado atual */
export function recomputeTemperament(resident: Resident): Temperament {
  const p = resident.personality
  if (resident.griefTicksLeft > 0 || (p.neuroticismo > 68 && p.extroversao < 45)) {
    return 'melancolico'
  }
  if (p.extroversao >= 72 && p.amabilidade >= 58) {
    return 'sociavel'
  }
  if (p.neuroticismo >= 66 && p.conscienciosidade < 45) {
    return 'impulsivo'
  }
  if (p.extroversao <= 35) {
    return 'reservado'
  }
  if (resident.mood >= 30 && p.neuroticismo < 52 && p.extroversao >= 52) {
    return 'alegre'
  }
  return 'calmo'
}

/** Aplica deriva suave aos traços de personalidade após uma experiência marcante */
export function driftPersonality(
  resident: Resident,
  deltas: Partial<BigFive>,
  rateMultiplier = 1
): void {
  const keys: (keyof BigFive)[] = [
    'abertura',
    'conscienciosidade',
    'extroversao',
    'amabilidade',
    'neuroticismo',
  ]
  for (const key of keys) {
    const delta = deltas[key]
    if (delta !== undefined && delta !== 0) {
      resident.personality[key] = clamp(
        Math.round((resident.personality[key] + delta * rateMultiplier) * 10) / 10,
        5,
        98
      )
    }
  }
  resident.temperament = recomputeTemperament(resident)
}

/** Efeito gradual do envelhecimento (anuário) */
export function applyAgingPersonalityDrift(resident: Resident, rateMultiplier = 1): void {
  if (resident.age >= 60) {
    driftPersonality(
      resident,
      { conscienciosidade: 0.6, amabilidade: 0.4, abertura: -0.4, extroversao: -0.3 },
      rateMultiplier
    )
  } else if (resident.age >= 18 && resident.age <= 28) {
    driftPersonality(
      resident,
      { abertura: 0.5, extroversao: 0.3, conscienciosidade: 0.5 },
      rateMultiplier
    )
  }
}

/** Ajusta humor com limites [-100, 100] */
export function shiftMood(resident: Resident, delta: number): void {
  resident.mood = clamp(Math.round((resident.mood + delta) * 10) / 10, -100, 100)
}

/** Recalcula o humor alvo a partir das necessidades, saúde, meteorologia e luto */
export function updateMoodFromState(resident: Resident, weatherMoodDelta: number): void {
  const n = resident.needs
  const avgNeeds = (n.fome + n.sono + n.energia + n.saude + n.socializacao + n.diversao + n.proposito + n.dinheiro) / 8
  let target = (avgNeeds - 52) * 1.45

  if (resident.isSick) target -= 18 + resident.sicknessSeverity * 1.8
  if (resident.griefTicksLeft > 0) target -= 28
  if (resident.partnerId && resident.isMarried) target += 10
  if (resident.personality.neuroticismo > 65) target -= 6
  if (resident.personality.extroversao > 65 && n.socializacao > 60) target += 6

  target += weatherMoodDelta * 2.5

  // Suavização para o humor não saltar de forma irrealista
  resident.mood = clamp(Math.round((resident.mood * 0.8 + target * 0.2) * 10) / 10, -100, 100)
  resident.temperament = recomputeTemperament(resident)
}

const TEMPERAMENT_LABELS_F: Record<Temperament, string> = {
  calmo: 'Calma', impulsivo: 'Impulsiva', melancolico: 'Melancólica',
  alegre: 'Alegre', reservado: 'Reservada', sociavel: 'Sociável',
}
export function temperamentLabel(r: Resident): string {
  return (r.gender === 'F' ? TEMPERAMENT_LABELS_F : TEMPERAMENT_LABELS)[r.temperament]
}
