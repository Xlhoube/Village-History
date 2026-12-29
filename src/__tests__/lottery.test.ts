import { describe, it, expect } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { ensureGovernment } from '../engine/government'
import { ensureLottery, LOTTERY_MIN_RESIDENT_CASH, stepLottery } from '../engine/lottery'

describe('Lotaria da Aldeia', () => {
  it('é voluntária, aumenta os cofres da Junta, nem sempre sai prémio e prémio é sempre inferior à receita', () => {
    const w = createInitialWorld({}, 42, new Date('2026-01-05T08:00:00'))
    const gov = ensureGovernment(w)
    const initialBudget = gov.budget

    // Um residente sem folga financeira nunca é obrigado a jogar
    const broke = w.residents.find((r) => r.alive && r.age >= 18)!
    broke.money = LOTTERY_MIN_RESIDENT_CASH - 10

    // Simular 12 semanas (84 dias)
    for (let day = 0; day < 84; day++) {
      w.clock.totalTicks += 24
      w.clock.weekday = (day + 1) % 7
      w.clock.day = ((day % 28) + 1)
      stepLottery(w, true)
      expect(broke.money).toBe(LOTTERY_MIN_RESIDENT_CASH - 10)
    }

    const lot = ensureLottery(w)
    expect(lot.totalTicketsSold).toBeGreaterThan(0)
    expect(lot.totalRevenue).toBeGreaterThan(0)
    expect(lot.totalCouncilNet).toBeGreaterThan(0)
    expect(gov.budget).toBeGreaterThan(initialBudget)
    // Garantia estrita: prémios pagos são SEMPRE inferiores à receita total
    expect(lot.totalPrizesPaid).toBeLessThan(lot.totalRevenue)
    // Houve sorteios onde o prémio não saiu (acumulou)
    expect(lot.history.some((d) => d.winnerId === null)).toBe(true)
  })
})
