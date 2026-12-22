import { describe, expect, it } from 'vitest'
import type { Location } from '../types/simulation'
import { createInitialLocations } from '../world/locations'
import {
  anchorForLocation, clampCamera, fitScale, houseVariant, idleWanderTarget,
  locationDepthY, sanitizeWaypoint, slotOffsets, trainOffsetAt, transitionBoost,
  wrapBubbleText,
} from '../world/renderer/layout'
import { advanceRoute, createMotion } from '../world/renderer/motion'

const TILE = 16
const { locations } = createInitialLocations()
const loc = (id: string): Location => locations.find((l) => l.id === id)!

describe('âncoras à porta (nunca sobre telhados)', () => {
  it('igreja e casas com porta no topo: âncora à frente da fachada', () => {
    for (const id of ['igreja', 'casa_1', 'casa_5', 'casa_6', 'cafe', 'escola', 'mercado']) {
      const l = loc(id)
      const bottom = (l.y + l.h) * TILE
      for (let slot = 0; slot < 6; slot++) {
        const a = anchorForLocation(l, slot, 6, TILE)
        expect(a.y).toBeGreaterThan(bottom) // à frente, não sobre o telhado
        expect(a.x).toBeGreaterThanOrEqual(l.x * TILE)
        expect(a.x).toBeLessThanOrEqual((l.x + l.w) * TILE)
      }
    }
  })

  it('estação: plataforma à frente da fachada, sem tapar o centro do letreiro', () => {
    const l = loc('estacao_comboio')
    const bottom = (l.y + l.h) * TILE
    const cx = (l.x + l.w / 2) * TILE
    for (let slot = 0; slot < 5; slot++) {
      const a = anchorForLocation(l, slot, 5, TILE)
      expect(a.y).toBeLessThan(bottom) // na plataforma
      expect(a.y + 6).toBeGreaterThan(locationDepthY(l, TILE)) // desenhado à frente da fachada
      expect(Math.abs(a.x - cx)).toBeGreaterThanOrEqual(14)
    }
  })

  it('praça: slots evitam fonte e bancos', () => {
    const l = loc('praca')
    const cx = (l.x + l.w / 2) * TILE
    const cy = (l.y + l.h / 2) * TILE
    for (let slot = 0; slot < 14; slot++) {
      const a = anchorForLocation(l, slot, 14, TILE)
      expect(Math.hypot(a.x - cx, (a.y - cy) * 1.6)).toBeGreaterThan(26) // fora da fonte
      const onBench = Math.abs(a.y - (cy + 2)) < 10 && Math.abs(Math.abs(a.x - cx) - 34) < 14
      expect(onBench).toBe(false)
    }
  })

  it('aglomerado à porta: slots separados entre si', () => {
    const l = loc('cafe')
    const anchors = Array.from({ length: 8 }, (_, i) => anchorForLocation(l, i, 8, TILE))
    for (let i = 0; i < anchors.length; i++) {
      for (let j = i + 1; j < anchors.length; j++) {
        expect(Math.hypot(anchors[i].x - anchors[j].x, anchors[i].y - anchors[j].y)).toBeGreaterThan(11)
      }
    }
    const offs = slotOffsets(9, 5)
    expect(new Set(offs.map((o) => `${o.x},${o.y}`)).size).toBe(9)
  })

  it('waypoint dentro de edifício é empurrado para a frente', () => {
    const igreja = loc('igreja')
    const inside = { x: (igreja.x + 3) * TILE, y: (igreja.y + 1) * TILE }
    const fixed = sanitizeWaypoint(inside, locations, TILE)
    expect(fixed.y).toBeGreaterThanOrEqual((igreja.y + igreja.h) * TILE)
    const outside = { x: 30 * TILE, y: 16 * TILE }
    expect(sanitizeWaypoint(outside, locations, TILE)).toEqual(outside)
  })
})

describe('balões de diálogo', () => {
  const measure = (s: string) => s.length * 5.5
  it('quebra texto longo em linhas dentro da largura máxima', () => {
    const text = 'Maria: Bom dia! Já viste o preço do peixe hoje no mercado da maré?'
    const lines = wrapBubbleText(text, measure, 138, 4)
    expect(lines.length).toBeGreaterThan(1)
    expect(lines.length).toBeLessThanOrEqual(4)
    for (const line of lines) expect(measure(line)).toBeLessThanOrEqual(138)
    expect(lines.join(' ')).toBe(text)
  })
  it('trunca com reticências sem exceder linhas nem largura', () => {
    const text = 'João: ' + 'palavra '.repeat(60)
    const lines = wrapBubbleText(text, measure, 138, 4)
    expect(lines).toHaveLength(4)
    expect(lines[3].endsWith('…')).toBe(true)
    for (const line of lines) expect(measure(line)).toBeLessThanOrEqual(138)
  })
  it('palavra gigante parte à força; texto vazio não gera linhas', () => {
    const lines = wrapBubbleText('x'.repeat(80), measure, 55, 4)
    for (const line of lines) expect(measure(line)).toBeLessThanOrEqual(55)
    expect(wrapBubbleText('   ', measure, 138)).toEqual([])
  })
})

describe('câmara', () => {
  const mapW = 64 * TILE, mapH = 42 * TILE
  it('enquadramento inicial mostra a aldeia inteira mesmo em ecrã pequeno', () => {
    const fit = fitScale(360, 320, mapW, mapH)
    expect(mapW * fit).toBeLessThanOrEqual(360)
    expect(mapH * fit).toBeLessThanOrEqual(320)
    expect(fit).toBeLessThan(0.52) // o clamp antigo cortava mar/estação
  })
  it('arrasto limitado aos limites do mundo, sem vazio', () => {
    const cam = clampCamera({ scale: 1.4, offsetX: 500, offsetY: -9999 }, 900, 560, mapW, mapH)
    expect(cam.offsetX).toBe(0)
    expect(cam.offsetY).toBe(560 - mapH * 1.4)
    const cam2 = clampCamera({ scale: 1.4, offsetX: -9999, offsetY: 300 }, 900, 560, mapW, mapH)
    expect(cam2.offsetX).toBe(900 - mapW * 1.4)
    expect(cam2.offsetY).toBe(0)
  })
  it('mapa menor que o viewport fica centrado', () => {
    const fit = fitScale(1200, 800, mapW, mapH)
    const cam = clampCamera({ scale: fit, offsetX: 400, offsetY: -200 }, 1200, 800, mapW, mapH)
    expect(cam.offsetX).toBeCloseTo((1200 - mapW * fit) / 2)
    expect(cam.offsetY).toBeCloseTo((800 - mapH * fit) / 2)
  })
})

describe('movimento e transições', () => {
  it('tick normal sem boost; salto de dia/semana acelera para ~2s', () => {
    expect(transitionBoost(600, 1)).toBeGreaterThan(1) // tick horário anima a caminhada
    expect(transitionBoost(600, 0)).toBe(1)
    const day = transitionBoost(600, 24)
    expect(day).toBeGreaterThan(2)
    expect(day).toBeLessThanOrEqual(7)
    expect(transitionBoost(600, 24 * 7)).toBeGreaterThanOrEqual(day)
    expect(transitionBoost(40, 24)).toBeGreaterThanOrEqual(1.15)
  })

  it('rota por waypoints chega à âncora a andar, sem teleporte', () => {
    const m = createMotion(0, 0)
    m.route = [{ x: 160, y: 0 }, { x: 160, y: 120 }, { x: 320, y: 120 }]
    let frames = 0
    let maxStep = 0
    let prev = { x: m.x, y: m.y }
    while (advanceRoute(m, 1 / 60) && frames < 60 * 20) {
      maxStep = Math.max(maxStep, Math.hypot(m.x - prev.x, m.y - prev.y))
      prev = { x: m.x, y: m.y }
      frames++
    }
    expect(frames).toBeGreaterThan(60) // caminhada visível, não instantânea
    expect(maxStep).toBeLessThan(6) // sem saltos entre frames
    expect(m.x).toBeCloseTo(320, 0)
    expect(m.y).toBeCloseTo(120, 0)
    expect(m.moving).toBe(false)
  })

  it('passeio ocioso fica junto à âncora e muda com o tempo', () => {
    const anchor = { x: 400, y: 300 }
    const targets = new Set<string>()
    for (let t = 0; t < 120_000; t += 4000) {
      const w = idleWanderTarget(anchor, 42, t, 11)
      expect(Math.hypot(w.x - anchor.x, w.y - anchor.y)).toBeLessThanOrEqual(11.01)
      targets.add(`${Math.round(w.x)},${Math.round(w.y)}`)
    }
    expect(targets.size).toBeGreaterThan(4) // mexe entre ticks
  })
})

describe('comboio e variedade das casas', () => {
  it('comboio entra, pára na plataforma e parte', () => {
    expect(trainOffsetAt(-1)).toBeNull()
    expect(trainOffsetAt(0)).toBe(300)
    expect(trainOffsetAt(1.15)).toBeGreaterThan(0)
    expect(trainOffsetAt(1.15)).toBeLessThan(300)
    expect(trainOffsetAt(3.5)).toBe(0) // parado na estação
    expect(trainOffsetAt(6.5)).toBeLessThan(0) // a partir para oeste
    expect(trainOffsetAt(30)).toBeNull()
  })

  it('variante da casa é determinística e varia entre casas', () => {
    expect(houseVariant('casa_1')).toEqual(houseVariant('casa_1'))
    const variants = ['casa_1', 'casa_2', 'casa_3', 'casa_4', 'casa_5', 'casa_6', 'casa_7']
      .map((id) => houseVariant(id))
    expect(new Set(variants.map((v) => v.roofColor)).size).toBeGreaterThan(2)
    expect(new Set(variants.map((v) => v.roofShape)).size).toBeGreaterThan(1)
  })
})
