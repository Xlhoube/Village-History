// Arranque guiado da fundação: o início não pode ser só esperar.
// Objetivo visível «serviços mínimos em 7 dias» (água, luz, saúde)
// com barra de progresso, decisão da Junta todos os dias nos
// primeiros 14 dias e eventos pequenos de escolha A/B quando não há
// pedido de construção — cada escolha tem consequência real e fica
// no diário. Cumprir o objetivo a tempo rende o prémio do subsídio
// legislativo; a recompensa no mapa já existe (fonte corre com água,
// candeeiros/janelas acendem com luz, posto de saúde nasce).
import type { DecisionCard, Resident, WorldState } from '../types/simulation'
import { addDiaryEntry } from './diary'
import { foundingInfrastructure, isFoundingVillage } from './founding'
import {
  ensureGovernment, LEGISLATIVE_OBJECTIVE_BONUS, payLegislativeSubsidy,
} from './government'
import { shiftMood } from '../agents/personality'
import { buildPathNetwork, COMMUNITY_GARDEN_ID, ensureCommunityGardenLocation } from '../world/locations'
import { eur } from '../format'
import { triggerEvent } from './events'

export const EARLY_OBJECTIVE_DAYS = 7
export const EARLY_WINDOW_DAYS = 14

export interface EarlyObjectiveView {
  active: boolean
  completed: boolean
  onTime: boolean
  done: number
  total: 3
  water: boolean
  power: boolean
  health: boolean
  missing: string[]
  daysLeft: number
  ageDays: number
  bonus: number
  bonusPaid: boolean
  nextStep: string
}

/** Inicializa (ou migra) o arranque guiado. Aldeias de colonos
 *  antigas, ainda sem serviços mínimos, ganham o objetivo a partir
 *  da atualização — sem prémio retroativo se já estiver completo. */
export function ensureEarlyGame(state: WorldState): void {
  const founding = state.villageProfile?.founding
  if (!founding) return
  if (founding.startedTick === undefined) {
    founding.startedTick = state.clock.totalTicks
    founding.objectiveDeadlineTick = state.clock.totalTicks + EARLY_OBJECTIVE_DAYS * 24
    founding.earlyChoiceIndex ??= 0
    const infra = foundingInfrastructure(state)
    if (!infra.missing.length) {
      founding.objectiveCompletedTick = state.clock.totalTicks
      founding.objectiveBonusPaid = true // já estava feito: sem prémio retroativo
    }
  }
  founding.objectiveDeadlineTick ??= founding.startedTick + EARLY_OBJECTIVE_DAYS * 24
  founding.earlyChoiceIndex ??= 0
  // Saves antigos: quem já pagou a horta (opção A) antes de ela ter
  // estado próprio recupera-a do diário — não volta a pagar nada.
  if (!founding.communityGarden) {
    const born = state.diary.find((d) =>
      d.text.includes('horta comunitária nasceu')
      || (d.title.includes('Horta comunitária') && d.title.includes('opção A')))
    if (born) {
      founding.communityGarden = { sinceTick: born.tick, harvests: 0, foodKg: 0 }
    }
  }
  // Lote próprio afastado da aldeia: quem já a tinha pago (desenhada
  // em cima da praça) ganha o talhão fora do casario, com caminho.
  if (founding.communityGarden
    && ensureCommunityGardenLocation(state.locations, state.villageProfile?.layoutSeed)) {
    state.edges = buildPathNetwork(
      state.locations,
      state.config.biome ?? state.villageProfile?.biome ?? 'costa',
      state.edges,
    )
  }
}

/** A aldeia tem horta comunitária? (estado próprio ou, em saves
 *  antigos ainda não migrados, o registo no diário) */
export function hasCommunityGarden(state: WorldState): boolean {
  if (state.villageProfile?.founding?.communityGarden) return true
  return state.diary.some((d) =>
    d.text.includes('horta comunitária nasceu')
    || (d.title.includes('Horta comunitária') && d.title.includes('opção A')))
}

export interface GardenHarvest { foodKg: number; perResident: number; residents: number }

/** Colheita diária da horta comunitária: retribui em alimento.
 *  Produz legumes conforme a estação e o tempo, distribuídos pelos
 *  habitantes (quem tem mais fome recebe mais); o excedente entra
 *  no stock do mercado, se já existir. Diário na 1.ª colheita e
 *  depois uma vez por semana, para não inundar a crónica. */
export function stepCommunityGarden(state: WorldState, newDay: boolean): GardenHarvest | null {
  if (!newDay) return null
  ensureEarlyGame(state)
  const garden = state.villageProfile?.founding?.communityGarden
  if (!garden) return null
  if (garden.lastHarvestTick !== undefined
    && state.clock.totalTicks - garden.lastHarvestTick < 20) return null
  const people = living(state)
  if (!people.length) return null
  const seasonFactor = { primavera: 1.2, verao: 1.3, outono: 1, inverno: 0.55 }[state.clock.season]
  const weatherFactor = state.weather.condition === 'temporal' ? 0.4
    : state.weather.condition === 'chuva' ? 0.85
    : state.weather.condition === 'sol' ? 1.1 : 1
  const factor = seasonFactor * weatherFactor
  // Horta de tamanho fixo: alimenta bem uma aldeia pequena e continua
  // a ajudar quando ela cresce, sem substituir padaria/mercado.
  const foodKg = Math.round(Math.min(28, 6 + people.length * 0.9) * factor * 10) / 10
  const perResident = Math.max(2, Math.min(9, (44 * factor) / people.length))
  for (const r of people) {
    clampNeed(r, 'fome', perResident + (r.needs.fome < 35 ? 3 : 0))
  }
  // Excedente para o mercado: legumes da horta no stock, sem custo.
  const mercado = state.services.find((sv) => sv.type === 'mercado' && !sv.permanentlyClosed)
  if (mercado) {
    const item = mercado.stock.legumes ??= {
      id: 'legumes', name: 'Legumes da Horta (kg)', quantity: 0,
      maxQuantity: 60, unitPrice: 3.5, restockCost: 0.4,
    }
    item.quantity = Math.min(item.maxQuantity, item.quantity + Math.round(foodKg * 0.35))
  }
  garden.lastHarvestTick = state.clock.totalTicks
  garden.harvests += 1
  garden.foodKg = Math.round((garden.foodKg + foodKg) * 10) / 10
  if (garden.harvests === 1 || garden.harvests % 7 === 0) {
    addDiaryEntry(state, {
      category: 'governo',
      title: '🥕 Colheita da horta comunitária',
      text: `A horta, no seu lote afastado da aldeia, deu ${foodKg.toLocaleString('pt-PT')} kg de legumes, `
        + `distribuídos pelos ${people.length} habitantes${mercado ? ' e com excedente para o mercado' : ''}. `
        + `Desde que foi semeada já retribuiu ${garden.foodKg.toLocaleString('pt-PT')} kg de alimento à aldeia.`,
      locationId: COMMUNITY_GARDEN_ID,
    })
  }
  return { foodKg, perResident, residents: people.length }
}

export function earlyAgeDays(state: WorldState): number {
  const founding = state.villageProfile?.founding
  if (!founding) return Infinity
  ensureEarlyGame(state)
  return Math.max(0, Math.floor((state.clock.totalTicks - (founding.startedTick ?? state.clock.totalTicks)) / 24))
}

/** Janela do arranque guiado: primeiros 14 dias da fundação. */
export function isEarlyGame(state: WorldState): boolean {
  return isFoundingVillage(state) && earlyAgeDays(state) < EARLY_WINDOW_DAYS
}

export function earlyObjectiveView(state: WorldState): EarlyObjectiveView | null {
  if (!isFoundingVillage(state)) return null
  ensureEarlyGame(state)
  const founding = state.villageProfile!.founding!
  const infra = foundingInfrastructure(state)
  const done = [infra.water, infra.power, infra.health].filter(Boolean).length
  const completed = done === 3
  const deadline = founding.objectiveDeadlineTick ?? state.clock.totalTicks
  const daysLeft = Math.ceil((deadline - state.clock.totalTicks) / 24)
  const ageDays = earlyAgeDays(state)
  const nextMissing = !infra.water ? 'Rede de Água' : !infra.power ? 'Rede de Eletricidade' : !infra.health ? 'Posto de Saúde' : null
  return {
    // Cartão visível durante a janela inicial, ou enquanto o objetivo
    // estiver por cumprir (mesmo atrasado, continua a prender).
    active: ageDays < EARLY_WINDOW_DAYS || !completed,
    completed,
    onTime: completed && (founding.objectiveCompletedTick ?? state.clock.totalTicks) <= deadline,
    done, total: 3,
    water: infra.water, power: infra.power, health: infra.health,
    missing: infra.missing,
    daysLeft, ageDays,
    bonus: LEGISLATIVE_OBJECTIVE_BONUS,
    bonusPaid: Boolean(founding.objectiveBonusPaid),
    nextStep: completed
      ? 'Serviços mínimos completos — agora mercado, padaria e casas novas, um pedido por dia.'
      : state.pendingDecision
        ? `Decide o pedido à Junta: «${state.pendingDecision.title}».`
        : `Próximo passo: aprovar ${nextMissing} quando o pedido chegar à Junta (um por dia).`,
  }
}

/** Verifica a conclusão do objetivo; paga o prémio legislativo uma
 *  única vez, só se os três serviços nascerem dentro dos 7 dias. */
export function checkEarlyObjective(state: WorldState): boolean {
  if (!isFoundingVillage(state)) return false
  ensureEarlyGame(state)
  const founding = state.villageProfile!.founding!
  if (founding.objectiveCompletedTick !== undefined) return false
  const infra = foundingInfrastructure(state)
  if (infra.missing.length) return false
  founding.objectiveCompletedTick = state.clock.totalTicks
  const onTime = state.clock.totalTicks <= (founding.objectiveDeadlineTick ?? Infinity)
  let bonusText = ''
  if (onTime && !founding.objectiveBonusPaid) {
    founding.objectiveBonusPaid = true
    const paid = payLegislativeSubsidy(
      state, LEGISLATIVE_OBJECTIVE_BONUS,
      'Subsídio legislativo — prémio serviços mínimos em 7 dias',
    )
    ensureGovernment(state).legislativeSubsidy!.objectiveBonus = paid
    bonusText = paid > 0
      ? ` O Governo pagou o prémio do subsídio legislativo: +${eur(paid)} no orçamento da Junta.`
      : ''
  }
  for (const r of state.residents) if (r.alive && !r.emigrated) shiftMood(r, 6)
  addDiaryEntry(state, {
    category: 'governo',
    title: onTime ? '🎯 Objetivo cumprido: serviços mínimos em 7 dias' : 'Serviços mínimos completos',
    text: `Água a correr na fonte, luz nos candeeiros e posto de saúde aberto em ${state.villageName}.${bonusText} A aldeia já tem o essencial — agora é crescer.`,
    locationId: 'praca',
    isMilestone: true,
  })
  return true
}

interface EarlyChoiceDef {
  id: string
  title: string
  body: (village: string) => string
  optionA: string
  optionB: string
  costA: number
  costB: number
  consequenceA: string
  consequenceB: string
  apply: (state: WorldState, choseA: boolean) => string
}

const living = (state: WorldState) => state.residents.filter((r) => r.alive && !r.emigrated)
const clampNeed = (r: Resident, key: keyof Resident['needs'], delta: number) => {
  r.needs[key] = Math.max(0, Math.min(100, r.needs[key] + delta))
}
const allMood = (state: WorldState, delta: number) => {
  for (const r of living(state)) shiftMood(r, delta)
}

export const EARLY_CHOICES: EarlyChoiceDef[] = [
  {
    id: 'inspecao_tecnica',
    title: 'Visita do técnico da câmara',
    body: (v) => `Um técnico da câmara pode inspecionar o terreno e as ligações futuras de ${v}, ou os colonos tratam disso em mutirão.`,
    optionA: 'A — Pagar a inspeção', optionB: 'B — Mutirão dos colonos',
    costA: 60, costB: 0,
    consequenceA: 'Relatório técnico na mão: ânimo e propósito sobem, e o próximo serviço nasce sem surpresas.',
    consequenceB: 'Grátis e com espírito de equipa, mas cansa: energia desce um pouco.',
    apply: (state, a) => {
      if (a) { allMood(state, 4); for (const r of living(state)) clampNeed(r, 'proposito', 5); return 'A inspeção correu bem e o relatório ficou na Junta.' }
      allMood(state, 2); for (const r of living(state)) clampNeed(r, 'energia', -4)
      return 'Os colonos fizeram a inspeção em mutirão, entre risos e cansaço.'
    },
  },
  {
    id: 'horta_comunitaria',
    title: 'Horta comunitária fora da aldeia',
    body: (v) => `Há um talhão livre afastado de ${v}, fora do casario. Comprar sementes e ferramentas para a horta comum, ou cada família cultiva o seu quintal?`,
    optionA: 'A — Semear a horta comum', optionB: 'B — Cada um no seu quintal',
    costA: 50, costB: 0,
    consequenceA: 'Nasce a horta no seu lote afastado da aldeia (visível no mapa, com caminho até lá) e passa a dar legumes todos os dias: a fome alivia.',
    consequenceB: 'Sem custo; cada casa desenrasca-se, com menos partilha.',
    apply: (state, a) => {
      for (const r of living(state)) clampNeed(r, 'fome', a ? 8 : 3)
      allMood(state, a ? 4 : 1)
      if (a) {
        const founding = state.villageProfile?.founding
        if (founding && !founding.communityGarden) {
          founding.communityGarden = {
            sinceTick: state.clock.totalTicks, harvests: 0, foodKg: 0,
          }
        }
        if (ensureCommunityGardenLocation(state.locations, state.villageProfile?.layoutSeed)) {
          state.edges = buildPathNetwork(
            state.locations,
            state.config.biome ?? state.villageProfile?.biome ?? 'costa',
            state.edges,
          )
        }
        return 'A horta comunitária nasceu num lote próprio afastado da aldeia — vê-se no mapa, com caminho até lá, e dá legumes todos os dias aos habitantes.'
      }
      return 'Cada família tratou do seu quintal.'
    },
  },
  {
    id: 'caminho_terra',
    title: 'Caminho de terra esburacado',
    body: (v) => `O caminho de entrada de ${v} está esburacado e atrasa quem chega. Reparar já ou abrir um desvio provisório?`,
    optionA: 'A — Reparar o caminho', optionB: 'B — Desvio provisório',
    costA: 90, costB: 0,
    consequenceA: 'Entrada digna para colonos e visitantes; ânimo sobe.',
    consequenceB: 'Grátis, mas o desvio cansa e a aldeia resmunga.',
    apply: (state, a) => {
      if (a) { allMood(state, 4); return 'O caminho de entrada foi reparado e alisado.' }
      allMood(state, -1); for (const r of living(state)) clampNeed(r, 'energia', -3)
      return 'Abriu-se um desvio provisório, aos solavancos.'
    },
  },
  {
    id: 'acolher_colonos',
    title: 'Mais uma família quer vir',
    body: (v) => `Uma família de fora ouviu falar de ${v} e quer juntar-se aos colonos. Apoiar a chegada ou esperar por mais casas?`,
    optionA: 'A — Apoiar a chegada', optionB: 'B — Esperar por casas',
    costA: 70, costB: 0,
    consequenceA: 'A próxima família chega já amanhã, se houver casa com lugar.',
    consequenceB: 'Sem custo; a família espera e a aldeia cresce ao ritmo das casas.',
    apply: (state, a) => {
      const founding = state.villageProfile?.founding
      if (a && founding) {
        founding.nextArrivalTick = Math.min(founding.nextArrivalTick, state.clock.totalTicks + 24)
        allMood(state, 3)
        return 'A Junta apoiou a chegada: a família vem a caminho.'
      }
      allMood(state, -1)
      return 'A família ficou a aguardar que haja mais casas.'
    },
  },
  {
    id: 'festa_praca',
    title: 'Primeira festa na praça',
    body: (v) => `Os colonos querem marcar o arranque de ${v} com uma festa na praça. Apoio da Junta ou serão simples, cada um traz o seu?`,
    optionA: 'A — Festa apoiada pela Junta', optionB: 'B — Serão simples',
    costA: 100, costB: 0,
    consequenceA: 'Música, bancas e ânimo em alta para toda a aldeia.',
    consequenceB: 'Convívio na mesma, sem gastar orçamento.',
    apply: (state, a) => {
      // Festa a sério, não só ânimo: evento ativo enfeita a praça no
      // mapa, toca som de festa e puxa os habitantes para lá.
      const ev = triggerEvent(state, 'festa')
      for (const r of living(state)) clampNeed(r, 'socializacao', a ? 8 : 5)
      if (!ev || /adiad/i.test(ev.title)) {
        return 'O temporal obrigou a adiar a primeira festa da praça.'
      }
      return a ? 'A praça encheu-se para a primeira festa da aldeia — bandeirinhas, bancas e toda a gente a festejar.' : 'Houve serão na praça, cada um com o seu farnel — bandeirinhas e convívio até tarde.'
    },
  },
  {
    id: 'biblioteca_movel',
    title: 'Biblioteca móvel à porta',
    body: (v) => `A biblioteca móvel do concelho pode passar por ${v} esta semana, mediante uma comparticipação. Ou contam-se histórias na praça?`,
    optionA: 'A — Trazer a biblioteca móvel', optionB: 'B — Histórias na praça',
    costA: 40, costB: 0,
    consequenceA: 'Livros novos e propósito renovado, sobretudo para os mais novos.',
    consequenceB: 'Grátis: os mais velhos contam como era dantes.',
    apply: (state, a) => {
      for (const r of living(state)) clampNeed(r, 'proposito', a ? 6 : 3)
      allMood(state, a ? 4 : 2)
      return a ? 'A biblioteca móvel estacionou na praça e houve fila.' : 'A noite foi de histórias contadas na praça.'
    },
  },
  {
    id: 'banca_semanal',
    title: 'Banca semanal de um feirante',
    body: (v) => `Um feirante quer montar banca semanal em ${v} enquanto não há mercado. Licenciar com apoio ou deixar as trocas entre vizinhos?`,
    optionA: 'A — Licenciar a banca', optionB: 'B — Trocas entre vizinhos',
    costA: 60, costB: 0,
    consequenceA: 'Mantimentos sem sair da aldeia e algum dinheiro a circular.',
    consequenceB: 'Sem custo; trocas informais entre casas.',
    apply: (state, a) => {
      for (const r of living(state)) {
        if (r.age >= 18) r.money = Math.round((r.money + (a ? 10 : 4)) * 100) / 100
        clampNeed(r, 'fome', a ? 4 : 2)
      }
      allMood(state, a ? 3 : 1)
      return a ? 'A banca semanal do feirante abriu na praça.' : 'As trocas entre vizinhos trataram do essencial.'
    },
  },
  {
    id: 'mutirao_limpeza',
    title: 'Mutirão de limpeza e flores',
    body: (v) => `A praça de ${v} pede uma limpeza e canteiros novos. Comprar plantas e material, ou só limpar com o que há?`,
    optionA: 'A — Canteiros novos', optionB: 'B — Só limpar',
    costA: 45, costB: 0,
    consequenceA: 'Praça florida: a aldeia parece logo outra.',
    consequenceB: 'Grátis e arrumado, sem flores novas.',
    apply: (state, a) => {
      allMood(state, a ? 5 : 2)
      for (const r of living(state)) clampNeed(r, 'proposito', a ? 4 : 2)
      return a ? 'A praça ganhou canteiros floridos e bancos limpos.' : 'A praça ficou limpa e arrumada.'
    },
  },
]

/** Próximo evento A/B do arranque, ou null fora da janela/sem eventos. */
export function nextEarlyChoiceCard(state: WorldState, requester: Resident): DecisionCard | null {
  if (!isEarlyGame(state)) return null
  const founding = state.villageProfile!.founding!
  const idx = founding.earlyChoiceIndex ?? 0
  const def = EARLY_CHOICES[idx]
  if (!def) return null
  // Um evento A/B a aguardar não se duplica com outro igual.
  const gov = ensureGovernment(state)
  if ((gov.requests ?? []).some((r) => r.kind === 'evento_inicial'
    && (r.status === 'aguardar' || r.status === 'por_aprovar'))) return null
  founding.lastEarlyChoiceTick = state.clock.totalTicks
  return {
    id: `early_${def.id}_${state.clock.totalTicks}`,
    tick: state.clock.totalTicks,
    expiresTick: state.clock.totalTicks + 24 * 2,
    kind: 'evento_inicial',
    earlyEventId: def.id,
    targetId: requester.id,
    requesterId: requester.id,
    requesterName: requester.name,
    budgetCost: def.costA,
    rejectBudgetCost: def.costB,
    cost: 1,
    title: def.title,
    body: `${def.body(state.villageName)} Escolhe A ou B — as duas opções são válidas, com consequências diferentes.`,
    approveLabel: def.optionA,
    rejectLabel: def.optionB,
    consequence: def.consequenceA,
    rejectConsequence: def.consequenceB,
    facts: [
      `Opção A custa ${eur(def.costA)} do orçamento da Junta (saldo: ${eur(gov.budget)}).`,
      `Opção B custa ${eur(def.costB)}.`,
      `Arranque guiado: dia ${earlyAgeDays(state) + 1} de ${EARLY_WINDOW_DAYS} — uma decisão por dia.`,
    ],
  }
}

/** Aplica a escolha A/B e avança para o próximo evento. Devolve a
 *  frase do resultado para o diário/mensagem. */
export function applyEarlyChoice(state: WorldState, card: DecisionCard, choseA: boolean): string {
  const def = EARLY_CHOICES.find((d) => d.id === card.earlyEventId)
  const founding = state.villageProfile?.founding
  if (founding && def) {
    const idx = EARLY_CHOICES.indexOf(def)
    founding.earlyChoiceIndex = Math.max(founding.earlyChoiceIndex ?? 0, idx + 1)
  }
  if (!def) return 'A Junta deliberou o assunto do arranque.'
  return def.apply(state, choseA)
}
