// Layout visual puro do mapa: âncoras à porta/frente dos edifícios (nunca sobre
// telhados), espaçamento determinístico de aglomerados, quebra de texto dos
// balões, limites da câmara e linha do tempo do comboio. Sem canvas nem estado
// da simulação — tudo testável isoladamente.

import type { Location } from '../../types/simulation'
import { clamp } from './motion'

export interface Pt { x: number; y: number }

/** Hash determinístico de string (estável entre frames e sessões). */
export function hashString(str: string): number {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

const hash01 = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return s - Math.floor(s)
}

/**
 * Deslocamentos de slots para `count` personagens no mesmo local: filas
 * centradas, espaçadas para não se sobreporem (personagem ≈14px de largura).
 */
export function slotOffsets(count: number, maxPerRow = 5, spacing = 17, rowGap = 13): Pt[] {
  const out: Pt[] = []
  const perRow = Math.max(1, Math.min(maxPerRow, count))
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / perRow)
    const inRow = Math.min(perRow, count - row * perRow)
    const col = i % perRow
    // filas alternadas desfasadas meia casa, como gente à porta
    const stagger = row % 2 === 1 ? spacing / 2 : 0
    out.push({ x: (col - (inRow - 1) / 2) * spacing + stagger, y: row * rowGap })
  }
  return out
}

/** Profundidade (painter) de um edifício: onde a parede toca o chão. */
export function locationDepthY(loc: Location, tile = 16): number {
  const bottom = (loc.y + loc.h) * tile
  // A estação tem plataforma/carris à frente da fachada: a parede acaba antes.
  if (loc.type === 'estacao_comboio') return bottom - 24
  if (loc.type === 'cais') return bottom - 4
  return bottom
}

/**
 * Locais ao ar livre: quem lá está vê-se no mapa (praça, praia, plataforma
 * da estação, paragem, cais, cemitério, pesca). Tudo o resto é edifício
 * fechado — casa, café, padaria, mercado, escola, saúde, igreja, gráfica,
 * água, luz — e quem está lá dentro não fica encostado à fachada: entra
 * pela porta e desaparece do mapa até sair.
 */
const OPEN_AIR_TYPES = new Set<Location['type']>([
  'praca', 'praia', 'cais', 'cemiterio', 'paragem_autocarro', 'pesca', 'estacao_comboio', 'horta',
])

export function isIndoorBuilding(loc: Location | undefined | null): boolean {
  return !!loc && !loc.isOutdoor && !OPEN_AIR_TYPES.has(loc.type)
}

/**
 * Ponto da porta de um edifício fechado: junto à fachada (não 25px à
 * frente como a âncora de aglomerado), com um pequeno desfasamento por
 * pessoa para não entrarem todos pelo mesmo pixel.
 */
export function doorPointForLocation(loc: Location, slot: number, count: number, tile = 16): Pt {
  const px = loc.x * tile
  const w = loc.w * tile
  const bottom = (loc.y + loc.h) * tile
  const offset = clamp((slot - (count - 1) / 2) * 7, -w / 2 + 12, w / 2 - 12)
  return { x: px + w / 2 + offset, y: bottom + 5 }
}

/**
 * Quem já chegou a um edifício fechado está dentro dele: escondido no
 * mapa. A caminho (rota em curso) continua visível a andar até à porta.
 */
export function personHiddenInside(loc: Location | undefined | null, enRoute: boolean): boolean {
  return isIndoorBuilding(loc) && !enRoute
}

/**
 * Âncora visual de quem está num local: à porta/frente do edifício ou em
 * pontos próprios do espaço exterior — nunca dentro do retângulo do telhado,
 * mesmo quando doorY está no topo do edifício (igreja, algumas casas).
 */
export function anchorForLocation(loc: Location, slot: number, count: number, tile = 16): Pt {
  const px = loc.x * tile, py = loc.y * tile
  const w = loc.w * tile, h = loc.h * tile
  const bottom = py + h
  const cx = px + w / 2

  if (loc.type === 'praca') {
    // Grelha dentro da praça evitando a fonte (centro) e os bancos.
    const spots: Pt[] = []
    for (let gy = py + tile * 1.1; gy <= bottom - tile * 0.7; gy += 15) {
      for (let gx = px + tile * 0.9; gx <= px + w - tile * 0.9; gx += 17) {
        const cy = py + h / 2
        if (Math.hypot(gx - cx, (gy - cy) * 1.35) < 56) continue // fonte + corpo/cabeça da personagem
        const onBench = Math.abs(gy - (cy + 2)) < 13 && Math.abs(Math.abs(gx - cx) - 34) < 17
        if (onBench) continue
        spots.push({ x: gx, y: gy })
      }
    }
    if (spots.length === 0) return { x: cx, y: bottom - tile }
    // ordem estável mas espalhada (não enche sempre o canto)
    spots.sort((a, b) => hash01(a.x * 3 + a.y * 7) - hash01(b.x * 3 + b.y * 7))
    const base = spots[slot % spots.length]
    const ring = Math.floor(slot / spots.length)
    return { x: base.x + (ring % 3 - 1) * 6, y: base.y + ring * 5 }
  }

  if (loc.type === 'praia') {
    // No areal/passeio, espalhados ao longo da praia (não no mar).
    const col = slot % 3
    const row = Math.floor(slot / 3)
    const rows = Math.max(1, Math.ceil(count / 3))
    const y = py + h / 2 + (row - (rows - 1) / 2) * 26
    return { x: (loc.doorX - 0.6 + col * 0.55) * tile, y: clamp(y, py + 18, bottom - 14) }
  }

  if (loc.type === 'cais') {
    const offs = slotOffsets(count, 6, 16, 10)
    const o = offs[slot] ?? { x: 0, y: 0 }
    const x = clamp(cx + o.x, px + 12, px + w - 10)
    // sobre o pontão, que sobe ligeiramente para este
    return { x, y: bottom - 15 - ((x - px) / w) * 7 + o.y * 0.5 }
  }

  if (loc.type === 'estacao_comboio') {
    // Na plataforma, à frente da fachada e atrás da linha dos carris,
    // evitando o centro para não tapar o letreiro VALADARES.
    const offs = slotOffsets(count, 5, 18, 9)
    const o = offs[slot] ?? { x: 0, y: 0 }
    let x = cx + o.x
    if (Math.abs(x - cx) < 15) x = cx + (x >= cx ? 17 : -17)
    return { x: clamp(x, px + 11, px + w - 11), y: bottom - 20 + Math.min(o.y, 9) * 0.35 } // pés na plataforma, atrás da faixa amarela
  }

  if (loc.type === 'cemiterio') {
    const offs = slotOffsets(count, 6, 17, 14)
    const o = offs[slot] ?? { x: 0, y: 0 }
    return { x: clamp(cx + o.x, px + 14, px + w - 14), y: bottom - 16 - o.y }
  }

  if (loc.type === 'horta') {
    // Entre as leiras do lote afastado, visível a cuidar da horta.
    const offs = slotOffsets(count, 4, 18, 13)
    const o = offs[slot] ?? { x: 0, y: 0 }
    return { x: clamp(cx + o.x, px + 14, px + w - 14), y: clamp(py + h / 2 + o.y, py + 16, bottom - 10) }
  }

  if (loc.type === 'paragem_autocarro') {
    const offs = slotOffsets(count, 5, 16, 11)
    const o = offs[slot] ?? { x: 0, y: 0 }
    return { x: clamp(cx + o.x, px + 12, px + w - 12), y: bottom - 7 + o.y }
  }

  // Edifício fechado (casa, café, escola…): bem à frente da fachada. Os pés
  // ficam ~25px a sul da parede para a cabeça (~31px de sprite) não ficar
  // colada ao telhado/fachada da Padaria, Mercado, Gráfica, etc.
  const maxPerRow = clamp(Math.floor(w / 19), 3, 7)
  const offs = slotOffsets(count, maxPerRow, 18, 13)
  const o = offs[slot] ?? { x: 0, y: 0 }
  return { x: clamp(cx + o.x, px + 9, px + w - 9), y: bottom + 25 + o.y }
}

/**
 * Um waypoint de caminho que caia dentro de um edifício (portas no topo,
 * atalhos) é empurrado para a frente desse edifício — ninguém atravessa
 * telhados a andar.
 */
export function sanitizeWaypoint(pt: Pt, locations: Location[], tile = 16): Pt {
  // fonte da praça: ninguém a atravessa a andar
  const praca = locations.find((l) => l.type === 'praca')
  if (praca) {
    const cx = (praca.x + praca.w / 2) * tile, cy = (praca.y + praca.h / 2) * tile
    const d = Math.hypot(pt.x - cx, (pt.y - cy) * 1.35)
    if (d < 54) {
      const a = Math.atan2((pt.y - cy) * 1.35, pt.x - cx) || 0
      return { x: cx + Math.cos(a) * 56, y: cy + (Math.sin(a) * 56) / 1.35 }
    }
  }
  for (const loc of locations) {
    if (loc.isOutdoor || loc.type === 'praca' || loc.type === 'praia') continue
    const px = loc.x * tile, py = loc.y * tile
    const w = loc.w * tile, h = loc.h * tile
    if (pt.x > px + 4 && pt.x < px + w - 4 && pt.y > py + 4 && pt.y < py + h - 2) {
      return { x: clamp(pt.x, px + 10, px + w - 10), y: py + h + 24 }
    }
  }
  return pt
}


/** Empurra um ponto para fora da fonte da praça (elipse de exclusão). */
export function pushOutOfFountain(pt: Pt, locations: Location[], tile = 16): Pt {
  return sanitizeWaypoint(pt, locations, tile)
}

/**
 * Insere desvios numa rota visual para ninguém atravessar a fonte nem
 * edifícios fechados: contorna a fonte em arco e passa à frente (sul) das
 * fachadas, em vez de cortar telhados em linha reta entre waypoints.
 */
export function routeAroundObstacles(points: Pt[], locations: Location[], tile = 16): Pt[] {
  const pts = points.map((p) => sanitizeWaypoint(p, locations, tile))
  if (pts.length < 2) return pts
  const praca = locations.find((l) => l.type === 'praca')
  const fountain = praca
    ? { cx: (praca.x + praca.w / 2) * tile, cy: (praca.y + praca.h / 2) * tile }
    : null
  // Zona proibida de cada edifício fechado, incluindo o rótulo acima do
  // telhado — ninguém atravessa telhados nem fica com os pés sobre rótulos
  // (ex.: Mercado da Maré).
  const rects = locations
    .filter((loc) => !loc.isOutdoor && loc.type !== 'praca' && loc.type !== 'praia' &&
      loc.type !== 'estacao_comboio' && loc.type !== 'cais' &&
      loc.type !== 'cemiterio' && loc.type !== 'paragem_autocarro')
    .map((loc) => ({
      left: loc.x * tile - 9, right: (loc.x + loc.w) * tile + 9,
      top: loc.y * tile - 22, bottom: (loc.y + loc.h) * tile + 12,
    }))
  // Livre se não atravessa nenhuma zona; sair de uma zona onde já se está
  // (âncora/passeio junto a um edifício vizinho) ou entrar no destino é
  // permitido — só o miolo do segmento dentro da zona é proibido.
  const segmentFree = (a: Pt, b: Pt): boolean => {
    const steps = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 5))
    const insideAt = (inside: (x: number, y: number) => boolean): boolean => {
      let seenOutside = false
      for (let k = 0; k <= steps; k++) {
        const x = a.x + ((b.x - a.x) * k) / steps
        const y = a.y + ((b.y - a.y) * k) / steps
        if (inside(x, y)) {
          if (seenOutside && k < steps) return true // atravessa o miolo
          if (seenOutside && k === steps) return false // só o destino dentro
        } else seenOutside = true
      }
      return false
    }
    if (fountain && insideAt((x, y) => Math.hypot(x - fountain.cx, (y - fountain.cy) * 1.35) < 52)) return false
    return rects.every((r) => !insideAt((x, y) => x > r.left && x < r.right && y > r.top && y < r.bottom))
  }

  // Grafo de visibilidade: extremos + cantos das zonas proibidas + anel da
  // fonte. Dijkstra escolhe o caminho curto que não atravessa nada — sem as
  // oscilações de desvios sucessivos entre edifícios vizinhos.
  const routeSegment = (a: Pt, b: Pt): Pt[] => {
    if (segmentFree(a, b)) return [a, b]
    const nodes: Pt[] = [a, b]
    for (const r of rects) {
      nodes.push(
        { x: r.left - 7, y: r.top - 7 }, { x: r.right + 7, y: r.top - 7 },
        { x: r.left - 7, y: r.bottom + 13 }, { x: r.right + 7, y: r.bottom + 13 },
      )
    }
    if (fountain) {
      for (let k = 0; k < 8; k++) {
        const ang = (k / 8) * Math.PI * 2
        nodes.push({ x: fountain.cx + Math.cos(ang) * 58, y: fountain.cy + (Math.sin(ang) * 58) / 1.35 })
      }
    }
    const n = nodes.length
    const dist = new Array<number>(n).fill(Infinity)
    const prev = new Array<number>(n).fill(-1)
    const done = new Array<boolean>(n).fill(false)
    dist[0] = 0
    for (let iter = 0; iter < n; iter++) {
      let u = -1
      for (let i = 0; i < n; i++) if (!done[i] && dist[i] < (u === -1 ? Infinity : dist[u])) u = i
      if (u === -1 || u === 1) break
      done[u] = true
      for (let v = 0; v < n; v++) {
        if (v === u || done[v]) continue
        if (!segmentFree(nodes[u], nodes[v])) continue
        const w = dist[u] + Math.hypot(nodes[v].x - nodes[u].x, nodes[v].y - nodes[u].y)
        if (w < dist[v]) { dist[v] = w; prev[v] = u }
      }
    }
    if (!Number.isFinite(dist[1])) return [a, b]
    const path: Pt[] = []
    for (let cur = 1; cur !== -1; cur = prev[cur]) path.unshift(nodes[cur])
    return path
  }

  const out: Pt[] = [pts[0]]
  for (let i = 1; i < pts.length; i++) {
    const seg = routeSegment(pts[i - 1], pts[i])
    for (const p of seg.slice(1)) {
      const last = out[out.length - 1]
      if (Math.hypot(p.x - last.x, p.y - last.y) > 1) out.push(p)
    }
  }
  return out
}

export interface BubbleRect { x: number; top: number; w: number; h: number }

/** Etiquetas sem sobreposição: sobe as que colidem; se não couber, omite. */
export function declutterLabels<T extends BubbleRect>(rects: T[], keepFirst = 1): T[] {
  const placed: BubbleRect[] = []
  const out: T[] = []
  const overlaps = (r: BubbleRect) => placed.some((q) =>
    Math.abs(r.x - q.x) < (r.w + q.w) / 2 + 2 && Math.abs(r.top - q.top) < r.h + 2)
  rects.forEach((r, i) => {
    let top = r.top
    for (let step = 0; step < 4 && overlaps({ ...r, top }); step++) top -= r.h + 3
    if (overlaps({ ...r, top }) && i >= keepFirst) return
    const placedRect = { ...r, top }
    placed.push(placedRect); out.push(placedRect)
  })
  return out
}

/**
 * Posiciona um balão pequeno sem tapar rótulos nem outros balões: tenta
 * acima da cabeça, desfasado para os lados e mais acima; escolhe o primeiro
 * sítio livre (ou o de menor sobreposição), sempre dentro do mapa.
 */
export function placeBubble(
  speakerX: number, headY: number, bw: number, bh: number, mapW: number,
  avoid: BubbleRect[], placed: BubbleRect[],
): BubbleRect {
  const candidates: BubbleRect[] = []
  for (const dy of [0, -18, -38, -60]) {
    for (const dx of [0, -bw * 0.55, bw * 0.55, -bw * 1.05, bw * 1.05, -bw * 1.45, bw * 1.45]) {
      candidates.push({
        x: clamp(speakerX + dx, bw / 2 + 4, mapW - bw / 2 - 4),
        top: Math.max(4, headY - bh - 7 + dy),
        w: bw, h: bh,
      })
    }
  }
  const overlapArea = (r: BubbleRect, o: BubbleRect) => {
    const ox = Math.max(0, (r.w + o.w) / 2 + 4 - Math.abs(r.x - o.x))
    const oy = Math.max(0, Math.min(r.top + r.h, o.top + o.h) - Math.max(r.top, o.top) + 4)
    return ox * oy
  }
  let best = candidates[0]
  let bestScore = Infinity
  for (const c of candidates) {
    const score = [...avoid, ...placed].reduce((sum, o) => sum + overlapArea(c, o), 0)
      + Math.abs(c.x - speakerX) * 0.02
    if (score < bestScore) { bestScore = score; best = c }
    if (score <= Math.abs(c.x - speakerX) * 0.02 + 0.001) break
  }
  return best
}

/** Quebra texto em linhas que cabem em maxWidth (medido por `measure`). */
export function wrapBubbleText(
  text: string,
  measure: (s: string) => number,
  maxWidth: number,
  maxLines = 4,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const lines: string[] = []
  let current = ''
  const pushWord = (word: string) => {
    // palavra maior que a linha: parte à força
    while (measure(word) > maxWidth && word.length > 1) {
      let cut = word.length - 1
      while (cut > 1 && measure(word.slice(0, cut)) > maxWidth) cut--
      lines.push(word.slice(0, cut))
      word = word.slice(cut)
    }
    return word
  }
  for (const raw of words) {
    const word = current === '' ? pushWord(raw) : raw
    const candidate = current === '' ? word : `${current} ${word}`
    if (measure(candidate) <= maxWidth) {
      current = candidate
    } else {
      if (current) lines.push(current)
      current = pushWord(word)
    }
    if (lines.length >= maxLines) break
  }
  if (current && lines.length < maxLines) lines.push(current)
  // truncou? marca com reticências na última linha, sem exceder a largura
  const joined = lines.join(' ')
  if (joined.length < text.trim().length && lines.length > 0) {
    let last = lines[lines.length - 1]
    while (last.length > 1 && measure(`${last}…`) > maxWidth) last = last.slice(0, -1)
    lines[lines.length - 1] = `${last}…`
  }
  return lines.slice(0, maxLines)
}

export interface Camera { scale: number; offsetX: number; offsetY: number }

/** Escala que mostra a aldeia inteira (mar + estação) no viewport. */
export function fitScale(viewW: number, viewH: number, mapW: number, mapH: number, margin = 0, extraRight = 0): number {
  if (viewW <= 0 || viewH <= 0) return 1
  return Math.min(viewW / (mapW + margin * 2 + extraRight), viewH / (mapH + margin * 2))
}

/** Enquadramento com margem de relva à volta do mundo (estação não cola ao bordo). */
export function fitCamera(viewW: number, viewH: number, mapW: number, mapH: number, margin = 30, extraRight = 0): Camera {
  const scale = fitScale(viewW, viewH, mapW, mapH, margin, extraRight)
  return {
    scale,
    // margem extra à direita: a estação (bordo este) não fica colada à margem
    offsetX: (viewW - extraRight - mapW * scale) / 2,
    offsetY: (viewH - mapH * scale) / 2,
  }
}

/**
 * Enquadramento "cover" (ecrã total): a aldeia preenche todo o viewport,
 * mesmo em retrato — corta as margens laterais e o utilizador arrasta para
 * explorar; Centrar volta a mostrar tudo (fitCamera). Sem isto, em
 * telemóvel ao alto a aldeia (64x42) ficava uma faixa central com
 * gradiente vazio em cima e em baixo.
 */
export function coverCamera(
  viewW: number, viewH: number, mapW: number, mapH: number,
  focusX = mapW / 2, focusY = mapH / 2,
): Camera {
  if (viewW <= 0 || viewH <= 0) return { scale: 1, offsetX: 0, offsetY: 0 }
  const scale = Math.max(viewW / mapW, viewH / mapH)
  // Centrado no foco (praça), mas sem deixar vazio: o mapa escalado cobre
  // sempre o viewport nos dois eixos, por isso o offset fica entre
  // (viewport - mapa escalado) e 0.
  const offsetX = clamp(viewW / 2 - focusX * scale, viewW - mapW * scale, 0)
  const offsetY = clamp(viewH / 2 - focusY * scale, viewH - mapH * scale, 0)
  return { scale, offsetX, offsetY }
}

/**
 * Limita arrasto/zoom aos limites do mundo: sem vazio para além do mapa.
 * Se o mapa escalado for menor que o viewport, fica centrado.
 */
export function clampCamera(cam: Camera, viewW: number, viewH: number, mapW: number, mapH: number, margin = 0): Camera {
  // Câmara corrompida (NaN/Infinity vindo de pinch/resize/save antigo)
  // deixava o mapa completamente vazio: sanitizar sempre.
  if (!Number.isFinite(cam.scale) || cam.scale <= 0 || !Number.isFinite(cam.offsetX) || !Number.isFinite(cam.offsetY)
    || !Number.isFinite(viewW) || !Number.isFinite(viewH) || viewW <= 0 || viewH <= 0
    || !Number.isFinite(mapW) || !Number.isFinite(mapH) || mapW <= 0 || mapH <= 0) {
    return fitCamera(Math.max(1, viewW || 1), Math.max(1, viewH || 1), Math.max(1, mapW || 1024), Math.max(1, mapH || 672), margin)
  }
  const scale = clamp(cam.scale, 0.15, 2.8)
  const scaledW = mapW * scale, scaledH = mapH * scale
  const m = margin * scale
  const offsetX = scaledW + m * 2 <= viewW
    ? (viewW - scaledW) / 2
    : clamp(cam.offsetX, viewW - scaledW - m, m)
  const offsetY = scaledH + m * 2 <= viewH
    ? (viewH - scaledH) / 2
    : clamp(cam.offsetY, viewH - scaledH - m, m)
  return { scale, offsetX, offsetY }
}

/**
 * Multiplicador de velocidade visual numa transição de tempo: tick normal
 * anda a ritmo de passeio; saltos (+1dia/+1sem) completam em ~1,5–2,5 s
 * animados em vez de teleportar ou arrastar-se.
 */
/** Duração (s) da deslocação animada após um tick horário: ≈ 2s visíveis. */
export function transitionDuration(distancePx: number, tickDelta: number): number {
  if (tickDelta <= 0) return 0.8
  if (tickDelta === 1) return clamp(1.85 + distancePx / 1400, 1.9, 2.3)
  if (tickDelta < 24) return 2.2
  if (tickDelta < 24 * 7) return 2.35
  return 2.5
}

export function transitionBoost(distancePx: number, tickDelta: number): number {
  if (tickDelta <= 0 || distancePx <= 0) return 1
  // tick horário também anima (~2,6s de caminhada), não salta nem arrasta
  const targetSeconds = tickDelta >= 24 * 7 ? 1.5 : tickDelta >= 24 ? 1.9 : tickDelta > 1 ? 2.4 : 2.6
  const needed = distancePx / (targetSeconds * 78) // 78px/s ≈ cruzeiro base
  return clamp(needed, 1.15, 7)
}

/**
 * Linha do tempo do comboio (segundos desde a chegada): entra de este,
 * pára na plataforma e parte para oeste. Devolve o deslocamento em px face
 * ao centro da estação, ou null quando não há comboio.
 */
export function trainOffsetAt(elapsedSec: number): number | null {
  const ENTER = 2.3, DWELL = 2.8, LEAVE = 2.3
  if (elapsedSec < 0 || elapsedSec > ENTER + DWELL + LEAVE) return null
  if (elapsedSec < ENTER) {
    const t = elapsedSec / ENTER
    const ease = 1 - Math.pow(1 - t, 3)
    return 300 * (1 - ease)
  }
  if (elapsedSec < ENTER + DWELL) return 0
  const t = (elapsedSec - ENTER - DWELL) / LEAVE
  return -340 * t * t
}

/** Variante determinística de casa: cor/forma do telhado por edifício. */
export interface HouseVariant {
  roofColor: string
  roofShape: 'duas-aguas' | 'quatro-aguas' | 'inclinado'
  roofHeightScale: number
  chimneySide: -1 | 1
  doorColor: string
}

const ROOF_COLORS = ['#b8542f', '#a04a28', '#c96f3a', '#8a4a2b', '#b4532a', '#96502e', '#7d4a35']
const DOOR_COLORS = ['#5c3b28', '#1e4e8c', '#2f6f55', '#7a2e2e', '#3f536e', '#6b4a2f']

export function houseVariant(id: string): HouseVariant {
  const h = hashString(id)
  const shapes: HouseVariant['roofShape'][] = ['duas-aguas', 'quatro-aguas', 'inclinado']
  return {
    roofColor: ROOF_COLORS[h % ROOF_COLORS.length],
    roofShape: shapes[Math.floor(h / 7) % shapes.length],
    roofHeightScale: 0.88 + (Math.floor(h / 21) % 5) * 0.09,
    chimneySide: Math.floor(h / 105) % 2 === 0 ? 1 : -1,
    doorColor: DOOR_COLORS[Math.floor(h / 210) % DOOR_COLORS.length],
  }
}

/**
 * Ponto de passeio ocioso à volta da âncora: curva contínua (Lissajous),
 * determinística por semente. O alvo nunca pára de se deslocar — com
 * alvos aos saltos de 3-6s e raio pequeno, à escala do telemóvel
 * (mapa inteiro ~0,38x) os habitantes pareciam congelados.
 */
export function idleWanderTarget(anchor: Pt, seed: number, timeMs: number, radius = 11): Pt {
  const phase = hash01(seed * 31 + 7) * Math.PI * 2
  const period = 5600 + (seed % 5) * 800 // volta completa em ~5,6-8,8s
  const a = (timeMs / period) * Math.PI * 2 + phase
  const r = radius * (0.66 + 0.22 * Math.sin(a * 0.5 + phase))
  return {
    x: anchor.x + Math.cos(a) * r,
    y: anchor.y + Math.sin(a * 1.35 + phase) * r * 0.55,
  }
}
