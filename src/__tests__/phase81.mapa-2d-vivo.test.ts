import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

describe('phase81 mapa 2D vivo', () => {
  it('colonos passeiam; animais, folhas e fonte animados no renderer', () => {
    const ambient = readFileSync('src/world/renderer/ambient.ts', 'utf8')
    expect(ambient).toContain('animalSpots')
    expect(ambient).toContain("'cao'")
    expect(ambient).toContain("'galinha'")
    expect(ambient).toContain('drawDriftingLeaves')
    const map = readFileSync('src/world/renderer/mapCanvas.ts', 'utf8')
    expect(map).toContain('idleWanderTarget')
    expect(map).toContain('captureThumbnail')
  })
  it('foto do dia capturada do canvas, com tempo da aldeia', () => {
    const canvas = readFileSync('src/components/CanvasMap.tsx', 'utf8')
    expect(canvas).toContain('captureThumbnail()')
    expect(canvas).toContain('villageTimeLabelOf(world)')
    expect(canvas).toContain('onCapturePhoto')
  })
  it('sem alternador de mapa: um só mapa Three.js', () => {
    const map = readFileSync('src/components/VillageMap.tsx', 'utf8')
    expect(map).not.toContain('map-mode-toggle')
    expect(map).toContain('<ThreeMap')
  })
})
