// Controlador do Canvas 2D: terreno em cache + camadas vivas (mar, fumo, nuvens,
// partículas), movimento com aceleração/separação, câmara e zoom suaves,
// luz dia/noite contínua. Movimento conforme a preferência da app (motionPref).

import type { Location, Visitor, WorldState } from '../../types/simulation'
import { mapReducedMotion } from '../../engine/motionPref'
import { isPracaFestivalActive } from '../../engine/festival'
import { avenueGarlandXs, CHRISTMAS_LIGHT_COLORS, CHRISTMAS_STAR, CHRISTMAS_TREE_GREEN, christmasTreeSpot, isChristmasSeason } from '../../engine/christmas'
import { AVENUE_Y, findPath, isPointOnRoad, roadClassOfSegment, type RoadClass } from '../locations'
import {
  anchorForLocation, clampCamera, coverCamera, doorPointForLocation, fitCamera, fitScale, hashString, houseVariant, idleWanderTarget,
  declutterLabels, isIndoorBuilding, locationDepthY, personHiddenInside, placeBubble, pushOutOfFountain, routeAroundObstacles, sanitizeWaypoint,
  transitionDuration, wrapBubbleText, type BubbleRect, type Pt,
} from './layout'
import { advanceRoute, clamp, createMotion, damp, startTimedTransition, stepMotion, type VisualMotion } from './motion'
import {
  buildingSpriteOffsetY, drawResidentSprite, drawStreetLamp, drawTrain, drawTree,
  drawVisitorSprite, getBuildingSprite,
} from './sprites'
import { boatPhaseAt, busPhaseAt, drawBus, drawFerry, trainPhaseAt, VEHICLE_TOTAL, type VehiclePhase } from './vehicles'
import { availableBillboardPanels } from '../../engine/billboards'
import { juntaPresidentIdOf } from '../../engine/government'
import { mapGrowth } from './growth'
import { ambientPlan, animalSpots, drawAnimal, drawBirds, drawButterflies, drawDriftingLeaves, drawFireflies, drawFlags, drawGrassWind } from './ambient'
import { bubbleVisibilityForZoom, mapBubbles } from './bubbles'
import { MAP_PALETTE } from './palette'

export const TILE_SIZE = 16
/** Costa partilhada mapa/fundo: os mesmos x dentro e fora da aldeia,
 *  para mar, areia e passeio continuarem sem salto na borda do mapa. */
export const biomeOf = (world: WorldState) => world.villageProfile?.biome ?? world.config?.biome ?? 'costa'
export const COAST = { sea: 10 * TILE_SIZE, sandStart: 10 * TILE_SIZE - 14, sandEnd: 15 * TILE_SIZE + 14, promenade: 15 * TILE_SIZE + 8 }

interface Particle { x: number; y: number; speed: number; len: number; drift: number }

// Candidatas a árvores; as que caírem dentro de um local (ou taparem um
// letreiro) são filtradas em runtime contra os locais atuais.
const TREES: [number, number][] = [
  [14, 7], [22, 5], [31, 4], [39, 5], [49, 6], [59, 6],
  [58, 17], [59, 34], [50, 36], [42, 39], [34, 38],
  [16, 38], [26, 39], [15, 16], [41, 25], [22, 15], [38, 16],
  [18, 10], [45, 11], [24, 34], [47, 34], [13, 31],
  [20, 17], [37, 22], [51, 15], [30, 36], [57, 38], [15, 25], [44, 27], [61, 34], [49, 40], [62, 40], [55, 33],
]
const LAMPS: [number, number][] = [
  [15, 22], [24, 21], [30, 17], [36, 17], [31, 27], [43, 21], [51, 21], [52, 29], [20, 29],
]
const BEACH_UMBRELLAS: [number, number, string][] = [
  [11.2, 16, '#e05a47'], [12.1, 20, '#2563a6'], [11.3, 25, '#e0a938'], [12.2, 28.5, '#2f855a'], [11.6, 33, '#7c3aed'],
]
/** Gerador determinístico para decoração estável entre frames. */
const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }

export class VillageCanvasController {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private world: WorldState | null = null
  private agents = new Map<string, VisualMotion>()
  private visitorAgents = new Map<string, VisualMotion>()
  /** Local/âncora visual atual de cada agente (para rotas e passeio ocioso) */
  private agentLoc = new Map<string, string>()
  private agentAnchor = new Map<string, Pt>()
  private agentIdleRadius = new Map<string, number>()
  private viewW = 0
  private viewH = 0
  private userAdjustedCamera = false
  private lastTick: number | null = null
  private trainStartMs: number | null = null
  private busStartMs: number | null = null
  private boatStartMs: number | null = null
  private prevVisitors = new Map<string, Visitor>()
  /** Visitantes que já saíram da simulação mas ainda embarcam visivelmente. */
  private departing: { v: Visitor; m: VisualMotion; startMs: number }[] = []
  private departingMotion = new Map<string, VisualMotion>()
  /** Residentes que embarcaram no autocarro: escondidos até regressarem. */
  private boardedBus = new Set<string>()
  private particles: Particle[] = []
  private rafId: number | null = null
  private lastTime = 0
  private terrainCache: HTMLCanvasElement | null = null
  private terrainKey = ''
  private grassPattern: CanvasPattern | null = null
  private grassPatternKey = ''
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
    this.reducedMotion = mapReducedMotion() // preferência da app; defeito: movimento sempre
    for (let i = 0; i < 170; i++) {
      this.particles.push({
        x: Math.random() * 1150, y: Math.random() * 720,
        speed: 240 + Math.random() * 190, len: 8 + Math.random() * 9, drift: Math.random() * Math.PI * 2,
      })
    }
  }

  private mapPxW(): number { const w=this.world?.mapWidth; return (Number.isFinite(w)&&w!>0?w!:64)*TILE_SIZE }
  private mapPxH(): number { const h=this.world?.mapHeight; return (Number.isFinite(h)&&h!>0?h!:42)*TILE_SIZE }

  setWorld(world: WorldState): void {
    const tickDelta = this.lastTick === null ? 0 : world.clock.totalTicks - this.lastTick
    const firstWorld = this.lastTick === null
    this.lastTick = world.clock.totalTicks
    this.world = world

    // Comboio das 09:00/15:00: chega, pára na plataforma e parte (animação
    // visual; a simulação não espera por ela).
    if ((world.clock.hour === 9 || world.clock.hour === 15) && (firstWorld || tickDelta >= 1)) {
      this.trainStartMs = performance.now()
    }
    // Autocarro para Gaia de hora em hora (08h-19h) e barco às 11h/17h.
    if (tickDelta >= 1 && world.clock.hour >= 8 && world.clock.hour <= 19) {
      const bus = world.services.find((sv) => sv.id === 'srv_autocarro')
      if (!bus || bus.isOpen) this.busStartMs = performance.now()
    }
    if (biomeOf(world) === 'costa' && tickDelta >= 1 && (world.clock.hour === 11 || world.clock.hour === 17) && !world.weather.isSevereStorm) {
      this.boatStartMs = performance.now()
    }
    // Quem regressou de Gaia volta a aparecer.
    for (const id of this.boardedBus) {
      const r = world.residents.find((x) => x.id === id)
      if (!r || r.locationId !== 'paragem_autocarro') this.boardedBus.delete(id)
    }

    // Agrupar por local para atribuir slots espaçados à porta/frente —
    // ninguém fica sobre o telhado nem sobreposto no mesmo pixel.
    const groups = new Map<string, string[]>()
    const addToGroup = (locId: string, id: string) => {
      const g = groups.get(locId) ?? []
      g.push(id)
      groups.set(locId, g)
    }
    for (const r of world.residents) if (r.alive && !r.emigrated) addToGroup(r.locationId, r.id)
    for (const v of world.visitors ?? []) addToGroup(v.locationId, v.id)
    for (const g of groups.values()) g.sort()
    const anchorOf = (locId: string, id: string): Pt => {
      const loc = world.locations.find((l) => l.id === locId)
      const group = groups.get(locId) ?? [id]
      if (!loc) return { x: 30 * TILE_SIZE, y: 21 * TILE_SIZE }
      const slot = Math.max(0, group.indexOf(id))
      // Edifício fechado: destino é a porta, onde entra e desaparece.
      return isIndoorBuilding(loc)
        ? doorPointForLocation(loc, slot, group.length, TILE_SIZE)
        : anchorForLocation(loc, slot, group.length, TILE_SIZE)
    }
    const idleRadiusOf = (locId: string): number => {
      const loc = world.locations.find((l) => l.id === locId)
      if (!loc) return 9
      if (loc.type === 'praca' || loc.type === 'praia') return 27
      if (loc.type === 'estacao_comboio' || loc.type === 'paragem_autocarro') return 11
      return 20
    }

    const place = (
      map: Map<string, VisualMotion>, id: string, locId: string,
      spawnLocId?: string,
    ): void => {
      const anchor = anchorOf(locId, id)
      this.agentAnchor.set(id, anchor)
      this.agentIdleRadius.set(id, idleRadiusOf(locId))
      const existing = map.get(id)
      if (!existing) {
        // Recém-chegado de comboio/barco nasce na estação/cais e anda até ao destino.
        const spawnLoc = spawnLocId && spawnLocId !== locId
          ? world.locations.find((l) => l.id === spawnLocId) : undefined
        const start = spawnLoc ? anchorForLocation(spawnLoc, 0, 1, TILE_SIZE) : anchor
        const m = createMotion(start.x, start.y)
        map.set(id, m)
        this.agentLoc.set(id, spawnLoc ? spawnLocId! : locId)
        if (spawnLoc) this.routeTo(world, m, id, locId, anchor, Math.max(1, tickDelta))
        return
      }
      const prevLoc = this.agentLoc.get(id)
      if (prevLoc !== locId) {
        this.routeTo(world, existing, id, locId, anchor, tickDelta)
      } else if (existing.transition && Math.hypot(anchor.x - existing.targetX, anchor.y - existing.targetY) < 14) {
        // Atualização sem tick novo (foto/meteorologia) com o mesmo destino:
        // NÃO reiniciar nem encurtar a transição em curso.
        return
      } else if (!existing.transition && existing.route.length === 0
        && isIndoorBuilding(world.locations.find((l) => l.id === locId))) {
        // Já dentro do edifício: fica na porta, escondido — o slot pode
        // mudar com gente a entrar/sair sem ele aparecer cá fora a andar.
        existing.x = anchor.x; existing.y = anchor.y
        existing.targetX = anchor.x; existing.targetY = anchor.y
        existing.vx = 0; existing.vy = 0; existing.moving = false; existing.speed = 0
      } else if (tickDelta >= 1 && Math.hypot(anchor.x - existing.x, anchor.y - existing.y) > 2.5) {
        // Mesmo local, slot novo após o tick: desloca-se a andar (~2s), não salta
        // nem cai logo no passeio ocioso.
        this.routeTo(world, existing, id, locId, anchor, tickDelta)
      } else if (existing.transition || existing.route.length > 0) {
        // slot mudou a meio do caminho: redireciona sem teletransporte
        if (Math.hypot(anchor.x - existing.x, anchor.y - existing.y) > 7) {
          this.routeTo(world, existing, id, locId, anchor, tickDelta)
        }
      } else {
        existing.targetX = anchor.x
        existing.targetY = anchor.y
      }
    }

    const seen = new Set<string>()
    for (const r of world.residents) {
      if (!r.alive || r.emigrated) continue
      seen.add(r.id)
      place(this.agents, r.id, r.locationId)
    }
    for (const id of this.agents.keys()) {
      if (!seen.has(id)) { this.agents.delete(id); this.agentLoc.delete(id); this.agentAnchor.delete(id) }
    }
    const seenV = new Set<string>()
    for (const v of world.visitors ?? []) {
      seenV.add(v.id)
      const justArrived = world.clock.totalTicks - v.arrivalTick <= 1
      if (justArrived && tickDelta >= 1 && !this.prevVisitors.has(v.id)) {
        if (v.transport === 'comboio') this.trainStartMs = performance.now()
        else if (v.transport === 'barco' && !world.weather.isSevereStorm) this.boatStartMs = performance.now()
      }
      place(this.visitorAgents, v.id, v.locationId,
        justArrived ? (v.transport === 'comboio' ? 'estacao_comboio' : v.transport === 'barco' ? 'cais' : 'praca') : undefined)
    }
    for (const id of this.visitorAgents.keys()) {
      if (!seenV.has(id)) {
        const gone = this.visitorAgents.get(id)
        if (gone) this.departingMotion.set(id, gone)
        this.visitorAgents.delete(id); this.agentLoc.delete(id); this.agentAnchor.delete(id)
        // Partida visível: o visitante anda até à estação/cais e embarca,
        // em vez de desaparecer de repente da aldeia.
        const prev = this.prevVisitors.get(id)
        if (prev && tickDelta >= 1 && tickDelta <= 48) {
          const destId = prev.transport === 'comboio' ? 'estacao_comboio' : prev.transport === 'barco' ? 'cais' : 'praca'
          const dest = world.locations.find((l) => l.id === destId)
          const m = this.departingMotion.get(id)
          if (dest && m) {
            this.departing.push({ v: prev, m, startMs: performance.now() })
            this.routeTo(world, m, id, destId, anchorForLocation(dest, 0, 1, TILE_SIZE), 1)
            if (prev.transport === 'comboio') this.trainStartMs = performance.now()
            else if (prev.transport === 'barco' && !world.weather.isSevereStorm) this.boatStartMs = performance.now()
          }
        }
      }
    }
    this.prevVisitors = new Map((world.visitors ?? []).map((v) => [v.id, v]))
  }

  /** Constrói a rota visual pelos caminhos da aldeia até à nova âncora. */
  private routeTo(world: WorldState, m: VisualMotion, id: string, locId: string, anchor: Pt, tickDelta: number): void {
    const prevLoc = this.agentLoc.get(id)
    this.agentLoc.set(id, locId)
    let pts: Pt[] = []
    if (prevLoc && prevLoc !== locId) {
      pts = findPath(world.locations, world.edges, prevLoc, locId)
        .map((p) => sanitizeWaypoint({ x: p.x * TILE_SIZE, y: p.y * TILE_SIZE }, world.locations, TILE_SIZE))
    }
    // descarta pontos já atrás/ao pé e fecha na âncora à porta
    pts = pts.filter((p) => Math.hypot(p.x - m.x, p.y - m.y) > 12)
    pts.push(anchor)
    // simplifica colineares/quase duplicados
    const route: Pt[] = []
    for (const p of pts) {
      const last = route[route.length - 1]
      if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 10) route.push(p)
    }
    if (route.length === 0) route.push(anchor)
    // Desvios reais: contornar fonte e passar à frente das fachadas.
    const detoured = routeAroundObstacles([{ x: m.x, y: m.y }, ...route], world.locations, TILE_SIZE)
    let distance = 0
    for (let i = 1; i < detoured.length; i++) {
      distance += Math.hypot(detoured[i].x - detoured[i - 1].x, detoured[i].y - detoured[i - 1].y)
    }
    // Transição cronometrada: o tick mostra corpos a deslocar-se durante ~2s.
    startTimedTransition(m, detoured.slice(1), transitionDuration(distance, tickDelta))
    if (this.reducedMotion) advanceRoute(m, 0, [], true)
  }

  setSelection(residentId: string | null, locationId: string | null): void {
    this.selectedResidentId = residentId
    this.selectedLocationId = locationId
  }
  setFollowResident(residentId: string | null): void { this.followResidentId = residentId }

  captureThumbnail(): string | null {
    try {
      if (!this.world || this.canvas.width < 32 || this.canvas.height < 32) return null
      // Render síncrono antes de capturar: sem isto, a foto do dia podia
      // sair sólida/em branco quando capturada antes do primeiro RAF
      // ou logo após um resize limpar o bitmap do canvas.
      this.render(performance.now(), 0)
      const thumb = document.createElement('canvas')
      thumb.width = 320; thumb.height = 210
      const tctx = thumb.getContext('2d')
      if (!tctx) return null
      // Recorte central com o rácio do álbum (sem esticar a aldeia).
      const targetRatio = 320 / 210
      const sourceRatio = this.canvas.width / this.canvas.height
      let sx = 0, sy = 0, sw = this.canvas.width, sh = this.canvas.height
      if (sourceRatio > targetRatio) { sw = this.canvas.height * targetRatio; sx = (this.canvas.width - sw) / 2 }
      else { sh = this.canvas.width / targetRatio; sy = (this.canvas.height - sh) / 2 }
      tctx.drawImage(this.canvas, sx, sy, sw, sh, 0, 0, 320, 210)
      // Rejeitar imagem sólida: melhor tentar outra vez do que guardar
      // um retângulo em branco no álbum.
      const pixels = tctx.getImageData(0, 0, 320, 210).data
      const colours = new Set<string>()
      for (let i = 0; i < pixels.length; i += 16 * 4) {
        colours.add(`${pixels[i] >> 4},${pixels[i + 1] >> 4},${pixels[i + 2] >> 4}`)
        if (colours.size >= 12) break
      }
      if (colours.size < 12) return null
      const dataUrl = thumb.toDataURL('image/jpeg', 0.62)
      return dataUrl.length >= 4000 ? dataUrl : null
    } catch { return null }
  }

  /**
   * Enquadramento inicial: aldeia inteira de uma vez (mar, praça e estação),
   * sem cortar em ecrãs pequenos. Em resize mantém o enquadramento do
   * utilizador (só volta a limitar aos limites do mundo), salvo `force`.
   */
  fitToViewport(width: number, height: number, force = false): void {
    this.viewW = width; this.viewH = height
    if (!this.world) return
    const mapPxW = this.mapPxW()
    const mapPxH = this.mapPxH()
    if (this.cameraInit && this.userAdjustedCamera && !force) {
      const clamped = clampCamera(
        { scale: this.targetScale, offsetX: this.targetOffsetX, offsetY: this.targetOffsetY },
        width, height, mapPxW, mapPxH, 8,
      )
      this.targetScale = clamped.scale; this.targetOffsetX = clamped.offsetX; this.targetOffsetY = clamped.offsetY
      return
    }
    this.userAdjustedCamera = false
    const fit = fitCamera(width, height, mapPxW, mapPxH, 8, 10)
    this.targetScale = fit.scale
    this.targetOffsetX = fit.offsetX
    this.targetOffsetY = fit.offsetY
    // Fit é imediato (não suaviza a partir de scale=1, que mostrava só um
    // fragmento com a estação cortada nos primeiros instantes/resize).
    this.scale = this.targetScale; this.offsetX = this.targetOffsetX; this.offsetY = this.targetOffsetY
    this.cameraInit = true
  }

  /** Ecrã total: preencher o viewport (cover), centrado na praça. */
  coverViewport(width: number, height: number): void {
    this.viewW = width; this.viewH = height
    if (!this.world || width <= 0 || height <= 0) return
    const praca = this.world.locations.find((l) => l.id === 'praca')
    const focusX = praca ? (praca.x + praca.w / 2) * TILE_SIZE : this.mapPxW() / 2
    const focusY = praca ? (praca.y + praca.h / 2) * TILE_SIZE : this.mapPxH() / 2
    const cover = coverCamera(width, height, this.mapPxW(), this.mapPxH(), focusX, focusY)
    this.targetScale = cover.scale; this.targetOffsetX = cover.offsetX; this.targetOffsetY = cover.offsetY
    this.scale = cover.scale; this.offsetX = cover.offsetX; this.offsetY = cover.offsetY
    this.cameraInit = true
    this.userAdjustedCamera = true // resize não volta a encolher para fit
  }

  private clampTarget(): void {
    if (!this.world || this.viewW <= 0) return
    const clamped = clampCamera(
      { scale: this.targetScale, offsetX: this.targetOffsetX, offsetY: this.targetOffsetY },
      this.viewW, this.viewH, this.mapPxW(), this.mapPxH(), 8,
    )
    this.targetScale = clamped.scale; this.targetOffsetX = clamped.offsetX; this.targetOffsetY = clamped.offsetY
  }

  /** Zoom suave centrado num ponto do ecrã (botões, roda e pinça). */
  zoomAt(cx: number, cy: number, factor: number): void {
    if (!this.world) return
    const minScale = fitScale(this.viewW, this.viewH, this.mapPxW(), this.mapPxH(), 8, 10)
    const next = clamp(this.targetScale * factor, minScale, 2.8)
    const wx = (cx - this.targetOffsetX) / this.targetScale
    const wy = (cy - this.targetOffsetY) / this.targetScale
    this.targetScale = next
    this.targetOffsetX = cx - wx * next
    this.targetOffsetY = cy - wy * next
    this.userAdjustedCamera = next > minScale + 0.001
    this.clampTarget()
    if (this.reducedMotion) { this.scale = this.targetScale; this.offsetX = this.targetOffsetX; this.offsetY = this.targetOffsetY }
  }

  panBy(dx: number, dy: number): void {
    this.userAdjustedCamera = true
    this.targetOffsetX += dx; this.targetOffsetY += dy
    this.clampTarget() // sem vazio para além dos limites do mundo
    this.offsetX = this.targetOffsetX; this.offsetY = this.targetOffsetY // arrastar responde já
  }

  start(): void {
    if (this.rafId !== null) return
    this.lastTime = performance.now()
    const loop = (now: number) => {
      // Agendar o próximo frame ANTES de desenhar: uma exceção num frame
      // (ex.: após atualização da PWA) não pode matar o loop e deixar
      // o mapa vazio para sempre.
      this.rafId = requestAnimationFrame(loop)
      const dt = Math.min(0.05, Math.max(0, (now - this.lastTime) / 1000))
      this.lastTime = now
      try {
        this.render(now, dt)
      } catch (err) {
        // Auto-recuperação: limpar caches de terreno/padrão e reenquadrar.
        console.error('[Aldeia Viva] erro no render do mapa, a recuperar', err)
        this.terrainCache = null; this.terrainKey = ''
        this.grassPattern = null; this.grassPatternKey = ''
        if (this.viewW > 0 && this.viewH > 0) this.fitToViewport(this.viewW, this.viewH, true)
      }
    }
    this.rafId = requestAnimationFrame(loop)
  }
  /** Garante o loop a correr (novo tick tem de animar as figuras). */
  wake(): void {
    if (this.rafId === null) { this.start(); return }
    // dt gigante após aba escondida não deve saltar a animação
    this.lastTime = Math.max(this.lastTime, performance.now() - 50)
  }
  stop(): void {
    if (this.rafId !== null) { cancelAnimationFrame(this.rafId); this.rafId = null }
  }

  /** Já chegou a um edifício fechado: está dentro, escondido no mapa. */
  private personInside(id: string): boolean {
    if (!this.world) return false
    const m = this.agents.get(id) ?? this.visitorAgents.get(id)
    if (!m) return false
    const loc = this.world.locations.find((l) => l.id === this.agentLoc.get(id))
    return personHiddenInside(loc, !!m.transition || m.route.length > 0)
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
      if (!vis || this.personInside(r.id)) continue // dentro: toca-se o edifício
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

  private phaseOf(startMs: number | null, now: number, fn: (s: number) => VehiclePhase | null): VehiclePhase | null {
    if (startMs === null) return null
    if (this.reducedMotion) return (now - startMs) / 1000 < 3 ? { offset: 0, phase: 'parado', boarding: 0.5, doorsOpen: true } : null
    return fn((now - startMs) / 1000)
  }

  private render(now: number, dt: number): void {
    const world = this.world
    if (!world) return
    const ctx = this.ctx
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const cssW = this.canvas.width / dpr
    const cssH = this.canvas.height / dpr
    if (cssW < 10 || cssH < 10) return
    // Save antigo sem dimensões do mapa (ou câmara NaN) = mapa invisível.
    const mapPxW = (Number.isFinite(world.mapWidth) && world.mapWidth > 0 ? world.mapWidth : 64) * TILE_SIZE
    const mapPxH = (Number.isFinite(world.mapHeight) && world.mapHeight > 0 ? world.mapHeight : 42) * TILE_SIZE
    if (!Number.isFinite(this.scale) || this.scale <= 0 || !Number.isFinite(this.offsetX) || !Number.isFinite(this.offsetY)
      || !Number.isFinite(this.targetScale) || this.targetScale <= 0) {
      this.fitToViewport(cssW, cssH, true)
    }
    const lightsOn = world.clock.ambientLight < 0.55 && mapGrowth(world).power // sem rede elétrica, janelas às escuras

    // Movimento contínuo entre ticks horários: rota pelos caminhos quando
    // mudam de local; depois passeio ocioso à volta da âncora (a aldeia
    // mexe entre ticks em vez de ficar congelada até à próxima hora).
    const sleeping = new Set(world.residents.filter((r) => r.statusIcon === 'sleeping').map((r) => r.id))
    const busPhase = this.phaseOf(this.busStartMs, now, busPhaseAt)
    if (!busPhase) this.busStartMs = null
    const boatPhase = this.phaseOf(this.boatStartMs, now, boatPhaseAt)
    if (!boatPhase) this.boatStartMs = null
    const trainPhase = this.phaseOf(this.trainStartMs, now, trainPhaseAt)
    if (!trainPhase) this.trainStartMs = null
    const paragem = world.locations.find((l) => l.id === 'paragem_autocarro')
    const busDoor: Pt | null = paragem
      ? { x: (paragem.x + paragem.w / 2) * TILE_SIZE + 18, y: (paragem.y + paragem.h) * TILE_SIZE + 16 } : null
    // Embarque no autocarro: quem vai para Gaia anda até à porta e entra;
    // depois fica escondido (está em Gaia) até regressar à aldeia.
    if (busPhase?.doorsOpen && busDoor) {
      for (const r of world.residents) {
        if (!r.alive || r.emigrated || r.locationId !== 'paragem_autocarro' || r.statusIcon !== 'traveling') continue
        const m = this.agents.get(r.id)
        if (!m) continue
        m.transition = null; m.route = []
        m.targetX = busDoor.x; m.targetY = busDoor.y; m.boost = 1.6
        if (Math.hypot(m.x - busDoor.x, m.y - busDoor.y) < 7 && busPhase.boarding > 0.45) this.boardedBus.add(r.id)
      }
    }
    // Visitantes a partir: andam até ao veículo durante a paragem.
    this.departing = this.departing.filter((d) => (now - d.startMs) / 1000 < VEHICLE_TOTAL + 2)
    for (const d of this.departing) {
      if (d.m.transition || d.m.route.length > 0) advanceRoute(d.m, dt, [], this.reducedMotion)
    }
    const entries: [string, VisualMotion][] = [...this.agents.entries(), ...this.visitorAgents.entries()]
    const all = entries.map(([, m]) => m)
    for (const [id, m] of entries) {
      if (this.personInside(id)) {
        // Dentro do edifício: parado na porta, sem passeio cá fora.
        const anchor = this.agentAnchor.get(id)
        if (anchor) { m.x = anchor.x; m.y = anchor.y; m.targetX = anchor.x; m.targetY = anchor.y }
        m.vx = 0; m.vy = 0; m.moving = false; m.speed = 0
        continue
      }
      const neighbours = all.filter((o) => o !== m && Math.abs(o.x - m.x) < 20 && Math.abs(o.y - m.y) < 20)
      if (m.transition || m.route.length > 0) {
        advanceRoute(m, dt, neighbours, this.reducedMotion)
      } else if (this.reducedMotion || sleeping.has(id)) {
        const anchor = this.agentAnchor.get(id)
        if (anchor) { m.targetX = anchor.x; m.targetY = anchor.y }
        stepMotion(m, dt, neighbours, this.reducedMotion)
      } else {
        const anchor = this.agentAnchor.get(id) ?? { x: m.x, y: m.y }
        let wander = idleWanderTarget(anchor, hashString(id) % 997, now, this.agentIdleRadius.get(id) ?? 9)
        if (this.agentLoc.get(id) === 'praca') wander = pushOutOfFountain(wander, world.locations, TILE_SIZE)
        m.targetX = wander.x; m.targetY = wander.y
        m.boost = 1.05 // passeio visível entre ticks, sem correr
        stepMotion(m, dt, neighbours, false)
        m.boost = 1
        if (this.agentLoc.get(id) === 'praca') {
          const out = pushOutOfFountain({ x: m.x, y: m.y }, world.locations, TILE_SIZE)
          m.x = out.x; m.y = out.y
        }
      }
    }

    // câmara: seguir residente ou suavizar para o alvo
    if (this.followResidentId) {
      const t = this.agents.get(this.followResidentId)
      if (t) {
        this.targetOffsetX = cssW / 2 - t.x * this.targetScale
        this.targetOffsetY = cssH / 2 - t.y * this.targetScale
      }
    }
    this.clampTarget()
    const lambda = this.reducedMotion ? 100 : 7
    this.scale = damp(this.scale, this.targetScale, lambda, dt)
    this.offsetX = damp(this.offsetX, this.targetOffsetX, lambda, dt)
    this.offsetY = damp(this.offsetY, this.targetOffsetY, lambda, dt)

    ctx.save()
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.translate(this.offsetX, this.offsetY)
    ctx.scale(this.scale, this.scale)
    ctx.imageSmoothingEnabled = true
    // Fundo fora do mapa em coordenadas do mundo: a costa e o campo
    // continuam para norte/sul/este com detalhe fino (sem manchas
    // grandes) — é o que se vê em "ver a aldeia inteira" / zoom afastado.
    const view = { x: -this.offsetX / this.scale - 60, y: -this.offsetY / this.scale - 60, w: cssW / this.scale + 120, h: cssH / this.scale + 120 }
    this.drawBackdrop(ctx, cssW, cssH, world, now)

    // 1. terreno+caminhos+praça (cache) e mar animado por cima
    ctx.drawImage(this.terrain(world, mapPxW, mapPxH), 0, 0)
    if (biomeOf(world) === 'costa') this.drawSeaAnimation(ctx, mapPxH, now, world, view)
    this.drawBackdropTrees(ctx, cssW, cssH, world, now)
    // vida ambiente no chão: erva ao vento, folhas/pétalas, borboletas
    drawGrassWind(ctx, world, now, view, this.reducedMotion)
    drawDriftingLeaves(ctx, world, now, view, this.reducedMotion)
    drawButterflies(ctx, world, now, view, this.reducedMotion)
    this.drawOutdoorDynamic(ctx, world, now, lightsOn)

    // 2. Painter's algorithm único: árvores, edifícios, fonte, guarda-sóis,
    // candeeiros, barco, comboio e pessoas ordenados pela base (y do chão).
    // Quem está atrás de um edifício fica tapado por ele; quem está à porta
    // (âncora à frente) desenha-se por cima da fachada, nunca sobre o telhado.
    type Item = { y: number; draw: () => void }
    const items: Item[] = []
    TREES.forEach(([tx, ty], i) => {
      const x = tx * TILE_SIZE, y = ty * TILE_SIZE
      // sem árvores dentro de locais nem a tapar letreiros/fachadas
      const blocked = world.locations.some((loc) =>
        loc.type !== 'praia' && loc.type !== 'praca' &&
        x > (loc.x - 0.9) * TILE_SIZE && x < (loc.x + loc.w + 0.9) * TILE_SIZE &&
        y > (loc.y - 0.4) * TILE_SIZE && y < (loc.y + loc.h + 0.9) * TILE_SIZE)
        || isPointOnRoad(tx, ty, world.edges, world.locations, 0.7)
      if (blocked) return
      items.push({ y, draw: () => drawTree(ctx, x, y, i, world.clock.season, now, this.reducedMotion, ambientPlan(world, now, this.reducedMotion).gust) })
    })
    for (const loc of world.locations) {
      if (loc.type === 'praia' || loc.type === 'praca') continue
      if (loc.type === 'horta') {
        // Lote próprio afastado da aldeia (nunca em cima da praça).
        items.push({ y: (loc.y + loc.h) * TILE_SIZE, draw: () => this.drawCommunityGarden(ctx, loc, world) })
        continue
      }
      items.push({ y: locationDepthY(loc, TILE_SIZE), draw: () => this.drawLocation(ctx, loc, lightsOn, world) })
    }
    const growth = mapGrowth(world)
    for (const [lx, ly] of LAMPS.slice(0, growth.lamps)) {
      items.push({ y: ly * TILE_SIZE, draw: () => drawStreetLamp(ctx, lx * TILE_SIZE, ly * TILE_SIZE, false, now, this.reducedMotion) })
    }
    const praca = world.locations.find((l) => l.id === 'praca')
    if (praca && growth.fountain) {
      const cy = (praca.y + praca.h / 2) * TILE_SIZE
      items.push({ y: cy + 13, draw: () => this.drawFountain(ctx, praca, now) })
    }
    const beach = world.locations.find((l) => l.id === 'praia')
    if (growth.umbrellas && biomeOf(world) === 'costa' && beach && (world.weather.condition === 'sol' || world.weather.condition === 'onda_calor')) {
      for (const spot of BEACH_UMBRELLAS) {
        items.push({ y: spot[1] * TILE_SIZE + 6, draw: () => this.drawUmbrella(ctx, spot) })
      }
    }
    const cais = biomeOf(world) === 'costa' ? world.locations.find((l) => l.id === 'cais') : undefined
    if (cais && boatPhase) {
      const fx = (cais.x + cais.w / 2 - 0.6) * TILE_SIZE + boatPhase.offset
      const fy = (cais.y + cais.h - 0.3) * TILE_SIZE
      items.push({ y: fy + 8, draw: () => drawFerry(ctx, fx, fy, now, boatPhase, lightsOn, this.reducedMotion) })
    } else if (cais) items.push({ y: (cais.y + cais.h) * TILE_SIZE, draw: () => this.drawBoat(ctx, world, now) })
    // autocarro para Gaia sobre a estrada da paragem
    if (paragem && busPhase) {
      const bx = (paragem.x + paragem.w / 2) * TILE_SIZE + busPhase.offset
      const by = (paragem.y + paragem.h) * TILE_SIZE + 18
      items.push({ y: by + 4, draw: () => {
        ctx.save()
        ctx.fillStyle = 'rgba(70,72,78,0.85)'
        ctx.fillRect((paragem.x - 4) * TILE_SIZE, by - 9, (paragem.w + 9) * TILE_SIZE, 17)
        ctx.fillStyle = 'rgba(255,255,255,0.75)'
        for (let i = 0; i < 9; i++) ctx.fillRect((paragem.x - 3.6 + i * 1.6) * TILE_SIZE, by - 1.4, 14, 2.6)
        ctx.restore()
        drawBus(ctx, bx, by, now, busPhase, lightsOn)
      } })
    }
    // comboio na estação (atrás de quem está na plataforma, à frente da fachada)
    const station = world.locations.find((l) => l.id === 'estacao_comboio')
    if (station && trainPhase) {
      const cx = (station.x + station.w / 2) * TILE_SIZE + trainPhase.offset
      const baseY = (station.y + station.h) * TILE_SIZE - 3
      items.push({ y: baseY - 18, draw: () => drawTrain(ctx, cx, baseY, now, trainPhase.phase !== 'parado', lightsOn, trainPhase.doorsOpen) })
    }
    // painéis publicitários da Oficina Gráfica, só onde o sítio existe
    for (const panel of growth.billboards ? availableBillboardPanels(world) : []) {
      const ad = (world.billboards ?? []).find((b) => b.panelId === panel.id)
      const baseY = (panel.y + 3.4) * TILE_SIZE
      items.push({ y: baseY, draw: () => this.drawBillboard(ctx, panel.x * TILE_SIZE, panel.y * TILE_SIZE, ad, lightsOn) })
    }
    const presidentId = juntaPresidentIdOf(world)
    for (const spot of animalSpots(world, now, this.reducedMotion)) {
      items.push({ y: spot.y + 5, draw: () => drawAnimal(ctx, spot, now, this.reducedMotion) })
    }
    for (const r of world.residents) {
      if (!r.alive || r.emigrated) continue
      const vis = this.agents.get(r.id)
      if (!vis) continue
      // Dentro de um edifício fechado (casa, café, escola…): desaparece
      // do mapa, não fica encostado à fachada. Se estiver selecionado,
      // fica só o anel na porta para se saber onde está.
      const insideBuilding = this.personInside(r.id)
      if (insideBuilding) {
        if (r.id === this.selectedResidentId) {
          items.push({
            y: vis.y + 6,
            draw: () => {
              ctx.save()
              const pulse = this.reducedMotion ? 0 : Math.sin(now / 280) * 1.6
              ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 2.4
              ctx.beginPath(); ctx.ellipse(vis.x, vis.y + 7, 13 + pulse, 5.5 + pulse * 0.4, 0, 0, Math.PI * 2); ctx.stroke()
              ctx.restore()
            },
          })
        }
        continue
      }
      if (this.boardedBus.has(r.id)) continue // embarcou para Gaia
      items.push({
        y: vis.y + 6,
        draw: () => drawResidentSprite(ctx, r, vis.x, vis.y, r.id === this.selectedResidentId, now, vis.moving, vis, this.reducedMotion, r.id === presidentId),
      })
    }
    for (const v of world.visitors ?? []) {
      const vis = this.visitorAgents.get(v.id)
      if (!vis || this.personInside(v.id)) continue // dentro de um edifício
      items.push({
        y: vis.y + 6,
        draw: () => drawVisitorSprite(ctx, v.kind, v.firstName, vis.x, vis.y, now, vis, vis.moving, this.reducedMotion),
      })
    }
    for (const d of this.departing) {
      const age = (now - d.startMs) / 1000
      const alpha = age < VEHICLE_TOTAL - 1.6 ? 1 : Math.max(0, (VEHICLE_TOTAL - age) / 1.6)
      if (alpha <= 0) continue
      items.push({ y: d.m.y + 6, draw: () => {
        ctx.save(); ctx.globalAlpha = alpha
        drawVisitorSprite(ctx, d.v.kind, d.v.firstName, d.m.x, d.m.y, now, d.m, d.m.moving, this.reducedMotion)
        ctx.restore()
      } })
    }
    items.sort((a, b) => a.y - b.y).forEach((i) => i.draw())

    // fumo das chaminés por cima dos telhados + bandeiras a ondular
    this.drawSmoke(ctx, world, now)
    drawFlags(ctx, world, now, this.reducedMotion)

    // Balões pequenos evitam os rótulos; depois os rótulos desenham-se por
    // cima de pessoas e balões (legíveis), e o letreiro da estação acima de tudo.
    const labelRects = declutterLabels(world.locations
      .map((loc) => this.labelRect(ctx, loc, world))
      .filter((r): r is BubbleRect & { loc: Location } => r !== null)
      .sort((a, b) => (b.loc.type === 'praca' ? 1 : 0) - (a.loc.type === 'praca' ? 1 : 0)))
    this.drawDialogueBubbles(ctx, world, now, labelRects)
    for (const r of labelRects) this.drawLabel(ctx, r)
    this.drawStationSign(ctx, world)

    // céu vivo: bandos, gaivotas e pirilampos antes da luz da noite
    drawBirds(ctx, world, now, view, this.reducedMotion)
    drawFireflies(ctx, world, now, view, this.reducedMotion)
    // 4. luz, nuvens, meteorologia, halos dos candeeiros por cima da noite
    this.drawLighting(ctx, mapPxW, mapPxH, world, now, view)
    if (lightsOn) for (const [lx, ly] of LAMPS.slice(0, growth.lamps)) drawStreetLamp(ctx, lx * TILE_SIZE, ly * TILE_SIZE, true, now, this.reducedMotion)
    this.drawWeather(ctx, mapPxW, mapPxH, dt, world, now, view)

    ctx.restore()
  }


  /** Painel publicitário: postes, moldura, anúncio legível e luz à noite. */
  private drawBillboard(ctx: CanvasRenderingContext2D, cx: number, top: number,
    ad: { serviceName:string; slogan:string; priceLabel:string; color:string; special?:string } | undefined,
    lightsOn: boolean): void {
    const w = 94, h = 54, x = cx - w / 2, y = top
    ctx.save()
    // postes
    ctx.fillStyle = '#5b4a38'
    ctx.fillRect(x + 12, y + h, 5, 16); ctx.fillRect(x + w - 17, y + h, 5, 16)
    // sombra e moldura
    ctx.fillStyle = 'rgba(30,40,30,0.25)'
    ctx.beginPath(); ctx.ellipse(cx, y + h + 17, w / 2, 5, 0, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#3f4a52'; ctx.fillRect(x - 3, y - 3, w + 6, h + 6)
    ctx.fillStyle = ad ? ad.color : '#e8e2d2'; ctx.fillRect(x, y, w, h)
    if (!ad) {
      ctx.fillStyle = '#6b6250'; ctx.font = '700 10px system-ui, sans-serif'
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
      ctx.fillText('O SEU ANÚNCIO', cx, y + h / 2 - 7)
      ctx.font = '9px system-ui, sans-serif'
      ctx.fillText('Oficina Gráfica', cx, y + h / 2 + 7)
    } else {
      // faixa do preço
      ctx.fillStyle = 'rgba(255,255,255,0.92)'
      ctx.fillRect(x, y + h - 15, w, 15)
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
      ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 2; ctx.shadowOffsetY = 1
      ctx.font = '800 11.5px system-ui, sans-serif'
      const name = ad.serviceName.length > 20 ? ad.serviceName.slice(0, 19) + '…' : ad.serviceName
      ctx.fillText(name, cx, y + 11, w - 8)
      ctx.font = 'italic 600 9.5px system-ui, sans-serif'
      const words = ad.slogan.split(' '); const lines: string[] = []; let line = ''
      for (const word of words) {
        if ((line + ' ' + word).trim().length > 24 && line) { lines.push(line); line = word } else line = (line + ' ' + word).trim()
      }
      if (line) lines.push(line)
      lines.slice(0, 2).forEach((l, i) => ctx.fillText(l, cx, y + 24 + i * 10, w - 8))
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0
      ctx.fillStyle = ad.color; ctx.font = '800 9.5px system-ui, sans-serif'
      ctx.fillText(ad.special ? '★ ' + ad.priceLabel : ad.priceLabel, cx, y + h - 7.5, w - 8)
    }
    if (lightsOn) {
      // focos do painel à noite
      const grad = ctx.createRadialGradient(cx, y + h / 2, 6, cx, y + h / 2, w * 0.75)
      grad.addColorStop(0, 'rgba(255,236,170,0.34)'); grad.addColorStop(1, 'rgba(255,236,170,0)')
      ctx.fillStyle = grad; ctx.fillRect(x - 18, y - 14, w + 36, h + 34)
      ctx.fillStyle = '#ffe9a8'
      ctx.beginPath(); ctx.arc(x + 8, y - 5, 2.4, 0, Math.PI * 2); ctx.arc(x + w - 8, y - 5, 2.4, 0, Math.PI * 2); ctx.fill()
    }
    ctx.restore()
  }

  private grassColor(world: WorldState): string {
    return MAP_PALETTE.seasonalGrass[world.clock.season] ?? MAP_PALETTE.seasonalGrass.primavera
  }

  /** Padrão fino de relva partilhado: a MESMA textura dentro e fora do
   *  mapa (origem nas coordenadas do mundo) — sem costura na borda. */
  private grassTile(world: WorldState): HTMLCanvasElement {
    const tile = document.createElement('canvas')
    tile.width = 256; tile.height = 256
    const t = tile.getContext('2d')
    if (!t) return tile
    t.fillStyle = this.grassColor(world); t.fillRect(0, 0, 256, 256)
    // Relva limpa e natural: manchas largas e muito suaves de tom, sem
    // grão/pontilhado — o ruído fino lia-se como lixo na lente, sobretudo
    // no telemóvel com o mapa afastado.
    t.fillStyle = 'rgba(255,255,240,0.035)'
    for (let y = 0; y < 256; y += 64) t.fillRect(0, y, 256, 32)
    for (let i = 0; i < 22; i++) {
      const gx = hash(i * 13 + 5) * 256, gy = hash(i * 17 + 6) * 256
      const rx = 34 + hash(i * 19 + 7) * 52, ry = 16 + hash(i * 23 + 8) * 26
      t.fillStyle = i % 2 === 0 ? 'rgba(70,120,62,0.032)' : 'rgba(255,255,235,0.028)'
      // desenhar também nas bordas opostas para o padrão repetir sem costura
      for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) {
        t.beginPath(); t.ellipse(gx + ox, gy + oy, rx, ry, hash(i * 29) * 0.8 - 0.4, 0, Math.PI * 2); t.fill()
      }
    }
    // tufos raros e discretos, só para sugerir textura de perto
    t.strokeStyle = 'rgba(88,145,78,0.22)'; t.lineWidth = 1; t.lineCap = 'round'
    for (let i = 0; i < 34; i++) {
      const gx = 4 + hash(i * 29 + 3) * 248, gy = 6 + hash(i * 31 + 4) * 246
      t.beginPath()
      t.moveTo(gx, gy); t.lineTo(gx - 1.4, gy - 3.8)
      t.moveTo(gx + 2, gy); t.lineTo(gx + 3, gy - 3.4)
      t.stroke()
    }
    return tile
  }

  private backdropGrass(ctx: CanvasRenderingContext2D, world: WorldState): CanvasPattern | string {
    const key = world.clock.season
    if (this.grassPattern && this.grassPatternKey === key) return this.grassPattern
    const pattern = ctx.createPattern(this.grassTile(world), 'repeat')
    if (!pattern) return this.grassColor(world)
    this.grassPattern = pattern; this.grassPatternKey = key
    return pattern
  }

  /**
   * Mundo estendido fora do mapa (coordenadas do mundo): costa a continuar
   * para norte/sul, campo com árvores/arbustos e leiras a este. Só aparece
   * em "ver a aldeia inteira" ou zoom afastado — em cover a aldeia enche
   * o ecrã e nada disto se vê.
   */
  private drawBackdrop(ctx: CanvasRenderingContext2D, cssW: number, cssH: number, world: WorldState, now: number): void {
    const mapPxW = (Number.isFinite(world.mapWidth)&&world.mapWidth>0?world.mapWidth:64) * TILE_SIZE
    const mapPxH = (Number.isFinite(world.mapHeight)&&world.mapHeight>0?world.mapHeight:42) * TILE_SIZE
    // retângulo visível em coordenadas do mundo
    const vx = -this.offsetX / this.scale - 40
    const vy = -this.offsetY / this.scale - 40
    const vw = cssW / this.scale + 80
    const vh = cssH / this.scale + 80
    if (vx >= 0 && vy >= 0 && vx + vw <= mapPxW && vy + vh <= mapPxH) return // cover: nada fora do mapa

    // relva fina em todo o fundo visível
    ctx.fillStyle = this.backdropGrass(ctx, world)
    ctx.fillRect(vx, vy, vw, vh)

    // leiras/campos a este do mapa e a norte/sul, com linhas de cultura
    const fieldCols = ['rgba(205,178,105,0.32)', 'rgba(160,190,112,0.32)', 'rgba(188,160,98,0.28)']
    for (let fx = Math.floor((vx - 137) / 340) * 340 + 137; fx < vx + vw; fx += 340) {
      for (let fy = Math.floor((vy - 91) / 260) * 260 + 91; fy < vy + vh; fy += 260) {
        const inside = fx + 320 > 250 && fx < mapPxW && fy + 240 > 0 && fy < mapPxH
        if (inside || fx + 320 < 270) continue
        const seed = Math.abs(Math.round(fx / 340) * 7 + Math.round(fy / 260) * 13)
        ctx.fillStyle = fieldCols[seed % 3]
        ctx.beginPath(); ctx.roundRect(fx + 14, fy + 14, 312, 232, 14); ctx.fill()
        ctx.strokeStyle = 'rgba(120,95,55,0.28)'; ctx.lineWidth = 2
        for (let ry = fy + 34; ry < fy + 240; ry += 22) {
          ctx.beginPath(); ctx.moveTo(fx + 26, ry); ctx.lineTo(fx + 314, ry - 8); ctx.stroke()
        }
        // sebe viva à volta do campo (fronteira natural, não a borda do mapa)
        ctx.strokeStyle = 'rgba(74,124,70,0.65)'; ctx.lineWidth = 5
        ctx.beginPath(); ctx.roundRect(fx + 14, fy + 14, 312, 232, 14); ctx.stroke()
        ctx.fillStyle = 'rgba(95,150,85,0.8)'
        for (let hx = fx + 30; hx < fx + 320; hx += 34) {
          ctx.beginPath(); ctx.ellipse(hx, fy + 14, 10, 5, 0.2, 0, Math.PI * 2); ctx.fill()
          ctx.beginPath(); ctx.ellipse(hx + 12, fy + 246, 10, 5, -0.2, 0, Math.PI * 2); ctx.fill()
        }
      }
    }

    // caminhos/estrada/linha a sair da aldeia: continuam para lá da borda
    this.drawBackdropRoutes(ctx, world, vx, vy, vw, vh, mapPxW, mapPxH)

    // areia + passeio marítimo a continuar para norte/sul (só costa)
    const seaEdge = COAST.sea, sandEdge = COAST.sandEnd
    if (biomeOf(world) === 'costa' && vx < sandEdge) {
      const sand = ctx.createLinearGradient(COAST.sandStart, 0, sandEdge, 0)
      sand.addColorStop(0, '#f0deb4'); sand.addColorStop(0.6, '#ead8b1'); sand.addColorStop(1, '#ddc491')
      ctx.fillStyle = sand; ctx.fillRect(Math.max(vx, COAST.sandStart), vy, sandEdge - Math.max(vx, COAST.sandStart), vh)
      // dunas na mesma cadência das da praia da aldeia
      ctx.fillStyle = 'rgba(205,180,125,0.5)'
      for (let dy = Math.floor((vy - 30) / 74) * 74 + 30; dy < vy + vh; dy += 74) {
        if (dy > -10 && dy < mapPxH + 10) continue
        ctx.beginPath(); ctx.ellipse(COAST.sea + 5 * TILE_SIZE - 4, dy, 17, 9, 0.2, 0, Math.PI * 2); ctx.fill()
      }
      // grão da areia
      ctx.fillStyle = 'rgba(190,160,105,0.35)'
      for (let i = 0; i < 90; i++) {
        const gx = seaEdge + hash(i * 19 + Math.floor(vy / 300)) * 92
        const gy = vy + hash(i * 23 + 1) * vh
        ctx.beginPath(); ctx.arc(gx, gy, 1.4, 0, Math.PI * 2); ctx.fill()
      }
      if (mapGrowth(world).promenade) { ctx.fillStyle = '#c9c0b2'; ctx.fillRect(COAST.promenade, vy, 13, vh)
      ctx.strokeStyle = 'rgba(120,110,95,0.5)'; ctx.lineWidth = 1
      for (let y = Math.floor(vy / 16) * 16; y < vy + vh; y += 16) {
        ctx.beginPath(); ctx.moveTo(COAST.promenade, y); ctx.lineTo(COAST.promenade + 13, y); ctx.stroke()
      }
      ctx.fillStyle = '#8a7f6d'; ctx.fillRect(COAST.promenade + 12, vy, 3, vh) }
    }
    // mar a continuar, com brilhos e espuma junto à areia (só costa)
    if (biomeOf(world) === 'costa' && vx < seaEdge) {
      const storm = world.weather.isSevereStorm
      const sea = ctx.createLinearGradient(-600, 0, seaEdge, 0)
      if (storm) { sea.addColorStop(0, MAP_PALETTE.seaStormDeep); sea.addColorStop(1, MAP_PALETTE.seaStormShore) }
      else { sea.addColorStop(0, MAP_PALETTE.seaDeep); sea.addColorStop(0.7, MAP_PALETTE.seaMid); sea.addColorStop(1, MAP_PALETTE.seaShore) }
      ctx.fillStyle = sea; ctx.fillRect(vx, vy, seaEdge - vx, vh)
      const t = this.reducedMotion ? 0 : now
      ctx.strokeStyle = 'rgba(220,245,252,0.35)'; ctx.lineWidth = 2; ctx.lineCap = 'round'
      for (let wy = Math.floor(vy / 54) * 54; wy < vy + vh; wy += 54) {
        const drift = Math.sin(t / 900 + wy / 40) * 6
        ctx.beginPath()
        ctx.moveTo(Math.max(vx + 8, seaEdge - 120) + drift, wy)
        ctx.quadraticCurveTo(seaEdge - 70 + drift, wy - 5, seaEdge - 34 + drift, wy)
        ctx.stroke()
      }
      const surge = Math.sin(t / 1150) * 7
      ctx.fillStyle = 'rgba(245,252,253,0.78)'
      for (let wy = Math.floor(vy / 30) * 30 - 20; wy < vy + vh + 20; wy += 30) {
        const shift = Math.sin(t / 620 + wy / 46) * 4
        ctx.beginPath(); ctx.ellipse(seaEdge - 12 + surge + shift, wy, 9, 15, 0.15, 0, Math.PI * 2); ctx.fill()
      }
    }

  }

  /** Árvores/arbustos fora do mapa, desenhados DEPOIS do terreno para a
   *  copa poder sobrepor a borda — sem halo vazio à volta do retângulo. */
  private drawBackdropTrees(ctx: CanvasRenderingContext2D, cssW: number, cssH: number, world: WorldState, now: number): void {
    const mapPxW = (Number.isFinite(world.mapWidth)&&world.mapWidth>0?world.mapWidth:64) * TILE_SIZE
    const mapPxH = (Number.isFinite(world.mapHeight)&&world.mapHeight>0?world.mapHeight:42) * TILE_SIZE
    const vx = -this.offsetX / this.scale - 40
    const vy = -this.offsetY / this.scale - 40
    const vw = cssW / this.scale + 80
    const vh = cssH / this.scale + 80
    if (vx >= 0 && vy >= 0 && vx + vw <= mapPxW && vy + vh <= mapPxH) return
    for (let gx = Math.floor(vx / 118) * 118; gx < vx + vw; gx += 118) {
      for (let gy = Math.floor(vy / 104) * 104; gy < vy + vh; gy += 104) {
        const seed = Math.round(gx / 118) * 31 + Math.round(gy / 104) * 57
        const tx = gx + 24 + hash(seed) * 70
        const ty = gy + 30 + hash(seed + 9) * 58
        if (tx > 262 && tx < mapPxW && ty > 0 && ty < mapPxH) continue // dentro da aldeia (copa pode cruzar a borda)
        if (biomeOf(world) === 'costa' && tx < 282) continue // praia/passeio sem árvores
        if (hash(seed + 4) < 0.34) {
          // arbusto com flores
          ctx.fillStyle = 'rgba(74,124,70,0.9)'
          ctx.beginPath(); ctx.ellipse(tx, ty, 13, 8, 0.2, 0, Math.PI * 2); ctx.fill()
          ctx.fillStyle = 'rgba(95,150,85,0.9)'
          ctx.beginPath(); ctx.ellipse(tx - 5, ty - 4, 9, 6, -0.2, 0, Math.PI * 2); ctx.fill()
          if (world.clock.season !== 'inverno') {
            ctx.fillStyle = '#f9a8d4'
            for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(tx - 8 + hash(seed + i) * 16, ty - 6 + hash(seed + i + 3) * 8, 1.8, 0, Math.PI * 2); ctx.fill() }
          }
        } else {
          drawTree(ctx, tx, ty, Math.abs(seed) % 7, world.clock.season, now, this.reducedMotion)
        }
      }
    }
  }

  /** Estrada para Gaia, linha do comboio e trilhos a continuar para fora. */
  private drawBackdropRoutes(ctx: CanvasRenderingContext2D, world: WorldState, vx: number, vy: number, vw: number, vh: number, mapPxW: number, mapPxH: number): void {
    const station = world.locations.find((l) => l.id === 'estacao_comboio')
    const paragem = world.locations.find((l) => l.id === 'paragem_autocarro')
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'
    // trilhos de terra a sair a norte, sul e este (mesma calçada dos caminhos)
    const trails: [number, number, number, number, number, number][] = [
      [520, 0, 500, -260, 560, -560], [430, mapPxH, 470, mapPxH + 260, 420, mapPxH + 560],
      [mapPxW, 180, mapPxW + 280, 150, mapPxW + 580, 210],
    ]
    for (const [color, width] of (mapGrowth(world).trails ? [['rgba(120,100,75,0.45)', 15], ['#d8c9ae', 12], ['#ece1cc', 7]] : []) as [string, number][]) {
      ctx.strokeStyle = color; ctx.lineWidth = width
      for (const [x0, y0, cx, cy, x1, y1] of trails) {
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(cx, cy, x1, y1); ctx.stroke()
      }
    }
    // linha do comboio para lá da estação (este) e a curvar para norte
    if (station) {
      const bottom = (station.y + station.h) * TILE_SIZE
      ctx.fillStyle = '#8d8578'; ctx.fillRect(mapPxW, bottom - 15, Math.max(0, vx + vw - mapPxW), 15)
      ctx.fillStyle = '#6b4a2f'
      for (let tx = mapPxW + 3; tx < vx + vw; tx += 11) ctx.fillRect(tx, bottom - 14, 5, 12)
      ctx.strokeStyle = '#c7ccd4'; ctx.lineWidth = 2.4
      ctx.beginPath(); ctx.moveTo(mapPxW, bottom - 12); ctx.lineTo(vx + vw, bottom - 12)
      ctx.moveTo(mapPxW, bottom - 4); ctx.lineTo(vx + vw, bottom - 4); ctx.stroke()
    }
    // estrada do autocarro para Gaia, a sair para este/sudeste
    if (paragem) {
      const ry = (paragem.y + paragem.h) * TILE_SIZE + 9
      ctx.strokeStyle = 'rgba(70,72,78,0.9)'; ctx.lineWidth = 17
      ctx.beginPath(); ctx.moveTo(mapPxW - 40, ry)
      ctx.quadraticCurveTo(mapPxW + 240, ry + 26, vx + vw + 40, ry + 120); ctx.stroke()
      ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2.6; ctx.setLineDash([14, 12])
      ctx.beginPath(); ctx.moveTo(mapPxW - 40, ry)
      ctx.quadraticCurveTo(mapPxW + 240, ry + 26, vx + vw + 40, ry + 120); ctx.stroke()
      ctx.setLineDash([])
    }
    void vy; void vh
    ctx.restore()
  }

  /** Terreno estático em cache: relva texturada, campos, areia, caminhos curvos, praça. */
  private terrain(world: WorldState, w: number, h: number): HTMLCanvasElement {
    const key = `${biomeOf(world)}_${world.clock.season}_${world.weather.isSevereStorm ? 'storm' : 'calm'}_${w}x${h}_${world.edges.length}_g${mapGrowth(world).phase}_horta${mapGrowth(world).communityGarden ? 1 : 0}`
    if (this.terrainCache && this.terrainKey === key) return this.terrainCache
    const canvas = document.createElement('canvas')
    canvas.width = w; canvas.height = h
    const ctx = canvas.getContext('2d')!
    const seaW = 10 * TILE_SIZE, sandW = 5 * TILE_SIZE

    // relva: o MESMO padrão do fundo, na mesma origem do mundo
    const grass = ctx.createPattern(this.grassTile(world), 'repeat')
    ctx.fillStyle = grass ?? this.grassColor(world); ctx.fillRect(0, 0, w, h)
    // leiras/campos a este (só quando já há hortas cultivadas)
    if (mapGrowth(world).gardens) { ctx.fillStyle = 'rgba(190,160,90,0.20)'
    ctx.save(); ctx.translate(w - 150, 26); ctx.rotate(0.06); ctx.fillRect(0, 0, 132, 74); ctx.restore()
    ctx.strokeStyle = 'rgba(150,120,60,0.35)'; ctx.lineWidth = 2
    for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.moveTo(w - 146, 36 + i * 12); ctx.lineTo(w - 22, 30 + i * 12); ctx.stroke() } }

    if (biomeOf(world) !== 'costa') this.drawBiomeWest(ctx, world, h)
    // areia com textura e dunas (só costa)
    if (biomeOf(world) === 'costa') { const sand = ctx.createLinearGradient(seaW - 14, 0, seaW + sandW + 14, 0)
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
    // passeio marítimo (infraestrutura: surge com o crescimento)
    if (mapGrowth(world).promenade) { ctx.fillStyle = '#c9c0b2'; ctx.fillRect(seaW + sandW + 8, 0, 13, h)
    ctx.strokeStyle = 'rgba(120,110,95,0.5)'; ctx.lineWidth = 1
    for (let y = 0; y < h; y += 16) { ctx.beginPath(); ctx.moveTo(seaW + sandW + 8, y); ctx.lineTo(seaW + sandW + 21, y); ctx.stroke() }
    ctx.fillStyle = '#8a7f6d'; ctx.fillRect(seaW + sandW + 20, 0, 3, h) }

    // mar base (animação por cima)
    const sea = ctx.createLinearGradient(-600, 0, seaW, 0)
    if (world.weather.isSevereStorm) { sea.addColorStop(0, MAP_PALETTE.seaStormDeep); sea.addColorStop(1, MAP_PALETTE.seaStormShore) }
    else { sea.addColorStop(0, MAP_PALETTE.seaDeep); sea.addColorStop(0.7, MAP_PALETTE.seaMid); sea.addColorStop(1, MAP_PALETTE.seaShore) }
    ctx.fillStyle = sea; ctx.fillRect(0, 0, seaW, h) }

    this.drawSouthEast(ctx, world, w, h)
    this.drawPaths(ctx, world)
    this.drawPracaBase(ctx, world)
    this.drawRailway(ctx, world, w)

    this.terrainCache = canvas
    this.terrainKey = key
    return canvas
  }

  /** Oeste por bioma sem mar: bosque denso, pastos/rochas ou campos. */
  private drawBiomeWest(ctx: CanvasRenderingContext2D, world: WorldState, h: number): void {
    const biome = biomeOf(world); const westW = 15 * TILE_SIZE
    ctx.fillStyle = MAP_PALETTE.westBiome[biome] ?? MAP_PALETTE.westBiome.planicie
    ctx.fillRect(0, 0, westW, h)
    if (biome === 'planicie') {
      ctx.strokeStyle = 'rgba(150,120,60,0.45)'; ctx.lineWidth = 3
      for (let y = 12; y < h; y += 24) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(westW, y - 8); ctx.stroke() }
    }
    if (biome === 'montanha') {
      ctx.fillStyle = 'rgba(130,135,140,0.8)'
      for (let i = 0; i < 26; i++) { const x = hash(i * 31) * westW, y = hash(i * 37) * h
        ctx.beginPath(); ctx.moveTo(x - 18, y + 12); ctx.lineTo(x, y - 20); ctx.lineTo(x + 20, y + 12); ctx.closePath(); ctx.fill() }
    }
    if (biome === 'floresta') {
      for (let i = 0; i < 90; i++) {
        const x = 14 + hash(i * 41) * (westW - 20), y = 18 + hash(i * 43) * (h - 24)
        drawTree(ctx, x, y, i % 7, world.clock.season, 0, true)
      }
    }
    // trilho de terra onde na costa fica o passeio marítimo
    if (mapGrowth(world).promenade) { ctx.fillStyle = '#d8c9ae'; ctx.fillRect(westW + 8, 0, 13, h) }
  }

  /** Sudeste por fases: hortas com os primeiros serviços, campo de
   *  jogos só na aldeia consolidada. Na fundação é só relva/campo. */
  private drawSouthEast(ctx: CanvasRenderingContext2D, world: WorldState, w: number, h: number): void {
    const growth = mapGrowth(world)
    if (!growth.gardens && !growth.football) { void w; void h; return }
    const T = TILE_SIZE
    // Plano de lotes: se um edifício real já ocupa o sudeste (ex.:
    // apartamentos da ponta sul), a decoração não nasce por cima dele.
    const occupied = (x: number, y: number, ww: number, hh: number) =>
      world.locations.some((l) => x < l.x + l.w && x + ww > l.x && y < l.y + l.h && y + hh > l.y)
    if (growth.gardens && !growth.communityGarden && !occupied(42.5, 36.2, 10.5, 4.6)) {
    // Hortas clássicas a sudeste (leiras com culturas, estufa e vedação)
    const hx = 42.5 * T, hy = 36.2 * T, hw = 10.5 * T, hh = 4.6 * T
    ctx.fillStyle = 'rgba(122,92,58,0.55)'
    ctx.beginPath(); ctx.roundRect(hx, hy, hw, hh, 8); ctx.fill()
    const crops = ['#5d9c59', '#7fb069', '#a7c957', '#588157']
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 12; col++) {
        if (col > 8 && row < 2) continue // estufa
        const cx = hx + 12 + col * 13.5
        const cy = hy + 11 + row * 13
        ctx.fillStyle = crops[(row + col) % crops.length]
        ctx.beginPath(); ctx.ellipse(cx, cy, 5.2, 3.4, 0.3, 0, Math.PI * 2); ctx.fill()
        if (world.clock.season !== 'inverno' && (row * 12 + col) % 7 === 0) {
          ctx.fillStyle = '#e4572e'; ctx.beginPath(); ctx.arc(cx + 2, cy - 1, 1.7, 0, Math.PI * 2); ctx.fill()
        }
      }
    }
    ctx.strokeStyle = 'rgba(101,72,44,0.8)'; ctx.lineWidth = 2
    ctx.beginPath(); ctx.roundRect(hx, hy, hw, hh, 8); ctx.stroke()
    for (let x = hx + 4; x < hx + hw; x += 16) { ctx.fillStyle = '#8a6844'; ctx.fillRect(x, hy - 3, 3, 7); ctx.fillRect(x, hy + hh - 4, 3, 7) }
    // estufa
    const gx = hx + hw - 48, gy = hy + 5
    ctx.fillStyle = 'rgba(190,228,238,0.78)'
    ctx.beginPath(); ctx.roundRect(gx, gy, 42, 25, 9); ctx.fill()
    ctx.strokeStyle = 'rgba(90,140,160,0.8)'; ctx.lineWidth = 1.6; ctx.stroke()
    ctx.beginPath(); ctx.moveTo(gx + 14, gy + 2); ctx.lineTo(gx + 14, gy + 24); ctx.moveTo(gx + 28, gy + 2); ctx.lineTo(gx + 28, gy + 24); ctx.stroke()
    }
    if (growth.football && !occupied(54, 33.4, 9.2, 7.4)) {
    // Campo de jogos / parque a este das hortas
    const fx = 54 * T, fy = 33.4 * T, fw = 9.2 * T, fh = 7.4 * T
    ctx.fillStyle = world.clock.season === 'verao' ? MAP_PALETTE.footballPitchSummer : MAP_PALETTE.footballPitch
    ctx.beginPath(); ctx.roundRect(fx, fy, fw, fh, 10); ctx.fill()
    // faixas de relva cortada
    ctx.save(); ctx.beginPath(); ctx.roundRect(fx, fy, fw, fh, 10); ctx.clip()
    for (let i = 0; i < 6; i++) {
      if (i % 2) continue
      ctx.fillStyle = 'rgba(255,255,240,0.10)'; ctx.fillRect(fx + i * (fw / 6), fy, fw / 6, fh)
    }
    ctx.restore()
    ctx.strokeStyle = 'rgba(255,255,250,0.92)'; ctx.lineWidth = 2.2
    ctx.beginPath(); ctx.roundRect(fx + 7, fy + 7, fw - 14, fh - 14, 6); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(fx + fw / 2, fy + 7); ctx.lineTo(fx + fw / 2, fy + fh - 7); ctx.stroke()
    ctx.beginPath(); ctx.arc(fx + fw / 2, fy + fh / 2, 17, 0, Math.PI * 2); ctx.stroke()
    ctx.strokeRect(fx + 7, fy + fh / 2 - 19, 24, 38)
    ctx.strokeRect(fx + fw - 31, fy + fh / 2 - 19, 24, 38)
    // balizas
    ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 2.6
    ctx.beginPath(); ctx.moveTo(fx + 3, fy + fh / 2 - 13); ctx.lineTo(fx + 3, fy + fh / 2 + 13); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(fx + fw - 3, fy + fh / 2 - 13); ctx.lineTo(fx + fw - 3, fy + fh / 2 + 13); ctx.stroke()
    // caminho do parque e bancos
    ctx.strokeStyle = 'rgba(216,201,174,0.95)'; ctx.lineWidth = 9; ctx.lineCap = 'round'
    ctx.beginPath(); ctx.moveTo(50 * T, 35.4 * T); ctx.quadraticCurveTo(52.4 * T, 36.6 * T, fx + 4, fy + fh / 2); ctx.stroke()
    ctx.fillStyle = '#7a5a41'
    for (const [bx, by] of [[fx + 18, fy - 8], [fx + fw - 34, fy - 8]] as const) {
      ctx.fillRect(bx, by, 16, 4); ctx.fillRect(bx + 1, by + 4, 3, 6); ctx.fillRect(bx + 12, by + 4, 3, 6)
    }
    }
    void w; void h
  }

  private drawPaths(ctx: CanvasRenderingContext2D, world: WorldState): void {
    // Hierarquia de estradas: avenida central larga e direita, ruas
    // principais direitas com cantos a 90° e vielas estreitas entre
    // casas com cantos suaves (curva curta no canto, sem cortar
    // lotes nem passar por cima de edifícios).
    const styles: Record<RoadClass, [string, number][]> = {
      avenida: [['rgba(110,88,60,0.6)', 27], ['#dcc7a0', 23], ['#f0e4c8', 15]],
      principal: [['rgba(120,100,75,0.55)', 19], ['#d8c9ae', 16], ['#ece1cc', 10]],
      viela: [['rgba(130,112,84,0.45)', 12], ['#e6dbc2', 9.5], ['#f2ead6', 6]],
    }
    const traceEdge = (edge: WorldState['edges'][number], cls: RoadClass) => {
      const pts = edge.waypoints
      ctx.beginPath()
      ctx.moveTo(pts[0].x * TILE_SIZE, pts[0].y * TILE_SIZE)
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i]
        if (roadClassOfSegment(a, b, world.locations) !== cls) {
          ctx.moveTo(b.x * TILE_SIZE, b.y * TILE_SIZE)
          continue
        }
        if (cls === 'viela' && i < pts.length - 1) {
          // canto suave: curva quadrática curta a caminho do próximo
          // troço, só dentro do quadrado do canto (fora dos edifícios)
          const c = pts[i + 1]
          const r = Math.min(0.4, Math.hypot(b.x - a.x, b.y - a.y) / 2,
            Math.hypot(c.x - b.x, c.y - b.y) / 2)
          const ux = Math.sign(b.x - a.x), uy = Math.sign(b.y - a.y)
          ctx.lineTo((b.x - ux * r) * TILE_SIZE, (b.y - uy * r) * TILE_SIZE)
          ctx.quadraticCurveTo(b.x * TILE_SIZE, b.y * TILE_SIZE,
            (b.x + Math.sign(c.x - b.x) * r) * TILE_SIZE,
            (b.y + Math.sign(c.y - b.y) * r) * TILE_SIZE)
          // o troço seguinte continua daqui (moveTo implícito no lineTo)
          pts[i] = { x: b.x + Math.sign(c.x - b.x) * r, y: b.y + Math.sign(c.y - b.y) * r }
        } else {
          ctx.lineTo(b.x * TILE_SIZE, b.y * TILE_SIZE)
        }
      }
      ctx.stroke()
    }
    ctx.lineCap = 'square'; ctx.lineJoin = 'miter'
    for (const cls of ['viela', 'principal', 'avenida'] as RoadClass[]) {
      for (const [color, width] of styles[cls]) {
        ctx.strokeStyle = color; ctx.lineWidth = width
        ctx.lineCap = cls === 'viela' ? 'round' : 'square'
        ctx.lineJoin = cls === 'viela' ? 'round' : 'miter'
        for (const edge of world.edges) {
          if (edge.waypoints.length < 2) continue
          // cópia: o canto suave ajusta pontos sem tocar na rede real
          traceEdge({ ...edge, waypoints: edge.waypoints.map((p) => ({ ...p })) }, cls)
        }
      }
    }
    // pedras da calçada, espaçadas ao longo de cada troço direito
    ctx.fillStyle = 'rgba(150,130,100,0.35)'
    for (const edge of world.edges) {
      for (let i = 1; i < edge.waypoints.length; i++) {
        const a = edge.waypoints[i - 1], b = edge.waypoints[i]
        const len = Math.hypot(b.x - a.x, b.y - a.y)
        const steps = Math.floor(len / 0.8)
        for (let k = 1; k < steps; k++) {
          const x = (a.x + ((b.x - a.x) * k) / steps) * TILE_SIZE
          const y = (a.y + ((b.y - a.y) * k) / steps) * TILE_SIZE
          ctx.beginPath()
          ctx.arc(x + (hash(k * 31 + x) - 0.5) * 7, y + (hash(k * 37 + y) - 0.5) * 7, 1.5, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }
  }

  /** Linha do comboio: balastro, travessas e carris a atravessar até à estação. */
  private drawRailway(ctx: CanvasRenderingContext2D, world: WorldState, mapW: number): void {
    const station = world.locations.find((l) => l.id === 'estacao_comboio')
    if (!station) return
    const bottom = (station.y + station.h) * TILE_SIZE
    const x0 = 46 * TILE_SIZE
    ctx.fillStyle = '#8d8578'
    ctx.fillRect(x0, bottom - 15, mapW - x0, 15)
    ctx.fillStyle = 'rgba(70,62,50,0.35)'
    for (let i = 0; i < 90; i++) {
      ctx.beginPath()
      ctx.arc(x0 + hash(i * 29) * (mapW - x0), bottom - 13 + hash(i * 31) * 11, 1.4, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = '#6b4a2f'
    for (let tx = x0 + 3; tx < mapW; tx += 11) ctx.fillRect(tx, bottom - 14, 5, 12)
    ctx.strokeStyle = '#c7ccd4'; ctx.lineWidth = 2.4; ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(x0, bottom - 12); ctx.lineTo(mapW, bottom - 12)
    ctx.moveTo(x0, bottom - 4); ctx.lineTo(mapW, bottom - 4)
    ctx.stroke()
    // passagem de nível onde o caminho cruza a linha
    const crossX = 54 * TILE_SIZE
    ctx.fillStyle = '#d8c9ae'; ctx.fillRect(crossX - 9, bottom - 16, 18, 17)
    ctx.strokeStyle = '#b91c1c'; ctx.lineWidth = 2
    ctx.beginPath(); ctx.moveTo(crossX - 12, bottom - 18); ctx.lineTo(crossX - 12, bottom - 34); ctx.stroke()
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(crossX - 12, bottom - 37, 5.5, 0, Math.PI * 2); ctx.fill()
    ctx.strokeStyle = '#b91c1c'; ctx.beginPath()
    ctx.moveTo(crossX - 16, bottom - 41); ctx.lineTo(crossX - 8, bottom - 33)
    ctx.moveTo(crossX - 8, bottom - 41); ctx.lineTo(crossX - 16, bottom - 33)
    ctx.stroke()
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
    if (mapGrowth(world).phase === 0) return // praça de fundação: só o largo
    // canteiros nos cantos
    for (const [cx, cy] of [[x + 18, y + 16], [x + w - 18, y + 16], [x + 18, y + h - 16], [x + w - 18, y + h - 16]] as const) {
      ctx.fillStyle = '#79a874'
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

  private drawSeaAnimation(ctx: CanvasRenderingContext2D, h: number, now: number, world: WorldState, view?: { x: number; y: number; w: number; h: number }): void {
    const y0 = view ? Math.min(0, view.y) : 0
    const y1 = view ? Math.max(h, view.y + view.h) : h
    const seaW = 10 * TILE_SIZE
    const t = this.reducedMotion ? 0 : now
    // brilhos/ondas em movimento
    ctx.strokeStyle = 'rgba(220,245,252,0.35)'; ctx.lineWidth = 2; ctx.lineCap = 'round'
    for (let i = 0; i < 26; i++) {
      const baseY = y0 + ((i * 53) % Math.max(1, y1 - y0))
      const drift = ((t / 46 + i * 37) % 130) - 20
      const wx = 12 + hash(i * 41) * (seaW - 60) + Math.sin(t / 900 + i) * 5
      ctx.beginPath()
      ctx.moveTo(wx, baseY + drift * 0.12)
      ctx.quadraticCurveTo(wx + 13, baseY + drift * 0.12 - 4, wx + 27, baseY + drift * 0.12)
      ctx.stroke()
    }
    // espuma na rebentação (vai e vem)
    const surge = Math.sin(t / 1150) * 7
    for (let wy = Math.floor((y0 - 20) / 30) * 30; wy < y1 + 20; wy += 30) {
      const shift = Math.sin(t / 620 + wy / 46) * 4
      ctx.fillStyle = 'rgba(245,252,253,0.78)'
      ctx.beginPath(); ctx.ellipse(seaW - 12 + surge + shift, wy, 9, 15, 0.15, 0, Math.PI * 2); ctx.fill()
      ctx.fillStyle = 'rgba(245,252,253,0.42)'
      ctx.beginPath(); ctx.ellipse(seaW - 34 - shift, wy + 13, 15, 4.5, 0, 0, Math.PI * 2); ctx.fill()
    }
    if (world.weather.isSevereStorm && !this.reducedMotion) {
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2.6
      for (let i = 0; i < 8; i++) {
        const wy = y0 + ((i * 97 + (t / 14) % 97) % Math.max(1, y1 - y0))
        ctx.beginPath(); ctx.moveTo(seaW - 58, wy); ctx.quadraticCurveTo(seaW - 30, wy - 9, seaW - 6, wy); ctx.stroke()
      }
    }
  }

  /** Horta comunitária no seu lote afastado: leiras, culturas, vedação e placa. */
  private drawCommunityGarden(ctx: CanvasRenderingContext2D, garden: Location, world: WorldState): void {
    const T = TILE_SIZE
    const hx = garden.x * T, hy = garden.y * T
    const hw = garden.w * T, hh = garden.h * T
    ctx.fillStyle = 'rgba(122,92,58,0.9)'
    ctx.beginPath(); ctx.roundRect(hx, hy, hw, hh, 8); ctx.fill()
    const crops = ['#5d9c59', '#7fb069', '#a7c957', '#588157']
    for (let row = 0; row < 4; row++) {
      ctx.fillStyle = 'rgba(90,64,38,0.65)'
      ctx.fillRect(hx + 8, hy + 8 + row * ((hh - 16) / 4), hw - 16, 7)
      for (let col = 0; col < 7; col++) {
        const cx = hx + 14 + col * ((hw - 28) / 6), cy = hy + 12 + row * ((hh - 16) / 4)
        ctx.fillStyle = crops[(row + col) % crops.length]
        ctx.beginPath(); ctx.ellipse(cx, cy, 8, 5.5, 0.3, 0, Math.PI * 2); ctx.fill()
        if (world.clock.season !== 'inverno' && (row * 7 + col) % 5 === 0) {
          ctx.fillStyle = '#e4572e'
          ctx.beginPath(); ctx.arc(cx + 3, cy - 2, 2.4, 0, Math.PI * 2); ctx.fill()
        }
      }
    }
    ctx.strokeStyle = 'rgba(101,72,44,0.9)'; ctx.lineWidth = 2.5
    ctx.beginPath(); ctx.roundRect(hx, hy, hw, hh, 8); ctx.stroke()
    for (let x = hx + 4; x < hx + hw; x += 18) {
      ctx.fillStyle = '#8a6844'
      ctx.fillRect(x, hy - 4, 3.5, 9); ctx.fillRect(x, hy + hh - 5, 3.5, 9)
    }
    ctx.font = '17px sans-serif'; ctx.textAlign = 'center'
    ctx.fillText('🥕', hx + 14, hy - 8)
  }

  /** Fonte da praça (item do painter: quem passa atrás fica tapado). */
  private drawFountain(ctx: CanvasRenderingContext2D, praca: Location, now: number): void {
    const t = this.reducedMotion ? 0 : now
    const cx = (praca.x + praca.w / 2) * TILE_SIZE
    const cy = (praca.y + praca.h / 2) * TILE_SIZE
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
  }

  private drawOutdoorDynamic(ctx: CanvasRenderingContext2D, world: WorldState, now: number, lightsOn: boolean): void {
    const t = this.reducedMotion ? 0 : now
    const praca = world.locations.find((l) => l.id === 'praca')
    if (praca) {
      // 🎉 decorações de festa: feriado OU festa da Junta/arranque —
      // a festa tem de se ver na praça, não só no diário.
      if (isPracaFestivalActive(world)) {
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
        // palco do arraial (norte) com colunas, bancas aos lados
        ctx.fillStyle = '#7a5a38'
        ctx.fillRect(x + w / 2 - 34, y + 14, 68, 16)
        ctx.fillStyle = colors[0]
        ctx.fillRect(x + w / 2 - 34, y + 6, 68, 9)
        ctx.fillStyle = '#2e3438'
        ctx.fillRect(x + w / 2 - 44, y + 12, 8, 18)
        ctx.fillRect(x + w / 2 + 36, y + 12, 8, 18)
        for (const [sx, ci] of [[x + 8, 1], [x + w - 40, 3]] as [number, number][]) {
          ctx.fillStyle = '#a06a3e'
          ctx.fillRect(sx, y + h / 2, 32, 14)
          ctx.fillStyle = colors[ci % colors.length]
          ctx.beginPath()
          ctx.moveTo(sx - 3, y + h / 2); ctx.lineTo(sx + 16, y + h / 2 - 13); ctx.lineTo(sx + 35, y + h / 2)
          ctx.closePath(); ctx.fill()
        }
        // balões nos cantos + confetti a cair (parado se movimento calmo)
        for (const [bx, by] of [[x + 12, y + 16], [x + w - 12, y + 16], [x + 12, y + h - 14], [x + w - 12, y + h - 14]] as [number, number][]) {
          for (let b = 0; b < 3; b++) {
            ctx.fillStyle = colors[b % colors.length]
            ctx.beginPath()
            ctx.ellipse(bx + (b - 1) * 8, by - 8 - (b % 2) * 5 + Math.sin(t / 500 + b + bx) * 1.6, 5.5, 7, 0, 0, Math.PI * 2)
            ctx.fill()
          }
        }
        for (let i = 0; i < 26; i++) {
          const cxp = x + 8 + hash(i * 31) * (w - 16)
          const cyp = y + ((hash(i * 17) * h + t / 28) % h)
          ctx.fillStyle = colors[i % colors.length]
          ctx.globalAlpha = 0.85
          ctx.fillRect(cxp, cyp, 3.2, 2)
        }
        ctx.globalAlpha = 1
        if (deco === 'natal' && !isChristmasSeason()) {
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
      // 🎄 Natal (1 dez–6 jan, data real): árvore com luzes e estrela
      // na praça + grinaldas quentes a atravessar a avenida até à
      // Junta — também na aldeia que já existe, sem save novo.
      if (isChristmasSeason()) {
        const spot = christmasTreeSpot(praca)
        const tx = spot.x * TILE_SIZE, ty = (spot.y + 1.1) * TILE_SIZE
        ctx.fillStyle = 'rgba(20,40,30,0.22)'
        ctx.beginPath(); ctx.ellipse(tx + 3, ty + 2, 17, 5, 0, 0, Math.PI * 2); ctx.fill()
        ctx.fillStyle = '#6b4a2f'; ctx.fillRect(tx - 2.5, ty - 9, 5, 10)
        ctx.fillStyle = CHRISTMAS_TREE_GREEN
        for (let i = 0; i < 3; i++) {
          const half = 19 - i * 5, baseY = ty - 6 - i * 15
          ctx.beginPath()
          ctx.moveTo(tx - half, baseY); ctx.lineTo(tx + half, baseY); ctx.lineTo(tx, baseY - 21)
          ctx.closePath(); ctx.fill()
        }
        for (let i = 0; i < 12; i++) {
          ctx.fillStyle = CHRISTMAS_LIGHT_COLORS[i % CHRISTMAS_LIGHT_COLORS.length]
          ctx.beginPath()
          ctx.arc(tx - 12 + hash(i * 13) * 24, ty - 12 - hash(i * 17) * 38, 2.2, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.fillStyle = CHRISTMAS_STAR
        ctx.beginPath(); ctx.arc(tx, ty - 58, 3.8, 0, Math.PI * 2); ctx.fill()
        for (const [dx, c] of [[-15, '#b91c1c'], [11, '#2563a6']] as [number, string][]) {
          ctx.fillStyle = c; ctx.fillRect(tx + dx, ty - 3, 8, 6)
          ctx.fillStyle = '#fff3d6'; ctx.fillRect(tx + dx + 3, ty - 3, 2, 6)
        }
        for (const gx2 of avenueGarlandXs(world.locations)) {
          const x2 = gx2 * TILE_SIZE
          const yN = (AVENUE_Y - 1.55) * TILE_SIZE, yS = (AVENUE_Y + 1.55) * TILE_SIZE
          ctx.strokeStyle = 'rgba(90,70,50,0.65)'; ctx.lineWidth = 1.2
          ctx.beginPath(); ctx.moveTo(x2, yN)
          ctx.quadraticCurveTo(x2 + 7, (yN + yS) / 2, x2, yS); ctx.stroke()
          for (let i = 1; i < 7; i++) {
            const u = i / 7
            ctx.fillStyle = CHRISTMAS_LIGHT_COLORS[i % CHRISTMAS_LIGHT_COLORS.length]
            ctx.beginPath()
            ctx.arc(x2 + Math.sin(u * Math.PI) * 7, yN + (yS - yN) * u, 2.3, 0, Math.PI * 2)
            ctx.fill()
          }
        }
      }
      if (lightsOn) {
        ctx.fillStyle = 'rgba(255,224,130,0.13)'
        ctx.beginPath(); ctx.roundRect(praca.x * TILE_SIZE, praca.y * TILE_SIZE, praca.w * TILE_SIZE, praca.h * TILE_SIZE, 10); ctx.fill()
      }
    }

  }

  /** Guarda-sol e toalha na praia (item do painter). */
  private drawUmbrella(ctx: CanvasRenderingContext2D, spot: [number, number, string]): void {
    const [ux, uy, color] = spot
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

  private drawLocation(ctx: CanvasRenderingContext2D, loc: Location, lightsOn: boolean, world: WorldState): void {
    const px = loc.x * TILE_SIZE, py = loc.y * TILE_SIZE
    ctx.drawImage(getBuildingSprite(loc, TILE_SIZE, lightsOn), px, py + buildingSpriteOffsetY(loc))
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
      const cx = houseVariant(loc.id).chimneySide > 0 ? (loc.x + loc.w) * TILE_SIZE - 21 : loc.x * TILE_SIZE + 19
      const cy = loc.y * TILE_SIZE + 2
      const gust = ambientPlan(world, now).gust
      for (let i = 0; i < 7; i++) {
        const life = ((now / 2400 + i / 7 + hash(loc.x * 10 + loc.y)) % 1)
        const x = cx + life * (12 + wind * 22 + gust * 14) + Math.sin(now / 620 + i * 2 + life * 5) * (1.5 + life * 3.5)
        const y = cy - life * 38
        ctx.fillStyle = `rgba(245,247,250,${0.46 * (1 - life)})`
        ctx.beginPath(); ctx.ellipse(x, y, 3 + life * 8.5, 2.6 + life * 6, 0.3, 0, Math.PI * 2); ctx.fill()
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
    const wake = this.reducedMotion ? 0 : Math.sin(t / 620) * 4
    ctx.fillStyle = 'rgba(255,255,255,0.4)'
    ctx.beginPath(); ctx.ellipse(0, 9, 30 + wake, 4.5, 0, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,0.22)'
    ctx.beginPath(); ctx.ellipse(0, 11, 40 + wake * 1.6, 5.5, 0, 0, Math.PI * 2); ctx.fill()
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

  /** Retângulo do rótulo: acima do telhado nos edifícios (não sobre corpos). */
  private labelRect(ctx: CanvasRenderingContext2D, loc: Location, world: WorldState): (BubbleRect & { loc: Location }) | null {
    const mapW = (Number.isFinite(world.mapWidth)&&world.mapWidth>0?world.mapWidth:64) * TILE_SIZE
    const mapH = (Number.isFinite(world.mapHeight)&&world.mapHeight>0?world.mapHeight:42) * TILE_SIZE
    if (loc.type === 'casa' && loc.id !== this.selectedLocationId) return null
    if (loc.type === 'estacao_comboio') return null // já tem letreiro VALADARES
    ctx.save()
    ctx.font = '700 11px "Plus Jakarta Sans", system-ui, sans-serif'
    const tw = ctx.measureText(loc.name).width + 20
    ctx.restore()
    const cx = clamp((loc.x + loc.w / 2) * TILE_SIZE, tw / 2 + 3, mapW - tw / 2 - 3)
    const cy = loc.type === 'praia'
      ? (loc.y + 3.2) * TILE_SIZE
      : loc.type === 'praca'
        ? Math.min((loc.y + loc.h) * TILE_SIZE + 11, mapH - 9)
        : Math.max(10, loc.y * TILE_SIZE - 10)
    const svc = loc.serviceId ? world.services.find((x) => x.id === loc.serviceId) : undefined
    return { loc, x: cx, top: cy - 8, w: tw, h: 16, open: svc ? svc.isOpen && !svc.permanentlyClosed : undefined } as BubbleRect & { loc: Location }
  }

  private drawLabel(ctx: CanvasRenderingContext2D, r: BubbleRect & { loc: Location; open?: boolean }): void {
    ctx.save()
    ctx.font = '700 11px "Plus Jakarta Sans", system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = 'rgba(60,45,25,0.20)'
    ctx.beginPath(); ctx.roundRect(r.x - r.w / 2, r.top + 1.5, r.w, r.h, 7); ctx.fill()
    ctx.fillStyle = 'rgba(255,252,245,0.94)'
    ctx.beginPath(); ctx.roundRect(r.x - r.w / 2, r.top, r.w, r.h, 7); ctx.fill()
    ctx.fillStyle = '#1e293b'
    ctx.fillText(r.loc.name, r.x + (r.open === undefined ? 0 : 4), r.top + 12)
    if (r.open !== undefined) {
      ctx.fillStyle = r.open ? '#2f9e44' : '#c92a2a'
      ctx.beginPath(); ctx.arc(r.x - r.w / 2 + 8, r.top + 8, 3.2, 0, Math.PI * 2); ctx.fill()
    }
    ctx.restore()
  }

  /** Letreiro VALADARES redesenhado acima de comboio, pessoas e balões. */
  private drawStationSign(ctx: CanvasRenderingContext2D, world: WorldState): void {
    const station = world.locations.find((l) => l.id === 'estacao_comboio')
    if (!station) return
    const cx = (station.x + station.w / 2) * TILE_SIZE
    const top = station.y * TILE_SIZE - 1
    ctx.save()
    ctx.fillStyle = '#14335c'
    ctx.beginPath(); ctx.roundRect(cx - 41, top, 82, 16, 3); ctx.fill()
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.4; ctx.stroke()
    ctx.fillStyle = '#ffffff'; ctx.font = '700 11.5px system-ui, sans-serif'; ctx.textAlign = 'center'
    ctx.fillText('VALADARES', cx, top + 12)
    ctx.restore()
  }

  private drawDialogueBubbles(ctx: CanvasRenderingContext2D, world: WorldState, now: number, avoid: BubbleRect[] = []): void {
    // Zoom out (aldeia inteira): nenhum balão. Ao aproximar de uma
    // personagem, conversas e pensamentos aparecem suavemente — a
    // mesma regra do mapa Three.js (renderer/bubbles).
    const fit = fitScale(this.viewW, this.viewH, this.mapPxW(), this.mapPxH(), 8, 10)
    const visibility = bubbleVisibilityForZoom(fit > 0 ? this.scale / fit : 1)
    if (visibility <= 0) return
    const mapW = (Number.isFinite(world.mapWidth)&&world.mapWidth>0?world.mapWidth:64) * TILE_SIZE
    ctx.save()
    ctx.globalAlpha = visibility
    ctx.font = '500 9.5px "Plus Jakarta Sans", system-ui, sans-serif'
    ctx.textAlign = 'center'
    const MAX_TEXT_W = 92
    const LINE_H = 12
    const placed: BubbleRect[] = []
    // Balões só de quem está cá fora: conversa dentro de um edifício
    // não flutua sobre o telhado. Ordem: perto do centro da vista primeiro.
    const centreX = (this.viewW / 2 - this.offsetX) / this.scale
    const centreY = (this.viewH / 2 - this.offsetY) / this.scale
    const focusId = this.followResidentId ?? this.selectedResidentId
    const posOf = (id: string) => this.agents.get(id) ?? this.visitorAgents.get(id)
    const visibleIds = [
      ...world.residents.filter((r) => r.alive && !r.emigrated && r.statusIcon !== 'sleeping' && !this.personInside(r.id)).map((r) => r.id),
      ...(world.visitors ?? []).filter((v) => v.status === 'presente' && !this.personInside(v.id)).map((v) => v.id),
    ].filter((id) => posOf(id) && !this.boardedBus.has(id))
      .sort((a, b) => {
        if (a === focusId) return -1
        if (b === focusId) return 1
        const pa = posOf(a)!, pb = posOf(b)!
        return Math.hypot(pa.x - centreX, pa.y - centreY) - Math.hypot(pb.x - centreX, pb.y - centreY)
      })
    for (const bubble of mapBubbles(world, { visibleIds, focusId, max: 3, nowMs: now })) {
      const speaker = posOf(bubble.personId)
      if (!speaker) continue
      const sx = speaker.x
      const headY = speaker.y - 31
      const thought = bubble.kind === 'pensamento'
      const raw = thought ? `💭 ${bubble.text}` : `${bubble.name}: ${bubble.text}`
      const lines = wrapBubbleText(raw, (str) => ctx.measureText(str).width, MAX_TEXT_W, 3)
      if (lines.length === 0) continue
      const textW = Math.max(...lines.map((l) => ctx.measureText(l).width))
      const bw = textW + 14
      const bh = lines.length * LINE_H + 10
      const rect = placeBubble(sx, headY + (this.reducedMotion ? 0 : Math.sin(now / 700 + sx) * 1.2), bw, bh, mapW, avoid, placed)
      const bx = rect.x, top = rect.top
      placed.push(rect)
      ctx.fillStyle = 'rgba(60,45,25,0.18)'
      ctx.beginPath(); ctx.roundRect(bx - bw / 2, top + 2, bw, bh, 8); ctx.fill()
      ctx.fillStyle = thought ? 'rgba(244,241,255,0.97)' : 'rgba(255,253,248,0.97)'
      ctx.strokeStyle = thought ? '#7c6bb3' : '#2563a6'; ctx.lineWidth = 1.2
      ctx.setLineDash(thought ? [4, 3] : [])
      ctx.beginPath(); ctx.roundRect(bx - bw / 2, top, bw, bh, 8); ctx.fill(); ctx.stroke()
      ctx.setLineDash([])
      if (thought) {
        // bolhinhas de pensamento a descer para a cabeça
        for (const [cx, cy, r] of [[sx - 5, top + bh + 4, 3.4], [sx - 9, top + bh + 10, 2.2]] as const) {
          ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
        }
      } else {
        const tailX = clamp(sx, bx - bw / 2 + 10, bx + bw / 2 - 10)
        ctx.beginPath()
        ctx.moveTo(tailX - 4, top + bh - 1); ctx.lineTo(tailX + 4, top + bh - 1); ctx.lineTo(sx, headY + 3)
        ctx.closePath(); ctx.fillStyle = 'rgba(255,253,248,0.97)'; ctx.fill()
      }
      ctx.fillStyle = '#1e293b'
      lines.forEach((line, i) => ctx.fillText(line, bx, top + 13.5 + i * LINE_H))
    }
    ctx.restore()
  }

  /** Luz contínua: noite azul, amanhecer dourado, pôr-do-sol laranja, estrelas e nuvens. */
  private drawLighting(ctx: CanvasRenderingContext2D, w: number, h: number, world: WorldState, now: number, view?: { x: number; y: number; w: number; h: number }): void {
    // luz sobre TODO o terreno visível (aldeia + fundo), não só o retângulo
    const vx = view?.x ?? 0, vy = view?.y ?? 0, vw = view?.w ?? w, vh = view?.h ?? h
    const light = clamp(world.clock.ambientLight, 0, 1)
    const phase = world.clock.dayPhase
    if (phase === 'amanhecer' || phase === 'por_do_sol') {
      const warm = phase === 'por_do_sol' ? '234,118,56' : '251,191,114'
      const grad = ctx.createLinearGradient(vx, vy, vx + vw, vy + vh * 0.4)
      grad.addColorStop(0, `rgba(${warm},0.30)`)
      grad.addColorStop(1, `rgba(${warm},0.05)`)
      ctx.fillStyle = grad; ctx.fillRect(vx, vy, vw, vh)
    }
    const darkness = clamp((0.72 - light) / 0.72, 0, 1) * 0.46
    if (darkness > 0.01) {
      const grad = ctx.createLinearGradient(0, vy, 0, vy + vh)
      grad.addColorStop(0, `rgba(14,24,52,${darkness})`)
      grad.addColorStop(1, `rgba(20,32,62,${darkness * 0.82})`)
      ctx.fillStyle = grad; ctx.fillRect(vx, vy, vw, vh)
      if (darkness > 0.3) {
        for (let i = 0; i < 70; i++) {
          const sx = vx + hash(i * 43) * vw, sy = vy + hash(i * 47) * vh * 0.75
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
        const cx = vx + ((now / 1000 * speed + i * 330) % (vw + 420)) - 210
        const cy = vy + 60 + i * (vh / 4) + Math.sin(now / 5000 + i) * 18
        const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, 150)
        grad.addColorStop(0, 'rgba(50,70,60,0.11)'); grad.addColorStop(1, 'rgba(50,70,60,0)')
        ctx.fillStyle = grad
        ctx.beginPath(); ctx.ellipse(cx, cy, 155, 62, 0.25, 0, Math.PI * 2); ctx.fill()
      }
    }
    // vinheta suave
    const vg = ctx.createRadialGradient(vx + vw / 2, vy + vh / 2, Math.min(vw, vh) * 0.42, vx + vw / 2, vy + vh / 2, Math.max(vw, vh) * 0.72)
    vg.addColorStop(0, 'rgba(20,30,40,0)'); vg.addColorStop(1, 'rgba(20,30,40,0.08)')
    ctx.fillStyle = vg; ctx.fillRect(vx, vy, vw, vh)
  }

  private drawWeather(ctx: CanvasRenderingContext2D, w: number, h: number, dt: number, world: WorldState, now: number, view?: { x: number; y: number; w: number; h: number }): void {
    const vx = view?.x ?? 0, vy = view?.y ?? 0, vw = view?.w ?? w, vh = view?.h ?? h
    const { rainIntensity, fogIntensity, windKmh, temperature } = world.weather
    if (fogIntensity > 0.12) {
      for (let i = 0; i < 4; i++) {
        const fy = vy + ((i * 190 + (this.reducedMotion ? 0 : Math.sin(now / 6000 + i * 2) * 26)) % Math.max(1, vh))
        const grad = ctx.createLinearGradient(0, fy - 55, 0, fy + 55)
        grad.addColorStop(0, 'rgba(230,238,242,0)')
        grad.addColorStop(0.5, `rgba(230,238,242,${Math.min(0.42, fogIntensity * 0.5)})`)
        grad.addColorStop(1, 'rgba(230,238,242,0)')
        ctx.fillStyle = grad; ctx.fillRect(vx, fy - 55, vw, 110)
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
        if (p.y > vy + vh) { p.y = vy - 6; p.x = vx + Math.random() * (vw + 80) }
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
      if (p.y > vy + vh) { p.y = vy - 12; p.x = vx + Math.random() * (vw + 140) }
      if (p.x < vx - 24) p.x = vx + vw + 12
      ctx.moveTo(p.x, p.y)
      ctx.lineTo(p.x - tilt, p.y + p.len)
    }
    ctx.stroke()
    // salpicos no chão
    ctx.strokeStyle = 'rgba(210,235,250,0.5)'; ctx.lineWidth = 1
    for (let i = 0; i < Math.floor(active / 3); i++) {
      const p = this.particles[i * 3]
      const r = 2 + ((now / 130 + i * 1.7) % 4)
      ctx.beginPath(); ctx.ellipse(p.x, vy + ((p.y * 1.7) % Math.max(1, vh)), r, r * 0.38, 0, 0, Math.PI * 2); ctx.stroke()
    }
  }
}
