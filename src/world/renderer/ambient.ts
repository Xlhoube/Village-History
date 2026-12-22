// Vida ambiente do mapa: vento na erva, folhas/pétalas à deriva, pássaros e
// gaivotas, borboletas, pirilampos, galinhas, gato e cão da aldeia, bandeiras
// a ondular. Tudo determinístico (função do tempo), com tetos baixos para
// telemóveis e respeito por prefers-reduced-motion (cena parada, sem voo).

import type { WorldState } from '../../types/simulation'
import { mapGrowth } from './growth'

const TILE = 16
const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

export interface AmbientPlan {
  /** Rajada atual 0..~1.6 (vento base + ondulação lenta). */
  gust: number
  birds: number
  gulls: number
  butterflies: number
  leaves: number
  fireflies: number
  chickens: number
  grassTufts: number
}

/** Quantidades ambiente conforme hora/tempo/estação — tetos de performance. */
export function ambientPlan(world: WorldState, now: number, reducedMotion = false): AmbientPlan {
  const { hour, season } = world.clock
  const w = world.weather
  const day = hour >= 7 && hour < 20
  const dusk = hour >= 19 && hour < 23
  const calm = !w.isSevereStorm && w.rainIntensity < 0.35
  const gust = reducedMotion ? 0
    : clamp(w.windKmh / 38, 0.12, 1.15) * (0.72 + 0.28 * Math.sin(now / 2600) + 0.18 * Math.sin(now / 913 + 2))
  if (reducedMotion) {
    return { gust: 0, birds: 0, gulls: 0, butterflies: 0, leaves: 0, fireflies: 0, chickens: day ? 3 : 0, grassTufts: 70 }
  }
  return {
    gust,
    // bandos atravessam de vez em quando, não estão sempre no céu
    birds: day && calm && season !== 'inverno' ? 7 : 0,
    gulls: day && calm ? 3 : 0,
    butterflies: day && calm && w.temperature >= 15 && season !== 'inverno' ? 5 : 0,
    leaves: calm || w.windKmh > 18 ? (season === 'outono' ? 16 : season === 'primavera' ? 10 : 6) : 0,
    fireflies: dusk && calm && w.temperature >= 14 && season !== 'inverno' ? 12 : 0,
    chickens: day && mapGrowth(world).gardens ? 4 : 0,
    grassTufts: 110,
  }
}

export interface ViewRect { x: number; y: number; w: number; h: number }

/** Erva a ondular com o vento + flores a acenar (só na zona visível). */
export function drawGrassWind(
  ctx: CanvasRenderingContext2D, world: WorldState, now: number,
  view: ViewRect, reducedMotion = false,
): void {
  const plan = ambientPlan(world, now, reducedMotion)
  const t = reducedMotion ? 0 : now
  const season = world.clock.season
  ctx.save()
  ctx.lineCap = 'round'
  for (let i = 0; i < plan.grassTufts; i++) {
    const gx = view.x + hash(i * 31 + 7) * view.w
    const gy = view.y + hash(i * 37 + 11) * view.h
    // fora da costa não há erva no mar/areia (x<248 é mar+areia na costa)
    const biome = world.villageProfile?.biome ?? world.config?.biome ?? 'costa'
    if (biome === 'costa' && gx < 15.5 * TILE) continue
    const wave = Math.sin(t / 620 + gx / 46 + gy / 90) * (1.6 + plan.gust * 3.4)
    const bend = wave + plan.gust * 2.6
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(62,116,58,0.75)' : 'rgba(84,140,72,0.65)'
    ctx.lineWidth = 1.3
    ctx.beginPath()
    for (let b = -1; b <= 1; b++) {
      ctx.moveTo(gx + b * 2.2, gy)
      ctx.quadraticCurveTo(gx + b * 2.2 + bend * 0.4, gy - 4, gx + b * 3 + bend, gy - 7 - Math.abs(b))
    }
    ctx.stroke()
    if (season !== 'inverno' && i % 9 === 0) {
      ctx.fillStyle = ['#ffffff', '#fbbf24', '#f9a8d4', '#c4b5fd'][i % 4]
      ctx.beginPath(); ctx.arc(gx + bend, gy - 8.5, 1.9, 0, Math.PI * 2); ctx.fill()
    }
  }
  ctx.restore()
}

/** Folhas (outono) / pétalas (primavera) levadas pelo vento. */
export function drawDriftingLeaves(
  ctx: CanvasRenderingContext2D, world: WorldState, now: number,
  view: ViewRect, reducedMotion = false,
): void {
  const plan = ambientPlan(world, now, reducedMotion)
  if (plan.leaves === 0) return
  const season = world.clock.season
  const colors = season === 'outono' ? ['#d97706', '#b45309', '#e09a3e', '#a16207']
    : season === 'primavera' ? ['#f9a8d4', '#ffffff', '#fbcfe8']
    : ['#74b57c', '#57965f']
  const speed = 14 + plan.gust * 34
  ctx.save()
  for (let i = 0; i < plan.leaves; i++) {
    const span = view.w + 80
    const lx = view.x - 40 + ((hash(i * 41) * span + (now / 1000) * speed * (0.7 + hash(i * 43) * 0.6)) % span)
    const ly = view.y + hash(i * 47) * view.h * 0.85 + Math.sin(now / 480 + i * 2.1) * 9
    ctx.save()
    ctx.translate(lx, ly)
    ctx.rotate(now / 340 + i * 1.7)
    ctx.fillStyle = colors[i % colors.length]
    ctx.globalAlpha = 0.85
    ctx.beginPath(); ctx.ellipse(0, 0, 3.4, 1.9, 0, 0, Math.PI * 2); ctx.fill()
    ctx.restore()
  }
  ctx.restore()
}

/** Borboletas a esvoaçar sobre a erva (dia quente e calmo). */
export function drawButterflies(
  ctx: CanvasRenderingContext2D, world: WorldState, now: number,
  view: ViewRect, reducedMotion = false,
): void {
  const plan = ambientPlan(world, now, reducedMotion)
  if (plan.butterflies === 0) return
  const colors = ['#f59e0b', '#ec4899', '#8b5cf6', '#ffffff', '#38bdf8']
  ctx.save()
  for (let i = 0; i < plan.butterflies; i++) {
    const cx = view.x + view.w * (0.18 + hash(i * 53) * 0.68)
    const cy = view.y + view.h * (0.25 + hash(i * 59) * 0.55)
    const bx = cx + Math.sin(now / 1700 + i * 2.4) * 42 + Math.sin(now / 430 + i) * 7
    const by = cy + Math.cos(now / 1300 + i * 1.9) * 24 + Math.sin(now / 260 + i * 3) * 3.5
    const flap = Math.abs(Math.sin(now / 90 + i * 2)) * 0.85 + 0.15
    ctx.fillStyle = colors[i % colors.length]
    ctx.save(); ctx.translate(bx, by)
    ctx.beginPath(); ctx.ellipse(-3.4 * flap, -1.4, 3.6 * flap, 2.4, -0.5, 0, Math.PI * 2); ctx.fill()
    ctx.beginPath(); ctx.ellipse(3.4 * flap, -1.4, 3.6 * flap, 2.4, 0.5, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#334155'
    ctx.beginPath(); ctx.ellipse(0, 0, 1, 2.8, 0, 0, Math.PI * 2); ctx.fill()
    ctx.restore()
  }
  ctx.restore()
}

/** Bandos de pássaros a atravessar + gaivotas em círculos sobre a costa. */
export function drawBirds(
  ctx: CanvasRenderingContext2D, world: WorldState, now: number,
  view: ViewRect, reducedMotion = false,
): void {
  const plan = ambientPlan(world, now, reducedMotion)
  if (plan.birds === 0 && plan.gulls === 0) return
  const biome = world.villageProfile?.biome ?? world.config?.biome ?? 'costa'
  ctx.save()
  ctx.strokeStyle = 'rgba(40,55,70,0.8)'
  ctx.lineCap = 'round'
  // bando em V: atravessa o mapa em ~26s, descansa outros ~34s
  const cycle = (now / 1000) % 60
  if (plan.birds > 0 && cycle < 26) {
    const p = cycle / 26
    const leadX = view.x - 60 + p * (view.w + 160)
    const leadY = view.y + view.h * 0.16 + Math.sin(p * Math.PI * 2) * 22
    ctx.lineWidth = 2
    for (let i = 0; i < plan.birds; i++) {
      const side = i === 0 ? 0 : (i % 2 === 0 ? 1 : -1)
      const rank = Math.ceil(i / 2)
      const bx = leadX - rank * 17
      const by = leadY + side * rank * 11 + Math.sin(now / 300 + i) * 2
      const flap = Math.sin(now / 130 + i * 1.3) * 4.6
      ctx.beginPath()
      ctx.moveTo(bx - 6.5, by - flap)
      ctx.quadraticCurveTo(bx - 2, by + 1.5, bx, by)
      ctx.quadraticCurveTo(bx + 2, by + 1.5, bx + 6.5, by - flap)
      ctx.stroke()
    }
  }
  // gaivotas (só costa): círculos lentos sobre o mar/praia
  if (plan.gulls > 0 && biome === 'costa') {
    ctx.strokeStyle = 'rgba(248,250,252,0.95)'
    ctx.lineWidth = 2.4
    for (let i = 0; i < plan.gulls; i++) {
      const a = now / (5200 + i * 900) + i * 2.2
      const gx = 7.5 * TILE + Math.cos(a) * (52 + i * 20)
      const gy = view.y + view.h * (0.22 + i * 0.2) + Math.sin(a) * 26
      const flap = Math.sin(now / 210 + i * 2) * 3.6
      ctx.beginPath()
      ctx.moveTo(gx - 8, gy - flap)
      ctx.quadraticCurveTo(gx - 2.5, gy + 2, gx, gy)
      ctx.quadraticCurveTo(gx + 2.5, gy + 2, gx + 8, gy - flap)
      ctx.stroke()
      ctx.fillStyle = '#f8fafc'
      ctx.beginPath(); ctx.ellipse(gx, gy + 0.6, 3.4, 1.8, 0, 0, Math.PI * 2); ctx.fill()
    }
  }
  ctx.restore()
}

/** Pirilampos ao entardecer/noite quente. */
export function drawFireflies(
  ctx: CanvasRenderingContext2D, world: WorldState, now: number,
  view: ViewRect, reducedMotion = false,
): void {
  const plan = ambientPlan(world, now, reducedMotion)
  if (plan.fireflies === 0) return
  ctx.save()
  for (let i = 0; i < plan.fireflies; i++) {
    const fx = view.x + view.w * (0.12 + hash(i * 61) * 0.78) + Math.sin(now / 1500 + i * 2.7) * 26
    const fy = view.y + view.h * (0.3 + hash(i * 67) * 0.55) + Math.cos(now / 1100 + i * 1.8) * 16
    const glow = Math.max(0, Math.sin(now / 700 + i * 2.3))
    if (glow < 0.25) continue
    const grad = ctx.createRadialGradient(fx, fy, 0, fx, fy, 9)
    grad.addColorStop(0, `rgba(254,240,138,${0.85 * glow})`)
    grad.addColorStop(1, 'rgba(254,240,138,0)')
    ctx.fillStyle = grad
    ctx.beginPath(); ctx.arc(fx, fy, 9, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = `rgba(255,252,200,${glow})`
    ctx.beginPath(); ctx.arc(fx, fy, 1.6, 0, Math.PI * 2); ctx.fill()
  }
  ctx.restore()
}

/** Bandeira a ondular num mastro (tecido em segmentos com onda do vento). */
export function drawFlag(
  ctx: CanvasRenderingContext2D, x: number, groundY: number,
  colorA: string, colorB: string, now: number, gust: number, reducedMotion = false,
): void {
  const top = groundY - 44
  ctx.save()
  ctx.fillStyle = 'rgba(20,40,30,0.22)'
  ctx.beginPath(); ctx.ellipse(x + 3, groundY + 2, 9, 3, 0, 0, Math.PI * 2); ctx.fill()
  ctx.strokeStyle = '#6b7280'; ctx.lineWidth = 2.4; ctx.lineCap = 'round'
  ctx.beginPath(); ctx.moveTo(x, groundY); ctx.lineTo(x, top); ctx.stroke()
  ctx.fillStyle = '#f59e0b'
  ctx.beginPath(); ctx.arc(x, top - 2, 2.6, 0, Math.PI * 2); ctx.fill()
  const t = reducedMotion ? 0 : now
  const len = 26, seg = 6
  for (let s = 0; s < seg; s++) {
    const x0 = x + (len / seg) * s
    const x1 = x + (len / seg) * (s + 1)
    const w0 = Math.sin(t / 240 - s * 0.95) * (1.2 + gust * 2.6) * (s / seg)
    const w1 = Math.sin(t / 240 - (s + 1) * 0.95) * (1.2 + gust * 2.6) * ((s + 1) / seg)
    const droop = reducedMotion ? 3.5 : Math.max(0, 3.2 - gust * 3.4)
    ctx.fillStyle = s < seg * 0.42 ? colorA : colorB
    ctx.beginPath()
    ctx.moveTo(x0, top + 1 + w0)
    ctx.lineTo(x1, top + 1 + w1 + droop * ((s + 1) / seg) * 0.4)
    ctx.lineTo(x1, top + 13 + w1 + droop * ((s + 1) / seg))
    ctx.lineTo(x0, top + 13 + w0 + droop * (s / seg))
    ctx.closePath(); ctx.fill()
  }
  ctx.restore()
}

/** Mastros com bandeira: praça (aldeia já crescida), igreja e escola. */
export function drawFlags(
  ctx: CanvasRenderingContext2D, world: WorldState, now: number, reducedMotion = false,
): void {
  const plan = ambientPlan(world, now, reducedMotion)
  const growth = mapGrowth(world)
  for (const loc of world.locations) {
    if (loc.type === 'praca' && growth.phase >= 1) {
      drawFlag(ctx, (loc.x + 1.1) * TILE, (loc.y + loc.h - 0.6) * TILE, '#046a38', '#da291c', now, plan.gust, reducedMotion)
    } else if (loc.type === 'igreja') {
      drawFlag(ctx, (loc.x + loc.w - 0.4) * TILE, (loc.y + loc.h - 0.2) * TILE, '#ffffff', '#facc15', now, plan.gust, reducedMotion)
    } else if (loc.type === 'escola') {
      drawFlag(ctx, (loc.x + 0.4) * TILE, (loc.y + loc.h - 0.2) * TILE, '#2563eb', '#ffffff', now, plan.gust, reducedMotion)
    }
  }
}

export interface AnimalSpot { kind: 'gato' | 'cao' | 'galinha'; x: number; y: number; facing: number; moving: boolean; seed: number }

/** Posições determinísticas dos animais da aldeia (passeio lento à volta da praça/casas). */
export function animalSpots(world: WorldState, now: number, reducedMotion = false): AnimalSpot[] {
  const praca = world.locations.find((l) => l.id === 'praca')
  if (!praca) return []
  const cx = (praca.x + praca.w / 2) * TILE
  const cy = (praca.y + praca.h / 2) * TILE
  const t = reducedMotion ? 0 : now / 1000
  const spots: AnimalSpot[] = []
  // gato: ronda preguiçosa, pára a lamber-se
  const catA = t / 26
  const catMoving = !reducedMotion && (t % 18) < 11
  spots.push({
    kind: 'gato',
    x: cx + Math.cos(catA) * praca.w * TILE * 0.62,
    y: cy + Math.sin(catA * 1.3) * praca.h * TILE * 0.78 + 14,
    facing: Math.sin(catA) >= 0 ? -1 : 1, moving: catMoving, seed: 3,
  })
  // cão: volta maior, mais enérgico (só com aldeia crescida)
  if (mapGrowth(world).phase >= 1) {
    const dogA = t / 17 + 2.4
    spots.push({
      kind: 'cao',
      x: cx + Math.cos(dogA) * praca.w * TILE * 0.95,
      y: cy + Math.sin(dogA) * praca.h * TILE * 1.05 + 20,
      facing: Math.sin(dogA) >= 0 ? -1 : 1, moving: !reducedMotion, seed: 7,
    })
  }
  // galinhas a bicar junto às hortas/praça
  const plan = ambientPlan(world, now, reducedMotion)
  for (let i = 0; i < plan.chickens; i++) {
    const a = t / (9 + i * 3) + i * 1.7
    spots.push({
      kind: 'galinha',
      x: cx + Math.cos(a) * (praca.w * TILE * 0.55 + i * 13),
      y: cy + praca.h * TILE * 0.62 + Math.sin(a * 1.4) * 12 + i * 5,
      facing: Math.sin(a) >= 0 ? -1 : 1, moving: !reducedMotion && (t + i * 4) % 7 < 3.4, seed: i,
    })
  }
  return spots
}

export function drawAnimal(ctx: CanvasRenderingContext2D, spot: AnimalSpot, now: number, reducedMotion = false): void {
  const t = reducedMotion ? 0 : now
  ctx.save()
  ctx.translate(spot.x, spot.y)
  ctx.scale(spot.facing, 1)
  ctx.fillStyle = 'rgba(20,35,30,0.26)'
  ctx.beginPath(); ctx.ellipse(0, 4.5, spot.kind === 'galinha' ? 5.5 : 8.5, 2.6, 0, 0, Math.PI * 2); ctx.fill()
  const step = spot.moving ? Math.sin(t / 130 + spot.seed) * 2.4 : 0
  if (spot.kind === 'galinha') {
    const peck = spot.moving ? 0 : Math.max(0, Math.sin(t / 420 + spot.seed * 2)) * 3.4
    ctx.strokeStyle = '#d97706'; ctx.lineWidth = 1.4; ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(-1.5, 1); ctx.lineTo(-1.5 + step, 4.6)
    ctx.moveTo(1.8, 1); ctx.lineTo(1.8 - step, 4.6)
    ctx.stroke()
    ctx.fillStyle = spot.seed % 2 ? '#f8fafc' : '#e7c9a9'
    ctx.beginPath(); ctx.ellipse(0, -2.6, 6.2, 4.6, -0.25, 0, Math.PI * 2); ctx.fill()
    ctx.beginPath() // cauda
    ctx.moveTo(-5.4, -4.6); ctx.lineTo(-9.4, -8.6); ctx.lineTo(-6.8, -2.2); ctx.closePath(); ctx.fill()
    ctx.fillStyle = spot.seed % 2 ? '#f8fafc' : '#e7c9a9'
    ctx.beginPath(); ctx.arc(5.6, -6.4 + peck, 2.9, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#dc2626'
    ctx.beginPath(); ctx.arc(5.2, -9.2 + peck, 1.7, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#f59e0b'
    ctx.beginPath(); ctx.moveTo(8.2, -6.6 + peck); ctx.lineTo(11, -5.8 + peck); ctx.lineTo(8.2, -5 + peck); ctx.closePath(); ctx.fill()
    ctx.fillStyle = '#1e293b'
    ctx.beginPath(); ctx.arc(6.2, -7 + peck, 0.8, 0, Math.PI * 2); ctx.fill()
  } else {
    const dog = spot.kind === 'cao'
    const body = dog ? '#b07a45' : '#5b6470'
    const belly = dog ? '#e7c9a9' : '#cbd5e1'
    const wag = Math.sin(t / (dog ? 110 : 420) + spot.seed) * (dog ? 0.65 : 0.3)
    // cauda
    ctx.strokeStyle = body; ctx.lineWidth = dog ? 3 : 2.4; ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(-8, -4.6)
    ctx.quadraticCurveTo(-12.5, -8 + wag * 3, -11.5, dog ? -12.5 + wag * 4 : -15 + wag * 3)
    ctx.stroke()
    // patas
    ctx.lineWidth = 2.6
    ctx.beginPath()
    for (const [lx, ph] of [[-5.5, 1], [-3.4, -1], [4.4, -1], [6.4, 1]] as const) {
      ctx.moveTo(lx, -1.6); ctx.lineTo(lx + step * ph, 4.4)
    }
    ctx.stroke()
    // corpo e barriga
    ctx.fillStyle = body
    ctx.beginPath(); ctx.ellipse(0, -4.4, 9.4, 5, 0, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = belly
    ctx.beginPath(); ctx.ellipse(0.6, -2.4, 6.8, 3, 0, 0, Math.PI * 2); ctx.fill()
    if (!dog) { // riscas do gato
      ctx.strokeStyle = 'rgba(30,41,59,0.55)'; ctx.lineWidth = 1.6
      for (const sx of [-4, -0.5, 3]) { ctx.beginPath(); ctx.moveTo(sx, -9); ctx.lineTo(sx + 1, -5.4); ctx.stroke() }
    }
    // cabeça, orelhas, focinho
    const headBob = spot.moving ? Math.abs(Math.sin(t / 130 + spot.seed)) * -1.1 : Math.sin(t / 900 + spot.seed) * 0.5
    ctx.fillStyle = body
    ctx.beginPath(); ctx.arc(9.6, -8 + headBob, dog ? 4.6 : 4.1, 0, Math.PI * 2); ctx.fill()
    if (dog) {
      ctx.fillStyle = '#8a5a30'
      ctx.beginPath(); ctx.ellipse(7.6, -9.6 + headBob, 2, 3.6, 0.35, 0, Math.PI * 2); ctx.fill()
      ctx.fillStyle = belly
      ctx.beginPath(); ctx.ellipse(13.2, -6.6 + headBob, 3.2, 2.2, 0, 0, Math.PI * 2); ctx.fill()
      if (spot.moving) { // língua de fora
        ctx.fillStyle = '#f472b6'
        ctx.beginPath(); ctx.ellipse(14.6, -4.4 + headBob, 1.5, 2.2, 0.3, 0, Math.PI * 2); ctx.fill()
      }
    } else {
      ctx.fillStyle = body
      for (const ex of [6.8, 11.8]) {
        ctx.beginPath(); ctx.moveTo(ex - 1.8, -11 + headBob); ctx.lineTo(ex, -15 + headBob); ctx.lineTo(ex + 1.9, -11.2 + headBob); ctx.closePath(); ctx.fill()
      }
    }
    ctx.fillStyle = '#1e293b'
    ctx.beginPath(); ctx.arc(11.4, -8.8 + headBob, 0.95, 0, Math.PI * 2); ctx.fill()
    ctx.beginPath(); ctx.arc(14.6, -7.2 + headBob, 1.05, 0, Math.PI * 2); ctx.fill()
  }
  ctx.restore()
}
