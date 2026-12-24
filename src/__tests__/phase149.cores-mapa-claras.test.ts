import { describe, expect, it } from 'vitest'
import threeMap from '../components/ThreeMap.tsx?raw'
import mapCanvas from '../world/renderer/mapCanvas.ts?raw'
import { MAP_PALETTE, mapLightIntensities } from '../world/renderer/palette'

/** Luminância relativa simples (sRGB), só para comparar tons. */
function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
    .map((v) => {
      const c = v / 255
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

describe('Fase 149 — cores do mapa mais claras, mar profundo', () => {
  it('terreno de todos os biomas clareou face às cores antigas', () => {
    const before: Record<string, string> = {
      costa: '#8db379', montanha: '#93a97e', planicie: '#a9bd6d', floresta: '#6f9a5e',
    }
    for (const biome of Object.keys(before)) {
      expect(luminance(MAP_PALETTE.ground[biome]), biome)
        .toBeGreaterThan(luminance(before[biome]) * 1.25)
    }
    // A floresta continua a ser o bioma mais fechado/esverdeado.
    expect(luminance(MAP_PALETTE.ground.floresta))
      .toBeLessThan(luminance(MAP_PALETTE.ground.costa))
  })

  it('relva sazonal, areia e céu diurno também subiram de luz', () => {
    expect(luminance(MAP_PALETTE.seasonalGrass.primavera)).toBeGreaterThan(luminance('#8db379') * 1.25)
    expect(luminance(MAP_PALETTE.seasonalGrass.inverno)).toBeGreaterThan(luminance('#7f9a78') * 1.25)
    expect(luminance(MAP_PALETTE.sand)).toBeGreaterThan(luminance('#e8d29a'))
    expect(luminance(MAP_PALETTE.skyDay)).toBeGreaterThan(luminance('#bfe3f2'))
  })

  it('o mar fica profundo: mesmos azuis atlânticos, bem abaixo do terreno', () => {
    expect(MAP_PALETTE.seaDeep).toBe('#256d8f')
    expect(MAP_PALETTE.seabed).toBe('#1d5f8f')
    expect(luminance(MAP_PALETTE.seaDeep)).toBeLessThan(luminance(MAP_PALETTE.ground.costa) / 2)
    expect(luminance(MAP_PALETTE.seaShore)).toBeLessThan(luminance(MAP_PALETTE.sand) / 2)
  })

  it('luz de dia mais forte; noite continua noite', () => {
    const day = mapLightIntensities(1)
    expect(day.hemisphere).toBeGreaterThan(0.34 + 0.8) // fórmula antiga com luz=1
    expect(day.sun).toBeGreaterThan(0.12 + 1.7)
    const night = mapLightIntensities(0)
    expect(night.hemisphere).toBeLessThan(0.45)
    expect(night.sun).toBeLessThan(0.2)
    // Fora do intervalo não rebenta nem inverte.
    expect(mapLightIntensities(2)).toEqual(day)
    expect(mapLightIntensities(-1)).toEqual(night)
  })

  it('os dois mapas usam a mesma paleta (3D e recurso 2D não divergem)', () => {
    expect(threeMap).toContain("from '../world/renderer/palette'")
    expect(threeMap).toContain('MAP_PALETTE.ground')
    expect(threeMap).toContain('mapLightIntensities(light)')
    expect(threeMap).not.toContain("costa: '#8db379'")
    expect(mapCanvas).toContain("from './palette'")
    expect(mapCanvas).toContain('MAP_PALETTE.seasonalGrass')
    expect(mapCanvas).toContain('MAP_PALETTE.seaDeep')
    expect(mapCanvas).not.toContain("'#8db379'")
  })
})
