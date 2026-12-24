// Motor económico local: horários, feriados reais, abastecimento, salários, ajuste dinâmico de preços e apoios

import type { Resident, Service, WorldState } from '../types/simulation'
import { addMemory } from '../agents/memory'
import { practiceSkill, wageMultiplier } from '../agents/skills'
import { getHolidayDetails } from './clock'
import { addDiaryEntry } from './diary'
import { clamp, nextInt } from './prng'
import { hourlyThroughput, productionMultiplier } from './staffing'
import { ensureGovernment, recordLedger, recordUtilityExpense } from './government'

function recordCashFlow(state: WorldState, amount: number): void {
  if (amount > 0) {
    state.todayCashCirculation = Math.round((state.todayCashCirculation + amount) * 100) / 100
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
    if (socialPaid > 0) recordLedger(state, 'Apoio social diário', -socialPaid)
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
        }
      }
    }
  }

  if (mercado && mercado.isOpen && clock.hour === 9) {
    const busPenalty = autocarro && !autocarro.isOpen && autocarro.closedReason?.includes('Greve') ? 0.5 : 1.0
    const farinha = mercado.stock.farinha
    if (farinha && farinha.quantity < 25) {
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
      }
    } else if (cafe.cash >= 24) {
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
        registerCustomer(hereSrv, resident.id)
        recordCashFlow(state, price)
      }
    } else if (hereSrv.type === 'cafe' && (resident.statusIcon === 'eating' || resident.statusIcon === 'socializing') && canServe(hereSrv)) {
      const item = resident.statusIcon === 'eating' ? hereSrv.stock.refeicao : hereSrv.stock.cafe
      if (item && item.quantity > 0 && resident.money >= item.unitPrice) {
        resident.money -= item.unitPrice
        hereSrv.cash += item.unitPrice
        hereSrv.dailyRevenue += item.unitPrice
        item.quantity -= 1
        registerCustomer(hereSrv, resident.id)
        recordCashFlow(state, item.unitPrice)
      }
    } else if (hereSrv.type === 'mercado' && resident.locationId === 'mercado' && canServe(hereSrv)) {
      const item = hereSrv.stock.mantimentos && hereSrv.stock.mantimentos.quantity > 0
        ? hereSrv.stock.mantimentos
        : hereSrv.stock.peixe
      if (item && item.quantity > 0 && resident.money >= item.unitPrice) {
        resident.money -= item.unitPrice
        hereSrv.cash += item.unitPrice
        hereSrv.dailyRevenue += item.unitPrice
        item.quantity -= 1
        resident.needs.fome = clamp(resident.needs.fome + 22, 0, 100)
        registerCustomer(hereSrv, resident.id)
        recordCashFlow(state, item.unitPrice)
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
