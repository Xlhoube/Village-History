import app from '../App.tsx?raw'
import map from '../components/VillageMap.tsx?raw'
import canvas from '../world/renderer/mapCanvas.ts?raw'
import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, simulatedClockProgress } from '../engine/config'
import { createInitialLocations } from '../world/locations'
import {
  anchorForLocation, clampCamera, fitCamera, placeBubble, pushOutOfFountain,
  routeAroundObstacles, transitionDuration,
} from '../world/renderer/layout'
import { advanceRoute, createMotion, startTimedTransition } from '../world/renderer/motion'

const TILE = 16
const { locations } = createInitialLocations()
const loc = (id: string) => locations.find((l) => l.id === id)!

describe('terceira ronda visual', () => {
  it('+1h: transição cronometrada desloca o corpo durante ~2s, sem teletransporte', () => {
    expect(transitionDuration(500, 1)).toBeGreaterThanOrEqual(1.9)
    expect(transitionDuration(500, 1)).toBeLessThanOrEqual(2.3)
    const m = createMotion(0, 0)
    startTimedTransition(m, [{ x: 300, y: 0 }, { x: 300, y: 160 }], transitionDuration(460, 1))
    const positions: number[] = []
    let frames = 0
    while (advanceRoute(m, 1 / 60) && frames < 60 * 5) {
      frames++
      if (frames % 15 === 0) positions.push(m.x + m.y)
    }
    expect(frames).toBeGreaterThan(100) // >1,6s a andar
    expect(frames).toBeLessThan(160)
    // posições intermédias distintas: houve deslocação observável
    expect(new Set(positions.map((p) => Math.round(p))).size).toBeGreaterThan(4)
    expect(m.x).toBe(300); expect(m.y).toBe(160); expect(m.moving).toBe(false)
  })

  it('relógio a 1x: minutos simulados avançam (2,5s reais = 1 min) sem mudar o ritmo', () => {
    const base = {
      clock: { hour: 9 }, config: DEFAULT_CONFIG, speed: 1 as const,
      isPaused: false, lastRealTimestampMs: 1_000_000,
    }
    expect(simulatedClockProgress(base, 1_000_000).label).toBe('09:00')
    expect(simulatedClockProgress(base, 1_000_000 + 28_000).label).toBe('09:11')
    expect(simulatedClockProgress(base, 1_000_000 + 75_000).progress).toBeCloseTo(0.5)
    expect(simulatedClockProgress({ ...base, isPaused: true }, 1_000_000 + 75_000).label).toBe('09:00')
  })

  it('âncoras bem à frente da fachada: cabeça fora do telhado (Padaria/Mercado/Gráfica)', () => {
    for (const id of ['padaria', 'mercado', 'oficina_grafica']) {
      const l = loc(id)
      const bottom = (l.y + l.h) * TILE
      for (let slot = 0; slot < 8; slot++) {
        const a = anchorForLocation(l, slot, 8, TILE)
        expect(a.y).toBeGreaterThanOrEqual(bottom + 24)
        expect(a.y - 31).toBeGreaterThan(bottom - 8) // topo da cabeça junto/abaixo da base
      }
    }
  })

  it('rota contorna a fonte e passa à frente dos edifícios', () => {
    const praca = loc('praca')
    const cx = (praca.x + praca.w / 2) * TILE, cy = (praca.y + praca.h / 2) * TILE
    const route = routeAroundObstacles(
      [{ x: cx - 110, y: cy }, { x: cx + 110, y: cy }], locations, TILE,
    )
    // amostrar todos os segmentos: nenhum ponto dentro da fonte
    for (let i = 1; i < route.length; i++) {
      for (let k = 0; k <= 20; k++) {
        const x = route[i - 1].x + ((route[i].x - route[i - 1].x) * k) / 20
        const y = route[i - 1].y + ((route[i].y - route[i - 1].y) * k) / 20
        expect(Math.hypot(x - cx, (y - cy) * 1.35)).toBeGreaterThan(48)
      }
    }
    expect(Math.hypot(pushOutOfFountain({ x: cx, y: cy }, locations, TILE).x - cx, 0)).toBeGreaterThan(48)
    const padaria = loc('padaria')
    const through = routeAroundObstacles(
      [{ x: (padaria.x + 2.5) * TILE, y: (padaria.y - 2) * TILE },
       { x: (padaria.x + 2.5) * TILE, y: (padaria.y + padaria.h + 3) * TILE }],
      locations, TILE,
    )
    for (let i = 1; i < through.length; i++) {
      for (let k = 0; k <= 20; k++) {
        const x = through[i - 1].x + ((through[i].x - through[i - 1].x) * k) / 20
        const y = through[i - 1].y + ((through[i].y - through[i - 1].y) * k) / 20
        const inside = x > padaria.x * TILE && x < (padaria.x + padaria.w) * TILE
          && y > padaria.y * TILE && y < (padaria.y + padaria.h) * TILE
        expect(inside).toBe(false)
      }
    }
  })

  it('balão pequeno evita rótulos; fit com margem não cola a estação ao bordo', () => {
    const label = { x: 400, top: 150, w: 120, h: 14 }
    const bubble = placeBubble(400, 205, 100, 42, 1024, [label], [])
    const overlaps = Math.abs(bubble.x - label.x) < (bubble.w + label.w) / 2
      && bubble.top < label.top + label.h && bubble.top + bubble.h > label.top
    expect(overlaps).toBe(false)
    const mapW = 64 * TILE, mapH = 42 * TILE
    const fit = fitCamera(390, 844, mapW, mapH, 30)
    const stationRight = fit.offsetX + 62 * TILE * fit.scale
    expect(stationRight).toBeLessThan(390 - 4) // margem visível à direita
    expect(fit.offsetX).toBeGreaterThan(0)
    const clamped = clampCamera({ scale: 1.2, offsetX: 9999, offsetY: 9999 }, 390, 844, mapW, mapH, 30)
    expect(clamped.offsetX).toBeLessThanOrEqual(30 * 1.2)
  })

  it('overlay em baixo/dispensável, sudeste desenhado e scroll ao abrir #mapa', () => {
    expect(map).toContain('map-overlay-bottom')
    expect(map).toContain('Dispensar aviso')
    expect(map).not.toContain('map-overlay-top')
    expect(canvas).toContain('drawSouthEast')
    expect(canvas.indexOf('drawDialogueBubbles')).toBeLessThan(canvas.indexOf('for (const r of labelRects) this.drawLabel'))
    expect(app).toContain("getElementById('mapa-vivo')?.scrollIntoView")
  })
})
