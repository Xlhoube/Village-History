import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'

describe('Alimentação dos habitantes com stock disponível', () => {
  it('habitantes com fome consomem frutas/vegetais disponíveis e recuperam a fome', () => {
    const world = createInitialWorld({ biome: 'planicie' })
    const mercado = world.services.find((s) => s.type === 'mercado')
    expect(mercado).toBeDefined()
    if (mercado) {
      mercado.stock.vegetais = {
        id: 'vegetais',
        name: 'Vegetais',
        quantity: 60,
        maxQuantity: 60,
        unitPrice: 2.5,
        restockCost: 1.5,
      }
      mercado.stock.frutas = {
        id: 'frutas',
        name: 'Frutas',
        quantity: 50,
        maxQuantity: 50,
        unitPrice: 3,
        restockCost: 1.8,
      }
    }

    // Colocar todos os habitantes com fome elevada (20/100)
    const living = world.residents.filter((r) => r.alive && !r.emigrated)
    for (const r of living) {
      r.needs.fome = 20
    }

    // Avançar 12 horas simuladas
    stepTicks(world, 12)

    const avgHungerAfter = living.reduce((acc, r) => acc + r.needs.fome, 0) / living.length
    expect(avgHungerAfter).toBeGreaterThan(45)
  })
})
