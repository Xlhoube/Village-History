// Sistema de meteorologia dinâmica por bioma e estação do ano.

import type { BiomeId, Season, SimClock, WeatherCondition, WeatherState, WorldState } from '../types/simulation'
import { clamp, nextFloat, nextInt, weightedPick } from './prng'

export const WEATHER_LABELS: Record<WeatherCondition, string> = {
  sol: 'Sol',
  nublado: 'Nublado',
  chuva: 'Chuva',
  temporal: 'Temporal',
  nevoeiro: 'Nevoeiro marítimo',
  onda_calor: 'Onda de calor',
  onda_frio: 'Onda de frio',
}

const SEASON_TEMP_RANGE: Record<Season, { min: number; max: number }> = {
  primavera: { min: 11, max: 21 },
  verao: { min: 16, max: 28 },
  outono: { min: 12, max: 21 },
  inverno: { min: 7, max: 14 },
}

const SEASON_WEATHER_WEIGHTS: Record<Season, { item: WeatherCondition; weight: number }[]> = {
  primavera: [
    { item: 'sol', weight: 38 },
    { item: 'nublado', weight: 28 },
    { item: 'chuva', weight: 18 },
    { item: 'nevoeiro', weight: 12 },
    { item: 'temporal', weight: 4 },
  ],
  verao: [
    { item: 'sol', weight: 56 },
    { item: 'nublado', weight: 14 },
    { item: 'nevoeiro', weight: 14 },
    { item: 'onda_calor', weight: 10 },
    { item: 'chuva', weight: 5 },
    { item: 'temporal', weight: 1 },
  ],
  outono: [
    { item: 'nublado', weight: 30 },
    { item: 'sol', weight: 24 },
    { item: 'chuva', weight: 24 },
    { item: 'nevoeiro', weight: 12 },
    { item: 'temporal', weight: 10 },
  ],
  inverno: [
    { item: 'chuva', weight: 30 },
    { item: 'nublado', weight: 28 },
    { item: 'sol', weight: 16 },
    { item: 'temporal', weight: 12 },
    { item: 'onda_frio', weight: 9 },
    { item: 'nevoeiro', weight: 5 },
  ],
}

/** Calcula os modificadores derivados da condição e temperatura */
export function computeWeatherModifiers(
  condition: WeatherCondition,
  temperature: number,
  windKmh: number
): Omit<
  WeatherState,
  | 'condition'
  | 'temperature'
  | 'windKmh'
  | 'rainIntensity'
  | 'fogIntensity'
  | 'durationLeft'
  | 'source'
  | 'lastFetchedMs'
  | 'realSunriseHour'
  | 'realSunsetHour'
> {
  let beachPenalty = 0
  let cafeBonus = 0
  let fishingMultiplier = 1
  let illnessRiskMultiplier = 1
  let moodDelta = 0
  let isSevereStorm = false

  switch (condition) {
    case 'sol':
      beachPenalty = temperature >= 20 ? -25 : -10
      cafeBonus = temperature >= 24 ? 10 : 5
      fishingMultiplier = 1.15
      illnessRiskMultiplier = 0.85
      moodDelta = 1.4
      break
    case 'nublado':
      beachPenalty = 10
      cafeBonus = 8
      fishingMultiplier = 1.0
      illnessRiskMultiplier = 1.0
      moodDelta = -0.2
      break
    case 'nevoeiro':
      beachPenalty = 22
      cafeBonus = 14
      fishingMultiplier = 0.72
      illnessRiskMultiplier = 1.15
      moodDelta = -0.6
      break
    case 'chuva':
      beachPenalty = 55
      cafeBonus = 28
      fishingMultiplier = 0.55
      illnessRiskMultiplier = 1.35
      moodDelta = -1.2
      break
    case 'temporal':
      beachPenalty = 90
      cafeBonus = 36
      fishingMultiplier = 0.15
      illnessRiskMultiplier = 1.8
      moodDelta = -2.6
      isSevereStorm = true
      break
    case 'onda_calor':
      beachPenalty = -18
      cafeBonus = 15
      fishingMultiplier = 0.9
      illnessRiskMultiplier = 1.4
      moodDelta = -0.4
      break
    case 'onda_frio':
      beachPenalty = 65
      cafeBonus = 30
      fishingMultiplier = 0.65
      illnessRiskMultiplier = 1.75
      moodDelta = -1.5
      break
  }

  if (windKmh > 40) {
    beachPenalty += 18
    fishingMultiplier *= 0.6
  }

  return {
    beachPenalty,
    cafeBonus,
    fishingMultiplier: clamp(fishingMultiplier, 0.1, 1.3),
    illnessRiskMultiplier,
    moodDelta,
    isSevereStorm,
  }
}

const BIOME_CLIMATE_MODIFIERS: Record<
  BiomeId,
  { tempOffset: number; windMultiplier: number; weights: Partial<Record<WeatherCondition, number>> }
> = {
  costa: {
    tempOffset: 0,
    windMultiplier: 1.15,
    weights: { nevoeiro: 1.4, sol: 1.1 },
  },
  montanha: {
    tempOffset: -5,
    windMultiplier: 1.25,
    weights: { onda_frio: 2.2, chuva: 1.35, temporal: 1.5, onda_calor: 0.25 },
  },
  planicie: {
    tempOffset: 2,
    windMultiplier: 0.95,
    weights: { sol: 1.25, onda_calor: 1.7, nevoeiro: 0.45 },
  },
  floresta: {
    tempOffset: -1.5,
    windMultiplier: 0.7,
    weights: { chuva: 1.35, nevoeiro: 1.45, onda_calor: 0.4 },
  },
}

function weightsForBiomeAndSeason(
  biome: BiomeId,
  season: Season,
): { item: WeatherCondition; weight: number }[] {
  const mods = BIOME_CLIMATE_MODIFIERS[biome] ?? BIOME_CLIMATE_MODIFIERS.costa
  return SEASON_WEATHER_WEIGHTS[season].map((entry) => ({
    item: entry.item,
    weight: Math.max(0.5, entry.weight * (mods.weights[entry.item] ?? 1)),
  }))
}

function computeTemperature(
  season: Season,
  hour: number,
  condition: WeatherCondition,
  jitter: number,
  biome: BiomeId = 'costa',
): number {
  const range = SEASON_TEMP_RANGE[season]
  const biomeMod = BIOME_CLIMATE_MODIFIERS[biome] ?? BIOME_CLIMATE_MODIFIERS.costa
  const curve = Math.sin(((hour - 9) / 24) * Math.PI * 2) * 0.5 + 0.5
  let temp = range.min + (range.max - range.min) * curve + jitter + biomeMod.tempOffset

  if (condition === 'onda_calor') temp += 9
  if (condition === 'onda_frio') temp -= 6
  if (condition === 'chuva') temp -= 2
  if (condition === 'temporal') temp -= 3.5
  if (condition === 'sol') temp += 1.5
  if (condition === 'nevoeiro') temp -= 1.5

  return Math.round(clamp(temp, -4, 42) * 10) / 10
}

function conditionMetrics(
  state: Pick<WorldState, 'rngState'>,
  condition: WeatherCondition
): { windKmh: number; rainIntensity: number; fogIntensity: number } {
  switch (condition) {
    case 'sol':
      return { windKmh: nextInt(state, 5, 18), rainIntensity: 0, fogIntensity: 0 }
    case 'nublado':
      return { windKmh: nextInt(state, 10, 26), rainIntensity: 0, fogIntensity: 0.08 }
    case 'nevoeiro':
      return { windKmh: nextInt(state, 4, 14), rainIntensity: 0.05, fogIntensity: 0.72 }
    case 'chuva':
      return {
        windKmh: nextInt(state, 16, 34),
        rainIntensity: 0.55 + nextFloat(state) * 0.25,
        fogIntensity: 0.2,
      }
    case 'temporal':
      return {
        windKmh: nextInt(state, 42, 72),
        rainIntensity: 0.9 + nextFloat(state) * 0.1,
        fogIntensity: 0.35,
      }
    case 'onda_calor':
      return { windKmh: nextInt(state, 3, 12), rainIntensity: 0, fogIntensity: 0 }
    case 'onda_frio':
      return { windKmh: nextInt(state, 14, 28), rainIntensity: 0, fogIntensity: 0.12 }
  }
}

/** Cria o estado meteorológico inicial */
export function createInitialWeather(clock: SimClock, biome: BiomeId = 'costa'): WeatherState {
  const condition: WeatherCondition = clock.season === 'inverno' ? 'nublado' : 'sol'
  const temperature = computeTemperature(clock.season, clock.hour, condition, 0.5, biome)
  const biomeMod = BIOME_CLIMATE_MODIFIERS[biome] ?? BIOME_CLIMATE_MODIFIERS.costa
  const windKmh = Math.round(12 * biomeMod.windMultiplier)
  return {
    condition,
    temperature,
    windKmh,
    rainIntensity: 0,
    fogIntensity: condition === 'nublado' ? 0.06 : 0,
    durationLeft: 9,
    source: 'simulado',
    lastFetchedMs: null,
    realSunriseHour: null,
    realSunsetHour: null,
    ...computeWeatherModifiers(condition, temperature, windKmh),
  }
}

/** Atualiza o tempo dinamicamente em cada tick horário de acordo com o bioma e a estação. */
export function stepWeather(state: WorldState): { changed: boolean; condition: WeatherCondition } {
  const weather = state.weather
  const prevCondition = weather.condition
  const biome: BiomeId = state.villageProfile?.biome ?? state.config.biome ?? 'costa'
  const biomeMod = BIOME_CLIMATE_MODIFIERS[biome] ?? BIOME_CLIMATE_MODIFIERS.costa

  weather.source = 'simulado'
  weather.lastFetchedMs = null
  weather.durationLeft -= 1
  let changed = false

  if (weather.durationLeft <= 0) {
    const nextCond = weightedPick(state, weightsForBiomeAndSeason(biome, state.clock.season))
    weather.condition = nextCond
    weather.durationLeft =
      nextCond === 'temporal'
        ? nextInt(state, 4, 8)
        : nextCond === 'onda_calor' || nextCond === 'onda_frio'
          ? nextInt(state, 14, 30)
          : nextInt(state, 6, 16)
    const metrics = conditionMetrics(state, nextCond)
    const targetWind = Math.round(metrics.windKmh * biomeMod.windMultiplier)
    weather.windKmh = clamp(Math.round(weather.windKmh * 0.4 + targetWind * 0.6), 2, 85)
    weather.rainIntensity = metrics.rainIntensity
    weather.fogIntensity = metrics.fogIntensity
    changed = nextCond !== prevCondition
  } else {
    weather.windKmh = clamp(weather.windKmh + nextInt(state, -2, 2), 2, 85)
  }

  const jitter = (nextFloat(state) - 0.5) * 1.4
  const targetTemp = computeTemperature(state.clock.season, state.clock.hour, weather.condition, jitter, biome)
  weather.temperature = Math.round((weather.temperature * 0.72 + targetTemp * 0.28) * 10) / 10

  const mods = computeWeatherModifiers(weather.condition, weather.temperature, weather.windKmh)
  weather.beachPenalty = mods.beachPenalty
  weather.cafeBonus = mods.cafeBonus
  weather.fishingMultiplier = mods.fishingMultiplier
  weather.illnessRiskMultiplier = mods.illnessRiskMultiplier
  weather.moodDelta = mods.moodDelta
  weather.isSevereStorm = mods.isSevereStorm

  return { changed, condition: weather.condition }
}
