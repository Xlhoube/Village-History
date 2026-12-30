// Motor Demográfico e de Emprego — Aldeia Viva
// Centraliza pirâmide etária, taxa de emprego, ocupação habitacional,
// cobertura de serviços essenciais e alertas demográficos da aldeia.

import type { Service, WorldState } from '../types/simulation'

export const ESSENTIAL_SERVICE_TYPES: Service['type'][] = [
  'centro_saude',
  'mercado',
  'quinta',
  'agua',
  'luz',
  'escola',
]

export interface EssentialStaffingGap {
  serviceId: string
  name: string
  type: Service['type']
}

export interface PopulationAlert {
  id: string
  severity: 'alta' | 'media' | 'baixa'
  message: string
}

export interface PopulationReport {
  totalLiving: number
  children: number
  workingAge: number
  seniors: number
  employed: number
  unemployed: number
  employmentRatePct: number
  /** Rácio de dependentes (crianças + idosos) por 100 pessoas em idade ativa */
  dependencyRatioPct: number
  housesCount: number
  housingCapacity: number
  housingOccupancyPct: number
  freeBeds: number
  essentialStaffingGaps: EssentialStaffingGap[]
  alerts: PopulationAlert[]
}

export interface HousingNeed {
  needsHousing: boolean
  freeBeds: number
  occupancyPct: number
}

function countAliveStaff(state: WorldState, service: Service): number {
  const ids = [service.ownerId, ...(service.employeeIds ?? [])].filter((x): x is string => Boolean(x))
  let count = 0
  for (const id of ids) {
    const r = state.residents.find((res) => res.id === id)
    if (r && r.alive && !r.emigrated) count++
  }
  return count
}

/**
 * Avalia a saúde demográfica, emprego, habitação e cobertura de serviços
 * essenciais da aldeia.
 */
export function getPopulationReport(state: WorldState): PopulationReport {
  const living = state.residents.filter((r) => r.alive && !r.emigrated)
  const totalLiving = living.length

  let children = 0
  let workingAge = 0
  let seniors = 0
  let employed = 0
  let unemployed = 0

  for (const r of living) {
    if (r.age < 18) {
      children++
    } else if (r.age >= 65) {
      seniors++
    } else {
      workingAge++
      if (r.workplaceServiceId) employed++
      else unemployed++
    }
  }

  const employmentRatePct = workingAge > 0 ? Math.round((employed / workingAge) * 100) : 100
  const dependencyRatioPct = workingAge > 0
    ? Math.round(((children + seniors) / workingAge) * 100)
    : totalLiving > 0 ? 100 : 0

  const houses = state.locations.filter((l) => l.type === 'casa')
  const housesCount = houses.length
  const housingCapacity = houses.reduce((acc, h) => acc + Math.max(2, h.capacity || 4), 0)
  const freeBeds = Math.max(0, housingCapacity - totalLiving)
  const housingOccupancyPct = housingCapacity > 0
    ? Math.min(100, Math.round((totalLiving / housingCapacity) * 100))
    : totalLiving > 0 ? 100 : 0

  const essentialStaffingGaps: EssentialStaffingGap[] = []
  for (const s of state.services) {
    if (s.permanentlyClosed) continue
    if (!ESSENTIAL_SERVICE_TYPES.includes(s.type)) continue
    if (countAliveStaff(state, s) === 0) {
      essentialStaffingGaps.push({
        serviceId: s.id,
        name: s.name,
        type: s.type,
      })
    }
  }

  const alerts: PopulationAlert[] = []
  if (essentialStaffingGaps.length > 0) {
    alerts.push({
      id: 'essential_staff_gap',
      severity: 'alta',
      message: `Serviços essenciais sem equipa: ${essentialStaffingGaps.map((g) => g.name).join(', ')}.`,
    })
  }
  if (housingOccupancyPct >= 90 || freeBeds <= 1) {
    alerts.push({
      id: 'housing_pressure',
      severity: 'alta',
      message: `Lotação habitacional a ${housingOccupancyPct}% (${freeBeds} vaga(s) livre(s)): novas famílias precisam de casas.`,
    })
  }
  if (workingAge >= 4 && employmentRatePct < 70) {
    alerts.push({
      id: 'high_unemployment',
      severity: 'media',
      message: `Desemprego elevado: ${unemployed} adulto(s) em idade ativa sem emprego (${employmentRatePct}% empregados).`,
    })
  }
  if (totalLiving >= 8 && seniors / totalLiving >= 0.35) {
    alerts.push({
      id: 'aging_population',
      severity: 'media',
      message: `População envelhecida (${Math.round((seniors / totalLiving) * 100)}% seniores): risco de falta de mão-de-obra.`,
    })
  }

  return {
    totalLiving,
    children,
    workingAge,
    seniors,
    employed,
    unemployed,
    employmentRatePct,
    dependencyRatioPct,
    housesCount,
    housingCapacity,
    housingOccupancyPct,
    freeBeds,
    essentialStaffingGaps,
    alerts,
  }
}

/** Verifica se a aldeia precisa de construir novas casas/apartamentos. */
export function getHousingNeed(state: WorldState): HousingNeed {
  const report = getPopulationReport(state)
  return {
    needsHousing: report.housingOccupancyPct >= 85 || report.freeBeds <= 2,
    freeBeds: report.freeBeds,
    occupancyPct: report.housingOccupancyPct,
  }
}

/**
 * Verifica se há mão-de-obra disponível para abrir um novo negócio
 * sem desfalcar serviços essenciais.
 */
export function canSupportNewBusiness(state: WorldState): { ok: boolean; reason?: string } {
  const report = getPopulationReport(state)
  if (report.essentialStaffingGaps.length > 0) {
    return {
      ok: false,
      reason: `Prioridade a serviços essenciais sem equipa (${report.essentialStaffingGaps[0].name}).`,
    }
  }
  if (report.unemployed <= 0) {
    return {
      ok: false,
      reason: 'Sem adultos desempregados disponíveis para gerir um novo negócio.',
    }
  }
  return { ok: true }
}
