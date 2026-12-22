// Movimento visual suave: aceleração, chegada com easing e separação entre agentes.
// Puro e testável — não toca no estado da simulação.

export interface VisualMotion {
  x: number
  y: number
  vx: number
  vy: number
  targetX: number
  targetY: number
  /** Fase do ciclo de andar (radianos), avança com a distância percorrida */
  phase: number
  /** Direção para onde olha (-1 esquerda, 1 direita) */
  facing: 1 | -1
  /** -1 de costas, 0 de lado, 1 de frente */
  vertical: -1 | 0 | 1
  moving: boolean
  speed: number
  /** Multiplicador de velocidade (transições rápidas de salto de tempo) */
  boost: number
  /** Waypoints restantes até à âncora final (caminhos da aldeia) */
  route: { x: number; y: number }[]
  /** true quando o alvo atual é um waypoint de passagem (sem abrandar) */
  throughWaypoint: boolean
  /** Transição cronometrada (novo tick horário): interpolação garantida em ~2s. */
  transition: { points: { x: number; y: number }[]; lengths: number[]; total: number; elapsed: number; duration: number; hold: number } | null
}

export function createMotion(x: number, y: number): VisualMotion {
  return {
    x, y, vx: 0, vy: 0, targetX: x, targetY: y, phase: 0, facing: 1, vertical: 1,
    moving: false, speed: 0, boost: 1, route: [], throughWaypoint: false, transition: null,
  }
}

export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
/** Suavização independente do framerate */
export const damp = (a: number, b: number, lambda: number, dt: number) => lerp(a, b, 1 - Math.exp(-lambda * dt))

/**
 * Um passo de movimento: acelera suavemente, abranda ao chegar (arrive),
 * e empurra ligeiramente para longe dos vizinhos para evitar sobreposição.
 * Devolve a distância percorrida neste passo.
 */
export function stepMotion(
  m: VisualMotion,
  dt: number,
  neighbours: { x: number; y: number }[] = [],
  reducedMotion = false,
): number {
  if (dt <= 0) return 0
  const dx = m.targetX - m.x
  const dy = m.targetY - m.y
  const dist = Math.hypot(dx, dy)

  if (reducedMotion) {
    // Sem animação: salta direto, sem ciclo de andar.
    m.x = m.targetX; m.y = m.targetY; m.vx = 0; m.vy = 0; m.moving = false; m.speed = 0
    return dist
  }

  if (dist < 0.2 && Math.hypot(m.vx, m.vy) < 4) {
    m.x = m.targetX; m.y = m.targetY; m.vx = 0; m.vy = 0; m.moving = false; m.speed = 0
    return dist
  }

  // Velocidade desejada: rápida em viagens longas, lenta e precisa ao chegar.
  // Em waypoints de passagem não abranda (corta a esquina a andar).
  const cruise = clamp(54 + dist * 0.62, 58, 168) * clamp(m.boost, 0.3, 7)
  const arrive = m.throughWaypoint ? 1 : clamp(dist / 42, 0.12, 1)
  // Piso de velocidade: sem ele, alvos curtos (passeio ocioso) andavam a
  // ~5px/s do mundo (~2px/s no ecrã móvel) e pareciam imóveis.
  // Piso alto o bastante para seguir um alvo ocioso em movimento sem
  // cair no snap frame a frame (pernas congeladas a deslizar).
  const desiredSpeed = Math.max(cruise * arrive, Math.min(34, 13 + dist * 2.4) * clamp(m.boost, 0.3, 7))
  let dvx = dist > 0.001 ? (dx / dist) * desiredSpeed : 0
  let dvy = dist > 0.001 ? (dy / dist) * desiredSpeed : 0

  // Separação: desvio suave quando outro agente está demasiado perto.
  for (const n of neighbours) {
    const nx = m.x - n.x
    const ny = m.y - n.y
    const nd = Math.hypot(nx, ny)
    if (nd > 0.01 && nd < 15) {
      const push = ((15 - nd) / 15) * 34
      dvx += (nx / nd) * push
      dvy += (ny / nd) * push
    }
  }

  // Aceleração limitada (sem arranques nem travagens bruscas).
  const accel = 300 * clamp(m.boost, 0.45, 7)
  const dvxDelta = dvx - m.vx
  const dvyDelta = dvy - m.vy
  const dvLen = Math.hypot(dvxDelta, dvyDelta)
  const maxDelta = accel * dt
  if (dvLen > maxDelta && dvLen > 0) {
    m.vx += (dvxDelta / dvLen) * maxDelta
    m.vy += (dvyDelta / dvLen) * maxDelta
  } else {
    m.vx = dvx; m.vy = dvy
  }

  const stepX = m.vx * dt
  const stepY = m.vy * dt
  // Não ultrapassar o alvo (evita oscilar à volta do destino).
  if (dist > 0.001 && Math.hypot(stepX, stepY) > dist && Math.hypot(m.vx, m.vy) < 60) {
    m.x = m.targetX; m.y = m.targetY
  } else {
    m.x += stepX; m.y += stepY
  }

  const travelled = Math.hypot(stepX, stepY)
  m.speed = Math.hypot(m.vx, m.vy)
  m.moving = m.speed > 7
  if (m.moving) {
    m.phase += travelled * 0.42
    if (Math.abs(m.vx) > 6) m.facing = m.vx > 0 ? 1 : -1
    m.vertical = Math.abs(m.vy) > Math.abs(m.vx) * 1.15 ? (m.vy > 0 ? 1 : -1) : 0
  }
  return travelled
}

/**
 * Inicia uma deslocação cronometrada ao longo de uma polilinha. Ao contrário
 * da física de cruzeiro (que em distâncias curtas/slots novos parecia um
 * teletransporte), isto garante corpos a deslocar-se durante `duration`
 * segundos — é o que se vê quando muda a hora simulada.
 */
export function startTimedTransition(
  m: VisualMotion,
  points: { x: number; y: number }[],
  duration: number,
): void {
  const pts = [{ x: m.x, y: m.y }]
  for (const p of points) {
    const last = pts[pts.length - 1]
    if (Math.hypot(p.x - last.x, p.y - last.y) > 2) pts.push({ x: p.x, y: p.y })
  }
  if (pts.length < 2 || duration <= 0) {
    const last = pts[pts.length - 1]
    m.x = last.x; m.y = last.y; m.targetX = last.x; m.targetY = last.y
    m.route = []; m.transition = null; m.moving = false; m.speed = 0; m.vx = 0; m.vy = 0
    return
  }
  const lengths: number[] = []
  let total = 0
  for (let i = 1; i < pts.length; i++) {
    const len = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
    lengths.push(len); total += len
  }
  // hold inicial: a primeira frame (e ~0,3s) fica na posição antiga —
  // sem isto, screenshots logo após o tick pareciam teleporte.
  m.transition = { points: pts, lengths, total, elapsed: 0, duration, hold: Math.min(0.32, duration * 0.16) }
  m.route = pts.slice(1)
  const last = pts[pts.length - 1]
  m.targetX = last.x; m.targetY = last.y
  m.moving = true
}

/** Um passo da transição cronometrada; true enquanto ainda decorre. */
export function stepTimedTransition(m: VisualMotion, dt: number): boolean {
  const tr = m.transition
  if (!tr) return false
  const prevX = m.x, prevY = m.y
  tr.elapsed += Math.max(0, dt)
  const raw = clamp((tr.elapsed - tr.hold) / Math.max(0.01, tr.duration - tr.hold), 0, 1)
  const eased = raw * raw * (3 - 2 * raw) // ease-in-out suave
  let remaining = eased * tr.total
  let pos = tr.points[tr.points.length - 1]
  for (let i = 0; i < tr.lengths.length; i++) {
    const len = tr.lengths[i]
    if (remaining <= len || i === tr.lengths.length - 1) {
      const t = len > 0 ? clamp(remaining / len, 0, 1) : 1
      pos = {
        x: lerp(tr.points[i].x, tr.points[i + 1].x, t),
        y: lerp(tr.points[i].y, tr.points[i + 1].y, t),
      }
      break
    }
    remaining -= len
  }
  m.x = pos.x; m.y = pos.y
  const travelled = Math.hypot(m.x - prevX, m.y - prevY)
  m.vx = dt > 0 ? (m.x - prevX) / dt : 0
  m.vy = dt > 0 ? (m.y - prevY) / dt : 0
  m.speed = Math.hypot(m.vx, m.vy)
  m.moving = raw < 1
  if (travelled > 0.01) {
    m.phase += travelled * 0.42
    if (Math.abs(m.vx) > 4) m.facing = m.vx > 0 ? 1 : -1
    m.vertical = Math.abs(m.vy) > Math.abs(m.vx) * 1.15 ? (m.vy > 0 ? 1 : -1) : 0
  }
  if (raw >= 1) {
    const last = tr.points[tr.points.length - 1]
    m.x = last.x; m.y = last.y; m.vx = 0; m.vy = 0; m.speed = 0; m.moving = false
    m.route = []; m.transition = null; m.boost = 1; m.throughWaypoint = false
    return false
  }
  return true
}

/**
 * Segue a rota de waypoints (caminhos entre locais) até à âncora final.
 * Corta esquinas nos pontos de passagem para a caminhada ser contínua.
 * Devolve true enquanto ainda há rota por percorrer.
 */
export function advanceRoute(
  m: VisualMotion,
  dt: number,
  neighbours: { x: number; y: number }[] = [],
  reducedMotion = false,
): boolean {
  if (reducedMotion) {
    const last = m.route[m.route.length - 1]
    if (last) { m.x = last.x; m.y = last.y; m.targetX = last.x; m.targetY = last.y }
    m.route = []
    m.transition = null
    m.throughWaypoint = false
    m.moving = false; m.speed = 0; m.vx = 0; m.vy = 0
    return false
  }
  if (m.transition) return stepTimedTransition(m, dt)
  // descarta waypoints já alcançados (esquina cortada a ~13px)
  while (m.route.length > 1) {
    const wp = m.route[0]
    if (Math.hypot(wp.x - m.x, wp.y - m.y) < 13) m.route.shift()
    else break
  }
  const target = m.route[0]
  if (!target) { m.throughWaypoint = false; return false }
  m.targetX = target.x
  m.targetY = target.y
  m.throughWaypoint = m.route.length > 1
  stepMotion(m, dt, neighbours, false)
  if (m.route.length === 1 && Math.hypot(target.x - m.x, target.y - m.y) < 1.6 && !m.moving) {
    m.x = target.x; m.y = target.y; m.vx = 0; m.vy = 0; m.speed = 0
    m.route = []
    m.throughWaypoint = false
    m.boost = 1
    return false
  }
  return m.route.length > 0
}

/** Pontos de uma curva suave (Catmull-Rom → segmentos) através dos waypoints. */
export function smoothPathPoints(
  pts: { x: number; y: number }[],
  segmentsPerSpan = 8,
): { x: number; y: number }[] {
  if (pts.length < 3) return [...pts]
  const out: { x: number; y: number }[] = []
  const ext = [pts[0], ...pts, pts[pts.length - 1]]
  for (let i = 1; i < ext.length - 2; i++) {
    const p0 = ext[i - 1], p1 = ext[i], p2 = ext[i + 1], p3 = ext[i + 2]
    for (let s = 0; s < segmentsPerSpan; s++) {
      const t = s / segmentsPerSpan
      const t2 = t * t, t3 = t2 * t
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      })
    }
  }
  out.push(pts[pts.length - 1])
  return out
}
