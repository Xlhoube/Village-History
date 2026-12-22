import { describe, expect, it } from 'vitest'
import { boatPhaseAt, busPhaseAt, trainPhaseAt, VEHICLE_TOTAL } from '../world/renderer/vehicles'
import mapCanvas from '../world/renderer/mapCanvas.ts?raw'
import villageMap from '../components/VillageMap.tsx?raw'
import fullscreenCss from '../fullscreen.css?raw'

describe('veículos visíveis: linhas do tempo', () => {
  it('autocarro entra de oeste, pára com portas abertas e parte para Gaia (este)', () => {
    expect(busPhaseAt(-1)).toBeNull()
    expect(busPhaseAt(0.4)?.phase).toBe('entrar')
    expect(busPhaseAt(0.4)?.offset).toBeLessThan(0)
    const dwell = busPhaseAt(4)
    expect(dwell?.phase).toBe('parado')
    expect(dwell?.offset).toBe(0)
    expect(dwell?.doorsOpen).toBe(true)
    expect(dwell?.boarding).toBeGreaterThan(0)
    expect(busPhaseAt(VEHICLE_TOTAL - 0.4)?.offset).toBeGreaterThan(100)
    expect(busPhaseAt(VEHICLE_TOTAL + 1)).toBeNull()
  })

  it('barco vem do mar, atraca e volta ao mar', () => {
    expect(boatPhaseAt(0.4)?.offset).toBeLessThan(-50)
    expect(boatPhaseAt(4)?.doorsOpen).toBe(true)
    expect(boatPhaseAt(VEHICLE_TOTAL - 0.4)?.offset).toBeLessThan(-100)
  })

  it('comboio entra de este, pára com portas abertas e parte para oeste', () => {
    expect(trainPhaseAt(0.4)?.offset).toBeGreaterThan(50)
    expect(trainPhaseAt(4)?.doorsOpen).toBe(true)
    expect(trainPhaseAt(VEHICLE_TOTAL - 0.4)?.offset).toBeLessThan(-100)
  })

  it('controlador dispara autocarro/barco e embarque visível', () => {
    expect(mapCanvas).toContain('this.busStartMs = performance.now()')
    expect(mapCanvas).toContain('this.boatStartMs = performance.now()')
    expect(mapCanvas).toContain('boardedBus')
    expect(mapCanvas).toContain('drawBus')
    expect(mapCanvas).toContain('drawFerry')
    // visitantes a partir andam até ao veículo em vez de desaparecer
    expect(mapCanvas).toContain('this.departing.push')
  })
})

describe('ecrã total da aldeia', () => {
  it('Fullscreen API com fallback CSS e barra fina sobreposta', () => {
    expect(villageMap).toContain('requestFullscreen')
    expect(villageMap).toContain('map-fullscreen')
    expect(villageMap).toContain('map-fs-bar')
    expect(villageMap).toContain('Sair do ecrã inteiro')
    expect(villageMap).toContain('fullscreenchange')
    expect(fullscreenCss).toContain('position: fixed')
    expect(fullscreenCss).toContain('.map-fs-bar')
  })
})
