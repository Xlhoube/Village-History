// Motor de gestão da Lotaria da Aldeia:
// - Voluntária: nenhum colono é obrigado a jogar (só adultos com folga financeira decidem comprar bilhete).
// - Sustentável: parte de cada bilhete fica sempre nos cofres da Junta; o prémio pago é SEMPRE inferior à receita.
// - Tômbola semanal (domingo): nem sempre sai vencedor; quando não sai, o prémio acumula para o sorteio seguinte.

import type { LotteryState, WorldState } from '../types/simulation'
import { addDiaryEntry } from './diary'
import { recordWheelFlow } from './economy'
import { BUDGET_CAP, ensureGovernment } from './government'
import { chance, nextInt } from './prng'

export const LOTTERY_TICKET_PRICE = 2
/** Fração máxima da receita que alimenta o jackpot (os restantes 45% ficam sempre nos cofres da Junta). */
export const LOTTERY_PRIZE_SHARE = 0.55
export const LOTTERY_COUNCIL_SHARE = 1 - LOTTERY_PRIZE_SHARE
export const LOTTERY_MIN_RESIDENT_CASH = 40
export const LOTTERY_MAX_NUMBER = 15

export function ensureLottery(state: WorldState): LotteryState {
  if (!state.lottery) {
    state.lottery = {
      drawCount: 0,
      jackpot: 0,
      totalTicketsSold: 0,
      totalRevenue: 0,
      totalPrizesPaid: 0,
      totalCouncilNet: 0,
      currentTickets: [],
      history: [],
    }
  }
  return state.lottery
}

function drawThreeNumbers(state: WorldState): number[] {
  const set = new Set<number>()
  let guard = 0
  while (set.size < 3 && guard < 40) {
    set.add(nextInt(state, 1, LOTTERY_MAX_NUMBER))
    guard++
  }
  return [...set].sort((a, b) => a - b)
}

function round2(v: number): number {
  return Math.round(v * 100) / 100
}

/** Passo diário da lotaria: vendas voluntárias durante a semana e extração da tômbola ao domingo. */
export function stepLottery(state: WorldState, newDay: boolean): void {
  if (!newDay) return
  const lot = ensureLottery(state)
  const gov = ensureGovernment(state)

  // 1. Venda voluntária de bilhetes (máximo 1 bilhete por residente por semana)
  const alreadyBought = new Set(lot.currentTickets.map((t) => t.residentId))
  let dailySales = 0
  for (const r of state.residents) {
    if (!r.alive || r.emigrated || r.age < 18) continue
    if (alreadyBought.has(r.id)) continue
    if (r.money < LOTTERY_MIN_RESIDENT_CASH) continue

    // Probabilidade voluntária: depende da abertura e da folga financeira, nunca obrigatória
    const opennessBoost = (r.personality.abertura / 100) * 0.1
    const spareBoost = r.money > 200 ? 0.08 : 0.03
    const buyProb = 0.12 + opennessBoost + spareBoost
    if (!chance(state, buyProb)) continue

    r.money = round2(r.money - LOTTERY_TICKET_PRICE)
    lot.currentTickets.push({
      residentId: r.id,
      residentName: r.name,
      numbers: drawThreeNumbers(state),
    })
    alreadyBought.add(r.id)
    dailySales += LOTTERY_TICKET_PRICE
    lot.totalTicketsSold += 1
    lot.totalRevenue = round2(lot.totalRevenue + LOTTERY_TICKET_PRICE)

    const prizeAdd = round2(LOTTERY_TICKET_PRICE * LOTTERY_PRIZE_SHARE)
    const councilAdd = round2(LOTTERY_TICKET_PRICE - prizeAdd)
    lot.jackpot = round2(lot.jackpot + prizeAdd)
    lot.totalCouncilNet = round2(lot.totalCouncilNet + councilAdd)
    gov.budget = Math.min(BUDGET_CAP, round2(gov.budget + councilAdd))
  }

  if (dailySales > 0) {
    const councilDaily = round2(dailySales * LOTTERY_COUNCIL_SHARE)
    gov.ledger = gov.ledger ?? []
    gov.ledger.unshift({
      tick: state.clock.totalTicks,
      label: `Lotaria da Aldeia — receita de bilhetes (${Math.round(dailySales / LOTTERY_TICKET_PRICE)} bilhetes)`,
      amount: councilDaily,
    })
    recordWheelFlow(state, 'habitantes', 'junta', 'Lotaria da Aldeia', councilDaily)
  }

  // 2. Extração semanal da tômbola (domingo = weekday 0)
  if (state.clock.weekday !== 0 || lot.currentTickets.length === 0) return

  lot.drawCount += 1
  const drawnNumbers = drawThreeNumbers(state)
  const ticketsSold = lot.currentTickets.length
  const weekRevenue = round2(ticketsSold * LOTTERY_TICKET_PRICE)

  // O prémio NÃO tem de sair sempre: primeiro verifica acerto exato nos 3 números;
  // caso ninguém acerte os 3, há uma pequena probabilidade (18%) de sair prémio ao bilhete
  // com mais números coincidentes, senão o jackpot acumula para o próximo sorteio.
  let winnerTicket = lot.currentTickets.find(
    (t) => t.numbers.every((n, i) => n === drawnNumbers[i]),
  )
  if (!winnerTicket && chance(state, 0.18)) {
    const scored = [...lot.currentTickets].sort((a, b) => {
      const ma = a.numbers.filter((n) => drawnNumbers.includes(n)).length
      const mb = b.numbers.filter((n) => drawnNumbers.includes(n)).length
      return mb - ma
    })
    winnerTicket = scored[0]
  }

  let prizePaid = 0
  let winnerId: string | null = null
  let winnerName: string | null = null

  if (winnerTicket && lot.jackpot > 0) {
    const winner = state.residents.find((r) => r.id === winnerTicket!.residentId && r.alive && !r.emigrated)
    if (winner) {
      // Garantia estrita: o total de prémios pagos é SEMPRE inferior à receita total
      const maxAllowedPrize = Math.max(0, round2(lot.totalRevenue - lot.totalPrizesPaid - 0.5))
      prizePaid = Math.min(lot.jackpot, maxAllowedPrize)
      if (prizePaid > 0) {
        winner.money = round2(winner.money + prizePaid)
        winner.mood = Math.min(100, winner.mood + 25)
        lot.totalPrizesPaid = round2(lot.totalPrizesPaid + prizePaid)
        lot.jackpot = round2(Math.max(0, lot.jackpot - prizePaid))
        winnerId = winner.id
        winnerName = winner.name
        addDiaryEntry(state, {
          category: 'evolucao',
          title: `🎰 Lotaria da Aldeia: ${winner.firstName} ganhou ${prizePaid.toFixed(2)}€!`,
          text: `No sorteio #${lot.drawCount} (números ${drawnNumbers.join(' - ')}), ${winner.name} levou o prémio acumulado de ${prizePaid.toFixed(2)}€. Venderam-se ${ticketsSold} bilhetes esta semana.`,
          residentIds: [winner.id],
          isMilestone: prizePaid >= 30,
        })
      }
    }
  }

  lot.history.unshift({
    drawNumber: lot.drawCount,
    tick: state.clock.totalTicks,
    day: state.clock.day,
    month: state.clock.month,
    year: state.clock.year,
    drawnNumbers,
    ticketsSold,
    revenue: weekRevenue,
    prizePaid,
    winnerId,
    winnerName,
    jackpotAfter: lot.jackpot,
  })
  lot.history = lot.history.slice(0, 20)
  lot.currentTickets = []
}
