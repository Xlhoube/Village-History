// Orquestrador mestre da simulação "Aldeia Viva" (v2)
// Inclui catch-up offline, resumos diários, jornal semanal, decaimento natural de amizades e Governo Local.

import type { AwaySummary, SimulationConfig, VillageSetup, WorldState } from '../types/simulation'
import { buildSetupConfig, createVillageProfile, difficultyById, professionForBiome } from './biomes'
import { createInitialResidents } from '../agents/initialResidents'
import { stepDialogues } from '../agents/dialogue'
import { addMemory, ensureReflections, reflectWeekly } from '../agents/memory'
import { decayRelationships } from '../agents/relationships'
import { decideNextAction, updateNeeds } from '../agents/utility'
import { createInitialLocations, layoutFingerprint } from '../world/locations'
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
import { ensureGovernment } from './government'
import { addDiaryEntry } from './diary'
import { stepEconomy } from './economy'
import { stepEvents } from './events'
import { stepEvolution } from './evolution'
import { stepLifecycle } from './lifecycle'
import { createSeed } from './prng'
import { generateDailySummary, generateWeeklyNewspaper } from './summaries'
import { stepVisitors } from './visitors'
import { ensureWallPosts, stepWall } from './wall'
import { stepDecisions } from './decisions'
import { stepVillageProblems } from './problems'
import { backfillAchievements, stepAchievements } from './achievements'
import { stepSocial } from './social'
import { createInitialWeather, stepWeather } from './weather'
import { ensureBillboards, stepBillboards } from './billboards'
import { ensureEducation, stepEducation } from './education'
import { stepInterVillage } from './interactions'

/** Cria o estado inicial completo (determinístico pela semente) */
export function createInitialWorld(
  customConfig: Partial<SimulationConfig> = {},
  seed = 20250501,
  referenceDate?: Date,
  villageName = DEFAULT_VILLAGE_NAME,
  setup?: VillageSetup
): WorldState {
  const config = normalizeSimulationConfig({
    ...(setup ? buildSetupConfig(setup.biome, setup.difficulty) : {}),
    ...customConfig,
    ...(setup ? { biome: setup.biome, difficulty: setup.difficulty } : {}),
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
  const { locations, edges } = createInitialLocations(layoutSeed, biome)
  const residents = createInitialResidents(locations, clock.year, config.initialResidentCount)
  const services = createInitialServices(residents)
  const nowMs = Date.now()
  if (setup) {
    const mult = difficultyById(setup.difficulty).moneyMultiplier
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
      r.profession = professionForBiome(r.profession, biome)
      r.money = Math.round(r.money * mult)
    })
    for (const svc of services) svc.cash = Math.round(svc.cash * mult)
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
      house: locations.filter((l) => l.type === 'casa').length,
      resident: residents.length,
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
      ...createVillageProfile(villageName, biome, config.difficulty ?? 'normal', nowMs, setup?.demonym),
      layoutSeed, layoutFingerprint: fingerprint || layoutFingerprint(locations),
    },
  }

  const ze = state.residents.find((r) => r.firstName === 'Zé Manel')
  if (ze) {
    addMemory(state, ze, {
      type: 'trabalho',
      summary: 'A última madrugada no mar rendeu bom robalo fresco.',
      importance: 6,
      valence: 7,
      locationId: 'pesca',
    })
  }
  const antonio = state.residents.find((r) => r.firstName === 'António')
  if (antonio) {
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
    text: `Arranca a simulação autónoma da Aldeia Viva: ${residents.length} ${state.villageProfile?.demonym ?? 'habitantes'} e ${services.length} serviços ativos.`, 
    locationId: 'praca',
    isMilestone: true,
  })

  stepEconomy(state, false)
  for (const r of state.residents) {
    decideNextAction(r, state)
  }
  ensureReflections(state,24*7) // devida na 1.ª semana
  ensureWallPosts(state)
  ensureGovernment(state)
  if (setup && state.government) {
    state.government.budget = Math.max(0, state.government.budget + difficultyById(setup.difficulty).governmentBonus)
  }
  ensureEducation(state)
  ensureBillboards(state,false)
  backfillAchievements(state)
  stepEvolution(state, true)
  generateDailySummary(state, state.clock.year, state.clock.month, state.clock.day)

  return state
}

/** Avança a simulação em exatamente 1 hora simulada (1 tick) */
export function stepTick(state: WorldState): void {
  const prevYear = state.clock.year
  const prevMonth = state.clock.month
  const prevDay = state.clock.day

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
      locationId: 'praia',
    })
  }

  stepVisitors(state, newDay)
  stepEvents(state, newDay)
  stepLifecycle(state, newDay, newMonth)
  stepEducation(state, newDay)
  stepEconomy(state, newDay)

  for (const r of state.residents) {
    if (!r.alive || r.emigrated) continue
    updateNeeds(r, state)
    decideNextAction(r, state)
  }

  stepSocial(state,newDay)
  stepAchievements(state,newDay)
  stepVillageProblems(state,newDay)
  stepDecisions(state,newDay)
  stepWall(state,newDay)
  stepBillboards(state,newDay)
  stepInterVillage(state,newDay)
  stepDialogues(state)
  stepEvolution(state, newDay)
}

/** Avança N horas simuladas de uma só vez */
export function stepTicks(state: WorldState, count: number): void {
  const safeCount = Math.max(1, Math.min(24 * 365 * 5, Math.floor(count)))
  for (let i = 0; i < safeCount; i++) {
    stepTick(state)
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
