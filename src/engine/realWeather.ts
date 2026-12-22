// Integração com Open-Meteo (grátis, sem chave API) para tempo real em Valadares/Vila Nova de Gaia
// Se estiver offline ou ocorrer erro de rede, a simulação mantém meteorologia simulada gradual sem interrupções.

import type { WeatherCondition, WorldState } from '../types/simulation'
import { computeLighting } from './clock'
import { clamp } from './prng'
import { computeWeatherModifiers } from './weather'

/** Temperatura média mensal típica em Valadares/Gaia (°C), para transpor o tempo real para a estação simulada */
export const SEASONAL_NORM_C = [10, 11, 13, 15, 18, 21, 23, 23, 21, 17, 13, 11]

/**
 * Transpõe uma leitura real para a data simulada: mantém a condição
 * (chuva/sol/vento de hoje em Valadares) mas desloca a temperatura pela
 * diferença entre a norma sazonal do mês simulado e a do mês real.
 * Assim, chuva real de dezembro aparece como chuva de verão amena em
 * julho simulado, em vez de 15°C desencontrados. Condições extremas
 * (onda de calor/frio) são reavaliadas com a temperatura transposta.
 */
export function transposeReadingToSimulatedMonth(
  reading: RealWeatherReading,
  simulatedMonth: number,
  realMonth: number = new Date(reading.fetchedAtMs).getMonth() + 1
): RealWeatherReading {
  const sim = Math.min(12, Math.max(1, Math.round(simulatedMonth)))
  const real = Math.min(12, Math.max(1, Math.round(realMonth)))
  if (sim === real) return reading
  const temperature = Math.round((reading.temperature + SEASONAL_NORM_C[sim - 1] - SEASONAL_NORM_C[real - 1]) * 10) / 10
  let condition = reading.condition
  if (condition === 'onda_calor' && temperature < 33) condition = 'sol'
  if (condition === 'onda_frio' && temperature > 5) condition = 'nublado'
  if (condition === 'sol' && temperature >= 33) condition = 'onda_calor'
  if (condition === 'nublado' && temperature <= 5) condition = 'onda_frio'
  return { ...reading, temperature, condition }
}

export interface RealWeatherReading {
  condition: WeatherCondition
  temperature: number
  windKmh: number
  rainIntensity: number
  fogIntensity: number
  realSunriseHour: number | null
  realSunsetHour: number | null
  fetchedAtMs: number
}

/** Mapeia código WMO da Open-Meteo + temperatura para condição da Aldeia Viva */
export function mapWmoCodeToCondition(code: number, tempC: number, windKmh: number): WeatherCondition {
  if (code >= 95 || (code >= 65 && windKmh >= 38) || windKmh >= 55) return 'temporal'
  if (code >= 51 && code <= 86) return 'chuva'
  if (code === 45 || code === 48) return 'nevoeiro'
  if (tempC >= 33) return 'onda_calor'
  if (tempC <= 5) return 'onda_frio'
  if (code === 0 || code === 1) return 'sol'
  return 'nublado'
}

/** Converte timestamp ISO (ex.: "2026-12-21T07:56") para hora decimal (ex.: 7.93) */
function parseIsoLocalHour(iso?: string): number | null {
  if (!iso || typeof iso !== 'string') return null
  const match = iso.match(/T(\d{2}):(\d{2})/)
  if (!match) return null
  const h = Number(match[1])
  const m = Number(match[2])
  if (Number.isNaN(h) || Number.isNaN(m)) return null
  return Math.round((h + m / 60) * 100) / 100
}

/** Obtém a meteorologia real a partir da Open-Meteo (sem chave API) */
export async function fetchRealWeather(
  lat: number,
  lon: number,
  timeoutMs = 5000
): Promise<RealWeatherReading> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}` +
    `&longitude=${encodeURIComponent(lon)}` +
    `&current=temperature_2m,weather_code,wind_speed_10m,precipitation` +
    `&daily=sunrise,sunset&timezone=auto&forecast_days=1`

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, { signal: controller.signal })
    if (!res.ok) {
      throw new Error(`Open-Meteo HTTP ${res.status}`)
    }
    const data = await res.json()
    const temp = Number(data?.current?.temperature_2m)
    const code = Number(data?.current?.weather_code ?? 0)
    const wind = Number(data?.current?.wind_speed_10m ?? 10)
    const precip = Number(data?.current?.precipitation ?? 0)
    const condition = mapWmoCodeToCondition(code, Number.isFinite(temp) ? temp : 16, wind)

    const rainIntensity =
      condition === 'temporal'
        ? clamp(0.85 + precip / 10, 0.85, 1)
        : condition === 'chuva'
          ? clamp(0.35 + precip / 6, 0.35, 0.88)
          : 0
    const fogIntensity = condition === 'nevoeiro' ? 0.72 : condition === 'chuva' ? 0.18 : 0

    return {
      condition,
      temperature: Math.round((Number.isFinite(temp) ? temp : 16) * 10) / 10,
      windKmh: Math.round(clamp(Number.isFinite(wind) ? wind : 10, 0, 110)),
      rainIntensity,
      fogIntensity,
      realSunriseHour: parseIsoLocalHour(data?.daily?.sunrise?.[0]),
      realSunsetHour: parseIsoLocalHour(data?.daily?.sunset?.[0]),
      fetchedAtMs: Date.now(),
    }
  } finally {
    clearTimeout(timer)
  }
}

/** Aplica uma leitura real da Open-Meteo ao mundo com transição suave */
export function applyRealWeatherToWorld(state: WorldState, rawReading: RealWeatherReading): void {
  const reading = transposeReadingToSimulatedMonth(rawReading, state.clock.month)
  const w = state.weather
  const prevCondition = w.condition
  const prevTemp = w.temperature
  w.condition = reading.condition
  // Temperatura ajustada à estação aplicada diretamente: cabeçalho, diálogos
  // e resumo têm de dizer o mesmo número (sem mistura com o valor antigo).
  w.temperature = reading.temperature
  if (prevCondition !== reading.condition || Math.abs(prevTemp - reading.temperature) > 2) {
    // Conversas geradas com o tempo antigo ficariam incoerentes
    state.activeDialogues = []
  }
  w.windKmh = Math.round(w.windKmh * 0.3 + reading.windKmh * 0.7)
  w.rainIntensity = reading.rainIntensity
  w.fogIntensity = reading.fogIntensity
  w.source = 'open-meteo'
  w.lastFetchedMs = reading.fetchedAtMs
  w.realSunriseHour = reading.realSunriseHour
  w.realSunsetHour = reading.realSunsetHour
  w.durationLeft = 18

  const mods = computeWeatherModifiers(w.condition, w.temperature, w.windKmh)
  w.beachPenalty = mods.beachPenalty
  w.cafeBonus = mods.cafeBonus
  w.fishingMultiplier = mods.fishingMultiplier
  w.illnessRiskMultiplier = mods.illnessRiskMultiplier
  w.moodDelta = mods.moodDelta
  w.isSevereStorm = mods.isSevereStorm

  // Recalcular luz ambiente com nascer/pôr do sol reais
  const lighting = computeLighting(
    state.clock.hour,
    state.clock.season,
    w.realSunriseHour,
    w.realSunsetHour
  )
  state.clock.dayPhase = lighting.dayPhase
  state.clock.ambientLight = lighting.ambientLight
  state.clock.sunProgress = lighting.sunProgress
}
