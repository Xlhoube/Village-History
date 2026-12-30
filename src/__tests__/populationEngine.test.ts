import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import {
  canSupportNewBusiness,
  getHousingNeed,
  getPopulationReport,
} from '../engine/populationEngine'

describe('Motor Demográfico e de Emprego', () => {
  it('calcula pirâmide etária, emprego e ocupação habitacional corretamente', () => {
    const world = createInitialWorld({ biome: 'costa' })
    const report = getPopulationReport(world)

    expect(report.totalLiving).toBeGreaterThan(0)
    expect(report.children + report.workingAge + report.seniors).toBe(report.totalLiving)
    expect(report.employed + report.unemployed).toBe(report.workingAge)
    expect(report.housingCapacity).toBeGreaterThan(0)
    expect(report.housingOccupancyPct).toBeGreaterThanOrEqual(0)
    expect(report.housingOccupancyPct).toBeLessThanOrEqual(100)

    const housing = getHousingNeed(world)
    expect(housing.freeBeds).toBe(report.freeBeds)
  })

  it('bloqueia novos negócios quando existe um serviço essencial sem trabalhadores', () => {
    const world = createInitialWorld({ biome: 'planicie' })
    const mercado = world.services.find((s) => s.type === 'mercado')
    expect(mercado).toBeDefined()
    if (mercado) {
      mercado.ownerId = null
      mercado.employeeIds = []
    }

    const report = getPopulationReport(world)
    expect(report.essentialStaffingGaps.some((g) => g.type === 'mercado')).toBe(true)

    const check = canSupportNewBusiness(world)
    expect(check.ok).toBe(false)
    expect(check.reason).toContain('serviços essenciais')
  })
})
