import app from '../App.tsx?raw'
import css from '../index.css?raw'
import canvas from '../world/renderer/mapCanvas.ts?raw'
import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, applySpeedChange, simulatedClockProgress } from '../engine/config'
import { createInitialLocations } from '../world/locations'
import { anchorForLocation, fitCamera, routeAroundObstacles } from '../world/renderer/layout'
import { advanceRoute, createMotion, startTimedTransition } from '../world/renderer/motion'

const TILE = 16
const { locations } = createInitialLocations()
const loc = (id: string) => locations.find((l) => l.id === id)!

describe('quarta ronda visual', () => {
  it('+1h: primeira frame na posição antiga, depois desloca ~2s (também em pausa: transição é visual)', () => {
    const m = createMotion(100, 100)
    startTimedTransition(m, [{ x: 420, y: 100 }, { x: 420, y: 260 }], 2.1)
    // primeiras frames: ainda no sítio antigo (hold), sem teleporte
    for (let i = 0; i < 12; i++) advanceRoute(m, 1 / 60)
    expect(Math.hypot(m.x - 100, m.y - 100)).toBeLessThan(2)
    // a meio: já se deslocou visivelmente mas ainda não chegou
    for (let i = 0; i < 55; i++) advanceRoute(m, 1 / 60)
    expect(m.x).toBeGreaterThan(150)
    expect(Math.hypot(m.x - 420, m.y - 260)).toBeGreaterThan(40)
    // completa em ~2,1s no total
    let frames = 67
    while (advanceRoute(m, 1 / 60) && frames < 60 * 4) frames++
    expect(frames).toBeGreaterThan(110)
    expect(frames).toBeLessThan(150)
    expect(m.x).toBe(420); expect(m.y).toBe(260)
    // updates sem tick não reiniciam a transição
    expect(canvas).toContain('NÃO reiniciar nem encurtar a transição em curso')
  })

  it('abrir/recarregar #mapa faz scroll (não só clique no separador)', () => {
    expect(app).toContain("window.location.hash === '#mapa'")
    expect(app).toContain('initialMapScrollRef')
    expect(app).toContain('scrollMapIntoView')
    // hashchange para mapa também faz scroll
    expect(app).toContain("if (tab === 'mapa' && changed) scrollMapIntoView()")
  })

  it('zoom no canto superior direito (longe do cais/barco); estação com margem à direita no fit', () => {
    expect(css).toContain('.map-zoom{position:absolute;right:8px;top:8px')
    const mapW = 64 * TILE, mapH = 42 * TILE
    for (const [vw, vh] of [[390, 844], [1200, 800], [886, 600]] as const) {
      const fit = fitCamera(vw, vh, mapW, mapH, 30, 24)
      const stationRight = fit.offsetX + 62 * TILE * fit.scale
      // estação não colada à margem direita: folga visível
      expect(vw - stationRight).toBeGreaterThan(18)
      expect(fit.offsetX).toBeGreaterThan(0)
    }
  })

  it('rota nunca atravessa telhado/rótulo do Mercado da Maré (nem outros edifícios)', () => {
    const mercado = loc('mercado')
    const anchor = anchorForLocation(mercado, 0, 1, TILE)
    // de norte, de oeste e de este, a caminho da âncora do mercado e para lá dele
    const starts = [
      { x: (mercado.x + 3) * TILE, y: (mercado.y - 4) * TILE },
      { x: (mercado.x - 5) * TILE, y: (mercado.y + 1) * TILE },
      { x: (mercado.x + mercado.w + 5) * TILE, y: (mercado.y - 2) * TILE },
      { x: 20 * TILE, y: 8 * TILE },
      { x: 52 * TILE, y: 8 * TILE },
    ]
    const ends = [anchor, { x: 52 * TILE, y: 30 * TILE }, { x: 18 * TILE, y: 30 * TILE }]
    const closed = locations.filter((l) => !l.isOutdoor && !['praca', 'praia', 'estacao_comboio', 'cais', 'cemiterio', 'paragem_autocarro'].includes(l.type))
    for (const a of starts) {
      for (const b of ends) {
        const route = routeAroundObstacles([a, b], locations, TILE)
        for (let i = 1; i < route.length; i++) {
          for (let k = 0; k <= 24; k++) {
            const x = route[i - 1].x + ((route[i].x - route[i - 1].x) * k) / 24
            const y = route[i - 1].y + ((route[i].y - route[i - 1].y) * k) / 24
            for (const l of closed) {
              const inside = x > l.x * TILE - 4 && x < (l.x + l.w) * TILE + 4
                && y > l.y * TILE - 18 && y < (l.y + l.h) * TILE + 6
              // extremos que já nascem dentro da zona (start de teste) são exceção
              const startInside = a.x > l.x * TILE - 4 && a.x < (l.x + l.w) * TILE + 4
                && a.y > l.y * TILE - 18 && a.y < (l.y + l.h) * TILE + 6
              if (!startInside) expect(inside, `${l.id} em ${Math.round(x)},${Math.round(y)}`).toBe(false)
            }
          }
        }
      }
    }
    // âncora do mercado bem à frente, pés fora do rótulo/telhado
    expect(anchor.y).toBeGreaterThanOrEqual((mercado.y + mercado.h) * TILE + 24)
  })

  it('pausar às 17:02 mantém 17:02; retomar continua dos mesmos minutos', () => {
    const world = {
      clock: { hour: 17 }, config: DEFAULT_CONFIG, speed: 1 as const,
      isPaused: false, lastRealTimestampMs: 1_000_000, clockProgressFrozen: 0,
    }
    // 1x: 150s por hora simulada; 5s reais = 2 minutos simulados
    expect(simulatedClockProgress(world, 1_005_000).label).toBe('17:02')
    applySpeedChange(world, 0, 1_005_000)
    expect(world.isPaused).toBe(true)
    expect(simulatedClockProgress(world, 1_005_000).label).toBe('17:02')
    expect(simulatedClockProgress(world, 1_600_000).label).toBe('17:02') // não recua nem avança em pausa
    applySpeedChange(world, 1, 1_600_000)
    expect(simulatedClockProgress(world, 1_600_000).label).toBe('17:02')
    expect(simulatedClockProgress(world, 1_605_000).label).toBe('17:04')
    // mudar de ritmo também não recua
    applySpeedChange(world, 4, 1_605_000)
    expect(simulatedClockProgress(world, 1_605_000).label).toBe('17:04')
  })
})
