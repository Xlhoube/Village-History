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
