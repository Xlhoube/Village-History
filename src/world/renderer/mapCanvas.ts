// Controlador do Canvas 2D a 60fps: interpolação suave, dia/noite, partículas meteorológicas, pan/zoom e hit-testing

import type { Location, WorldState } from '../../types/simulation'
import { drawPineTree, drawResidentSprite, drawStreetLamp, getBuildingSprite } from './sprites'

export const TILE_SIZE = 16

interface VisualAgent {
  x: number
  y: number
  targetX: number
  targetY: number
  moving: boolean
}

interface RainDrop {
  x: number
  y: number
  speed: number
  len: number
}

const TREES: [number, number][] = [
  [14, 7], [22, 5], [31, 4], [39, 5], [49, 6], [59, 6],
  [58, 17], [60, 24], [59, 34], [50, 36], [42, 39], [34, 38],
  [16, 38], [26, 39], [15, 16], [41, 25], [22, 15], [38, 16],
]

const LAMPS: [number, number][] = [
  [15, 22], [24, 21], [30, 17], [36, 17], [31, 27], [43, 21], [51, 21], [52, 29], [20, 29],
]

export class VillageCanvasController {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private world: WorldState | null = null
  private visualAgents = new Map<string, VisualAgent>()
  private rainDrops: RainDrop[] = []
  private rafId: number | null = null
  private lastTime = 0

  // Câmara (pan & zoom)
  public scale = 1.0
  public offsetX = 0
  public offsetY = 0
  private selectedResidentId: string | null = null
  private selectedLocationId: string | null = null
  private followResidentId: string | null = null

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')!
    this.ctx.imageSmoothingEnabled = false
    for (let i = 0; i < 110; i++) {
      this.rainDrops.push({
        x: Math.random() * 1100,
        y: Math.random() * 700,
        speed: 260 + Math.random() * 140,
        len: 7 + Math.random() * 7,
      })
    }
  }

  setWorld(world: WorldState): void {
    this.world = world
    for (const r of world.residents) {
      if (!r.alive || r.emigrated) continue
      const existing = this.visualAgents.get(r.id)
      const tx = r.x * TILE_SIZE
      const ty = r.y * TILE_SIZE
      if (!existing) {
        this.visualAgents.set(r.id, { x: tx, y: ty, targetX: tx, targetY: ty, moving: false })
      } else {
        existing.targetX = tx
        existing.targetY = ty
      }
    }
  }

  setSelection(residentId: string | null, locationId: string | null): void {
    this.selectedResidentId = residentId
    this.selectedLocationId = locationId
  }

  setFollowResident(residentId: string | null): void {
    this.followResidentId = residentId
  }

  /** Captura uma miniatura JPEG leve do mapa para o álbum "Foto do Dia" */
  captureThumbnail(): string | null {
    try {
      const thumb = document.createElement('canvas')
      thumb.width = 320
      thumb.height = 210
      const tctx = thumb.getContext('2d')
      if (!tctx) return null
      tctx.fillStyle = '#2d6a87'
      tctx.fillRect(0, 0, thumb.width, thumb.height)
      tctx.drawImage(this.canvas, 0, 0, thumb.width, thumb.height)
      return thumb.toDataURL('image/jpeg', 0.55)
    } catch {
      return null
    }
  }

  fitToViewport(width: number, height: number): void {
    if (!this.world) return
    const mapPxW = this.world.mapWidth * TILE_SIZE
    const mapPxH = this.world.mapHeight * TILE_SIZE
    const fitScale = Math.min(width / mapPxW, height / mapPxH)
    this.scale = Math.max(0.52, Math.min(1.85, fitScale * 1.0))
    this.offsetX = (width - mapPxW * this.scale) / 2
    this.offsetY = (height - mapPxH * this.scale) / 2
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
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
  }

  /** Hit-testing: deteta se clicou num residente ou local no canvas */
  pickAt(clientX: number, clientY: number): { residentId?: string; locationId?: string } {
    if (!this.world) return {}
    const rect = this.canvas.getBoundingClientRect()
    const worldX = (clientX - rect.left - this.offsetX) / this.scale
    const worldY = (clientY - rect.top - this.offsetY) / this.scale

    // Prioridade 1: residente mais próximo
    let bestRes: { id: string; dist: number } | null = null
    for (const r of this.world.residents) {
      if (!r.alive || r.emigrated) continue
      const vis = this.visualAgents.get(r.id)
      if (!vis) continue
      const dist = Math.hypot(worldX - vis.x, worldY - (vis.y - 8))
      if (dist <= 15 && (!bestRes || dist < bestRes.dist)) {
        bestRes = { id: r.id, dist }
      }
    }
    if (bestRes) return { residentId: bestRes.id }

    // Prioridade 2: edifício / local
    for (const loc of this.world.locations) {
      const lx = loc.x * TILE_SIZE
      const ly = loc.y * TILE_SIZE
      const lw = loc.w * TILE_SIZE
      const lh = loc.h * TILE_SIZE
      if (worldX >= lx && worldX <= lx + lw && worldY >= ly && worldY <= ly + lh) {
        return { locationId: loc.id }
      }
    }
    return {}
  }

  private render(now: number, dt: number): void {
    const world = this.world
    if (!world) return
    const ctx = this.ctx
    const dpr = window.devicePixelRatio || 1
    const cssW = this.canvas.width / dpr
    const cssH = this.canvas.height / dpr

    ctx.save()
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    // Fundo harmonioso (mar a oeste / campo a este) sem barras escuras agressivas
    ctx.fillStyle = '#317691'
    ctx.fillRect(0, 0, cssW / 2, cssH)
    ctx.fillStyle =
      world.clock.season === 'verao'
        ? '#9db071'
        : world.clock.season === 'outono'
          ? '#a3a56d'
          : world.clock.season === 'inverno'
            ? '#7f9a78'
            : '#8db379'
    ctx.fillRect(cssW / 2, 0, cssW / 2 + 2, cssH)

    // Seguir residente suavemente (sem nunca alterar o zoom!)
    if (this.followResidentId) {
      const targetVis = this.visualAgents.get(this.followResidentId)
      if (targetVis) {
        const desiredX = cssW / 2 - targetVis.x * this.scale
        const desiredY = cssH / 2 - targetVis.y * this.scale
        this.offsetX += (desiredX - this.offsetX) * Math.min(1, dt * 6)
        this.offsetY += (desiredY - this.offsetY) * Math.min(1, dt * 6)
      }
    }

    ctx.translate(this.offsetX, this.offsetY)
    ctx.scale(this.scale, this.scale)
    ctx.imageSmoothingEnabled = false

    const mapPxW = world.mapWidth * TILE_SIZE
    const mapPxH = world.mapHeight * TILE_SIZE
    const lightsOn = world.clock.ambientLight < 0.55

    // 1. Terreno base: relva suave costeira, dunas, areia e Atlântico
    this.drawTerrain(ctx, mapPxW, mapPxH, now, world)

    // 2. Estradas e caminhos de calçada ligando locais
    this.drawPaths(ctx, world)

    // 3. Áreas abertas (Praça, Praia)
    this.drawOutdoorAreas(ctx, world, lightsOn)

    // 4. Edifícios e pinheiros ordenados por Y (profundidade 2.5D simples)
    for (const [tx, ty] of TREES) {
      drawPineTree(ctx, tx * TILE_SIZE, ty * TILE_SIZE)
    }

    const sortedLocs = [...world.locations]
      .filter((l) => l.type !== 'praia' && l.type !== 'praca')
      .sort((a, b) => a.y + a.h - (b.y + b.h))

    for (const loc of sortedLocs) {
      this.drawLocation(ctx, loc, lightsOn, world)
    }

    // 5. Candeeiros
    for (const [lx, ly] of LAMPS) {
      drawStreetLamp(ctx, lx * TILE_SIZE, ly * TILE_SIZE, lightsOn)
    }

    // 6. Residentes com interpolação suave
    const living = world.residents
      .filter((r) => r.alive && !r.emigrated)
      .sort((a, b) => {
        const va = this.visualAgents.get(a.id)?.y ?? a.y
        const vb = this.visualAgents.get(b.id)?.y ?? b.y
        return va - vb
      })

    for (const r of living) {
      const vis = this.visualAgents.get(r.id)
      if (!vis) continue
      const dx = vis.targetX - vis.x
      const dy = vis.targetY - vis.y
      const dist = Math.hypot(dx, dy)
      if (dist > 1.5) {
        const step = Math.min(dist, Math.max(48, dist * 3.2) * dt)
        vis.x += (dx / dist) * step
        vis.y += (dy / dist) * step
        vis.moving = true
      } else {
        vis.x = vis.targetX
        vis.y = vis.targetY
        vis.moving = false
      }
      drawResidentSprite(ctx, r, vis.x, vis.y, r.id === this.selectedResidentId, now, vis.moving)
    }

    // 6b. Visitantes externos (marcador distintivo 🎒/🎪)
    for (const v of world.visitors ?? []) {
      const vx = v.x * TILE_SIZE, vy = v.y * TILE_SIZE
      ctx.save(); ctx.font = '13px sans-serif'; ctx.textAlign = 'center'
      ctx.fillText(v.kind === 'circo' ? '🎪' : '🎒', vx, vy - 6)
      ctx.font = '600 8px sans-serif'; ctx.fillStyle = 'rgba(60,40,10,0.85)'
      ctx.fillText(v.firstName, vx, vy + 12); ctx.restore()
    }

    // 7. Etiquetas subtis dos locais principais
    this.drawLabels(ctx, world)

    // 8. Balões de diálogo ativos
    this.drawDialogueBubbles(ctx, world)

    // 9. Luz ambiente dia/noite (amanhecer dourado, pôr do sol alaranjado, noite azul-marinho)
    this.drawLightingOverlay(ctx, mapPxW, mapPxH, world)

    // 10. Partículas meteorológicas (chuva, temporal, nevoeiro)
    this.drawWeatherEffects(ctx, mapPxW, mapPxH, dt, world)

    ctx.restore()
  }

  private drawTerrain(ctx: CanvasRenderingContext2D, w: number, h: number, now: number, world: WorldState): void {
    const seaWidth = 10 * TILE_SIZE
    const sandWidth = 5 * TILE_SIZE

    // Relva costeira variada por estação
    const grassColor =
      world.clock.season === 'verao'
        ? '#9db071'
        : world.clock.season === 'outono'
          ? '#a3a56d'
          : world.clock.season === 'inverno'
            ? '#7f9a78'
            : '#8db379'
    ctx.fillStyle = grassColor
    ctx.fillRect(0, 0, w, h)

    // Pequenas manchas orgânicas de vegetação
    ctx.fillStyle = 'rgba(54, 92, 58, 0.14)'
    for (let i = 0; i < 42; i++) {
      const gx = seaWidth + sandWidth + ((i * 73) % (w - seaWidth - sandWidth - 32))
      const gy = (i * 97) % (h - 32)
      ctx.fillRect(gx, gy, 24, 14)
    }

    // Areal da praia de Valadares
    ctx.fillStyle = '#ead8b1'
    ctx.fillRect(seaWidth - 10, 0, sandWidth + 14, h)
    // Passeio marítimo em pedra
    ctx.fillStyle = '#c8c0b4'
    ctx.fillRect(seaWidth + sandWidth, 0, 12, h)

    // Mar Atlântico com ondas animadas
    ctx.fillStyle = world.weather.isSevereStorm ? '#264653' : '#2e7d9b'
    ctx.fillRect(0, 0, seaWidth, h)
    ctx.fillStyle = world.weather.isSevereStorm ? '#365b6c' : '#3a91b0'
    ctx.fillRect(0, 0, seaWidth - 28, h)

    // Espuma das ondas
    const waveOffset = Math.sin(now / 650) * 5
    ctx.fillStyle = 'rgba(241, 249, 252, 0.72)'
    for (let wy = 0; wy < h; wy += 36) {
      const shift = Math.sin(now / 500 + wy / 40) * 4
      ctx.fillRect(seaWidth - 16 + waveOffset + shift, wy, 7, 26)
      ctx.fillRect(seaWidth - 42 - shift, wy + 14, 18, 4)
    }
  }

  private drawPaths(ctx: CanvasRenderingContext2D, world: WorldState): void {
    // Base da estrada (calçada portuguesa em tom areia/cinza claro)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#d8cbb8'
    ctx.lineWidth = 14
    for (const edge of world.edges) {
      if (edge.waypoints.length < 2) continue
      ctx.beginPath()
      ctx.moveTo(edge.waypoints[0].x * TILE_SIZE, edge.waypoints[0].y * TILE_SIZE)
      for (let i = 1; i < edge.waypoints.length; i++) {
        ctx.lineTo(edge.waypoints[i].x * TILE_SIZE, edge.waypoints[i].y * TILE_SIZE)
      }
      ctx.stroke()
    }
    ctx.strokeStyle = '#ebe3d5'
    ctx.lineWidth = 8
    for (const edge of world.edges) {
      if (edge.waypoints.length < 2) continue
      ctx.beginPath()
      ctx.moveTo(edge.waypoints[0].x * TILE_SIZE, edge.waypoints[0].y * TILE_SIZE)
      for (let i = 1; i < edge.waypoints.length; i++) {
        ctx.lineTo(edge.waypoints[i].x * TILE_SIZE, edge.waypoints[i].y * TILE_SIZE)
      }
      ctx.stroke()
    }
  }

  private drawOutdoorAreas(ctx: CanvasRenderingContext2D, world: WorldState, lightsOn: boolean): void {
    const praca = world.locations.find((l) => l.id === 'praca')
    if (praca) {
      const x = praca.x * TILE_SIZE
      const y = praca.y * TILE_SIZE
      const w = praca.w * TILE_SIZE
      const h = praca.h * TILE_SIZE
      // Calçada portuguesa da praça
      ctx.fillStyle = '#e5dccb'
      ctx.fillRect(x, y, w, h)
      ctx.strokeStyle = '#c2b49a'
      ctx.lineWidth = 3
      ctx.strokeRect(x, y, w, h)
      // Canteiro / fonte central
      ctx.fillStyle = '#6da070'
      ctx.fillRect(x + w / 2 - 26, y + h / 2 - 20, 52, 40)
      ctx.fillStyle = '#4f99b8'
      ctx.beginPath()
      ctx.arc(x + w / 2, y + h / 2, 12, 0, Math.PI * 2)
      ctx.fill()
      // Decorações sazonais e feriados reais portugueses
      if (world.clock.activeHoliday && !world.clock.holidayPostponed) {
        const deco = world.clock.holidayDecoration
        const colors =
          deco === 'natal'
            ? ['#b91c1c', '#15803d', '#facc15', '#ffffff']
            : deco === 'carnaval'
              ? ['#ec4899', '#f59e0b', '#3b82f6', '#10b981']
              : deco === 'pascoa'
                ? ['#f9a8d4', '#fde047', '#a7f3d0', '#c4b5fd']
                : ['#e11d48', '#f59e0b', '#2563eb', '#10b981']
        for (let bx = x + 6; bx < x + w - 8; bx += 12) {
          ctx.fillStyle = colors[((bx / 12) | 0) % colors.length]
          ctx.fillRect(bx, y + 6, 7, 7)
          ctx.fillRect(bx, y + h - 13, 7, 7)
        }
        // Árvore de Natal pixel-art na praça em Dezembro/Natal
        if (deco === 'natal') {
          const tx = x + w - 22
          const ty = y + h / 2
          ctx.fillStyle = '#5c4033'
          ctx.fillRect(tx - 2, ty + 8, 5, 7)
          ctx.fillStyle = '#14532d'
          ctx.fillRect(tx - 10, ty, 20, 9)
          ctx.fillRect(tx - 7, ty - 8, 14, 9)
          ctx.fillRect(tx - 4, ty - 14, 8, 7)
          ctx.fillStyle = '#facc15'
          ctx.fillRect(tx - 2, ty - 17, 4, 4)
          ctx.fillStyle = '#ef4444'
          ctx.fillRect(tx - 5, ty + 2, 3, 3)
          ctx.fillRect(tx + 3, ty - 4, 3, 3)
        }
        // Balões de São João
        if (deco === 'sao_joao' || deco === 'ano_novo') {
          ctx.fillStyle = '#fbbf24'
          ctx.fillRect(x + 14, y + 18, 8, 10)
          ctx.fillStyle = '#ef4444'
          ctx.fillRect(x + w - 24, y + 16, 8, 10)
        }
      }
      if (lightsOn) {
        ctx.fillStyle = 'rgba(255, 224, 130, 0.14)'
        ctx.fillRect(x, y, w, h)
      }
    }

    // Guarda-sóis coloridos na praia em dias de sol no verão/primavera
    const beach = world.locations.find((l) => l.id === 'praia')
    if (beach && (world.weather.condition === 'sol' || world.weather.condition === 'onda_calor')) {
      const umbrellas: [number, number, string][] = [
        [11.2, 16, '#e05a47'],
        [12.0, 20, '#2563a6'],
        [11.3, 25, '#e0a938'],
        [12.2, 28, '#2f855a'],
      ]
      for (const [ux, uy, color] of umbrellas) {
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.arc(ux * TILE_SIZE, uy * TILE_SIZE, 9, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#fff8eb'
        ctx.fillRect(ux * TILE_SIZE - 1, uy * TILE_SIZE - 1, 2, 2)
      }
    }
  }

  private drawLocation(ctx: CanvasRenderingContext2D, loc: Location, lightsOn: boolean, world: WorldState): void {
    const px = loc.x * TILE_SIZE
    const py = loc.y * TILE_SIZE
    const sprite = getBuildingSprite(loc, TILE_SIZE, lightsOn)
    ctx.drawImage(sprite, px, py)

    // Destaque se selecionado
    if (loc.id === this.selectedLocationId) {
      ctx.strokeStyle = '#f59e0b'
      ctx.lineWidth = 2.5
      ctx.strokeRect(px - 2, py - 2, loc.w * TILE_SIZE + 4, loc.h * TILE_SIZE + 4)
    }

    // Indicador de serviço aberto/fechado (ponto discreto no canto)
    if (loc.serviceId) {
      const srv = world.services.find((s) => s.id === loc.serviceId)
      if (srv) {
        ctx.fillStyle = srv.isOpen ? '#10b981' : '#dc2626'
        ctx.beginPath()
        ctx.arc(px + loc.w * TILE_SIZE - 5, py + 5, 4, 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = 1.2
        ctx.stroke()
      }
    }
  }

  private drawLabels(ctx: CanvasRenderingContext2D, world: WorldState): void {
    ctx.save()
    ctx.font = '600 9px "Plus Jakarta Sans", system-ui, sans-serif'
    ctx.textAlign = 'center'
    for (const loc of world.locations) {
      if (loc.type === 'casa' && loc.id !== this.selectedLocationId) continue
      const cx = (loc.x + loc.w / 2) * TILE_SIZE
      const cy = loc.type === 'praia' ? (loc.y + 4) * TILE_SIZE : (loc.y + loc.h) * TILE_SIZE + 9
      const label = loc.name
      const tw = ctx.measureText(label).width + 8
      ctx.fillStyle = 'rgba(255, 252, 245, 0.86)'
      ctx.fillRect(cx - tw / 2, cy - 8, tw, 12)
      ctx.fillStyle = '#1e293b'
      ctx.fillText(label, cx, cy + 1)
    }
    ctx.restore()
  }

  private drawDialogueBubbles(ctx: CanvasRenderingContext2D, world: WorldState): void {
    ctx.save()
    ctx.font = '500 9px "Plus Jakarta Sans", system-ui, sans-serif'
    ctx.textAlign = 'center'

    // Mostrar no máximo os 3 diálogos mais recentes sem sobreposição vertical
    const placed: { x: number; y: number; w: number; h: number }[] = []
    const shown = world.activeDialogues.slice(0, 3)
    for (const d of shown) {
      const bx = d.x * TILE_SIZE
      let by = d.y * TILE_SIZE - 38
      const raw = `${d.speakerName}: ${d.lines[0]?.text ?? ''}`
      const text = raw.length > 44 ? `${raw.slice(0, 42)}…` : raw
      const bw = Math.min(230, ctx.measureText(text).width + 14)
      const bh = 19

      for (const prev of placed) {
        const overlapX = Math.abs(bx - prev.x) < (bw + prev.w) / 2 + 4
        const overlapY = Math.abs(by - prev.y) < bh + 4
        if (overlapX && overlapY) {
          by = prev.y - bh - 6
        }
      }
      placed.push({ x: bx, y: by, w: bw, h: bh })

      ctx.fillStyle = 'rgba(255, 253, 248, 0.96)'
      ctx.strokeStyle = '#2563a6'
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.roundRect(bx - bw / 2, by - 12, bw, bh, 6)
      ctx.fill()
      ctx.stroke()

      ctx.fillStyle = '#1e293b'
      ctx.fillText(text, bx, by + 1)
    }
    ctx.restore()
  }

  private drawLightingOverlay(ctx: CanvasRenderingContext2D, w: number, h: number, world: WorldState): void {
    const phase = world.clock.dayPhase
    if (phase === 'amanhecer') {
      ctx.fillStyle = 'rgba(251, 191, 114, 0.16)'
      ctx.fillRect(0, 0, w, h)
    } else if (phase === 'por_do_sol') {
      ctx.fillStyle = 'rgba(234, 118, 56, 0.24)'
      ctx.fillRect(0, 0, w, h)
    } else if (phase === 'noite' || phase === 'madrugada') {
      const darkness = phase === 'madrugada' ? 0.44 : 0.36
      ctx.fillStyle = `rgba(18, 30, 56, ${darkness})`
      ctx.fillRect(0, 0, w, h)
    }
  }

  private drawWeatherEffects(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    dt: number,
    world: WorldState
  ): void {
    const { rainIntensity, fogIntensity, windKmh } = world.weather

    if (fogIntensity > 0.15) {
      ctx.fillStyle = `rgba(226, 234, 238, ${Math.min(0.45, fogIntensity * 0.55)})`
      ctx.fillRect(0, 0, w, h)
    }

    if (rainIntensity > 0.1) {
      ctx.strokeStyle = `rgba(196, 224, 245, ${0.4 + rainIntensity * 0.35})`
      ctx.lineWidth = rainIntensity > 0.8 ? 1.6 : 1.1
      const windTilt = (windKmh / 60) * 6
      ctx.beginPath()
      const activeCount = Math.floor(this.rainDrops.length * rainIntensity)
      for (let i = 0; i < activeCount; i++) {
        const drop = this.rainDrops[i]
        drop.y += drop.speed * dt
        drop.x -= windTilt * 35 * dt
        if (drop.y > h) {
          drop.y = -10
          drop.x = Math.random() * (w + 120)
        }
        if (drop.x < -20) drop.x = w + 10
        ctx.moveTo(drop.x, drop.y)
        ctx.lineTo(drop.x - windTilt, drop.y + drop.len)
      }
      ctx.stroke()
    }
  }
}
