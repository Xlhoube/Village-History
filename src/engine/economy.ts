// Motor económico local: horários, feriados reais, abastecimento, salários, ajuste dinâmico de preços e apoios

import type { EconomicSector, EconomicWheelFlow, Resident, Service, WorldState } from '../types/simulation'
import { addMemory } from '../agents/memory'
import { practiceSkill, wageMultiplier } from '../agents/skills'
import { getHolidayDetails } from './clock'
import { addDiaryEntry } from './diary'
import { clamp, nextInt } from './prng'
import { getBottleneckMessages, getSupplyChainReport } from './productionEngine'
import { hourlyThroughput, productionMultiplier } from './staffing'
import { ensureGovernment, recordLedger, recordUtilityExpense } from './government'

function recordCashFlow(state: WorldState, amount: number): void {
  if (amount > 0) {
    state.todayCashCirculation = Math.round((state.todayCashCirculation + amount) * 100) / 100
  }
}

export function sectorOfService(type: Service['type'], serviceId?: string): EconomicSector {
  if (serviceId === 'srv_farmacia') return 'transformacao'
  if (serviceId === 'srv_ervanaria') return 'primario'
  if (type === 'quinta' || type === 'pecuaria' || type === 'pesca') return 'primario'
  if (type === 'padaria' || type === 'cafe' || type === 'oficina_grafica') return 'transformacao'
  if (type === 'escola' || type === 'centro_saude' || type === 'igreja' || type === 'agua' || type === 'luz') return 'junta'
  return 'comercio'
}

function ensureEconomicWheel(state: WorldState) {
  const dayKey = `${state.clock.year}-${state.clock.month}-${state.clock.day}`
  if (!state.economicWheel) {
    state.economicWheel = {
      dayKey,
      todayFlows: [],
      lastDayFlows: [],
      todayVolume: 0,
      lastDayVolume: 0,
    }
  }
  return state.economicWheel
}

export function recordWheelFlow(
  state: WorldState,
  from: EconomicSector,
  to: EconomicSector,
  label: string,
  amount: number,
  quantity?: number,
  unit?: string,
): void {
  const cleanAmount = Math.round(amount * 100) / 100
  if (cleanAmount <= 0) return
  const wheel = ensureEconomicWheel(state)
  const existing = wheel.todayFlows.find((f) => f.from === from && f.to === to && f.label === label)
  if (existing) {
    existing.amount = Math.round((existing.amount + cleanAmount) * 100) / 100
    if (quantity !== undefined && quantity > 0) {
      existing.quantity = Math.round(((existing.quantity ?? 0) + quantity) * 100) / 100
      if (!existing.unit && unit) existing.unit = unit
    }
  } else {
    wheel.todayFlows.push({
      from,
      to,
      label,
      amount: cleanAmount,
      ...(quantity !== undefined && quantity > 0 ? { quantity: Math.round(quantity * 100) / 100, unit } : {}),
    })
  }
  wheel.todayVolume = Math.round((wheel.todayVolume + cleanAmount) * 100) / 100
}

export interface EconomicWheelSummary {
  flows: EconomicWheelFlow[]
  totalVolume: number
  usingLastDay: boolean
  sectors: Record<EconomicSector, { in: number; out: number }>
  bottlenecks: string[]
  selfSufficiencyPct: number
  activeChainsCount: number
  totalChainsCount: number
}

export function getEconomicWheelSummary(state: WorldState): EconomicWheelSummary {
  const wheel = ensureEconomicWheel(state)
  const usingLastDay = wheel.todayFlows.length === 0 && wheel.lastDayFlows.length > 0
  const flows = usingLastDay ? wheel.lastDayFlows : wheel.todayFlows
  const totalVolume = usingLastDay ? wheel.lastDayVolume : wheel.todayVolume
  const sectors: Record<EconomicSector, { in: number; out: number }> = {
    primario: { in: 0, out: 0 },
    transformacao: { in: 0, out: 0 },
    comercio: { in: 0, out: 0 },
    habitantes: { in: 0, out: 0 },
    junta: { in: 0, out: 0 },
  }
  for (const f of flows) {
    sectors[f.from].out = Math.round((sectors[f.from].out + f.amount) * 100) / 100
    sectors[f.to].in = Math.round((sectors[f.to].in + f.amount) * 100) / 100
  }
  const supplyReport = getSupplyChainReport(state)
  const bottlenecks = getBottleneckMessages(state, 5)
  if (flows.length === 0) {
    bottlenecks.push('Ainda sem trocas registadas hoje — avança o tempo para ver o dinheiro a circular.')
  }
  return {
    flows,
    totalVolume,
    usingLastDay,
    sectors,
    bottlenecks,
    selfSufficiencyPct: supplyReport.selfSufficiencyPct,
    activeChainsCount: supplyReport.activeChainsCount,
    totalChainsCount: supplyReport.totalChainsCount,
  }
}

function getBlockingEvent(state: WorldState, service: Service): string | null {
  for (const ev of state.activeEvents) {
    if (ev.type === 'greve_autocarro' && service.type === 'autocarro') {
      return 'Greve de motoristas'
    }
    if (ev.type === 'avaria' && ev.affectedServiceId === service.id) {
      return 'Avaria técnica temporária'
    }
  }
  return null
}

function getAvailableStaff(state: WorldState, service: Service): Resident[] {
  const ids = [service.ownerId, ...service.employeeIds].filter((x): x is string => Boolean(x))
  return ids
    .map((id) => state.residents.find((r) => r.id === id))
    .filter((r): r is Resident => Boolean(r && r.alive && !r.emigrated && !(r.isSick && r.sicknessSeverity >= 2)))
}

/** Produção física cresce com a equipa presente (demanda > produção contrata). */
function staffProduction(state: WorldState, service: Service | undefined): number {
  if (!service) return 1
  return productionMultiplier(Math.max(1, getAvailableStaff(state, service).length))
}

/** Paga salários e levantamento do dono acumulados no dia anterior.
 *  Funcionários primeiro; o que a caixa não cobre fica em atraso
 *  (payrollDue), visível na ficha — ninguém trabalha de graça em silêncio. */
export function payDailyPayroll(state: WorldState): number {
  let totalPaid = 0
  for (const srv of state.services) {
    const due = srv.payrollDue ?? {}
    const entries = Object.entries(due).filter(([, amount]) => amount > 0)
      .sort(([a], [b]) => Number(a === srv.ownerId) - Number(b === srv.ownerId))
    for (const [residentId, amount] of entries) {
      const resident = state.residents.find((r) => r.id === residentId)
      if (!resident) { delete due[residentId]; continue }
      const paid = Math.round(Math.min(amount, Math.max(0, srv.cash)) * 100) / 100
      if (paid <= 0) continue
      srv.cash = Math.round((srv.cash - paid) * 100) / 100
      srv.dailyExpenses = Math.round((srv.dailyExpenses + paid) * 100) / 100
      recordUtilityExpense(state, srv, paid)
      resident.money = Math.round((resident.money + paid) * 100) / 100
      due[residentId] = Math.round((amount - paid) * 100) / 100
      if (due[residentId] <= 0) delete due[residentId]
      totalPaid = Math.round((totalPaid + paid) * 100) / 100
      recordCashFlow(state, paid)
      recordWheelFlow(state, sectorOfService(srv.type, srv.id), 'habitantes', 'Salários', paid)
    }
    srv.payrollDue = due
  }
  return totalPaid
}

/** Atualiza abertura/fecho (incluindo feriados reais), abastecimento, preços dinâmicos e pagamentos */
export function stepEconomy(state: WorldState, newDay: boolean): void {
  const { clock, weather, services } = state
  const byId = new Map(services.map((s) => [s.id, s]))
  const holiday = getHolidayDetails(clock.day, clock.month, clock.year)

  if (newDay) {
    const wheel = ensureEconomicWheel(state)
    const todayKey = `${clock.year}-${clock.month}-${clock.day}`
    if (wheel.dayKey !== todayKey) {
      wheel.lastDayFlows = wheel.todayFlows
      wheel.lastDayVolume = wheel.todayVolume
      wheel.todayFlows = []
      wheel.todayVolume = 0
      wheel.dayKey = todayKey
    }
    for (const s of services) {
      // Fecha o dia anterior no histórico (diagnóstico p/ pedidos à Junta)
      if (s.dailyRevenue > 0 || s.dailyExpenses > 0 || s.todayCustomerIds.length > 0) {
        s.recentDays = [...(s.recentDays ?? []), { revenue: Math.round(s.dailyRevenue*100)/100, expenses: Math.round(s.dailyExpenses*100)/100, customers: s.todayCustomerIds.length }].slice(-7)
      }
      s.dailyRevenue = 0
      s.dailyExpenses = 0
      s.todayCustomerIds = []

      // Custos fixos diários (renda, luz, consumíveis externos): sem isto a caixa
      // dos serviços crescia sem limite (café com 258 mil € em 2 anos).
      if (!s.permanentlyClosed && s.type !== 'igreja') {
        const overhead = ['agua', 'luz', 'centro_saude', 'escola'].includes(s.type) ? 3 : s.type === 'cafe' || s.type === 'mercado' ? 42 : s.type === 'autocarro' ? 30 : 22
        const paid = Math.min(overhead, Math.max(0, s.cash))
        s.cash -= paid
        s.dailyExpenses += paid
        recordUtilityExpense(state, s, paid)
      }

      // Ajuste dinâmico suave de preços/apoios para evitar que serviços fiquem presos a 0€
      if (!s.permanentlyClosed && !['escola', 'centro_saude', 'igreja', 'agua', 'luz'].includes(s.type)) {
        if (s.cash < 150) {
          s.serviceFee = Math.round(clamp(s.serviceFee * 1.05, 1.5, s.type === 'autocarro' ? 5 : 28) * 10) / 10
          // Sem injeção sem pagador: caixa fraca pede empréstimo à Junta
          // pelo processo normal (consulta pública incluída).
        } else if (s.cash > 4500 && s.serviceFee > 3) {
          s.serviceFee = Math.round(clamp(s.serviceFee * 0.98, 1.5, 28) * 10) / 10
        }
      }
    }

    // Salários do dia anterior pagos hoje (diário), com atrasados.
    payDailyPayroll(state)

    // Apoio social diário pago pela Junta (antes era dinheiro sem pagador).
    const gov = ensureGovernment(state)
    let socialPaid = 0
    for (const r of state.residents) {
      if (!r.alive || r.emigrated || r.lifeStage === 'bebe' || r.lifeStage === 'crianca') continue
      if (r.money < 45) {
        const paid = Math.round(Math.min(32, Math.max(0, gov.budget)) * 100) / 100
        if (paid <= 0) break
        gov.budget = Math.round((gov.budget - paid) * 100) / 100
        r.money = Math.round((r.money + paid) * 100) / 100
        socialPaid = Math.round((socialPaid + paid) * 100) / 100
        recordCashFlow(state, paid)
      }
    }
    if (socialPaid > 0) {
      recordLedger(state, 'Apoio social diário', -socialPaid)
      recordWheelFlow(state, 'junta', 'habitantes', 'Apoio social', socialPaid)
    }
  }

  const touristsBonus = state.activeEvents.some((e) => e.type === 'turistas_verao') ? 1.45 : 1.0
  const fishShortage = state.activeEvents.some((e) => e.type === 'peixe_escasso') ? 0.35 : 1.0

  // 1. Determinar abertura / fecho de cada serviço (com efeitos reais de feriados portugueses)
  for (const service of services) {
    if (service.permanentlyClosed) {
      service.isOpen = false
      service.closedReason = 'Encerrado definitivamente'
      continue
    }

    const wasOpen = service.isOpen
    const inSchedule =
      service.openDays.includes(clock.weekday) &&
      clock.hour >= service.openHour &&
      clock.hour < service.closeHour

    const blockingEvent = getBlockingEvent(state, service)
    const availableStaff = getAvailableStaff(state, service)

    let reason: string | null = null
    if (!inSchedule) {
      reason = 'Fora de horário'
    } else if (holiday && service.type === 'escola' && holiday.schoolClosed) {
      reason = `Feriado: ${holiday.name}`
    } else if (holiday && service.type === 'oficina_grafica') {
      reason = `Feriado: ${holiday.name}`
    } else if (holiday?.isMajorClosure && ['mercado', 'padaria'].includes(service.type)) {
      reason = `Encerrado no feriado (${holiday.name})`
    } else if (blockingEvent) {
      reason = blockingEvent
    } else if (service.type === 'pesca' && weather.isSevereStorm) {
      reason = 'Temporal no mar'
    } else if (availableStaff.length === 0 && service.type !== 'igreja') {
      reason = 'Dono/equipa doente ou ausente'
    } else if (service.type === 'padaria' && (service.stock.pao?.quantity ?? 0) <= 0 && (service.stock.farinha?.quantity ?? 0) <= 0) {
      reason = 'Sem farinha nem pão em stock'
    }

    service.isOpen = reason === null
    service.closedReason = reason

    if (
      inSchedule &&
      wasOpen &&
      !service.isOpen &&
      reason &&
      reason !== 'Fora de horário' &&
      !reason.startsWith('Feriado:') &&
      !reason.startsWith('Encerrado no feriado') &&
      clock.hour >= 8 &&
      clock.hour <= 20
    ) {
      addDiaryEntry(state, {
        category: 'economia',
        title: `${service.name} fechou temporariamente`,
        text: `${service.name} teve de encerrar portas: ${reason}.`,
        residentIds: service.ownerId ? [service.ownerId] : [],
        locationId: service.locationId,
      })
      for (const r of state.residents) {
        if (r.alive && !r.emigrated && r.locationId === service.locationId) {
          addMemory(state, r, {
            type: 'servico',
            summary: `Fui a ${service.name}, mas estava fechado (${reason}).`,
            importance: 4,
            valence: -2,
            locationId: service.locationId,
          })
        }
      }
    }
  }

  // 2. Cadeia de produção e abastecimento entre serviços
  const pesca = byId.get('srv_pesca')
  const mercado = byId.get('srv_mercado')
  const padaria = byId.get('srv_padaria')
  const cafe = byId.get('srv_cafe')
  const grafica = byId.get('srv_grafica')
  const autocarro = byId.get('srv_autocarro')
  const saude = byId.get('srv_saude')
  const quinta = byId.get('srv_quinta')
  const pecuaria = byId.get('srv_pecuaria')

  if (pesca && pesca.isOpen && pesca.stock.peixe) {
    const catchQty = Math.round(nextInt(state, 2, 6) * weather.fishingMultiplier * fishShortage * staffProduction(state, pesca))
    pesca.stock.peixe.quantity = clamp(pesca.stock.peixe.quantity + catchQty, 0, pesca.stock.peixe.maxQuantity)

    if (mercado && mercado.isOpen && mercado.stock.peixe && pesca.stock.peixe.quantity >= 3) {
      const space = mercado.stock.peixe.maxQuantity - mercado.stock.peixe.quantity
      if (space >= 4) {
        const qty = Math.min(4, pesca.stock.peixe.quantity)
        const cost = Math.round(qty * pesca.stock.peixe.unitPrice * 100) / 100
        if (mercado.cash >= cost) {
          pesca.stock.peixe.quantity -= qty
          mercado.stock.peixe.quantity += qty
          mercado.cash -= cost
          mercado.dailyExpenses += cost
          pesca.cash += cost
          pesca.dailyRevenue += cost
          recordCashFlow(state, cost)
          recordWheelFlow(state, 'primario', 'comercio', 'Peixe fresco', cost, qty, 'kg')
        }
      }
    }
  }

  if (mercado && mercado.isOpen && clock.hour === 9) {
    const busPenalty = autocarro && !autocarro.isOpen && autocarro.closedReason?.includes('Greve') ? 0.5 : 1.0
    const farinha = mercado.stock.farinha
    if (farinha && farinha.quantity < 25 && hasFlourSupply(state)) {
      const qty = Math.round(25 * busPenalty * staffProduction(state, mercado))
      const cost = qty * farinha.restockCost
      if (mercado.cash >= cost) {
        farinha.quantity = clamp(farinha.quantity + qty, 0, farinha.maxQuantity)
        mercado.cash -= cost
        mercado.dailyExpenses += cost
        recordCashFlow(state, cost)
      }
    }
    const mant = mercado.stock.mantimentos
    if (mant && mant.quantity < 30) {
      const qty = Math.round(28 * busPenalty * staffProduction(state, mercado))
      const cost = qty * mant.restockCost
      if (mercado.cash >= cost) {
        mant.quantity = clamp(mant.quantity + qty, 0, mant.maxQuantity)
        mercado.cash -= cost
        mercado.dailyExpenses += cost
        recordCashFlow(state, cost)
      }
    }
  }

  if (padaria && padaria.isOpen && padaria.stock.farinha && padaria.stock.pao) {
    if (padaria.stock.farinha.quantity < 10 && mercado && mercado.stock.farinha && mercado.stock.farinha.quantity >= 8) {
      const qty = 8
      const cost = Math.round(qty * mercado.stock.farinha.unitPrice * 100) / 100
      if (padaria.cash >= cost) {
        mercado.stock.farinha.quantity -= qty
        padaria.stock.farinha.quantity = clamp(padaria.stock.farinha.quantity + qty, 0, padaria.stock.farinha.maxQuantity)
        padaria.cash -= cost
        padaria.dailyExpenses += cost
        mercado.cash += cost
        mercado.dailyRevenue += cost
        recordCashFlow(state, cost)
        recordWheelFlow(state, 'comercio', 'transformacao', 'Farinha → Padaria', cost, qty, 'kg')
      }
    }
    const breadBatch = Math.round(8 * staffProduction(state, padaria))
    const flourNeeded = Math.max(2, Math.round(breadBatch / 4))
    if (padaria.stock.farinha.quantity >= flourNeeded && padaria.stock.pao.quantity < padaria.stock.pao.maxQuantity - 4) {
      padaria.stock.farinha.quantity -= flourNeeded
      padaria.stock.pao.quantity = clamp(padaria.stock.pao.quantity + breadBatch, 0, padaria.stock.pao.maxQuantity)
    }
  }

  if (cafe && cafe.isOpen && cafe.stock.refeicao && cafe.stock.refeicao.quantity < 14) {
    let mealIngredientsBought = false
    if (quinta && quinta.isOpen && quinta.stock.vegetais && quinta.stock.vegetais.quantity >= 2) {
      const qty = Math.min(3, quinta.stock.vegetais.quantity)
      const cost = Math.round(qty * quinta.stock.vegetais.unitPrice * 100) / 100
      if (cafe.cash >= cost) {
        quinta.stock.vegetais.quantity -= qty
        cafe.stock.refeicao.quantity = clamp(cafe.stock.refeicao.quantity + Math.round(6 * staffProduction(state, cafe)), 0, cafe.stock.refeicao.maxQuantity)
        cafe.cash = Math.round((cafe.cash - cost) * 100) / 100
        cafe.dailyExpenses = Math.round((cafe.dailyExpenses + cost) * 100) / 100
        quinta.cash = Math.round((quinta.cash + cost) * 100) / 100
        quinta.dailyRevenue = Math.round((quinta.dailyRevenue + cost) * 100) / 100
        recordCashFlow(state, cost)
        recordWheelFlow(state, 'primario', 'transformacao', 'Vegetais → Café', cost, qty, 'kg')
        mealIngredientsBought = true
      }
    }
    if (pecuaria && pecuaria.isOpen && pecuaria.stock.leite && pecuaria.stock.leite.quantity >= 2) {
      const qty = Math.min(3, pecuaria.stock.leite.quantity)
      const cost = Math.round(qty * pecuaria.stock.leite.unitPrice * 100) / 100
      if (cafe.cash >= cost) {
        pecuaria.stock.leite.quantity -= qty
        cafe.stock.refeicao.quantity = clamp(cafe.stock.refeicao.quantity + Math.round(5 * staffProduction(state, cafe)), 0, cafe.stock.refeicao.maxQuantity)
        cafe.cash = Math.round((cafe.cash - cost) * 100) / 100
        cafe.dailyExpenses = Math.round((cafe.dailyExpenses + cost) * 100) / 100
        pecuaria.cash = Math.round((pecuaria.cash + cost) * 100) / 100
        pecuaria.dailyRevenue = Math.round((pecuaria.dailyRevenue + cost) * 100) / 100
        recordCashFlow(state, cost)
        recordWheelFlow(state, 'primario', 'transformacao', 'Leite → Café', cost, qty, 'L')
        mealIngredientsBought = true
      }
    }
    if (mercado && mercado.stock.peixe && mercado.stock.peixe.quantity >= 3) {
      const cost = Math.round(3 * mercado.stock.peixe.unitPrice * 100) / 100
      if (cafe.cash >= cost) {
        mercado.stock.peixe.quantity -= 3
        cafe.stock.refeicao.quantity = clamp(cafe.stock.refeicao.quantity + Math.round(9 * staffProduction(state, cafe)), 0, cafe.stock.refeicao.maxQuantity)
        cafe.cash -= cost
        cafe.dailyExpenses += cost
        mercado.cash += cost
        mercado.dailyRevenue += cost
        recordCashFlow(state, cost)
        recordWheelFlow(state, 'comercio', 'transformacao', 'Peixe → Café', cost, 3, 'kg')
        mealIngredientsBought = true
      }
    } else if (!mealIngredientsBought && cafe.cash >= 24) {
      cafe.stock.refeicao.quantity = clamp(cafe.stock.refeicao.quantity + Math.round(8 * staffProduction(state, cafe)), 0, cafe.stock.refeicao.maxQuantity)
      cafe.cash -= 24
      cafe.dailyExpenses += 24
    }
  }
  if (cafe && cafe.isOpen && cafe.stock.cafe && cafe.stock.cafe.quantity < 20 && cafe.cash >= 20) {
    cafe.stock.cafe.quantity = clamp(cafe.stock.cafe.quantity + 35, 0, cafe.stock.cafe.maxQuantity)
    cafe.cash -= 20
    cafe.dailyExpenses += 20
  }

  if (grafica && grafica.isOpen && grafica.stock.papel) {
    if (grafica.stock.papel.quantity < 18 && grafica.cash >= 80) {
      grafica.stock.papel.quantity = clamp(grafica.stock.papel.quantity + 35, 0, grafica.stock.papel.maxQuantity)
      grafica.cash -= 70
      grafica.dailyExpenses += 70
    }
    if ((clock.hour === 11 || clock.hour === 16) && grafica.stock.papel.quantity >= 2) {
      const orderValue = Math.round(nextInt(state, 24, 48) * touristsBonus * staffProduction(state, grafica))
      grafica.cash += orderValue
      grafica.dailyRevenue += orderValue
      grafica.stock.papel.quantity -= 2
      recordCashFlow(state, orderValue)
    }
  }

  // Quinta Agrícola: produz cereais, vegetais e frutas; abastece padaria e mercado
  if (quinta && quinta.isOpen && (clock.hour === 8 || clock.hour === 15)) {
    const prod = staffProduction(state, quinta)
    if (quinta.stock.cereais) {
      quinta.stock.cereais.quantity = clamp(quinta.stock.cereais.quantity + Math.round(nextInt(state, 4, 8) * prod), 0, quinta.stock.cereais.maxQuantity)
    }
    if (quinta.stock.vegetais) {
      quinta.stock.vegetais.quantity = clamp(quinta.stock.vegetais.quantity + Math.round(nextInt(state, 3, 6) * prod), 0, quinta.stock.vegetais.maxQuantity)
    }
    if (quinta.stock.frutas) {
      quinta.stock.frutas.quantity = clamp(quinta.stock.frutas.quantity + Math.round(nextInt(state, 2, 5) * prod), 0, quinta.stock.frutas.maxQuantity)
    }
    if (padaria && padaria.isOpen && padaria.stock.farinha && quinta.stock.cereais && quinta.stock.cereais.quantity >= 4) {
      const space = padaria.stock.farinha.maxQuantity - padaria.stock.farinha.quantity
      const qty = Math.min(6, space, quinta.stock.cereais.quantity)
      if (qty > 0) {
        const cost = Math.round(qty * quinta.stock.cereais.unitPrice * 100) / 100
        if (padaria.cash >= cost) {
          quinta.stock.cereais.quantity -= qty
          padaria.stock.farinha.quantity += qty
          padaria.cash = Math.round((padaria.cash - cost) * 100) / 100
          padaria.dailyExpenses = Math.round((padaria.dailyExpenses + cost) * 100) / 100
          quinta.cash = Math.round((quinta.cash + cost) * 100) / 100
          quinta.dailyRevenue = Math.round((quinta.dailyRevenue + cost) * 100) / 100
          recordCashFlow(state, cost)
          recordWheelFlow(state, 'primario', 'transformacao', 'Cereais → Farinha', cost, qty, 'kg')
        }
      }
    }
    if (mercado && mercado.isOpen && mercado.stock.mantimentos) {
      for (const itemKey of ['vegetais', 'frutas'] as const) {
        const item = quinta.stock[itemKey]
        if (!item || item.quantity < 2) continue
        const space = mercado.stock.mantimentos.maxQuantity - mercado.stock.mantimentos.quantity
        const qty = Math.min(4, space, item.quantity)
        if (qty <= 0) continue
        const cost = Math.round(qty * item.unitPrice * 100) / 100
        if (mercado.cash >= cost) {
          item.quantity -= qty
          mercado.stock.mantimentos.quantity += qty
          mercado.cash = Math.round((mercado.cash - cost) * 100) / 100
          mercado.dailyExpenses = Math.round((mercado.dailyExpenses + cost) * 100) / 100
          quinta.cash = Math.round((quinta.cash + cost) * 100) / 100
          quinta.dailyRevenue = Math.round((quinta.dailyRevenue + cost) * 100) / 100
          recordCashFlow(state, cost)
          recordWheelFlow(state, 'primario', 'comercio', 'Vegetais & Frutas', cost, qty, 'kg')
        }
      }
    }
  }

  // Quinta Pecuária: vacas (leite), ovelhas (lã) e galinhas (ovos)
  if (pecuaria && pecuaria.isOpen && (clock.hour === 7 || clock.hour === 16)) {
    const prod = staffProduction(state, pecuaria)
    if (pecuaria.stock.leite) {
      pecuaria.stock.leite.quantity = clamp(pecuaria.stock.leite.quantity + Math.round(nextInt(state, 4, 7) * prod), 0, pecuaria.stock.leite.maxQuantity)
    }
    if (pecuaria.stock.ovos) {
      pecuaria.stock.ovos.quantity = clamp(pecuaria.stock.ovos.quantity + Math.round(nextInt(state, 3, 6) * prod), 0, pecuaria.stock.ovos.maxQuantity)
    }
    if (pecuaria.stock.la) {
      pecuaria.stock.la.quantity = clamp(pecuaria.stock.la.quantity + Math.round(nextInt(state, 1, 3) * prod), 0, pecuaria.stock.la.maxQuantity)
    }
    if (padaria && padaria.isOpen && padaria.stock.pao && pecuaria.stock.ovos && pecuaria.stock.ovos.quantity >= 2) {
      const qty = Math.min(2, pecuaria.stock.ovos.quantity)
      const cost = Math.round(qty * pecuaria.stock.ovos.unitPrice * 100) / 100
      if (padaria.cash >= cost) {
        pecuaria.stock.ovos.quantity -= qty
        padaria.stock.pao.quantity = clamp(padaria.stock.pao.quantity + qty * 2, 0, padaria.stock.pao.maxQuantity)
        padaria.cash = Math.round((padaria.cash - cost) * 100) / 100
        padaria.dailyExpenses = Math.round((padaria.dailyExpenses + cost) * 100) / 100
        pecuaria.cash = Math.round((pecuaria.cash + cost) * 100) / 100
        pecuaria.dailyRevenue = Math.round((pecuaria.dailyRevenue + cost) * 100) / 100
        recordCashFlow(state, cost)
        recordWheelFlow(state, 'primario', 'transformacao', 'Ovos → Padaria', cost, qty, 'dz')
      }
    }
    if (mercado && mercado.isOpen && mercado.stock.mantimentos) {
      for (const itemKey of ['leite', 'ovos'] as const) {
        const item = pecuaria.stock[itemKey]
        if (!item || item.quantity < 2) continue
        const space = mercado.stock.mantimentos.maxQuantity - mercado.stock.mantimentos.quantity
        const qty = Math.min(4, space, item.quantity)
        if (qty <= 0) continue
        const cost = Math.round(qty * item.unitPrice * 100) / 100
        if (mercado.cash >= cost) {
          item.quantity -= qty
          mercado.stock.mantimentos.quantity += qty
          mercado.cash = Math.round((mercado.cash - cost) * 100) / 100
          mercado.dailyExpenses = Math.round((mercado.dailyExpenses + cost) * 100) / 100
          pecuaria.cash = Math.round((pecuaria.cash + cost) * 100) / 100
          pecuaria.dailyRevenue = Math.round((pecuaria.dailyRevenue + cost) * 100) / 100
          recordCashFlow(state, cost)
          recordWheelFlow(state, 'primario', 'comercio', 'Leite & Ovos', cost, qty, 'un')
        }
      }
    }
    if (clock.hour === 16 && pecuaria.stock.la && pecuaria.stock.la.quantity >= 6) {
      const qty = 4
      const orderValue = Math.round(qty * pecuaria.stock.la.unitPrice * 100) / 100
      pecuaria.stock.la.quantity -= qty
      pecuaria.cash = Math.round((pecuaria.cash + orderValue) * 100) / 100
      pecuaria.dailyRevenue = Math.round((pecuaria.dailyRevenue + orderValue) * 100) / 100
      recordCashFlow(state, orderValue)
    }
  }

  const ervanaria = byId.get('srv_ervanaria')
  if (ervanaria && ervanaria.isOpen && ervanaria.stock.ervas && (clock.hour === 8 || clock.hour === 14)) {
    const prod = staffProduction(state, ervanaria)
    const harvested = Math.round(nextInt(state, 4, 8) * prod)
    ervanaria.stock.ervas.quantity = clamp(
      ervanaria.stock.ervas.quantity + harvested,
      0,
      ervanaria.stock.ervas.maxQuantity,
    )
  }

  const farmacia = byId.get('srv_farmacia')
  if (farmacia && farmacia.isOpen && farmacia.stock.medicamentos && (clock.hour === 9 || clock.hour === 15)) {
    const prod = staffProduction(state, farmacia)
    let made = Math.round(nextInt(state, 3, 5) * prod)
    if (ervanaria && ervanaria.isOpen && ervanaria.stock.ervas && ervanaria.stock.ervas.quantity >= 2) {
      const herbQty = Math.min(4, ervanaria.stock.ervas.quantity)
      const herbCost = Math.round(herbQty * ervanaria.stock.ervas.unitPrice * 100) / 100
      if (farmacia.cash >= herbCost) {
        ervanaria.stock.ervas.quantity -= herbQty
        farmacia.cash -= herbCost
        farmacia.dailyExpenses += herbCost
        ervanaria.cash = Math.round((ervanaria.cash + herbCost) * 100) / 100
        ervanaria.dailyRevenue = Math.round((ervanaria.dailyRevenue + herbCost) * 100) / 100
        recordCashFlow(state, herbCost)
        recordWheelFlow(state, 'primario', 'transformacao', 'Ervas → Farmácia', herbCost, herbQty, 'kg')
        made = Math.round((nextInt(state, 5, 8) + herbQty) * prod)
      }
    }
    farmacia.stock.medicamentos.quantity = clamp(
      farmacia.stock.medicamentos.quantity + made,
      0,
      farmacia.stock.medicamentos.maxQuantity,
    )
    if (saude && saude.isOpen && saude.stock.medicamentos && saude.stock.medicamentos.quantity < 25 && farmacia.stock.medicamentos.quantity >= 6) {
      const space = saude.stock.medicamentos.maxQuantity - saude.stock.medicamentos.quantity
      const qty = Math.min(8, space, farmacia.stock.medicamentos.quantity)
      if (qty > 0) {
        const cost = Math.round(qty * farmacia.stock.medicamentos.unitPrice * 100) / 100
        if (saude.cash >= cost) {
          farmacia.stock.medicamentos.quantity -= qty
          saude.stock.medicamentos.quantity += qty
          saude.cash -= cost
          saude.dailyExpenses += cost
          farmacia.cash = Math.round((farmacia.cash + cost) * 100) / 100
          farmacia.dailyRevenue = Math.round((farmacia.dailyRevenue + cost) * 100) / 100
          recordCashFlow(state, cost)
          recordWheelFlow(state, 'transformacao', sectorOfService(saude.type), 'Medicamentos → Posto de Saúde', cost, qty, 'un')
        }
      }
    }
  }

  const biomeId = state.villageProfile?.biome ?? state.config?.biome ?? 'costa'
  const woodCap = biomeId === 'floresta' ? 1.5 : biomeId === 'montanha' ? 0.9 : biomeId === 'planicie' ? 0.85 : 1.0
  const stoneCap = biomeId === 'montanha' ? 1.5 : biomeId === 'planicie' ? 1.2 : biomeId === 'floresta' ? 0.8 : 1.0
  const ironCap = biomeId === 'montanha' ? 1.5 : biomeId === 'floresta' ? 0.95 : biomeId === 'planicie' ? 0.9 : 0.85

  const serraria = byId.get('srv_serraria')
  if (serraria && serraria.isOpen && serraria.stock.madeira && (clock.hour === 8 || clock.hour === 14)) {
    const made = Math.max(1, Math.round(nextInt(state, 4, 8) * woodCap * staffProduction(state, serraria)))
    serraria.stock.madeira.quantity = clamp(serraria.stock.madeira.quantity + made, 0, serraria.stock.madeira.maxQuantity)
  }

  const pedreira = byId.get('srv_pedreira')
  if (pedreira && pedreira.isOpen && pedreira.stock.pedra && (clock.hour === 8 || clock.hour === 14)) {
    const mined = Math.max(1, Math.round(nextInt(state, 4, 8) * stoneCap * staffProduction(state, pedreira)))
    pedreira.stock.pedra.quantity = clamp(pedreira.stock.pedra.quantity + mined, 0, pedreira.stock.pedra.maxQuantity)
  }

  const minaFerro = byId.get('srv_mina_ferro')
  if (minaFerro && minaFerro.isOpen && minaFerro.stock.ferro && (clock.hour === 8 || clock.hour === 14)) {
    const minedIron = Math.max(1, Math.round(nextInt(state, 4, 7) * ironCap * staffProduction(state, minaFerro)))
    minaFerro.stock.ferro.quantity = clamp(minaFerro.stock.ferro.quantity + minedIron, 0, minaFerro.stock.ferro.maxQuantity)
  }

  const serralharia = byId.get('srv_serralharia')
  if (serralharia && serralharia.isOpen && serralharia.stock.ferramentas) {
    if ((clock.hour === 9 || clock.hour === 15) && minaFerro && minaFerro.isOpen && minaFerro.stock.ferro && minaFerro.stock.ferro.quantity >= 2) {
      const ironQty = Math.min(4, minaFerro.stock.ferro.quantity)
      const ironCost = Math.round(ironQty * minaFerro.stock.ferro.unitPrice * 100) / 100
      if (serralharia.cash >= ironCost) {
        minaFerro.stock.ferro.quantity -= ironQty
        serralharia.cash -= ironCost
        serralharia.dailyExpenses += ironCost
        minaFerro.cash = Math.round((minaFerro.cash + ironCost) * 100) / 100
        minaFerro.dailyRevenue = Math.round((minaFerro.dailyRevenue + ironCost) * 100) / 100
        recordCashFlow(state, ironCost)
        recordWheelFlow(state, 'primario', 'transformacao', 'Ferro → Serralharia', ironCost, ironQty, 'kg')
        const forged = Math.max(1, Math.round(ironQty * 1.1 * staffProduction(state, serralharia)))
        serralharia.stock.ferramentas.quantity = clamp(serralharia.stock.ferramentas.quantity + forged, 0, serralharia.stock.ferramentas.maxQuantity)
      }
    }
    if (clock.hour === 16 && mercado && mercado.isOpen && serralharia.stock.ferramentas.quantity >= 1) {
      if (!mercado.stock.ferramentas) {
        mercado.stock.ferramentas = { id: 'ferramentas', name: 'Ferramentas & Ferragens', quantity: 0, maxQuantity: 40, unitPrice: 20.0, restockCost: 14.0 }
      }
      const space = mercado.stock.ferramentas.maxQuantity - mercado.stock.ferramentas.quantity
      const qty = Math.min(3, space, serralharia.stock.ferramentas.quantity)
      if (qty > 0) {
        const cost = Math.round(qty * serralharia.stock.ferramentas.unitPrice * 100) / 100
        if (mercado.cash >= cost) {
          serralharia.stock.ferramentas.quantity -= qty
          mercado.stock.ferramentas.quantity += qty
          mercado.cash -= cost
          mercado.dailyExpenses += cost
          serralharia.cash = Math.round((serralharia.cash + cost) * 100) / 100
          serralharia.dailyRevenue = Math.round((serralharia.dailyRevenue + cost) * 100) / 100
          recordCashFlow(state, cost)
          recordWheelFlow(state, 'transformacao', 'comercio', 'Ferramentas → Mercado', cost, qty, 'un')
        }
      }
    }
  }
  if (mercado && mercado.isOpen && mercado.stock.ferramentas && mercado.stock.ferramentas.quantity >= 1 && clock.hour === 17) {
    const sold = Math.min(2, mercado.stock.ferramentas.quantity)
    const rev = Math.round(sold * mercado.stock.ferramentas.unitPrice * 100) / 100
    mercado.stock.ferramentas.quantity -= sold
    mercado.cash = Math.round((mercado.cash + rev) * 100) / 100
    mercado.dailyRevenue = Math.round((mercado.dailyRevenue + rev) * 100) / 100
    recordCashFlow(state, rev)
    recordWheelFlow(state, 'habitantes', 'comercio', 'Ferramentas (Mercado)', rev, sold, 'un')
  }

  const construcao = byId.get('srv_construcao')
  const carpintaria = byId.get('srv_carpintaria')
  if (construcao && construcao.isOpen) {
    // Garante os 3 stocks de matéria-prima (também em saves antigos)
    construcao.stock.madeira ??= { id: 'madeira', name: 'Madeira (Obras)', quantity: 8, maxQuantity: 60, unitPrice: 4.0, restockCost: 3.5 }
    construcao.stock.pedra ??= { id: 'pedra', name: 'Pedra & Tijolo (Obras)', quantity: 8, maxQuantity: 60, unitPrice: 4.5, restockCost: 4.0 }
    construcao.stock.ferro ??= { id: 'ferro', name: 'Ferro & Ferragens (Obras)', quantity: 6, maxQuantity: 50, unitPrice: 6.0, restockCost: 5.0 }

    if (clock.hour === 8) {
      const needs: Array<{
        key: 'madeira' | 'pedra' | 'ferro'
        sup: Service | undefined
        supKey: string
        label: string
        sector: 'primario' | 'transformacao'
      }> = [
        { key: 'madeira', sup: serraria, supKey: 'madeira', label: 'Madeira → Obras', sector: 'primario' },
        { key: 'pedra', sup: pedreira, supKey: 'pedra', label: 'Pedra → Obras', sector: 'primario' },
        { key: 'ferro', sup: minaFerro ?? serralharia, supKey: minaFerro ? 'ferro' : 'ferramentas', label: 'Ferro → Obras', sector: minaFerro ? 'primario' : 'transformacao' },
      ]
      for (const n of needs) {
        const target = construcao.stock[n.key]
        if (!target || target.quantity >= 25) continue
        let supplied = false
        if (n.sup && n.sup.isOpen && n.sup.stock[n.supKey] && n.sup.stock[n.supKey].quantity >= 2) {
          const item = n.sup.stock[n.supKey]
          const qty = Math.min(6, item.quantity, target.maxQuantity - target.quantity)
          const cost = Math.round(qty * Math.min(item.unitPrice, 6) * 100) / 100
          if (qty > 0 && construcao.cash >= cost) {
            item.quantity -= qty
            target.quantity = clamp(target.quantity + qty, 0, target.maxQuantity)
            construcao.cash -= cost
            construcao.dailyExpenses += cost
            n.sup.cash = Math.round((n.sup.cash + cost) * 100) / 100
            n.sup.dailyRevenue = Math.round((n.sup.dailyRevenue + cost) * 100) / 100
            recordCashFlow(state, cost)
            recordWheelFlow(state, n.sector, 'transformacao', n.label, cost, qty, 'un')
            supplied = true
          }
        }
        if (!supplied && hasFlourSupply(state)) {
          const qty = Math.min(6, target.maxQuantity - target.quantity)
          const cost = Math.round(qty * target.restockCost * 100) / 100
          if (qty > 0 && construcao.cash >= cost) {
            target.quantity = clamp(target.quantity + qty, 0, target.maxQuantity)
            construcao.cash -= cost
            construcao.dailyExpenses += cost
            recordCashFlow(state, cost)
          }
        }
      }
    }
    // Manutenção e obras exigem as 3 matérias-primas: 1 madeira + 1 pedra + 1 ferro
    if (
      clock.hour === 14
      && construcao.stock.madeira.quantity >= 1
      && construcao.stock.pedra.quantity >= 1
      && construcao.stock.ferro.quantity >= 1
    ) {
      const prod = staffProduction(state, construcao)
      const houses = state.locations.filter((l) => l.type === 'casa').length
      construcao.stock.madeira.quantity -= 1
      construcao.stock.pedra.quantity -= 1
      construcao.stock.ferro.quantity -= 1
      const revenue = Math.round((18 + houses * 2.5) * prod * 100) / 100
      construcao.cash = Math.round((construcao.cash + revenue) * 100) / 100
      construcao.dailyRevenue = Math.round((construcao.dailyRevenue + revenue) * 100) / 100
      recordCashFlow(state, revenue)
      recordWheelFlow(state, 'habitantes', 'transformacao', 'Manutenção & Obras', revenue, 3, 'un')
    }
  }

  const tear = byId.get('srv_tear')
  if (tear && tear.isOpen && tear.stock.roupa_la) {
    // 1. Compra lã à Quinta Pecuária e tece roupa de lã (9h e 15h)
    if ((clock.hour === 9 || clock.hour === 15) && pecuaria && pecuaria.isOpen && pecuaria.stock.la && pecuaria.stock.la.quantity >= 2) {
      const woolQty = Math.min(4, pecuaria.stock.la.quantity)
      const woolCost = Math.round(woolQty * pecuaria.stock.la.unitPrice * 100) / 100
      if (tear.cash >= woolCost) {
        pecuaria.stock.la.quantity -= woolQty
        tear.cash -= woolCost
        tear.dailyExpenses += woolCost
        pecuaria.cash = Math.round((pecuaria.cash + woolCost) * 100) / 100
        pecuaria.dailyRevenue = Math.round((pecuaria.dailyRevenue + woolCost) * 100) / 100
        recordCashFlow(state, woolCost)
        recordWheelFlow(state, 'primario', 'transformacao', 'Lã → Tear', woolCost, woolQty, 'kg')
        const woven = Math.max(1, Math.round(woolQty * 1.2 * staffProduction(state, tear)))
        tear.stock.roupa_la.quantity = clamp(tear.stock.roupa_la.quantity + woven, 0, tear.stock.roupa_la.maxQuantity)
      }
    }
    // 2. O Tecelão vende a Roupa de Lã ao Mercado da Aldeia (16h)
    if (clock.hour === 16 && mercado && mercado.isOpen && tear.stock.roupa_la.quantity >= 1) {
      if (!mercado.stock.roupa_la) {
        mercado.stock.roupa_la = { id: 'roupa_la', name: 'Roupa de Lã', quantity: 0, maxQuantity: 45, unitPrice: 18.0, restockCost: 12.0 }
      }
      const space = mercado.stock.roupa_la.maxQuantity - mercado.stock.roupa_la.quantity
      const qty = Math.min(4, space, tear.stock.roupa_la.quantity)
      if (qty > 0) {
        const cost = Math.round(qty * tear.stock.roupa_la.unitPrice * 100) / 100
        if (mercado.cash >= cost) {
          tear.stock.roupa_la.quantity -= qty
          mercado.stock.roupa_la.quantity += qty
          mercado.cash -= cost
          mercado.dailyExpenses += cost
          tear.cash = Math.round((tear.cash + cost) * 100) / 100
          tear.dailyRevenue = Math.round((tear.dailyRevenue + cost) * 100) / 100
          recordCashFlow(state, cost)
          recordWheelFlow(state, 'transformacao', 'comercio', 'Roupa de Lã → Mercado', cost, qty, 'un')
        }
      }
    }
  }

  // Habitantes compram Roupa de Lã no Mercado (procura maior no outono e inverno)
  if (mercado && mercado.isOpen && mercado.stock.roupa_la && mercado.stock.roupa_la.quantity >= 1 && clock.hour === 17) {
    const seasonDemand = clock.season === 'inverno' ? 3 : clock.season === 'outono' ? 2 : 1
    const sold = Math.min(seasonDemand, mercado.stock.roupa_la.quantity)
    const rev = Math.round(sold * mercado.stock.roupa_la.unitPrice * 100) / 100
    mercado.stock.roupa_la.quantity -= sold
    mercado.cash = Math.round((mercado.cash + rev) * 100) / 100
    mercado.dailyRevenue = Math.round((mercado.dailyRevenue + rev) * 100) / 100
    recordCashFlow(state, rev)
    recordWheelFlow(state, 'habitantes', 'comercio', 'Roupa de Lã (Mercado)', rev, sold, 'un')
  }

  // Carpintaria do Largo: transforma Madeira da Serraria em Móveis e vende no Mercado
  if (carpintaria && carpintaria.isOpen) {
    if (!carpintaria.stock.moveis) {
      carpintaria.stock.moveis = { id: 'moveis', name: 'Móveis', quantity: 6, maxQuantity: 50, unitPrice: 28.0, restockCost: 8.0 }
    }
    if ((clock.hour === 9 || clock.hour === 15) && serraria && serraria.isOpen && serraria.stock.madeira && serraria.stock.madeira.quantity >= 2) {
      const woodQty = Math.min(4, serraria.stock.madeira.quantity)
      const woodCost = Math.round(woodQty * serraria.stock.madeira.unitPrice * 100) / 100
      if (carpintaria.cash >= woodCost) {
        serraria.stock.madeira.quantity -= woodQty
        carpintaria.cash -= woodCost
        carpintaria.dailyExpenses += woodCost
        serraria.cash = Math.round((serraria.cash + woodCost) * 100) / 100
        serraria.dailyRevenue = Math.round((serraria.dailyRevenue + woodCost) * 100) / 100
        recordCashFlow(state, woodCost)
        recordWheelFlow(state, 'primario', 'transformacao', 'Madeira → Carpintaria', woodCost, woodQty, 'un')
        const made = Math.max(1, Math.round(woodQty * 0.75 * staffProduction(state, carpintaria)))
        carpintaria.stock.moveis.quantity = clamp(carpintaria.stock.moveis.quantity + made, 0, carpintaria.stock.moveis.maxQuantity)
      }
    }
    if (clock.hour === 16 && mercado && mercado.isOpen && carpintaria.stock.moveis.quantity >= 1) {
      if (!mercado.stock.moveis) {
        mercado.stock.moveis = { id: 'moveis', name: 'Móveis', quantity: 0, maxQuantity: 30, unitPrice: 34.0, restockCost: 24.0 }
      }
      const space = mercado.stock.moveis.maxQuantity - mercado.stock.moveis.quantity
      const qty = Math.min(3, space, carpintaria.stock.moveis.quantity)
      if (qty > 0) {
        const cost = Math.round(qty * carpintaria.stock.moveis.unitPrice * 100) / 100
        if (mercado.cash >= cost) {
          carpintaria.stock.moveis.quantity -= qty
          mercado.stock.moveis.quantity += qty
          mercado.cash -= cost
          mercado.dailyExpenses += cost
          carpintaria.cash = Math.round((carpintaria.cash + cost) * 100) / 100
          carpintaria.dailyRevenue = Math.round((carpintaria.dailyRevenue + cost) * 100) / 100
          recordCashFlow(state, cost)
          recordWheelFlow(state, 'transformacao', 'comercio', 'Móveis → Mercado', cost, qty, 'un')
        }
      }
    }
  }
  if (mercado && mercado.isOpen && mercado.stock.moveis && mercado.stock.moveis.quantity >= 1 && clock.hour === 17) {
    const sold = Math.min(2, mercado.stock.moveis.quantity)
    const rev = Math.round(sold * mercado.stock.moveis.unitPrice * 100) / 100
    mercado.stock.moveis.quantity -= sold
    mercado.cash = Math.round((mercado.cash + rev) * 100) / 100
    mercado.dailyRevenue = Math.round((mercado.dailyRevenue + rev) * 100) / 100
    recordCashFlow(state, rev)
    recordWheelFlow(state, 'habitantes', 'comercio', 'Móveis (Mercado)', rev, sold, 'un')
  }

  if (newDay) {
    // Saúde e educação são grátis e financiadas diariamente pela Junta
    // com os impostos (stepPublicServicesEconomy) — sem dinheiro mágico.
    if (saude && clock.weekday === 1 && saude.stock.medicamentos && saude.stock.medicamentos.quantity < 20 && saude.cash >= 40) {
      saude.stock.medicamentos.quantity = clamp(saude.stock.medicamentos.quantity + 25, 0, saude.stock.medicamentos.maxQuantity)
      saude.cash -= 40
      saude.dailyExpenses += 40
      recordUtilityExpense(state, saude, 40)
    }
    const igreja = byId.get('srv_igreja')
    if (igreja && clock.weekday === 0) igreja.cash += 65 // donativos de domingo
    if (cafe && !cafe.permanentlyClosed && touristsBonus > 1) {
      const touristSpend = nextInt(state, 20, 48)
      cafe.cash += touristSpend
      cafe.dailyRevenue += touristSpend
      recordCashFlow(state, touristSpend)
    }
    for (const r of state.residents) {
      if (r.alive && !r.emigrated && r.age >= 65 && !r.workplaceServiceId) {
        // Pensão diária da Segurança Social (pagador externo à aldeia).
        r.money = Math.round((r.money + 24) * 100) / 100
        recordCashFlow(state, 24)
      }
      // Motoristas recebem pelo salário diário normal — sem bónus sem pagador.
    }
  }

  // 3. Processar compras e salários horários
  // Atendimento por hora limitado pela equipa: quem passa da capacidade
  // fica na fila (e a fila é o sinal para contratar mais trabalhadores).
  const servedThisHour = new Map<string, number>()
  const canServe = (srv: Service): boolean => {
    const staff = Math.max(1, getAvailableStaff(state, srv).length)
    const served = servedThisHour.get(srv.id) ?? 0
    if (served >= hourlyThroughput(srv, staff)) return false
    servedThisHour.set(srv.id, served + 1)
    return true
  }
  for (const resident of state.residents) {
    if (!resident.alive || resident.emigrated) continue

    if ((resident.statusIcon === 'working' || resident.statusIcon === 'fishing') && resident.workplaceServiceId) {
      const srv = byId.get(resident.workplaceServiceId)
      if (srv && srv.isOpen) {
        // Acumula por hora trabalhada; paga-se diariamente no virar do dia.
        srv.payrollDue ??= {}
        if (srv.ownerId === resident.id) {
          const draw = ['agua', 'luz', 'centro_saude', 'escola'].includes(srv.type) ? 2 : srv.cash > 8000 ? 30 : srv.cash > 2500 ? 16 : srv.cash > 700 ? 9 : srv.cash > 260 ? 5.5 : 1.5
          srv.payrollDue[resident.id] = Math.round(((srv.payrollDue[resident.id] ?? 0) + draw) * 100) / 100
        } else if (srv.employeeIds.includes(resident.id)) {
          const wage = Math.min(Math.round(srv.hourlyWage*wageMultiplier(resident)*100)/100, ['agua', 'luz', 'centro_saude', 'escola'].includes(srv.type) ? 3 : Number.POSITIVE_INFINITY)
          if (wage > 0) srv.payrollDue[resident.id] = Math.round(((srv.payrollDue[resident.id] ?? 0) + wage) * 100) / 100
        }
        resident.workStreak += 1
        practiceSkill(state,resident)
      }
    }

    // Consumo de despensa em casa: se o habitante está a comer em casa e há comida
    // disponível na aldeia (Mercado, Quinta ou Pecuária), consome 1 unidade do stock.
    if (resident.statusIcon === 'eating' && resident.locationId === resident.homeId) {
      const foodKeys = ['mantimentos', 'vegetais', 'frutas', 'leite', 'ovos', 'peixe'] as const
      const foodSource = services.find(
        (s) =>
          !s.permanentlyClosed &&
          (s.type === 'mercado' || s.type === 'quinta' || s.type === 'pecuaria') &&
          foodKeys.some((k) => (s.stock[k]?.quantity ?? 0) > 0),
      )
      if (foodSource) {
        const key = foodKeys.find((k) => (foodSource.stock[k]?.quantity ?? 0) > 0)!
        const item = foodSource.stock[key]!
        const price = Math.min(item.unitPrice, resident.money)
        if (price > 0) {
          resident.money -= price
          foodSource.cash += price
          foodSource.dailyRevenue += price
          recordCashFlow(state, price)
          recordWheelFlow(state, 'habitantes', sectorOfService(foodSource.type), 'Consumo alimentar', price)
        }
        item.quantity = Math.max(0, item.quantity - 1)
        resident.needs.fome = clamp(resident.needs.fome + 26, 0, 100)
      }
      continue
    }

    const hereSrv = services.find((s) => s.locationId === resident.locationId && s.isOpen)
    if (!hereSrv) continue
    if (hereSrv.ownerId === resident.id || hereSrv.employeeIds.includes(resident.id)) continue

    if (hereSrv.type === 'padaria' && resident.statusIcon === 'eating' && hereSrv.stock.pao && hereSrv.stock.pao.quantity > 0 && canServe(hereSrv)) {
      const price = hereSrv.stock.pao.unitPrice
      if (resident.money >= price) {
        resident.money -= price
        hereSrv.cash += price
        hereSrv.dailyRevenue += price
        hereSrv.stock.pao.quantity -= 1
        resident.needs.fome = clamp(resident.needs.fome + 24, 0, 100)
        registerCustomer(hereSrv, resident.id)
        recordCashFlow(state, price)
        recordWheelFlow(state, 'habitantes', sectorOfService(hereSrv.type), 'Consumo local', price)
      }
    } else if (hereSrv.type === 'cafe' && (resident.statusIcon === 'eating' || resident.statusIcon === 'socializing') && canServe(hereSrv)) {
      const item = resident.statusIcon === 'eating' ? hereSrv.stock.refeicao : hereSrv.stock.cafe
      if (item && item.quantity > 0 && resident.money >= item.unitPrice) {
        resident.money -= item.unitPrice
        hereSrv.cash += item.unitPrice
        hereSrv.dailyRevenue += item.unitPrice
        item.quantity -= 1
        if (resident.statusIcon === 'eating') {
          resident.needs.fome = clamp(resident.needs.fome + 30, 0, 100)
        }
        registerCustomer(hereSrv, resident.id)
        recordCashFlow(state, item.unitPrice)
        recordWheelFlow(state, 'habitantes', sectorOfService(hereSrv.type), 'Consumo local', item.unitPrice)
      }
    } else if (hereSrv.type === 'mercado' && resident.locationId === 'mercado' && canServe(hereSrv)) {
      const foodKeys = ['mantimentos', 'vegetais', 'frutas', 'leite', 'ovos', 'peixe'] as const
      const itemKey = foodKeys.find((k) => (hereSrv.stock[k]?.quantity ?? 0) > 0)
      const item = itemKey ? hereSrv.stock[itemKey] : undefined
      if (item && item.quantity > 0 && resident.money >= item.unitPrice) {
        resident.money -= item.unitPrice
        hereSrv.cash += item.unitPrice
        hereSrv.dailyRevenue += item.unitPrice
        item.quantity -= 1
        resident.needs.fome = clamp(resident.needs.fome + 24, 0, 100)
        registerCustomer(hereSrv, resident.id)
        recordCashFlow(state, item.unitPrice)
        recordWheelFlow(state, 'habitantes', sectorOfService(hereSrv.type), 'Consumo local', item.unitPrice)
      }
    } else if (hereSrv.type === 'centro_saude' && resident.isSick && canServe(hereSrv)) {
      // Posto de Saúde grátis (pago pelos impostos); farmácia privada cobra.
      const fee = hereSrv.id === 'srv_saude' ? 0 : Math.min(hereSrv.serviceFee, resident.money)
      resident.money -= fee
      hereSrv.cash += fee
      hereSrv.dailyRevenue += fee
      if (hereSrv.stock.medicamentos && hereSrv.stock.medicamentos.quantity > 0) {
        hereSrv.stock.medicamentos.quantity -= 1
      }
      resident.sicknessTicksLeft = Math.max(0, resident.sicknessTicksLeft - 14)
      resident.sicknessSeverity = Math.max(1, resident.sicknessSeverity - 1)
      resident.needs.saude = clamp(resident.needs.saude + 14, 0, 100)
      registerCustomer(hereSrv, resident.id)
      recordCashFlow(state, fee)
      addMemory(state, resident, {
        type: 'doenca',
        summary: resident.gender === 'F' ? 'Fui consultada no Centro de Saúde e senti melhoras.' : 'Fui consultado no Centro de Saúde e senti melhoras.',
        importance: 5,
        valence: 3,
        locationId: 'centro_saude',
      })
    } else if (hereSrv.type === 'escola' && resident.age >= 6 && resident.age <= 18) {
      const students = state.residents.filter((r) => r.alive && !r.emigrated && r.age >= 6 && r.age <= 18).length
      const teachers = Math.max(1, getAvailableStaff(state, hereSrv).length)
      const ratio = Math.min(1, (teachers * 10) / Math.max(1, students))
      resident.educationLevel = clamp(resident.educationLevel + 0.6 * ratio, 0, 100)
      registerCustomer(hereSrv, resident.id)
    } else if (hereSrv.type === 'autocarro' && resident.statusIcon === 'traveling' && canServe(hereSrv)) {
      if (resident.money >= hereSrv.serviceFee) {
        resident.money -= hereSrv.serviceFee
        hereSrv.cash += hereSrv.serviceFee
        hereSrv.dailyRevenue += hereSrv.serviceFee
        registerCustomer(hereSrv, resident.id)
        recordCashFlow(state, hereSrv.serviceFee)
      }
    }
  }

  for (const r of state.residents) {
    r.money = Math.max(0, Math.round(r.money * 100) / 100)
  }
  for (const s of state.services) {
    s.cash = Math.round(s.cash * 100) / 100
    s.dailyRevenue = Math.round(s.dailyRevenue * 100) / 100
    s.dailyExpenses = Math.round(s.dailyExpenses * 100) / 100
  }
}

function registerCustomer(service: Service, residentId: string): void {
  if (!service.todayCustomerIds.includes(residentId)) {
    service.todayCustomerIds.push(residentId)
  }
  service.totalCustomers += 1
}

/** A aldeia tem fornecimento de farinha (Quinta Agrícola local ou ligação exterior: autocarro, comboio, cais ou Entreposto)? */
export function hasFlourSupply(state: WorldState): boolean {
  if (state.services.some((s) => s.id === 'srv_quinta' && !s.permanentlyClosed)) return true
  if (state.services.some((s) => s.id === 'srv_autocarro' && !s.permanentlyClosed)) return true
  return state.locations.some((l) =>
    l.id === 'paragem_autocarro' || l.type === 'paragem_autocarro'
    || l.id === 'estacao_comboio' || l.type === 'estacao_comboio'
    || l.id === 'cais' || l.type === 'cais'
    || l.id === 'entreposto',
  )
}
