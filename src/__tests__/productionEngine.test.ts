import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import {
  getBottleneckMessages,
  getProductionPriorityService,
  getSupplyChainReport,
  PRODUCTION_CHAINS,
} from '../engine/productionEngine'

describe('Motor de Produção e Cadeias de Abastecimento', () => {
  it('deteta gargalos estruturais e recomenda a Quinta Agrícola no arranque', () => {
    const world = createInitialWorld({ biome: 'planicie' })
    const report = getSupplyChainReport(world)

    expect(report.totalChainsCount).toBe(PRODUCTION_CHAINS.length)
    expect(report.selfSufficiencyPct).toBeLessThan(100)
    expect(report.bottlenecks.some((b) => b.id === 'missing_quinta')).toBe(true)
    expect(getProductionPriorityService(world)).toBe('srv_quinta')
    expect(getBottleneckMessages(world).length).toBeGreaterThan(0)
  })

  it('deteta falta de matérias-primas quando a Construção abre sem Serraria/Pedreira/Mina', () => {
    const world = createInitialWorld({ biome: 'montanha' })
    world.services.push({
      ...world.services[0],
      id: 'srv_construcao',
      name: 'Empresa de Construção',
      type: 'oficina_grafica',
      locationId: 'construcao',
      ownerId: world.residents[0].id,
      employeeIds: [],
      permanentlyClosed: false,
      stock: {
        materiais_obra: { id: 'materiais_obra', name: 'Materiais de Obra', quantity: 5, maxQuantity: 40, unitPrice: 12, restockCost: 7 },
      },
    })

    const report = getSupplyChainReport(world)
    const buildBottleneck = report.bottlenecks.find((b) => b.id === 'missing_build_raw')
    expect(buildBottleneck).toBeDefined()
    expect(buildBottleneck?.suggestedServiceId).toBe('srv_serraria')
  })
})
