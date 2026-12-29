// Paleta partilhada pelos mapas Three.js e 2D.
//
// Pedido do Silvio (24 dez): as cores do mapa estavam um pouco
// escuras. A resposta não é lavar tudo: terreno, relva, areia, céu
// diurno e luz ambiente/solar sobem de luminosidade, mas o mar fica
// profundo para continuar a ler-se como Atlântico e dar contraste à
// costa. Centralizar aqui evita o 3D clarear e o recurso 2D ficar
// com a aldeia antiga e pesada.
export const MAP_PALETTE = {
  skyDay: '#d8f1fb',
  skySunset: '#f6cf9b',
  hemisphereSky: 0xe4f4ff,
  hemisphereGround: 0x93bd78,
  sun: 0xfff6df,

  // Terreno base por bioma (antes: #8db379/#93a97e/#a9bd6d/#6f9a5e).
  ground: {
    costa: '#a9cd8e',
    montanha: '#b4c798',
    planicie: '#c3d484',
    floresta: '#8cb876',
  } as Record<string, string>,

  // Manchas de campo/relva sobre o terreno.
  patches: {
    costa: ['#9ac181', '#b7d69b', '#a5c98c'],
    montanha: ['#bcc9a0', '#a7b98d', '#c8d1aa'],
    planicie: ['#dcc978', '#b5cb72', '#cfbd68', '#a9c46b'],
    floresta: ['#7daa6a', '#97bf83', '#6f9d60'],
  } as Record<string, string[]>,

  // Relva sazonal do mapa 2D (Florada, Sol Alto, Folhas, Brumas).
  seasonalGrass: {
    primavera: '#9fd185',
    verao: '#c4cf78',
    outono: '#cfa66c',
    inverno: '#9bb3b8',
  } as Record<string, string>,

  sand: '#f2dfae',
  cemeteryLawn: '#aac98f',
  footballPitch: '#94be73',
  footballPitchSummer: '#a4c87b',
  westBiome: {
    floresta: '#8cb876',
    montanha: '#bcc9a0',
    planicie: '#d8ca8d',
  } as Record<string, string>,

  // Mar deliberadamente profundo: não clarear com o terreno.
  seaDeep: '#256d8f',
  seaMid: '#2e86a8',
  seaShore: '#45a3ba',
  seabed: '#1d5f8f',
  seaStormDeep: '#1f3d4d',
  seaStormShore: '#2c5568',
} as const

/**
 * Intensidades da luz Three.js para `ambientLight` 0..1.
 * De dia sobem face aos valores antigos (hemisfério 1,14 e sol 1,82
 * com luz=1); à noite ficam quase iguais para a aldeia continuar a
 * parecer noite e os candeeiros/janelas manterem o seu papel.
 */
export function mapLightIntensities(light: number): { hemisphere: number; sun: number } {
  const l = Math.min(1, Math.max(0, light))
  return {
    hemisphere: 0.36 + l * 1.12,
    sun: 0.12 + l * 2.0,
  }
}

export type AtmospherePeriod = 'alvorada' | 'dia' | 'entardecer' | 'noite'

export interface AtmospherePreset {
  sky: string
  fog: string
  fogDensity: number
  hemiSky: number
  hemiGround: number
  hemiIntensity: number
  sunColor: number
  sunIntensity: number
  sunElevation: number
  exposure: number
  lampIntensity: number
}

/**
 * Tabela centralizada de atmosfera por período do dia (Three.js).
 * Ajusta aqui cores de céu, nevoeiro (FogExp2), HemisphereLight, Sol,
 * exposição (AgX/ACES) e intensidade dos candeeiros.
 */
export const ATMOSPHERE_PRESETS: Record<AtmospherePeriod, AtmospherePreset> = {
  alvorada: {
    sky: '#e9c8b4',
    fog: '#d8c2d2',
    fogDensity: 0.0022,
    hemiSky: 0x8ea9df,
    hemiGround: 0x9b8068,
    hemiIntensity: 0.78,
    sunColor: 0xffc68a,
    sunIntensity: 1.75,
    sunElevation: 16,
    exposure: 1.14,
    lampIntensity: 0.55,
  },
  dia: {
    sky: '#cbeafb',
    fog: '#d4ecf8',
    fogDensity: 0.0013,
    hemiSky: 0xd9f0ff,
    hemiGround: 0x91b374,
    hemiIntensity: 0.92,
    sunColor: 0xfff5dc,
    sunIntensity: 2.05,
    sunElevation: 52,
    exposure: 1.10,
    lampIntensity: 0.0,
  },
  entardecer: {
    sky: '#f1be8d',
    fog: '#dfc0b5',
    fogDensity: 0.0021,
    hemiSky: 0xb79fd8,
    hemiGround: 0x8d6e5a,
    hemiIntensity: 0.74,
    sunColor: 0xffa65e,
    sunIntensity: 1.65,
    sunElevation: 18,
    exposure: 1.12,
    lampIntensity: 0.65,
  },
  noite: {
    sky: '#1d2944',
    fog: '#233150',
    fogDensity: 0.0025,
    hemiSky: 0x48629c,
    hemiGround: 0x2b3244,
    hemiIntensity: 0.44,
    sunColor: 0xa6c2f0,
    sunIntensity: 0.42,
    sunElevation: 32,
    exposure: 1.06,
    lampIntensity: 1.0,
  },
}

export function atmospherePeriodFor(dayPhase: string | undefined, ambientLight: number): AtmospherePeriod {
  if (dayPhase === 'amanhecer') return 'alvorada'
  if (dayPhase === 'por_do_sol') return 'entardecer'
  if (dayPhase === 'noite' || ambientLight < 0.25) return 'noite'
  return 'dia'
}
