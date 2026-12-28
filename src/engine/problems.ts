// Deteção sistémica de problemas da aldeia: monitoriza pressões a partir
// dos dados (alojamento, habitação, vagas, serviços, filas, desemprego,
// envelhecimento) e mantém indicadores vivos que alimentam queixas e
// pedidos automáticos ao Governo Local. Ninguém precisa de "reparar" —
// o sistema repara, regista desde quando, e escala a gravidade.
import type { VillageProblem, VillageProblemKind, WorldState } from '../types/simulation'
import { addDiaryEntry } from './diary'
import { lodgingPressure, visitorsWithoutBed } from './lodging'
import { pickOne } from './prng'
import { housingLotsExhausted } from '../world/locations'
import { hasVisitorAccess } from './visitors'

type Draft = Omit<VillageProblem, 'sinceTick' | 'lastSeenTick'>

function draft(
  kind: VillageProblemKind, severity: 1 | 2 | 3, title: string, detail: string,
  metric: string, value: number, threshold: number, suffix = '',
): Draft {
  return { id: `prob_${kind}${suffix}`, kind, severity, title, detail, metric, value: Math.round(value * 100) / 100, threshold }
}

/** Calcula as pressões atuais da aldeia (função pura sobre o estado). */
export function detectVillageProblems(state: WorldState): Draft[] {
  const out: Draft[] = []
  const living = state.residents.filter((r) => r.alive && !r.emigrated)
  const adults = living.filter((r) => r.age >= 18 && r.age < 65)
  const children = living.filter((r) => r.age < 13)
  const littleOnes = living.filter((r) => r.age < 6)
  const elderly = living.filter((r) => r.age >= 65)

  // Alojamento de visitantes/turistas
  const lp = lodgingPressure(state)
  if (lp.pressured) {
    out.push(draft('alojamento', lp.withoutBed >= 2 || lp.capacity === 0 ? 3 : 2,
      'Visitantes sem alojamento',
      lp.capacity === 0
        ? `${state.villageName} recebe visitantes e turistas mas não tem pensão nem alojamento local: quem não tem família na aldeia fica sem cama, reclama e parte mais cedo.`
        : `Alojamento esgotado: ${lp.occupied}/${lp.capacity} quartos ocupados e ${lp.withoutBed} visitante(s) sem cama.`,
      'visitantes sem cama', Math.max(lp.withoutBed, visitorsWithoutBed(state).length), 0))
  } else if (lp.capacity > 0 && lp.occupied / lp.capacity >= 0.8 && state.visitors.length >= 3) {
    out.push(draft('alojamento', 1, 'Alojamento quase esgotado',
      `${lp.occupied}/${lp.capacity} quartos ocupados — na época alta os visitantes vão ficar sem cama.`,
      'ocupação de quartos %', (lp.occupied / lp.capacity) * 100, 80))
  }

  // Habitação
  const houses = state.locations.filter((l) => l.type === 'casa')
  const capacity = houses.reduce((a, h) => a + h.capacity, 0)
  const crowded = houses.filter((h) => (h.residentIds?.length ?? 0) >= h.capacity).length
  if (capacity > 0 && (living.length / capacity >= 0.85 || crowded > 0)) {
    out.push(draft('habitacao', living.length / capacity >= 1 ? 3 : 2,
      'Pressão habitacional',
      `${living.length} habitantes para ${capacity} lugares em ${houses.length} habitações${crowded ? `, ${crowded} cheia(s)` : ''}. Famílias novas não têm onde morar${housingLotsExhausted(state.locations, state.villageProfile?.layoutSeed)
        ? ' — os lotes destinados a habitação estão todos esgotados, a saída é crescer em altura com apartamentos'
        : ' — ainda há lotes de habitação livres para moradias novas'}.`,
      'ocupação habitacional %', (living.length / capacity) * 100, 85))
  }

  // Vagas profissionais: serviços sem responsável ou fechados por falta de dono
  const ownerless = state.services.filter((s) => !s.permanentlyClosed && !s.ownerId && !['escola', 'centro_saude', 'igreja'].includes(s.type))
  const seeking = adults.filter((r) => !r.workplaceServiceId && /à procura|desempregad/i.test(r.profession))
  if (ownerless.length > 0) {
    out.push(draft('vagas_profissionais', ownerless.length >= 2 ? 3 : 2,
      'Serviços sem responsável',
      `${ownerless.map((s) => s.name).join(', ')} sem dono/responsável — é preciso formar ou atrair profissionais.`,
      'serviços sem responsável', ownerless.length, 0))
  }

  // Desemprego
  // Colonos de uma aldeia em fundação trabalham a terra/subsistência:
  // sem serviço ainda não é desemprego, é a aldeia a nascer.
  const unemployed = adults.filter((r) => !r.workplaceServiceId && !r.isClergy
    && !/^colon[oa]$/i.test(r.profession))
  if (adults.length >= 6 && unemployed.length / adults.length >= 0.25) {
    out.push(draft('desemprego', unemployed.length / adults.length >= 0.4 ? 3 : 2,
      'Desemprego elevado',
      `${unemployed.length} de ${adults.length} adultos sem trabalho (${Math.round((unemployed.length / adults.length) * 100)}%). Novos serviços ou obras criariam emprego.`,
      'adultos sem trabalho %', (unemployed.length / adults.length) * 100, 25))
  } else if (seeking.length >= 2) {
    out.push(draft('desemprego', 1, 'Formados à procura de colocação',
      `${seeking.length} habitantes formados aguardam colocação na sua área.`,
      'à procura de colocação', seeking.length, 2))
  }

  // Serviços essenciais em falta (consoante a demografia/procura)
  const has = (id: string) => state.services.some((s) => s.id === id && !s.permanentlyClosed)
  if (elderly.length >= 3 && !has('srv_farmacia')) {
    out.push(draft('servico_em_falta', 2, 'Falta uma farmácia',
      `${elderly.length} habitantes com 65+ anos e nenhuma farmácia na aldeia — têm de sair da aldeia para buscar medicamentos.`,
      'habitantes 65+', elderly.length, 3, '_farmacia'))
  }
  if (littleOnes.length >= 3 && !has('srv_creche')) {
    out.push(draft('servico_em_falta', 1, 'Falta uma creche',
      `${littleOnes.length} crianças pequenas e nenhuma creche — os pais desdobram-se.`,
      'crianças <6', littleOnes.length, 3, '_creche'))
  }
  const hasBasics = has('srv_agua') && has('srv_luz') && has('srv_saude')
  if (!hasVisitorAccess(state) && (hasBasics || living.length >= 8)) {
    out.push(draft('servico_em_falta', living.length >= 10 ? 3 : 2,
      'Aldeia sem acessos exteriores',
      `${state.villageName} não tem estrada/autocarro, estação de comboio nem cais — está isolada, sem visitantes nem trocas comerciais no Entreposto.`,
      'acessos exteriores', 0, 1, '_acesso_exterior'))
  }

  // Serviços sobrelotados / filas (clientes de hoje por funcionário)
  for (const s of state.services) {
    if (s.permanentlyClosed || !s.isOpen) continue
    const staff = 1 + s.employeeIds.length
    const customers = s.todayCustomerIds.length
    if (customers >= 10 && customers / staff >= 8) {
      out.push(draft('filas', customers / staff >= 12 ? 2 : 1,
        `Filas em ${s.name}`,
        `${customers} clientes hoje para ${staff} pessoa(s) ao balcão — esperas longas e clientes a desistir.`,
        'clientes por funcionário', customers / staff, 8, `_${s.id}`))
    }
  }
  const escola = state.services.find((s) => s.type === 'escola' && !s.permanentlyClosed)
  if (escola && children.length >= 8) {
    out.push(draft('servico_sobrelotado', children.length >= 12 ? 2 : 1,
      'Escola sobrelotada',
      `${children.length} crianças para uma só escola/professor — turmas grandes demais.`,
      'crianças na escola', children.length, 8))
  }

  // Envelhecimento
  if (living.length >= 10) {
    const share = elderly.length / living.length
    const young = living.filter((r) => r.age < 30).length
    if (share >= 0.35 || (share >= 0.25 && young <= 2)) {
      out.push(draft('envelhecimento', share >= 0.45 ? 3 : 2,
        'Aldeia a envelhecer',
        `${Math.round(share * 100)}% dos habitantes têm 65+ anos e só ${young} têm menos de 30. Sem jovens nem famílias novas, os serviços ficam sem sucessores.`,
        'habitantes 65+ %', share * 100, 35))
    }
  }

  return out.sort((a, b) => b.severity - a.severity)
}

const COMPLAINTS: Partial<Record<VillageProblemKind, string>> = {
  alojamento: 'Recebemos turistas mas não temos onde os deitar. A Junta tem de tratar do alojamento!',
  habitacao: 'As casas estão cheias — os jovens casais não têm onde morar cá.',
  vagas_profissionais: 'Há serviços sem ninguém ao leme. Formem gente ou tragam profissionais!',
  servico_em_falta: 'Falta-nos um serviço essencial e ninguém faz nada…',
  servico_sobrelotado: 'A escola está a rebentar pelas costuras.',
  filas: 'Filas e mais filas — assim não dá para viver.',
  desemprego: 'Há gente capaz sem trabalho na aldeia. Criem emprego!',
  envelhecimento: 'Estamos a ficar uma aldeia de velhos. Precisamos de famílias jovens!',
}

/** Atualiza os indicadores (diário): novos problemas geram queixa pública;
 *  problemas resolvidos ficam registados. Devolve os problemas ativos. */
export function stepVillageProblems(state: WorldState, newDay: boolean): VillageProblem[] {
  // Monitorização diária chega: correr a deteção a cada hora pesava nas simulações longas.
  if (!newDay && state.villageProblems) return state.villageProblems
  const detected = detectVillageProblems(state)
  const previous = state.villageProblems ?? []
  const now = state.clock.totalTicks
  const active: VillageProblem[] = detected.map((d) => {
    const old = previous.find((p) => p.id === d.id)
    return { ...d, sinceTick: old?.sinceTick ?? now, lastSeenTick: now }
  })
  state.villageProblems = active
  if (!newDay) return active

  for (const p of active) {
    const isNew = !previous.some((x) => x.id === p.id)
    const escalated = previous.some((x) => x.id === p.id && x.severity < p.severity)
    if ((isNew && p.severity >= 2) || escalated) {
      addDiaryEntry(state, {
        category: 'governo',
        title: `Problema detetado: ${p.title}`,
        text: `${p.detail} O assunto foi registado para a Junta deliberar.`,
        locationId: 'praca',
      })
      state.recentNews.unshift(p.title)
      state.recentNews = state.recentNews.slice(0, 8)
      const complainer = pickOne(state, state.residents.filter((r) => r.alive && !r.emigrated && r.age >= 16))
      const text = COMPLAINTS[p.kind]
      if (complainer && text) {
        state.wallPosts ??= []
        state.wallPosts.unshift({
          id: `wall_prob_${now}_${p.id}`, tick: now, residentId: complainer.id,
          residentName: complainer.name, text, mood: Math.round(complainer.mood),
          likes: 4, comments: [{ residentName: 'Junta', text: 'Registado. Vai a deliberação.' }],
        })
        state.wallPosts = state.wallPosts.slice(0, 60)
      }
    }
  }
  for (const old of previous) {
    if (!active.some((p) => p.id === old.id) && old.severity >= 2) {
      addDiaryEntry(state, {
        category: 'governo',
        title: `Problema resolvido: ${old.title}`,
        text: `A pressão que a aldeia sentia («${old.title}») deixou de se verificar nos indicadores.`,
        locationId: 'praca',
      })
    }
  }
  return active
}

export interface ResidentConcern {
  id: string
  title: string
  detail: string
  severity: 1 | 2 | 3
}

/** Preocupações atuais dos habitantes, em linguagem simples para a Junta.
 *  Junta as pressões sistémicas às necessidades concretas das pessoas,
 *  sem repetir o mesmo assunto duas vezes. */
export function residentConcerns(state: WorldState): ResidentConcern[] {
  const living = state.residents.filter((r) => r.alive && !r.emigrated)
  const concerns: ResidentConcern[] = []

  // Numa aldeia em fundação, água/luz/saúde são a preocupação maior.
  if (state.villageProfile?.founding) {
    const has = (id: string) => state.services.some((s) => s.id === id && !s.permanentlyClosed)
    const missing = [
      ...(!has('srv_agua') ? ['água'] : []),
      ...(!has('srv_luz') ? ['luz'] : []),
      ...(!has('srv_saude') ? ['saúde'] : []),
    ]
    if (missing.length) {
      concerns.push({
        id: 'servicos-minimos',
        title: 'Faltam serviços mínimos',
        detail: `Ainda não há ${missing.join(', ')} na aldeia.`,
        severity: 3,
      })
    }
  }

  const sick = living.filter((r) => r.isSick)
  if (sick.length) {
    concerns.push({
      id: 'doentes',
      title: sick.length === 1 ? 'Um habitante está doente' : `${sick.length} habitantes estão doentes`,
      detail: sick.slice(0, 3).map((r) => r.firstName).join(', ') + (sick.length > 3 ? '…' : ''),
      severity: sick.some((r) => r.sicknessSeverity >= 2) || sick.length >= 3 ? 3 : 2,
    })
  }

  const hungry = living.filter((r) => r.needs.fome < 35)
  if (hungry.length) {
    concerns.push({
      id: 'fome',
      title: hungry.length === 1 ? 'Um habitante tem fome' : `${hungry.length} habitantes têm fome`,
      detail: 'Precisam de comida acessível na aldeia.',
      severity: hungry.some((r) => r.needs.fome < 18) ? 3 : 2,
    })
  }

  const struggling = living.filter((r) => r.age >= 18 && (r.money < 100 || r.needs.dinheiro < 25))
  if (struggling.length) {
    concerns.push({
      id: 'dinheiro',
      title: struggling.length === 1 ? 'Um habitante está sem dinheiro' : `${struggling.length} habitantes estão sem dinheiro`,
      detail: 'O orçamento de casa está muito apertado.',
      severity: struggling.some((r) => r.money < 25) ? 3 : 2,
    })
  }

  const unhappy = living.filter((r) => r.mood < -20)
  if (unhappy.length >= 2) {
    concerns.push({
      id: 'animo',
      title: `${unhappy.length} habitantes andam em baixo`,
      detail: 'O ânimo geral precisa de atenção.',
      severity: unhappy.some((r) => r.mood < -50) ? 2 : 1,
    })
  }

  // Pressões da aldeia já detetadas (habitação, emprego, filas…).
  for (const p of detectVillageProblems(state)) {
    concerns.push({ id: p.id, title: p.title, detail: p.detail, severity: p.severity })
  }

  const seen = new Set<string>()
  return concerns
    .filter((c) => (seen.has(c.title) ? false : (seen.add(c.title), true)))
    .sort((a, b) => b.severity - a.severity)
    .slice(0, 5)
}

export function topVillageProblem(state: WorldState, kind?: VillageProblemKind): VillageProblem | null {
  const list = state.villageProblems ?? detectVillageProblems(state).map((d) => ({ ...d, sinceTick: state.clock.totalTicks, lastSeenTick: state.clock.totalTicks }))
  return list.find((p) => !kind || p.kind === kind) ?? null
}
