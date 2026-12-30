// Orquestrador mestre da simulação "Aldeia Viva" (v2)
// Inclui catch-up offline, resumos diários, jornal semanal, decaimento natural de amizades e Governo Local.

import type { AwaySummary, SimulationConfig, VillageSetup, WorldState } from '../types/simulation'
import { buildSetupConfig, createVillageProfile, demonymOf } from './biomes'
import { createInitialResidents } from '../agents/initialResidents'
import { stepDialogues } from '../agents/dialogue'
import { addMemory, ensureReflections, reflectWeekly } from '../agents/memory'
import { decayRelationships } from '../agents/relationships'
import { decideNextAction, updateNeeds } from '../agents/utility'
import { buildPathNetwork, createInitialLocations, ensureCemeteryLocation, ensureJuntaLocation, layoutFingerprint } from '../world/locations'
import { generateNeighborVillages, uniqueLayoutSeed } from './neighbors'
import { createInitialServices } from '../world/services'
import { advanceClock, createInitialClock } from './clock'
import {
  DEFAULT_VILLAGE_NAME,
  MAP_HEIGHT,
  MAP_WIDTH,
  normalizeLegacyTimeState,
  normalizeSimulationConfig,
  REAL_MS_PER_SIMULATED_HOUR,
  WORLD_SCHEMA_VERSION,
} from './config'
import { ensureGovernment, LEGISLATIVE_SUBSIDY_FOUNDING_GRANT, recordFoundingLegislativeSubsidy } from './government'
import { addDiaryEntry } from './diary'
import { stepEconomy } from './economy'
import { stepStaffing } from './staffing'
import { stepEvents } from './events'
import { ensureAutoEntreposto, stepEvolution } from './evolution'
import { maxResidentNumber, stepLifecycle } from './lifecycle'
import { createSeed } from './prng'
import { generateDailySummary, generateWeeklyNewspaper } from './summaries'
import { stepVisitors } from './visitors'
import { ensureWallPosts, stepWall } from './wall'
import { stepDecisions } from './decisions'
import { stepVillageProblems } from './problems'
import { backfillAchievements, stepAchievements } from './achievements'
import { stepLottery } from './lottery'
import { stepSocial } from './social'
import { createInitialWeather, stepWeather } from './weather'
import { ensureBillboards, stepBillboards } from './billboards'
import { ensureEducation, stepEducation } from './education'
import { stepInterVillage } from './interactions'
import { stepFounding } from './founding'
import { stepCommunityGarden } from './earlyGame'
import { ensureResidentArrivals } from './arrivals'
import { ensureFoundedYear, generationForTicks, ordinalGeneration } from './generations'

/** Cria o estado inicial completo (determinístico pela semente) */
export function createInitialWorld(
  customConfig: Partial<SimulationConfig> = {},
  seed = 20250501,
  referenceDate?: Date,
  villageName = DEFAULT_VILLAGE_NAME,
  setup?: VillageSetup
): WorldState {
  const config = normalizeSimulationConfig({
    ...(setup ? buildSetupConfig(setup.biome) : {}),
    ...customConfig,
    ...(setup ? { biome: setup.biome } : {}),
  })
  const clock = createInitialClock(referenceDate)
  const weather = createInitialWeather(clock)
  // Layout procedural único: seed da aldeia+bioma, nunca igual às
  // vizinhas nem a fingerprints conhecidos (multi-aldeia futuro).
  const biome = config.biome ?? 'costa'
  const known = [
    ...(setup?.knownLayoutFingerprints ?? []),
    ...generateNeighborVillages().map((n) => n.layoutFingerprint),
  ]
  const { layoutSeed, fingerprint } = setup
    ? uniqueLayoutSeed(seed ^ (biome.length * 2654435761), biome, known)
    : { layoutSeed: undefined as number | undefined, fingerprint: '' }
  const all = createInitialLocations(layoutSeed, biome)
  // Fundação por colonos (só aldeias novas via setup): praça/centro,
  // 2 casas, o cemitério (lote reservado) e o edifício da Junta a
  // fechar a avenida central (sede do Governo, não é serviço), sem
  // serviços — o resto nasce por necessidade. Sem setup
  // (aldeia clássica/testes/saves) fica tudo como sempre esteve.
  const foundingIds = ['praca', 'casa_1', 'casa_2', 'cemiterio', 'junta']
  const locations = setup ? all.locations.filter((l) => foundingIds.includes(l.id)) : all.locations
  if (setup) { ensureCemeteryLocation(locations, layoutSeed); ensureJuntaLocation(locations, layoutSeed) }
  const edges = setup ? buildPathNetwork(locations, biome) : all.edges
  const everyone = createInitialResidents(all.locations, clock.year, 14)
  const colonistAges: Record<string, number> = { res_1: 31, res_2: 29, res_4: 34, res_5: 32 }
  const residents = setup
    ? everyone.filter((r) => r.id in colonistAges).map((r) => {
        r.age = colonistAges[r.id]; r.birthYear = clock.year - r.age
        r.homeId = r.id === 'res_1' || r.id === 'res_2' ? 'casa_1' : 'casa_2'
        r.locationId = r.homeId; r.targetLocationId = r.homeId
        r.workplaceServiceId = null; r.money = 900
        r.profession = r.gender === 'F' ? 'Colona' : 'Colono'
        r.lifeGoal = `Fundar ${villageName} e vê-la crescer`
        r.childIds = []; r.parentIds = []
        return r
      })
    : createInitialResidents(locations, clock.year, 14)
  if (setup) {
    for (const loc of locations) {
      if (loc.type === 'casa') loc.residentIds = residents.filter((r) => r.homeId === loc.id).map((r) => r.id)
    }
    // Os colonos nascem dos residentes clássicos filtrados: sem podar,
    // traziam relações para pessoas que não vieram fundar a aldeia.
    const colonistIds = new Set(residents.map((r) => r.id))
    for (const r of residents) {
      for (const targetId of Object.keys(r.relationships)) {
        if (!colonistIds.has(targetId)) delete r.relationships[targetId]
      }
    }
  }
  const services = setup ? [] : createInitialServices(residents, biome)
  // Aldeia clássica já nasce a funcionar: fatura/financiamento de hoje
  // contam como feitos; o ciclo diário arranca amanhã. Serviços abertos
  // depois (fundação) faturam logo ao abrir.
  for (const svc of services) {
    if (svc.type === 'agua' || svc.type === 'luz') { svc.utilityBilledMonthKey = `${clock.year}-${clock.month}`; svc.utilityBilledDayKey = `${clock.year}-${clock.month}-${clock.day}` }
    if (svc.id === 'srv_saude' || svc.id === 'srv_escola') { svc.publicFundedMonthKey = `${clock.year}-${clock.month}`; svc.publicFundedDayKey = `${clock.year}-${clock.month}-${clock.day}` }
  }
  const nowMs = Date.now()
  if (setup) {
    residents.forEach((r, i) => {
      const o = setup.residentOverrides?.[i]
      if (o?.firstName?.trim()) { r.firstName = o.firstName.trim(); r.name = `${r.firstName} ${r.lastName}` }
      if (o?.temperament) r.temperament = o.temperament
      if (o?.personality) {
        const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)))
        r.personality = {
          abertura: clamp(o.personality.abertura),
          conscienciosidade: clamp(o.personality.conscienciosidade),
          extroversao: clamp(o.personality.extroversao),
          amabilidade: clamp(o.personality.amabilidade),
          neuroticismo: clamp(o.personality.neuroticismo),
        }
      }
    })
  }

  const state: WorldState = {
    version: WORLD_SCHEMA_VERSION,
    villageName,
    seed,
    rngState: createSeed(seed),
    config,
    lastRealTimestampMs: nowMs,
    clock,
    weather,
    mapWidth: MAP_WIDTH,
    mapHeight: MAP_HEIGHT,
    locations,
    edges,
    services,
    residents,
    visitors: [],
    activeDialogues: [],
    dialogueMemory: { recentFragments: [], recentTopics: [] },
    rumors: [],
    activeEvents: [],
    diary: [],
    dailySummaries: [],
    newspapers: [],
    photos: [],
    destiny: {
      points: 2,
      maxPoints: 3,
      lastRegenRealMs: nowMs,
      cooldownUntilRealMs: 0,
      totalInterventions: 0,
    },
    statsHistory: [],
    juntaPresidentId: null,
    counters: {
      diary: 0,
      memory: 0,
      dialogue: 0,
      rumor: 0,
      event: 0,
      // Contadores = maior id existente, nunca a contagem: fundação tem
      // res_1,res_2,res_4,res_5 (4 pessoas, maior id 5) e casa_1/casa_2.
      house: locations.reduce((max, l) => {
        const m = /^casa_(\d+)$/.exec(l.id)
        return m ? Math.max(max, Number(m[1])) : max
      }, 0),
      resident: maxResidentNumber(residents),
      service: services.length,
      summary: 0,
      newspaper: 0,
      photo: 0,
      visitor: 0,
    },
    todayCashCirculation: 0,
    lastStatsDayKey: '',
    wallPosts: [], pendingDecision: null, lastDecisionTick: -9999, achievements: [], campaign: null, billboards: [],
    recentNews: [`Começa mais uma nova página na história de ${villageName}`],
    villageProfile: {
      ...createVillageProfile(villageName, biome, nowMs, setup?.demonym),
      foundedYear: clock.year,
      layoutSeed, layoutFingerprint: fingerprint || layoutFingerprint(locations),
      ...(setup ? { founding: {
        nextArrivalTick: clock.totalTicks + 24 * 2, arrivals: 0, earlyEvents: 0,
        startedTick: clock.totalTicks,
        objectiveDeadlineTick: clock.totalTicks + 24 * 7,
        earlyChoiceIndex: 0,
      } } : {}),
    },
  }

  const ze = state.residents.find((r) => r.firstName === 'Zé Manel')
  if (ze && locations.some((l) => l.id === 'pesca')) {
    addMemory(state, ze, {
      type: 'trabalho',
      summary: 'A última madrugada no mar rendeu bom robalo fresco.',
      importance: 6,
      valence: 7,
      locationId: 'pesca',
    })
  }
  const antonio = state.residents.find((r) => r.firstName === 'António')
  if (antonio && locations.some((l) => l.id === 'cafe')) {
    addMemory(state, antonio, {
      type: 'social',
      summary: 'A esplanada do Café Atlântico encheu no fim de semana passado.',
      importance: 5,
      valence: 6,
      locationId: 'cafe',
    })
  }

  addDiaryEntry(state, {
    category: 'evolucao',
    title: `Início da crónica de ${villageName}`,
    text: setup
      ? `Dois casais de colonos ${state.villageProfile?.demonym ?? ''} fundaram ${villageName}: uma praça, duas casas e nenhum serviço ainda. Objetivo dos primeiros 7 dias: água, luz e saúde — um pedido à Junta por dia e prémio do subsídio legislativo se cumprir a tempo. O orçamento inicial da Junta inclui 900€ desse subsídio; novos colonos chegam já nos primeiros dias.`
      : `Arranca a simulação autónoma do Kinvale: ${residents.length} ${state.villageProfile?.demonym ?? 'habitantes'} e ${services.length} serviços ativos.`, 
    locationId: 'praca',
    isMilestone: true,
  })

  // Fundadores/habitantes iniciais: registo de chegada desde o dia 1.
  ensureResidentArrivals(state)
  stepEconomy(state, false)
  for (const r of state.residents) {
    decideNextAction(r, state)
  }
  ensureReflections(state,24*7) // devida na 1.ª semana
  ensureWallPosts(state)
  ensureGovernment(state)
  ensureAutoEntreposto(state)
  if (setup && state.government) {
    // Orçamento inicial da Junta: 1.500€ próprios + 900€ de subsídio
    // legislativo de instalação, registado no livro de caixa.
    state.government.budget = 1500 + LEGISLATIVE_SUBSIDY_FOUNDING_GRANT
    recordFoundingLegislativeSubsidy(state)
  }
  ensureEducation(state)
  ensureBillboards(state,false)
  backfillAchievements(state)
  stepEvolution(state, true)
  generateDailySummary(state, state.clock.year, state.clock.month, state.clock.day)

  return state
}

export interface StepTickOptions {
  /** Salta geração de textos de diálogos (útil em catch-up offline longo). */
  skipDialogues?: boolean
}

/** Avança a simulação em exatamente 1 hora simulada (1 tick) */
export function stepTick(state: WorldState, opts?: StepTickOptions): void {
  const prevYear = state.clock.year
  const prevMonth = state.clock.month
  const prevDay = state.clock.day

  ensureFoundedYear(state)
  const prevGeneration = generationForTicks(state.clock.totalTicks).generation
  const { newDay, newMonth, holidayStarted, holidayPostponedNow } = advanceClock(
    state.clock,
    state.weather.isSevereStorm,
    state.weather.realSunriseHour,
    state.weather.realSunsetHour
  )

  if (newDay) {
    generateDailySummary(state, prevYear, prevMonth, prevDay)
    decayRelationships(state)
    // Domingo à meia-noite (transição de domingo para segunda) publica a Gazeta semanal
    reflectWeekly(state) // internamente semanal por residente
    const lastEd = state.newspapers[0]
    const staleNews = !lastEd || (Date.UTC(state.clock.year, state.clock.month - 1, state.clock.day) -
      Date.UTC(lastEd.year, lastEd.month - 1, lastEd.day)) > 8 * 86400000
    if (state.clock.weekday === 1 || staleNews) {
      generateWeeklyNewspaper(state)
    }
  }

  // Mudança de geração (de 25 em 25 anos da aldeia): marco na crónica.
  {
    const gen = generationForTicks(state.clock.totalTicks)
    if (gen.generation > prevGeneration) {
      addDiaryEntry(state, {
        category: 'evolucao',
        title: `Começa a ${ordinalGeneration(gen.generation)} geração de ${state.villageName}`,
        text:
          `Vinte e cinco anos depois, ${state.villageName} entra na sua ${ordinalGeneration(gen.generation)} geração ` +
          `(ano ${gen.yearsSinceFounding} desde a fundação). Os filhos dos fundadores são agora os mais velhos da terra, ` +
          `e os ${demonymOf(state)} mais novos herdam as casas, os ofícios e as histórias.`,
        locationId: 'praca',
        isMilestone: true,
      })
    }
  }

  if (holidayStarted) {
    addDiaryEntry(state, {
      category: 'evento',
      title: `Hoje celebra-se ${holidayStarted}`,
      text: state.clock.holidayPostponed
        ? `As celebrações ao ar livre de ${holidayStarted} foram adiadas devido ao temporal.`
        : `${state.villageName} veste-se a rigor: as celebrações de ${holidayStarted} são na Praça da Aldeia.`,
      locationId: 'praca',
    })
  } else if (holidayPostponedNow && state.clock.activeHoliday) {
    addDiaryEntry(state, {
      category: 'tempo',
      title: `${state.clock.activeHoliday} adiada pelo mau tempo`,
      text: `O vento e a chuva forte obrigaram a adiar os festejos exteriores de ${state.clock.activeHoliday}.`,
      locationId: 'praca',
    })
  }

  const weatherRes = stepWeather(state)
  if (weatherRes.changed && weatherRes.condition === 'temporal') {
    addDiaryEntry(state, {
      category: 'tempo',
      title: `Temporal aproximou-se de ${state.villageName}`,
      text: `O céu carregou-se sobre o Atlântico com vento de ${Math.round(state.weather.windKmh)} km/h e chuva intensa.`,
      locationId: state.locations.some((l) => l.id === 'praia') ? 'praia' : 'praca',
    })
  }

  stepVisitors(state, newDay)
  stepEvents(state, newDay)
  stepLifecycle(state, newDay, newMonth)
  stepFounding(state, newDay)
  stepCommunityGarden(state, newDay)
  stepEducation(state, newDay)
  stepEconomy(state, newDay)
  stepStaffing(state, newDay)

  for (const r of state.residents) {
    if (!r.alive || r.emigrated) continue
    updateNeeds(r, state)
    decideNextAction(r, state)
  }

  stepSocial(state,newDay)
  stepAchievements(state,newDay)
  stepLottery(state,newDay)
  stepVillageProblems(state,newDay)
  stepDecisions(state,newDay)
  stepWall(state,newDay)
  stepBillboards(state,newDay)
  stepInterVillage(state,newDay)
  if (!opts?.skipDialogues) stepDialogues(state)
  stepEvolution(state, newDay)
}

/** Avança N horas simuladas de uma só vez */
export function stepTicks(
  state: WorldState,
  count: number,
  opts?: { skipDialoguesBeforeLast?: number },
): void {
  const safeCount = Math.max(1, Math.min(24 * 365 * 5, Math.floor(count)))
  const keepLast = opts?.skipDialoguesBeforeLast
  for (let i = 0; i < safeCount; i++) {
    const skipDialogues = keepLast !== undefined && i < safeCount - keepLast
    stepTick(state, skipDialogues ? { skipDialogues: true } : undefined)
  }
}

/**
 * Catch-up offline: quando o utilizador reabre a página após estar fechada,
 * converte o tempo real decorrido em ticks simulados ao ritmo único de
 * 1 hora real = 1 dia na aldeia e gera o relatório "Enquanto estiveste fora...".
 * O resto dentro da hora simulada atual fica na âncora, por isso reabrir
 * várias vezes não faz o relógio recuar nem perder minutos.
 */
export function applyOfflineCatchUp(state: WorldState, nowMs = Date.now()): AwaySummary | null {
  ensureGovernment(state)
  ensureAutoEntreposto(state)
  // Saves antigos podem trazer pausa/velocidade: normalizar antes de
  // converter a ausência (pausado retoma dos minutos, sem salto retroativo).
  normalizeLegacyTimeState(state, nowMs)
  state.config = normalizeSimulationConfig(state.config)

  const elapsedMs = Math.max(0, nowMs - state.lastRealTimestampMs)
  const maxTicks = 24 * 365
  const ticksToRun = Math.min(maxTicks, Math.floor(elapsedMs / REAL_MS_PER_SIMULATED_HOUR))
  if (ticksToRun < 1) return null

  const startTick = state.clock.totalTicks
  stepTicks(state, ticksToRun)
  state.lastRealTimestampMs = elapsedMs > maxTicks * REAL_MS_PER_SIMULATED_HOUR
    // Ausência maior que o teto: descarta o excesso, guarda só o resto
    // dentro da hora atual para o relógio continuar coerente.
    ? nowMs - (elapsedMs % REAL_MS_PER_SIMULATED_HOUR)
    : state.lastRealTimestampMs + ticksToRun * REAL_MS_PER_SIMULATED_HOUR

  if (ticksToRun < 6) return null

  const newEntries = state.diary.filter((d) => d.tick > startTick)
  return {
    realElapsedMs: elapsedMs,
    simulatedHours: ticksToRun,
    simulatedDays: Math.floor(ticksToRun / 24),
    births: newEntries.filter((d) => d.category === 'nascimento' && d.title.startsWith('Nascimento')).map((d) => d.title),
    deaths: newEntries.filter((d) => d.category === 'morte').map((d) => d.title),
    marriages: newEntries.filter((d) => d.category === 'casamento').map((d) => d.title),
    highlights: newEntries
      .filter((d) => d.isMilestone || d.category === 'evento' || d.category === 'relacao')
      .slice(0, 6)
      .map((d) => d.title),
  }
}
