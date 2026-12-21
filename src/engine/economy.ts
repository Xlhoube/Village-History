// Motor económico local: horários, abastecimento entre serviços, salários e circulação monetária

import type { Resident, Service, WorldState } from '../types/simulation'
import { addMemory } from '../agents/memory'
import { addDiaryEntry } from './diary'
import { clamp, nextInt } from './prng'

/** Transfere dinheiro de uma entidade para outra e contabiliza na circulação do dia */
function recordCashFlow(state: WorldState, amount: number): void {
  if (amount > 0) {
    state.todayCashCirculation = Math.round((state.todayCashCirculation + amount) * 100) / 100
  }
}

/** Verifica se há um evento ativo que afete este serviço */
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

/** Verifica se existe pelo menos um funcionário ou dono apto a trabalhar */
function getAvailableStaff(state: WorldState, service: Service): Resident[] {
  const ids = [service.ownerId, ...service.employeeIds].filter((x): x is string => Boolean(x))
  return ids
    .map((id) => state.residents.find((r) => r.id === id))
    .filter((r): r is Resident => Boolean(r && r.alive && !r.emigrated && !r.isSick))
}

/** Atualiza abertura/fecho, cadeia de abastecimento e pagamentos de um tick horário */
export function stepEconomy(state: WorldState, newDay: boolean): void {
  const { clock, weather, services } = state
  const byId = new Map(services.map((s) => [s.id, s]))

  if (newDay) {
    for (const s of services) {
      s.dailyRevenue = 0
      s.dailyExpenses = 0
      s.todayCustomerIds = []
    }
  }

  const touristsBonus = state.activeEvents.some((e) => e.type === 'turistas_verao') ? 1.45 : 1.0
  const fishShortage = state.activeEvents.some((e) => e.type === 'peixe_escasso') ? 0.35 : 1.0

  // 1. Determinar abertura / fecho de cada serviço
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

    // Se fechou inesperadamente durante o horário normal, gera notícia para os residentes reagirem
    if (
      inSchedule &&
      wasOpen &&
      !service.isOpen &&
      reason &&
      reason !== 'Fora de horário' &&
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
      // Residentes próximos lembram-se do fecho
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
  const escola = byId.get('srv_escola')

  // Pesca do Zé Manel captura peixe e vende ao mercado/café
  if (pesca && pesca.isOpen && pesca.stock.peixe) {
    const catchQty = Math.round(nextInt(state, 2, 6) * weather.fishingMultiplier * fishShortage)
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

  // Mercado repõe farinha e mantimentos (se o autocarro não estiver de greve, é mais rápido/barato)
  if (mercado && mercado.isOpen && clock.hour === 9) {
    const busPenalty = autocarro && !autocarro.isOpen && autocarro.closedReason?.includes('Greve') ? 0.5 : 1.0
    const farinha = mercado.stock.farinha
    if (farinha && farinha.quantity < 25) {
      const qty = Math.round(25 * busPenalty)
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
      const qty = Math.round(28 * busPenalty)
      const cost = qty * mant.restockCost
      if (mercado.cash >= cost) {
        mant.quantity = clamp(mant.quantity + qty, 0, mant.maxQuantity)
        mercado.cash -= cost
        mercado.dailyExpenses += cost
        recordCashFlow(state, cost)
      }
    }
  }

  // Padaria compra farinha ao mercado e assa pão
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
    if (padaria.stock.farinha.quantity >= 2 && padaria.stock.pao.quantity < padaria.stock.pao.maxQuantity - 4) {
      padaria.stock.farinha.quantity -= 2
      padaria.stock.pao.quantity = clamp(padaria.stock.pao.quantity + 8, 0, padaria.stock.pao.maxQuantity)
    }
  }

  // Café repõe refeições comprando peixe/pão quando precisa
  if (cafe && cafe.isOpen && cafe.stock.refeicao && cafe.stock.refeicao.quantity < 14) {
    if (mercado && mercado.stock.peixe && mercado.stock.peixe.quantity >= 3) {
      const cost = Math.round(3 * mercado.stock.peixe.unitPrice * 100) / 100
      if (cafe.cash >= cost) {
        mercado.stock.peixe.quantity -= 3
        cafe.stock.refeicao.quantity = clamp(cafe.stock.refeicao.quantity + 9, 0, cafe.stock.refeicao.maxQuantity)
        cafe.cash -= cost
        cafe.dailyExpenses += cost
        mercado.cash += cost
        mercado.dailyRevenue += cost
        recordCashFlow(state, cost)
      }
    } else if (cafe.cash >= 24) {
      cafe.stock.refeicao.quantity = clamp(cafe.stock.refeicao.quantity + 8, 0, cafe.stock.refeicao.maxQuantity)
      cafe.cash -= 24
      cafe.dailyExpenses += 24
    }
  }
  if (cafe && cafe.isOpen && cafe.stock.cafe && cafe.stock.cafe.quantity < 20 && cafe.cash >= 20) {
    cafe.stock.cafe.quantity = clamp(cafe.stock.cafe.quantity + 35, 0, cafe.stock.cafe.maxQuantity)
    cafe.cash -= 20
    cafe.dailyExpenses += 20
  }

  // Oficina Gráfica recebe encomendas externas de Vila Nova de Gaia / Porto (injeta liquidez na aldeia)
  if (grafica && grafica.isOpen && grafica.stock.papel) {
    if (grafica.stock.papel.quantity < 18 && grafica.cash >= 80) {
      grafica.stock.papel.quantity = clamp(grafica.stock.papel.quantity + 35, 0, grafica.stock.papel.maxQuantity)
      grafica.cash -= 70
      grafica.dailyExpenses += 70
    }
    if (clock.hour === 11 || clock.hour === 16) {
      const orderValue = Math.round(nextInt(state, 28, 62) * touristsBonus)
      grafica.cash += orderValue
      grafica.dailyRevenue += orderValue
      if (grafica.stock.papel.quantity >= 2) grafica.stock.papel.quantity -= 2
      recordCashFlow(state, orderValue)
    }
  }

  // Subsídio municipal suave para Escola e Centro de Saúde (serviços públicos portugueses)
  if (newDay) {
    if (saude) {
      saude.cash += 55
      if (saude.stock.medicamentos && saude.stock.medicamentos.quantity < 20) {
        saude.stock.medicamentos.quantity = clamp(saude.stock.medicamentos.quantity + 25, 0, saude.stock.medicamentos.maxQuantity)
        saude.cash -= 40
      }
    }
    if (escola) escola.cash += 45
    // Turistas no verão trazem consumo extra ao café e praia
    if (cafe && touristsBonus > 1) {
      const touristSpend = nextInt(state, 18, 42)
      cafe.cash += touristSpend
      cafe.dailyRevenue += touristSpend
      recordCashFlow(state, touristSpend)
    }
    // Reformas para idosos sem emprego
    for (const r of state.residents) {
      if (r.alive && !r.emigrated && r.age >= 65 && !r.workplaceServiceId) {
        r.money = Math.round((r.money + 24) * 100) / 100
      }
    }
    // Rendimento diário modesto para quem trabalha fora (Gaia)
    for (const r of state.residents) {
      if (r.alive && !r.emigrated && r.workplaceServiceId === 'srv_autocarro' && r.id !== autocarro?.ownerId) {
        r.money = Math.round((r.money + 38) * 100) / 100
        recordCashFlow(state, 38)
      }
    }
  }

  // 3. Processar compras dos residentes presentes nos serviços e salários dos trabalhadores
  for (const resident of state.residents) {
    if (!resident.alive || resident.emigrated) continue

    // Salário por hora de trabalho
    if ((resident.statusIcon === 'working' || resident.statusIcon === 'fishing') && resident.workplaceServiceId) {
      const srv = byId.get(resident.workplaceServiceId)
      if (srv && srv.isOpen) {
        if (srv.ownerId === resident.id) {
          // Dono retira pequeno pro-labore diário da caixa se houver folga
          const draw = srv.cash > 260 ? 5.5 : 1.5
          if (srv.cash >= draw) {
            srv.cash -= draw
            srv.dailyExpenses += draw
            resident.money = Math.round((resident.money + draw) * 100) / 100
            recordCashFlow(state, draw)
          }
        } else if (srv.employeeIds.includes(resident.id)) {
          const wage = Math.min(srv.hourlyWage, Math.max(0, srv.cash))
          if (wage > 0) {
            srv.cash -= wage
            srv.dailyExpenses += wage
            resident.money = Math.round((resident.money + wage) * 100) / 100
            recordCashFlow(state, wage)
          }
        }
        resident.workStreak += 1
      }
    }

    // Consumo de clientes em serviços abertos
    const hereSrv = services.find((s) => s.locationId === resident.locationId && s.isOpen)
    if (!hereSrv) continue
    if (hereSrv.ownerId === resident.id || hereSrv.employeeIds.includes(resident.id)) continue

    if (hereSrv.type === 'padaria' && resident.statusIcon === 'eating' && hereSrv.stock.pao && hereSrv.stock.pao.quantity > 0) {
      const price = hereSrv.stock.pao.unitPrice
      if (resident.money >= price) {
        resident.money -= price
        hereSrv.cash += price
        hereSrv.dailyRevenue += price
        hereSrv.stock.pao.quantity -= 1
        registerCustomer(hereSrv, resident.id)
        recordCashFlow(state, price)
      }
    } else if (hereSrv.type === 'cafe' && (resident.statusIcon === 'eating' || resident.statusIcon === 'socializing')) {
      const item = resident.statusIcon === 'eating' ? hereSrv.stock.refeicao : hereSrv.stock.cafe
      if (item && item.quantity > 0 && resident.money >= item.unitPrice) {
        resident.money -= item.unitPrice
        hereSrv.cash += item.unitPrice
        hereSrv.dailyRevenue += item.unitPrice
        item.quantity -= 1
        registerCustomer(hereSrv, resident.id)
        recordCashFlow(state, item.unitPrice)
      }
    } else if (hereSrv.type === 'mercado' && resident.locationId === 'mercado') {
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
    } else if (hereSrv.type === 'centro_saude' && resident.isSick) {
      // Consulta médica e tratamento
      const fee = Math.min(hereSrv.serviceFee, resident.money)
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
        summary: 'Fui consultado no Centro de Saúde e senti melhoras.',
        importance: 5,
        valence: 3,
        locationId: 'centro_saude',
      })
    } else if (hereSrv.type === 'escola' && resident.lifeStage === 'crianca') {
      resident.educationLevel = clamp(resident.educationLevel + 0.6, 0, 100)
      registerCustomer(hereSrv, resident.id)
    } else if (hereSrv.type === 'autocarro' && resident.statusIcon === 'traveling') {
      if (resident.money >= hereSrv.serviceFee) {
        resident.money -= hereSrv.serviceFee
        hereSrv.cash += hereSrv.serviceFee
        hereSrv.dailyRevenue += hereSrv.serviceFee
        registerCustomer(hereSrv, resident.id)
        recordCashFlow(state, hereSrv.serviceFee)
      }
    }
  }

  // Arredondar saldos para evitar ruído flutuante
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
