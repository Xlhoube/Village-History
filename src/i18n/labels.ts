import type { TFunction, TKey } from './core'
import type { ThemePreference } from '../theme'
import type { BiomeId, DayPhase, Season, Temperament, WeatherCondition } from '../types/simulation'

const SEASON_KEYS: Record<Season, TKey> = {
  primavera: 'common.seasonSpring',
  verao: 'common.seasonSummer',
  outono: 'common.seasonAutumn',
  inverno: 'common.seasonWinter',
}

const DAY_PHASE_KEYS: Record<DayPhase, TKey> = {
  madrugada: 'common.phaseDawn',
  amanhecer: 'common.phaseSunrise',
  dia: 'common.phaseDay',
  por_do_sol: 'common.phaseSunset',
  noite: 'common.phaseNight',
}

const WEATHER_KEYS: Record<WeatherCondition, TKey> = {
  sol: 'common.weatherClear',
  nublado: 'common.weatherCloudy',
  chuva: 'common.weatherRain',
  temporal: 'common.weatherStorm',
  nevoeiro: 'common.weatherFog',
  onda_calor: 'common.weatherHeat',
  onda_frio: 'common.weatherCold',
}

const THEME_KEYS: Record<ThemePreference, TKey> = {
  sistema: 'common.themeSystem',
  claro: 'common.themeLight',
  escuro: 'common.themeDark',
}

const BIOME_KEYS: Record<BiomeId, TKey> = {
  costa: 'common.biomeCoast',
  montanha: 'common.biomeMountain',
  planicie: 'common.biomePlains',
  floresta: 'common.biomeForest',
}

const TEMPERAMENT_KEYS: Record<Temperament, TKey> = {
  calmo: 'common.tempCalm',
  alegre: 'common.tempCheerful',
  sociavel: 'common.tempSociable',
  reservado: 'common.tempReserved',
  impulsivo: 'common.tempImpulsive',
  melancolico: 'common.tempMelancholic',
}

export function tSeason(t: TFunction, season: Season): string {
  return t(SEASON_KEYS[season] ?? 'common.seasonSpring')
}

export function tDayPhase(t: TFunction, phase: DayPhase): string {
  return t(DAY_PHASE_KEYS[phase] ?? 'common.phaseDay')
}

export function tWeather(t: TFunction, condition: WeatherCondition): string {
  return t(WEATHER_KEYS[condition] ?? 'common.weatherClear')
}

export function tTheme(t: TFunction, theme: ThemePreference): string {
  return t(THEME_KEYS[theme] ?? 'common.themeSystem')
}

export function tBiome(t: TFunction, biome: BiomeId): string {
  return t(BIOME_KEYS[biome] ?? 'common.biomeCoast')
}

export function tTemperament(t: TFunction, temperament: Temperament): string {
  return t(TEMPERAMENT_KEYS[temperament] ?? 'common.tempCalm')
}
