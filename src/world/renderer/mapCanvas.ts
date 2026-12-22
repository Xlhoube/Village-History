// Controlador do Canvas 2D: terreno em cache + camadas vivas (mar, fumo, nuvens,
// partículas), movimento com aceleração/separação, câmara e zoom suaves,
// luz dia/noite contínua. Respeita prefers-reduced-motion.

import type { Location, WorldState } from '../../types/simulation'
import { clamp, createMotion, damp, smoothPathPoints, stepMotion, type VisualMotion } from './motion'
import { drawResidentSprite, drawStreetLamp, drawTree, drawVisitorSprite, getBuildingSprite } from './sprites'

export const TILE_SIZE = 16

interface Particle { x: number; y: number; speed: number; len: number; drift: number }

const TREES: [number, number][] = [
  [14, 7], [22, 5], [31, 4], [39, 5], [49, 6], [59, 6],
  [58, 17], [60, 24], [59, 34], [50, 36], [42, 39], [34, 38],
  [16, 38], [26, 39], [15, 16], [41, 25], [22, 15], [38, 16],
  [18, 10], [45, 11], [54, 31], [24, 34], [47, 34], [13, 31],
]
const LAMPS: [number, number][] = [
  [15, 22], [24, 21], [30, 17], [36, 17], [31, 27], [43, 21], [51, 21], [52, 29], [20, 29],
]
/** Gerador determinístico para decoração estável entre frames. */
const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }

export class VillageCanvasController {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private world: WorldState | null = null
  private agents = new Map<string, VisualMotion>()
  private visitorAgents = new Map<string, VisualMotion>()
  private particles: Particle[] = []
  private rafId: number | null = null
  private lastTime = 0
  private terrainCache: HTMLCanvasElement | null = null
  private terrainKey = ''
  readonly reducedMotion: boolean

  // Câmara atual (suavizada) e alvo
  public scale = 1
  public offsetX = 0
  public offsetY = 0
  private targetScale = 1
  private targetOffsetX = 0
  private targetOffsetY = 0
  private cameraInit = false
  private selectedResidentId: string | null = null
  private selectedLocationId: string | null = null
  private followResidentId: string | null = null

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')!
    this.reducedMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    for (let i = 0; i < 170; i++) {
      this.particles.push({
        x: Math.random() * 1150, y: Math.random() * 720,
        speed: 240 + Math.random() * 190, len: 8 + Math.random() * 9, drift: Math.random() * Math.PI * 2,
      })
    }
  }

  setWorld(world: WorldState): void {
    this.world = world
    const seen = new Set<string>()
    for (const r of world.residents) {
      if (!r.alive || r.emigrated) continue
      seen.add(r.id)
      const tx = r.x * TILE_SIZE, ty = r.y * TILE_SIZE
      const existing = this.agents.get(r.id)
      if (!existing) this.agents.set(r.id, createMotion(tx, ty))
      else { existing.targetX = tx; existing.targetY = ty }
    }
    for (const id of this.agents.keys()) if (!seen.has(id)) this.agents.delete(id)
    const seenV = new Set<string>()
    for (const v of world.visitors ?? []) {
      seenV.add(v.id)
      const tx = v.x * TILE_SIZE, ty = v.y * TILE_SIZE
      const existing = this.visitorAgents.get(v.id)
      if (!existing) this.visitorAgents.set(v.id, createMotion(tx, ty))
      else { existing.targetX = tx; existing.targetY = ty }
    }
    for (const id of this.visitorAgents.keys()) if (!seenV.has(id)) this.visitorAgents.delete(id)
  }

  setSelection(residentId: string | null, locationId: string | null): void {
    this.selectedResidentId = residentId
    this.selectedLocationId = locationId
  }
  setFollowResident(residentId: string | null): void { this.followResidentId = residentId }

  captureThumbnail(): string | null {
    try {
      const thumb = document.createElement('canvas')
      thumb.width = 320; thumb.height = 210
      const tctx = thumb.getContext('2d')
      if (!tctx) return null
      tctx.fillStyle = '#2d6a87'; tctx.fillRect(0, 0, 320, 210)
      tctx.drawImage(this.canvas, 0, 0, 320, 210)
      return thumb.toDataURL('image/jpeg', 0.55)
    } catch { return null }
  }

  fitToViewport(width: number, height: number): void {
    if (!this.world) return
    const mapPxW = this.world.mapWidth * TILE_SIZE
    const mapPxH = this.world.mapHeight * TILE_SIZE
    const fit = Math.min(width / mapPxW, height / mapPxH)
    this.targetScale = clamp(fit, 0.52, 1.85)
    this.targetOffsetX = (width - mapPxW * this.targetScale) / 2
    this.targetOffsetY = (height - mapPxH * this.targetScale) / 2
    if (!this.cameraInit || this.reducedMotion) {
      this.scale = this.targetScale; this.offsetX = this.targetOffsetX; this.offsetY = this.targetOffsetY
      this.cameraInit = true
    }
  }

  /** Zoom suave centrado num ponto do ecrã (botões, roda e pinça). */
  zoomAt(cx: number, cy: number, factor: number): void {
    const next = clamp(this.targetScale * factor, 0.5, 2.6)
    const wx = (cx - this.targetOffsetX) / this.targetScale
    const wy = (cy - this.targetOffsetY) / this.targetScale
    this.targetScale = next
    this.targetOffsetX = cx - wx * next
    this.targetOffsetY = cy - wy * next
    if (this.reducedMotion) { this.scale = next; this.offsetX = this.targetOffsetX; this.offsetY = this.targetOffsetY }
  }

  panBy(dx: number, dy: number): void {
    this.targetOffsetX += dx; this.targetOffsetY += dy
    this.offsetX += dx; this.offsetY += dy // arrastar responde já, sem atraso
  }

  start(): void {
    if (this.rafId !== null) return
    this.lastTime = performance.now()
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - this.lastTime) / 1000)
      this.lastTime = now
      this.render(now, dt)
      this.rafId = requestAnimationFrame(loop)
    }
    this.rafId = requestAnimationFrame(loop)
  }
  stop(): void {
    if (this.rafId !== null) { cancelAnimationFrame(this.rafId); this.rafId = null }
  }

  pickAt(clientX: number, clientY: number): { residentId?: string; locationId?: string } {
    if (!this.world) return {}
    const rect = this.canvas.getBoundingClientRect()
    const worldX = (clientX - rect.left - this.offsetX) / this.scale
    const worldY = (clientY - rect.top - this.offsetY) / this.scale
    let best: { id: string; dist: number } | null = null
    for (const r of this.world.residents) {
      if (!r.alive || r.emigrated) continue
      const vis = this.agents.get(r.id)
      if (!vis) continue
      const dist = Math.hypot(worldX - vis.x, worldY - (vis.y - 10))
      if (dist <= 17 && (!best || dist < best.dist)) best = { id: r.id, dist }
    }
    if (best) return { residentId: best.id }
    for (const loc of this.world.locations) {
      const lx = loc.x * TILE_SIZE, ly = loc.y * TILE_SIZE
      if (worldX >= lx && worldX <= lx + loc.w * TILE_SIZE && worldY >= ly && worldY <= ly + loc.h * TILE_SIZE) {
        return { locationId: loc.id }
      }
    }
    return {}
  }

  private render(now: number, dt: number): void {
    const world = this.world
    if (!world) return
    const ctx = this.ctx
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const cssW = this.canvas.width / dpr
    const cssH = this.canvas.height / dpr
    const mapPxW = world.mapWidth * TILE_SIZE
    const mapPxH = world.mapHeight * TILE_SIZE
    const lightsOn = world.clock.ambientLight < 0.55

    // movimento dos agentes (com separação)
    const all = [...this.agents.values(), ...this.visitorAgents.values()]
    for (const m of all) {
      const neighbours = all.filter((o) => o !== m && Math.abs(o.x - m.x) < 18 && Math.abs(o.y - m.y) < 18)
      stepMotion(m, dt, neighbours, this.reducedMotion)
    }

    // câmara: seguir residente ou suavizar para o alvo
    if (this.followResidentId) {
      const t = this.agents.get(this.followResidentId)
      if (t) {
        this.targetOffsetX = cssW / 2 - t.x * this.targetScale
        this.targetOffsetY = cssH / 2 - t.y * this.targetScale
      }
    }
    const lambda = this.reducedMotion ? 100 : 7
    this.scale = damp(this.scale, this.targetScale, lambda, dt)
    this.offsetX = damp(this.offsetX, this.targetOffsetX, lambda, dt)
    this.offsetY = damp(this.offsetY, this.targetOffsetY, lambda, dt)

    ctx.save()
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    // fundo fora do mapa: mar/campo com gradiente, sem barras duras
    const bg = ctx.createLinearGradient(0, 0, cssW, 0)
    bg.addColorStop(0, '#2b6d8c'); bg.addColorStop(0.32, '#7fae9d'); bg.addColorStop(1, this.grassColor(world))
    ctx.fillStyle = bg; ctx.fillRect(0, 0, cssW, cssH)

    ctx.translate(this.offsetX, this.offsetY)
    ctx.scale(this.scale, this.scale)
    ctx.imageSmoothingEnabled = true

    // 1. terreno+caminhos+praça (cache) e mar animado por cima
    ctx.drawImage(this.terrain(world, mapPxW, mapPxH), 0, 0)
    this.drawSeaAnimation(ctx, mapPxH, now, world)
    this.drawOutdoorDynamic(ctx, world, now, lightsOn)

    // 2. árvores e edifícios por profundidade
    type Item = { y: number; draw: () => void }
    const items: Item[] = []
    TREES.forEach(([tx, ty], i) => items.push({
      y: ty * TILE_SIZE,
      draw: () => drawTree(ctx, tx * TILE_SIZE, ty * TILE_SIZE, i, world.clock.season, now, this.reducedMotion),
    }))
    for (const loc of world.locations) {
      if (loc.type === 'praia' || loc.type === 'praca') continue
      items.push({ y: (loc.y + loc.h) * TILE_SIZE, draw: () => this.drawLocation(ctx, loc, lightsOn, world) })
    }
    items.sort((a, b) => a.y - b.y).forEach((i) => i.draw())

    // fumo das chaminés e barco a balançar
    this.drawSmoke(ctx, world, now)
    this.drawBoat(ctx, world, now)

    for (const [lx, ly] of LAMPS) drawStreetLamp(ctx, lx * TILE_SIZE, ly * TILE_SIZE, false, now, this.reducedMotion)

    // 3. pessoas (residentes + visitantes) por profundidade
    type Person = { y: number; draw: () => void }
    const people: Person[] = []
    for (const r of world.residents) {
      if (!r.alive || r.emigrated) continue
      const vis = this.agents.get(r.id)
      if (!vis) continue
      people.push({
        y: vis.y,
        draw: () => drawResidentSprite(ctx, r, vis.x, vis.y, r.id === this.selectedResidentId, now, vis.moving, vis, this.reducedMotion),
      })
    }
    for (const v of world.visitors ?? []) {
      const vis = this.visitorAgents.get(v.id)
      if (!vis) continue
      people.push({
        y: vis.y,
        draw: () => drawVisitorSprite(ctx, v.kind, v.firstName, vis.x, vis.y, now, vis, vis.moving, this.reducedMotion),
      })
    }
    people.sort((a, b) => a.y - b.y).forEach((p) => p.draw())

    this.drawLabels(ctx, world)
    this.drawDialogueBubbles(ctx, world, now)

    // 4. luz, nuvens, meteorologia, halos dos candeeiros por cima da noite
    this.drawLighting(ctx, mapPxW, mapPxH, world, now)
    if (lightsOn) for (const [lx, ly] of LAMPS) drawStreetLamp(ctx, lx * TILE_SIZE, ly * TILE_SIZE, true, now, this.reducedMotion)
    this.drawWeather(ctx, mapPxW, mapPxH, dt, world, now)

    ctx.restore()
  }

  private grassColor(world: WorldState): string {
    return world.clock.season === 'verao' ? '#9db071'
      : world.clock.season === 'outono' ? '#a8a468'
      : world.clock.season === 'inverno' ? '#7f9a78' : '#8db379'
  }

  /** Terreno estático em cache: relva texturada, campos, areia, caminhos curvos, praça. */
  private terrain(world: WorldState, w: number, h: number): HTMLCanvasElement {
    const key = `${world.clock.season}_${world.weather.isSevereStorm ? 'storm' : 'calm'}_${w}x${h}_${world.edges.length}`
    if (this.terrainCache && this.terrainKey === key) return this.terrainCache
    const canvas = document.createElement('canvas')
    canvas.width = w; canvas.height = h
    const ctx = canvas.getContext('2d')!
    const seaW = 10 * TILE_SIZE, sandW = 5 * TILE_SIZE
    const season = world.clock.season

    // relva com gradiente e manchas orgânicas
    const g = ctx.createLinearGradient(seaW, 0, w, h)
    g.addColorStop(0, this.grassColor(world))
    g.addColorStop(1, season === 'verao' ? '#8fa45f' : season === 'outono' ? '#98955c' : '#74976e')
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h)
    const patchCols = ['rgba(54,92,58,0.16)', 'rgba(255,255,220,0.10)', 'rgba(70,110,60,0.14)']
    for (let i = 0; i < 130; i++) {
      const gx = seaW + sandW + hash(i * 3 + 1) * (w - seaW - sandW - 20)
      const gy = hash(i * 7 + 2) * (h - 16)
      ctx.fillStyle = patchCols[i % 3]
      ctx.beginPath(); ctx.ellipse(gx, gy, 14 + hash(i) * 30, 8 + hash(i + 9) * 15, hash(i + 4) * 3, 0, Math.PI * 2); ctx.fill()
    }
    // tufos de relva e flores
    for (let i = 0; i < 420; i++) {
      const gx = seaW + sandW + 6 + hash(i * 13 + 5) * (w - seaW - sandW - 12)
      const gy = 4 + hash(i * 17 + 6) * (h - 8)
      ctx.strokeStyle = i % 5 === 0 ? 'rgba(60,110,55,0.55)' : 'rgba(80,130,70,0.45)'
      ctx.lineWidth = 1.1
      ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx - 1.6, gy - 4.4); ctx.moveTo(gx + 1.8, gy); ctx.lineTo(gx + 3, gy - 4); ctx.stroke()
      if (season !== 'inverno' && i % 9 === 0) {
        ctx.fillStyle = ['#ffffff', '#fbbf24', '#f9a8d4', '#c4b5fd'][i % 4]
        ctx.beginPath(); ctx.arc(gx + 4, gy - 3, 1.8, 0, Math.PI * 2); ctx.fill()
      }
    }
    // leiras/campos a este
    ctx.fillStyle = 'rgba(190,160,90,0.20)'
    ctx.save(); ctx.translate(w - 150, 26); ctx.rotate(0.06); ctx.fillRect(0, 0, 132, 74); ctx.restore()
    ctx.strokeStyle = 'rgba(150,120,60,0.35)'; ctx.lineWidth = 2
    for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.moveTo(w - 146, 36 + i * 12); ctx.lineTo(w - 22, 30 + i * 12); ctx.stroke() }

    // areia com textura e dunas
    const sand = ctx.createLinearGradient(seaW - 14, 0, seaW + sandW + 14, 0)
    sand.addColorStop(0, '#f0deb4'); sand.addColorStop(0.6, '#ead8b1'); sand.addColorStop(1, '#ddc491')
    ctx.fillStyle = sand; ctx.fillRect(seaW - 14, 0, sandW + 28, h)
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = i % 3 ? 'rgba(190,160,105,0.35)' : 'rgba(255,248,225,0.5)'
      ctx.beginPath(); ctx.arc(seaW - 8 + hash(i * 19) * (sandW + 16), hash(i * 23) * h, 1.3, 0, Math.PI * 2); ctx.fill()
    }
    ctx.fillStyle = 'rgba(205,180,125,0.5)'
    for (let i = 0; i < 9; i++) {
      ctx.beginPath(); ctx.ellipse(seaW + sandW - 4, 30 + i * 74, 17, 9, 0.2, 0, Math.PI * 2); ctx.fill()
    }
    // passeio marítimo
    ctx.fillStyle = '#c9c0b2'; ctx.fillRect(seaW + sandW + 8, 0, 13, h)
    ctx.strokeStyle = 'rgba(120,110,95,0.5)'; ctx.lineWidth = 1
    for (let y = 0; y < h; y += 16) { ctx.beginPath(); ctx.moveTo(seaW + sandW + 8, y); ctx.lineTo(seaW + sandW + 21, y); ctx.stroke() }
    ctx.fillStyle = '#8a7f6d'; ctx.fillRect(seaW + sandW + 20, 0, 3, h)

    // mar base (animação por cima)
    const sea = ctx.createLinearGradient(0, 0, seaW, 0)
    if (world.weather.isSevereStorm) { sea.addColorStop(0, '#1f3d4d'); sea.addColorStop(1, '#2c5568') }
    else { sea.addColorStop(0, '#256d8f'); sea.addColorStop(0.7, '#2e86a8'); sea.addColorStop(1, '#45a3ba') }
    ctx.fillStyle = sea; ctx.fillRect(0, 0, seaW, h)

    this.drawPaths(ctx, world)
    this.drawPracaBase(ctx, world)

    this.terrainCache = canvas
    this.terrainKey = key
    return canvas
  }

  private drawPaths(ctx: CanvasRenderingContext2D, world: WorldState): void {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'
    const passes: [string, number][] = [['rgba(120,100,75,0.55)', 17], ['#d8c9ae', 14], ['#ece1cc', 9]]
    for (const [color, width] of passes) {
      ctx.strokeStyle = color; ctx.lineWidth = width
      for (const edge of world.edges) {
        if (edge.waypoints.length < 2) continue
        const pts = smoothPathPoints(edge.waypoints.map((p) => ({ x: p.x * TILE_SIZE, y: p.y * TILE_SIZE })), 7)
        ctx.beginPath()
        ctx.moveTo(pts[0].x, pts[0].y)
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
        ctx.stroke()
      }
    }
    // pedras da calçada
    ctx.fillStyle = 'rgba(150,130,100,0.35)'
    for (const edge of world.edges) {
      const pts = smoothPathPoints(edge.waypoints.map((p) => ({ x: p.x * TILE_SIZE, y: p.y * TILE_SIZE })), 4)
      pts.forEach((p, i) => {
        if (i % 2) return
        ctx.beginPath(); ctx.arc(p.x + (hash(i * 31 + p.x) - 0.5) * 7, p.y + (hash(i * 37 + p.y) - 0.5) * 7, 1.5, 0, Math.PI * 2); ctx.fill()
      })
    }
  }

  private drawPracaBase(ctx: CanvasRenderingContext2D, world: WorldState): void {
    const praca = world.locations.find((l) => l.id === 'praca')
    if (!praca) return
    const x = praca.x * TILE_SIZE, y = praca.y * TILE_SIZE, w = praca.w * TILE_SIZE, h = praca.h * TILE_SIZE
    ctx.fillStyle = 'rgba(90,75,55,0.35)'
    ctx.beginPath(); ctx.roundRect(x + 3, y + 5, w, h, 10); ctx.fill()
    ctx.fillStyle = '#e9dfca'
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.fill()
    // calçada portuguesa: xadrez suave
    ctx.save()
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.clip()
    for (let gx = x; gx < x + w; gx += 16) {
      for (let gy = y; gy < y + h; gy += 16) {
        if (((gx + gy) / 16) % 2 === 0) { ctx.fillStyle = 'rgba(140,120,90,0.13)'; ctx.fillRect(gx, gy, 16, 16) }
      }
    }
    ctx.restore()
    ctx.strokeStyle = '#b7a582'; ctx.lineWidth = 3
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.stroke()
    // canteiros nos cantos
    for (const [cx, cy] of [[x + 18, y + 16], [x + w - 18, y + 16], [x + 18, y + h - 16], [x + w - 18, y + h - 16]] as const) {
      ctx.fillStyle = '#5d8a5e'
      ctx.beginPath(); ctx.ellipse(cx, cy, 15, 9, 0, 0, Math.PI * 2); ctx.fill()
      const cols = ['#e11d48', '#f59e0b', '#ffffff', '#ec4899']
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = cols[i % 4]
        ctx.beginPath(); ctx.arc(cx - 10 + hash(cx + i * 7) * 20, cy - 5 + hash(cy + i * 11) * 10, 2.2, 0, Math.PI * 2); ctx.fill()
      }
    }
    // bancos
    ctx.fillStyle = '#7a5a41'
    for (const [bx, by] of [[x + w / 2 - 42, y + h / 2 - 4], [x + w / 2 + 26, y + h / 2 - 4]] as const) {
      ctx.fillRect(bx, by, 16, 4); ctx.fillRect(bx, by + 6, 16, 3)
      ctx.fillRect(bx + 1, by + 4, 3, 7); ctx.fillRect(bx + 12, by + 4, 3, 7)
    }
  }

  private drawSeaAnimation(ctx: CanvasRenderingContext2D, h: number, now: number, world: WorldState): void {
    const seaW = 10 * TILE_SIZE
    const t = this.reducedMotion ? 0 : now
    // brilhos/ondas em movimento
    ctx.strokeStyle = 'rgba(220,245,252,0.35)'; ctx.lineWidth = 2; ctx.lineCap = 'round'
    for (let i = 0; i < 26; i++) {
      const baseY = (i * 53) % h
      const drift = ((t / 46 + i * 37) % 130) - 20
      const wx = 12 + hash(i * 41) * (seaW - 60) + Math.sin(t / 900 + i) * 5
      ctx.beginPath()
      ctx.moveTo(wx, baseY + drift * 0.12)
      ctx.quadraticCurveTo(wx + 13, baseY + drift * 0.12 - 4, wx + 27, baseY + drift * 0.12)
      ctx.stroke()
    }
    // espuma na rebentação (vai e vem)
    const surge = Math.sin(t / 1150) * 7
    for (let wy = -20; wy < h + 20; wy += 30) {
      const shift = Math.sin(t / 620 + wy / 46) * 4
      ctx.fillStyle = 'rgba(245,252,253,0.78)'
      ctx.beginPath(); ctx.ellipse(seaW - 12 + surge + shift, wy, 9, 15, 0.15, 0, Math.PI * 2); ctx.fill()
      ctx.fillStyle = 'rgba(245,252,253,0.42)'
      ctx.beginPath(); ctx.ellipse(seaW - 34 - shift, wy + 13, 15, 4.5, 0, 0, Math.PI * 2); ctx.fill()
    }
    if (world.weather.isSevereStorm && !this.reducedMotion) {
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2.6
      for (let i = 0; i < 8; i++) {
        const wy = (i * 97 + (t / 14) % 97) % h
        ctx.beginPath(); ctx.moveTo(seaW - 58, wy); ctx.quadraticCurveTo(seaW - 30, wy - 9, seaW - 6, wy); ctx.stroke()
      }
    }
  }

  private drawOutdoorDynamic(ctx: CanvasRenderingContext2D, world: WorldState, now: number, lightsOn: boolean): void {
    const t = this.reducedMotion ? 0 : now
    const praca = world.locations.find((l) => l.id === 'praca')
    if (praca) {
      const cx = (praca.x + praca.w / 2) * TILE_SIZE
      const cy = (praca.y + praca.h / 2) * TILE_SIZE
      // fonte com água a ondular e repuxo
      ctx.fillStyle = '#9db4bd'
      ctx.beginPath(); ctx.ellipse(cx, cy + 3, 25, 13, 0, 0, Math.PI * 2); ctx.fill()
      const wg = ctx.createRadialGradient(cx - 5, cy - 3, 3, cx, cy, 24)
      wg.addColorStop(0, '#8fd0e8'); wg.addColorStop(1, '#3f8fb5')
      ctx.fillStyle = wg
      ctx.beginPath(); ctx.ellipse(cx, cy, 22, 11, 0, 0, Math.PI * 2); ctx.fill()
      ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = 1.6
      for (let i = 0; i < 3; i++) {
        const rr2 = 5 + ((t / 420 + i * 6) % 17)
        ctx.globalAlpha = Math.max(0, 0.75 - rr2 / 26)
        ctx.beginPath(); ctx.ellipse(cx, cy, rr2, rr2 * 0.5, 0, 0, Math.PI * 2); ctx.stroke()
      }
      ctx.globalAlpha = 1
      ctx.fillStyle = '#7d97a3'; ctx.fillRect(cx - 2.4, cy - 15, 4.8, 15)
      ctx.strokeStyle = 'rgba(200,235,250,0.9)'; ctx.lineWidth = 2; ctx.lineCap = 'round'
      const spray = 3 + Math.sin(t / 260) * 1.2
      ctx.beginPath()
      ctx.moveTo(cx, cy - 15); ctx.quadraticCurveTo(cx - spray - 6, cy - 24, cx - 13, cy - 4)
      ctx.moveTo(cx, cy - 15); ctx.quadraticCurveTo(cx + spray + 6, cy - 24, cx + 13, cy - 4)
      ctx.stroke()
      // decorações de festa
      if (world.clock.activeHoliday && !world.clock.holidayPostponed) {
        const x = praca.x * TILE_SIZE, y = praca.y * TILE_SIZE, w = praca.w * TILE_SIZE, h = praca.h * TILE_SIZE
        const deco = world.clock.holidayDecoration
        const colors = deco === 'natal' ? ['#b91c1c', '#15803d', '#facc15', '#ffffff']
          : deco === 'carnaval' ? ['#ec4899', '#f59e0b', '#3b82f6', '#10b981']
          : deco === 'pascoa' ? ['#f9a8d4', '#fde047', '#a7f3d0', '#c4b5fd']
          : ['#e11d48', '#f59e0b', '#2563eb', '#10b981']
        // grinaldas penduradas com bandeirinhas a ondular
        for (const gy of [y + 9, y + h - 9]) {
          ctx.strokeStyle = 'rgba(90,70,50,0.6)'; ctx.lineWidth = 1.2
          ctx.beginPath(); ctx.moveTo(x + 4, gy)
          ctx.quadraticCurveTo(x + w / 2, gy + 13, x + w - 4, gy); ctx.stroke()
          for (let i = 0; i < 11; i++) {
            const bx = x + 10 + i * ((w - 20) / 10)
            const sag = Math.sin((i / 10) * Math.PI) * 11
            const flutter = Math.sin(t / 300 + i * 1.4) * 1.8
            ctx.fillStyle = colors[i % colors.length]
            ctx.beginPath()
            ctx.moveTo(bx - 4.5, gy + sag); ctx.lineTo(bx + 4.5, gy + sag); ctx.lineTo(bx + flutter, gy + sag + 9)
            ctx.closePath(); ctx.fill()
          }
        }
        if (deco === 'natal') {
          const tx = x + w - 24, ty = y + h / 2
          drawTree(ctx, tx, ty + 12, 2, 'inverno', now, this.reducedMotion)
          for (let i = 0; i < 9; i++) {
            ctx.fillStyle = colors[i % 4]
            ctx.beginPath(); ctx.arc(tx - 9 + hash(i * 13) * 18, ty - 16 + hash(i * 17) * 24, 2.1, 0, Math.PI * 2); ctx.fill()
          }
          ctx.fillStyle = '#facc15'
          ctx.beginPath(); ctx.arc(tx, ty - 27, 3.4, 0, Math.PI * 2); ctx.fill()
        }
      }
      if (lightsOn) {
        ctx.fillStyle = 'rgba(255,224,130,0.13)'
        ctx.beginPath(); ctx.roundRect(praca.x * TILE_SIZE, praca.y * TILE_SIZE, praca.w * TILE_SIZE, praca.h * TILE_SIZE, 10); ctx.fill()
      }
    }
    // guarda-sóis e toalhas na praia
    const beach = world.locations.find((l) => l.id === 'praia')
    if (beach && (world.weather.condition === 'sol' || world.weather.condition === 'onda_calor')) {
      const spots: [number, number, string][] = [
        [11.2, 16, '#e05a47'], [12.1, 20, '#2563a6'], [11.3, 25, '#e0a938'], [12.2, 28.5, '#2f855a'], [11.6, 33, '#7c3aed'],
      ]
      for (const [ux, uy, color] of spots) {
        const x = ux * TILE_SIZE, y = uy * TILE_SIZE
        ctx.fillStyle = 'rgba(120,90,50,0.30)'
        ctx.beginPath(); ctx.ellipse(x + 5, y + 6, 11, 4, 0.3, 0, Math.PI * 2); ctx.fill()
        ctx.fillStyle = color
        ctx.beginPath(); ctx.ellipse(x + 8, y + 9, 7, 3.4, 0.5, 0, Math.PI * 2); ctx.fill() // toalha
        ctx.strokeStyle = '#8a7f6d'; ctx.lineWidth = 1.8
        ctx.beginPath(); ctx.moveTo(x, y + 5); ctx.lineTo(x, y - 6); ctx.stroke()
        for (let i = 0; i < 6; i++) {
          ctx.fillStyle = i % 2 ? '#ffffff' : color
          ctx.beginPath()
          ctx.moveTo(x, y - 9)
          ctx.arc(x, y - 5, 11.5, Math.PI + (i * Math.PI) / 6, Math.PI + ((i + 1) * Math.PI) / 6)
          ctx.closePath(); ctx.fill()
        }
      }
    }
  }

  private drawLocation(ctx: CanvasRenderingContext2D, loc: Location, lightsOn: boolean, world: WorldState): void {
    const px = loc.x * TILE_SIZE, py = loc.y * TILE_SIZE
    ctx.drawImage(getBuildingSprite(loc, TILE_SIZE, lightsOn), px, py)
    if (loc.id === this.selectedLocationId) {
      ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 2.6
      ctx.beginPath(); ctx.roundRect(px - 3, py - 3, loc.w * TILE_SIZE + 6, loc.h * TILE_SIZE + 6, 8); ctx.stroke()
    }
    if (loc.serviceId) {
      const srv = world.services.find((s) => s.id === loc.serviceId)
      if (srv) {
        const cx = px + loc.w * TILE_SIZE - 6, cy = py + 6
        ctx.fillStyle = srv.isOpen ? '#10b981' : '#dc2626'
        ctx.beginPath(); ctx.arc(cx, cy, 4.6, 0, Math.PI * 2); ctx.fill()
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6; ctx.stroke()
      }
    }
  }

  private drawSmoke(ctx: CanvasRenderingContext2D, world: WorldState, now: number): void {
    if (this.reducedMotion) return
    const wind = world.weather.windKmh / 40
    for (const loc of world.locations) {
      if (loc.type !== 'padaria' && loc.type !== 'casa') continue
      const srv = loc.serviceId ? world.services.find((s) => s.id === loc.serviceId) : null
      if (loc.type === 'padaria' && srv && !srv.isOpen) continue
      const cx = (loc.x + loc.w) * TILE_SIZE - 21
      const cy = loc.y * TILE_SIZE + 2
      for (let i = 0; i < 5; i++) {
        const life = ((now / 2600 + i / 5 + hash(loc.x * 10 + loc.y)) % 1)
        const x = cx + life * (10 + wind * 16) + Math.sin(now / 700 + i * 2) * 2
        const y = cy - life * 30
        ctx.fillStyle = `rgba(245,247,250,${0.42 * (1 - life)})`
        ctx.beginPath(); ctx.arc(x, y, 3 + life * 7, 0, Math.PI * 2); ctx.fill()
      }
    }
  }

  private drawBoat(ctx: CanvasRenderingContext2D, world: WorldState, now: number): void {
    const cais = world.locations.find((l) => l.id === 'cais')
    if (!cais) return
    const t = this.reducedMotion ? 0 : now
    const x = (cais.x + 1.6) * TILE_SIZE
    const y = (cais.y + cais.h - 0.4) * TILE_SIZE + Math.sin(t / 900) * 2.2
    ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(t / 1100) * 0.045)
    ctx.fillStyle = 'rgba(255,255,255,0.4)'
    ctx.beginPath(); ctx.ellipse(0, 9, 30, 4.5, 0, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#2563a6'
    ctx.beginPath(); ctx.moveTo(-27, 0); ctx.lineTo(27, 0); ctx.lineTo(19, 9); ctx.lineTo(-19, 9); ctx.closePath(); ctx.fill()
    ctx.fillStyle = '#f8fafc'; ctx.fillRect(-27, -3.4, 54, 3.6)
    ctx.fillStyle = '#e8e2d4'; ctx.beginPath(); ctx.roundRect(-13, -13, 26, 10, 3); ctx.fill()
    ctx.fillStyle = '#7fb2cc'
    for (let i = 0; i < 3; i++) ctx.fillRect(-9 + i * 8, -10.5, 5.4, 5)
    ctx.strokeStyle = '#5f4630'; ctx.lineWidth = 2
    ctx.beginPath(); ctx.moveTo(16, -3); ctx.lineTo(16, -19); ctx.stroke()
    ctx.fillStyle = '#e11d48'
    ctx.beginPath(); ctx.moveTo(16, -19); ctx.lineTo(25 + Math.sin(t / 240) * 1.6, -16.4); ctx.lineTo(16, -14); ctx.closePath(); ctx.fill()
    ctx.restore()
  }

  private drawLabels(ctx: CanvasRenderingContext2D, world: WorldState): void {
    ctx.save()
    ctx.font = '600 9px "Plus Jakarta Sans", system-ui, sans-serif'
    ctx.textAlign = 'center'
    for (const loc of world.locations) {
      if (loc.type === 'casa' && loc.id !== this.selectedLocationId) continue
      const cx = (loc.x + loc.w / 2) * TILE_SIZE
      const cy = loc.type === 'praia' ? (loc.y + 4) * TILE_SIZE : (loc.y + loc.h) * TILE_SIZE + 10
      const tw = ctx.measureText(loc.name).width + 13
      ctx.fillStyle = 'rgba(60,45,25,0.20)'
      ctx.beginPath(); ctx.roundRect(cx - tw / 2, cy - 7.5, tw, 13.5, 6.5); ctx.fill()
      ctx.fillStyle = 'rgba(255,252,245,0.92)'
      ctx.beginPath(); ctx.roundRect(cx - tw / 2, cy - 9, tw, 13.5, 6.5); ctx.fill()
      ctx.fillStyle = '#1e293b'
      ctx.fillText(loc.name, cx, cy + 1.2)
    }
    ctx.restore()
  }

  private drawDialogueBubbles(ctx: CanvasRenderingContext2D, world: WorldState, now: number): void {
    ctx.save()
    ctx.font = '500 9.5px "Plus Jakarta Sans", system-ui, sans-serif'
    ctx.textAlign = 'center'
    const placed: { x: number; y: number; w: number; h: number }[] = []
    for (const d of world.activeDialogues.slice(0, 3)) {
      const speaker = this.agents.get(d.speakerId)
      const bx = speaker ? speaker.x : d.x * TILE_SIZE
      const anchorY = speaker ? speaker.y - 34 : d.y * TILE_SIZE - 38
      let by = anchorY - 12 + (this.reducedMotion ? 0 : Math.sin(now / 700 + bx) * 1.4)
      const raw = `${d.speakerName}: ${d.lines[0]?.text ?? ''}`
      const text = raw.length > 46 ? `${raw.slice(0, 44)}…` : raw
      const bw = Math.min(238, ctx.measureText(text).width + 17)
      const bh = 20
      for (const prev of placed) {
        if (Math.abs(bx - prev.x) < (bw + prev.w) / 2 + 4 && Math.abs(by - prev.y) < bh + 5) by = prev.y - bh - 7
      }
      placed.push({ x: bx, y: by, w: bw, h: bh })
      ctx.fillStyle = 'rgba(60,45,25,0.18)'
      ctx.beginPath(); ctx.roundRect(bx - bw / 2, by - 11, bw, bh, 8); ctx.fill()
      ctx.fillStyle = 'rgba(255,253,248,0.97)'
      ctx.strokeStyle = '#2563a6'; ctx.lineWidth = 1.4
      ctx.beginPath(); ctx.roundRect(bx - bw / 2, by - 13, bw, bh, 8); ctx.fill(); ctx.stroke()
      // cauda do balão
      ctx.beginPath()
      ctx.moveTo(bx - 5, by + bh - 13.5); ctx.lineTo(bx + 5, by + bh - 13.5); ctx.lineTo(bx, anchorY + 2)
      ctx.closePath(); ctx.fillStyle = 'rgba(255,253,248,0.97)'; ctx.fill()
      ctx.fillStyle = '#1e293b'
      ctx.fillText(text, bx, by + 0.5)
    }
    ctx.restore()
  }

  /** Luz contínua: noite azul, amanhecer dourado, pôr-do-sol laranja, estrelas e nuvens. */
  private drawLighting(ctx: CanvasRenderingContext2D, w: number, h: number, world: WorldState, now: number): void {
    const light = clamp(world.clock.ambientLight, 0, 1)
    const phase = world.clock.dayPhase
    if (phase === 'amanhecer' || phase === 'por_do_sol') {
      const warm = phase === 'por_do_sol' ? '234,118,56' : '251,191,114'
      const grad = ctx.createLinearGradient(0, 0, w, h * 0.4)
      grad.addColorStop(0, `rgba(${warm},0.30)`)
      grad.addColorStop(1, `rgba(${warm},0.05)`)
      ctx.fillStyle = grad; ctx.fillRect(0, 0, w, h)
    }
    const darkness = clamp((0.72 - light) / 0.72, 0, 1) * 0.46
    if (darkness > 0.01) {
      const grad = ctx.createLinearGradient(0, 0, 0, h)
      grad.addColorStop(0, `rgba(14,24,52,${darkness})`)
      grad.addColorStop(1, `rgba(20,32,62,${darkness * 0.82})`)
      ctx.fillStyle = grad; ctx.fillRect(0, 0, w, h)
      if (darkness > 0.3) {
        for (let i = 0; i < 70; i++) {
          const sx = hash(i * 43) * w, sy = hash(i * 47) * h * 0.75
          const tw = this.reducedMotion ? 0.8 : 0.45 + Math.abs(Math.sin(now / 900 + i * 2.4)) * 0.55
          ctx.fillStyle = `rgba(255,255,240,${(darkness - 0.28) * 2.4 * tw})`
          ctx.beginPath(); ctx.arc(sx, sy, hash(i) > 0.85 ? 1.7 : 1.05, 0, Math.PI * 2); ctx.fill()
        }
        // lua
        ctx.fillStyle = 'rgba(248,244,220,0.95)'
        ctx.beginPath(); ctx.arc(w - 74, 52, 15, 0, Math.PI * 2); ctx.fill()
        ctx.fillStyle = 'rgba(20,32,62,0.92)'
        ctx.beginPath(); ctx.arc(w - 66, 47, 13, 0, Math.PI * 2); ctx.fill()
      }
    }
    // sombras de nuvens a deslizar (dia nublado ou sol)
    if (!this.reducedMotion && darkness < 0.25 && world.weather.condition !== 'temporal') {
      const speed = 6 + world.weather.windKmh * 0.55
      for (let i = 0; i < 4; i++) {
        const cx = ((now / 1000 * speed + i * 330) % (w + 420)) - 210
        const cy = 60 + i * 150 + Math.sin(now / 5000 + i) * 18
        const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, 150)
        grad.addColorStop(0, 'rgba(50,70,60,0.13)'); grad.addColorStop(1, 'rgba(50,70,60,0)')
        ctx.fillStyle = grad
        ctx.beginPath(); ctx.ellipse(cx, cy, 155, 62, 0.25, 0, Math.PI * 2); ctx.fill()
      }
    }
    // vinheta suave
    const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.max(w, h) * 0.72)
    vg.addColorStop(0, 'rgba(20,30,40,0)'); vg.addColorStop(1, 'rgba(20,30,40,0.14)')
    ctx.fillStyle = vg; ctx.fillRect(0, 0, w, h)
  }

  private drawWeather(ctx: CanvasRenderingContext2D, w: number, h: number, dt: number, world: WorldState, now: number): void {
    const { rainIntensity, fogIntensity, windKmh, temperature } = world.weather
    if (fogIntensity > 0.12) {
      for (let i = 0; i < 4; i++) {
        const fy = (i * 190 + (this.reducedMotion ? 0 : Math.sin(now / 6000 + i * 2) * 26)) % h
        const grad = ctx.createLinearGradient(0, fy - 55, 0, fy + 55)
        grad.addColorStop(0, 'rgba(230,238,242,0)')
        grad.addColorStop(0.5, `rgba(230,238,242,${Math.min(0.42, fogIntensity * 0.5)})`)
        grad.addColorStop(1, 'rgba(230,238,242,0)')
        ctx.fillStyle = grad; ctx.fillRect(0, fy - 55, w, 110)
      }
    }
    if (rainIntensity <= 0.1 || this.reducedMotion) return
    const snowing = temperature <= 2.5
    const active = Math.floor(this.particles.length * rainIntensity)
    const tilt = (windKmh / 60) * 7
    if (snowing) {
      ctx.fillStyle = 'rgba(255,255,255,0.92)'
      for (let i = 0; i < active; i++) {
        const p = this.particles[i]
        p.y += p.speed * 0.22 * dt
        p.x += Math.sin(now / 700 + p.drift) * 22 * dt - tilt * 4 * dt
        if (p.y > h) { p.y = -6; p.x = Math.random() * (w + 80) }
        ctx.beginPath(); ctx.arc(p.x, p.y, 1.6 + (i % 3) * 0.7, 0, Math.PI * 2); ctx.fill()
      }
      return
    }
    ctx.strokeStyle = `rgba(196,224,245,${0.38 + rainIntensity * 0.36})`
    ctx.lineWidth = rainIntensity > 0.8 ? 1.7 : 1.15
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (let i = 0; i < active; i++) {
      const p = this.particles[i]
      p.y += p.speed * dt
      p.x -= tilt * 34 * dt
      if (p.y > h) { p.y = -12; p.x = Math.random() * (w + 140) }
      if (p.x < -24) p.x = w + 12
      ctx.moveTo(p.x, p.y)
      ctx.lineTo(p.x - tilt, p.y + p.len)
    }
    ctx.stroke()
    // salpicos no chão
    ctx.strokeStyle = 'rgba(210,235,250,0.5)'; ctx.lineWidth = 1
    for (let i = 0; i < Math.floor(active / 3); i++) {
      const p = this.particles[i * 3]
      const r = 2 + ((now / 130 + i * 1.7) % 4)
      ctx.beginPath(); ctx.ellipse(p.x, (p.y * 1.7) % h, r, r * 0.38, 0, 0, Math.PI * 2); ctx.stroke()
    }
  }
}
