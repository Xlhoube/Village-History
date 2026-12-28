// Sprites desenhados 100% por código, estilo ilustrado suave (não pixel-art):
// cal branca, azulejo azul, telha terracota, pinheiros marítimos de Valadares.
// Edifícios em cache offscreen; personagens desenhados por frame com ciclo de andar.

import type { Location, Resident, StatusIcon } from '../../types/simulation'
import { houseVariant } from './layout'

function makeCanvas(w: number, h: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingEnabled = true
  return { canvas, ctx }
}

/** Escurece/clareia uma cor hex por um fator (-1..1). Exportado para testes. */
export function shade(hex: string, amt: number): string {
  const n = parseInt(hex.replace('#', ''), 16)
  if (Number.isNaN(n)) return hex
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt))))
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`
}

/** Acessório visual por profissão. Exportado para testes. */
export function professionAccessory(profession: string): string {
  const p = profession.toLowerCase()
  if (p.includes('pescador')) return 'rede'
  if (p.includes('padeir') || p.includes('ajudante de padaria')) return 'avental'
  if (p.includes('café') || p.includes('cafe')) return 'avental'
  if (p.includes('médic') || p.includes('medic') || p.includes('enferm')) return 'bata'
  if (p.includes('pároco') || p.includes('padre')) return 'colarinho'
  if (p.includes('professor')) return 'livro'
  if (p.includes('estudante')) return 'mochila'
  if (p.includes('merceeira') || p.includes('mercado')) return 'avental'
  if (p.includes('tipógrafo') || p.includes('gráfica')) return 'avental'
  if (p.includes('motorista')) return 'bone'
  return 'nenhum'
}

const buildingCache = new Map<string, HTMLCanvasElement>()

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r)
}

/** Janela com moldura, vidro com reflexo e portadas; acesa à noite. */
function drawWindow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, lightsOn: boolean, accent: string, seed = 0) {
  // portadas
  ctx.fillStyle = shade(accent.startsWith('#') ? accent : '#2563a6', -0.15)
  rr(ctx, x - w * 0.42, y, w * 0.36, h, 2); ctx.fill()
  rr(ctx, x + w * 1.06, y, w * 0.36, h, 2); ctx.fill()
  ctx.fillStyle = '#ffffff'
  rr(ctx, x - 1.5, y - 1.5, w + 3, h + 3, 2.5); ctx.fill()
  const lit = lightsOn && seed % 3 !== 2
  const g = ctx.createLinearGradient(x, y, x, y + h)
  if (lit) { g.addColorStop(0, '#ffe9a8'); g.addColorStop(1, '#ffb84d') }
  else { g.addColorStop(0, '#bfe0ef'); g.addColorStop(0.55, '#7fb2cc'); g.addColorStop(1, '#5d8dab') }
  ctx.fillStyle = g
  rr(ctx, x, y, w, h, 2); ctx.fill()
  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  ctx.beginPath()
  ctx.moveTo(x + 1, y + h - 1); ctx.lineTo(x + w * 0.45, y + 1); ctx.lineTo(x + w * 0.7, y + 1); ctx.lineTo(x + w * 0.3, y + h - 1)
  ctx.closePath(); ctx.fill()
  ctx.strokeStyle = 'rgba(51,65,85,0.7)'; ctx.lineWidth = 1
  ctx.beginPath(); ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w / 2, y + h); ctx.stroke()
  // floreira
  ctx.fillStyle = '#8a5a3b'; rr(ctx, x - 2, y + h + 1, w + 4, 4, 2); ctx.fill()
  const cols = ['#e11d48', '#f59e0b', '#ec4899', '#ffffff']
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = cols[(i + seed) % cols.length]
    ctx.beginPath(); ctx.arc(x + 2 + i * (w - 3) / 3, y + h + 1, 2.1, 0, Math.PI * 2); ctx.fill()
  }
}

/** Telhado com cumeeira, fiadas de telha e beiral; forma varia por casa. */
function drawRoof(
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, roofH: number, base: string,
  shape: 'duas-aguas' | 'quatro-aguas' | 'inclinado' = 'duas-aguas',
) {
  const ridgeY = y + 2
  const eaveY = y + roofH
  if (shape === 'inclinado') {
    // água única inclinada, com remate alto de um lado
    const g = ctx.createLinearGradient(x, ridgeY, x, eaveY)
    g.addColorStop(0, shade(base, 0.14)); g.addColorStop(1, shade(base, -0.14))
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.moveTo(x - 3, eaveY); ctx.lineTo(x - 3, ridgeY + roofH * 0.42)
    ctx.lineTo(x + w + 3, ridgeY); ctx.lineTo(x + w + 3, eaveY)
    ctx.closePath(); ctx.fill()
    ctx.strokeStyle = 'rgba(90,35,15,0.28)'; ctx.lineWidth = 1.4
    for (let i = 1; i <= 3; i++) {
      const t = i / 4
      ctx.beginPath()
      ctx.moveTo(x - 3, eaveY - (eaveY - ridgeY - roofH * 0.42) * t)
      ctx.lineTo(x + w + 3, eaveY - (eaveY - ridgeY) * t)
      ctx.stroke()
    }
    ctx.strokeStyle = shade(base, 0.3); ctx.lineWidth = 3.2; ctx.lineCap = 'round'
    ctx.beginPath(); ctx.moveTo(x - 3, ridgeY + roofH * 0.42); ctx.lineTo(x + w + 3, ridgeY); ctx.stroke()
    ctx.fillStyle = 'rgba(60,30,15,0.30)'; ctx.fillRect(x - 3, eaveY, w + 6, 4)
    return
  }
  const inset = shape === 'quatro-aguas' ? Math.min(22, w * 0.3) : Math.min(14, w * 0.16)
  // água esquerda (mais clara) e direita (sombra)
  ctx.fillStyle = shade(base, 0.08)
  ctx.beginPath()
  ctx.moveTo(x - 3, eaveY); ctx.lineTo(x + inset, ridgeY); ctx.lineTo(x + w / 2, ridgeY); ctx.lineTo(x + w / 2, eaveY)
  ctx.closePath(); ctx.fill()
  ctx.fillStyle = shade(base, -0.16)
  ctx.beginPath()
  ctx.moveTo(x + w / 2, ridgeY); ctx.lineTo(x + w - inset, ridgeY); ctx.lineTo(x + w + 3, eaveY); ctx.lineTo(x + w / 2, eaveY)
  ctx.closePath(); ctx.fill()
  // fiadas de telha
  ctx.strokeStyle = 'rgba(90,35,15,0.28)'; ctx.lineWidth = 1.4
  for (let i = 1; i <= 3; i++) {
    const t = i / 4
    const yy = ridgeY + (eaveY - ridgeY) * t
    ctx.beginPath()
    ctx.moveTo(x - 3 + (inset + 3) * t, yy); ctx.lineTo(x + w + 3 - (inset + 3) * t, yy)
    ctx.stroke()
  }
  // cumeeira
  ctx.strokeStyle = shade(base, 0.28); ctx.lineWidth = 3.4; ctx.lineCap = 'round'
  ctx.beginPath(); ctx.moveTo(x + inset, ridgeY); ctx.lineTo(x + w - inset, ridgeY); ctx.stroke()
  // beiral com sombra sobre a parede
  ctx.fillStyle = 'rgba(60,30,15,0.30)'
  ctx.fillRect(x - 3, eaveY, w + 6, 4)
}

function drawAwning(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, c1: string, c2: string) {
  const stripe = 9
  for (let ax = 0; ax < w; ax += stripe) {
    ctx.fillStyle = (ax / stripe) % 2 === 0 ? c1 : c2
    ctx.beginPath()
    ctx.moveTo(x + ax, y); ctx.lineTo(x + Math.min(ax + stripe, w), y)
    ctx.lineTo(x + Math.min(ax + stripe, w) - 2, y + 11); ctx.lineTo(x + ax - 2, y + 11)
    ctx.closePath(); ctx.fill()
  }
  ctx.fillStyle = 'rgba(0,0,0,0.16)'; ctx.fillRect(x - 2, y + 11, w + 2, 3)
}

/** Deslocamento vertical do sprite face ao retângulo do local (estação é mais alta). */
export function buildingSpriteOffsetY(loc: Location): number {
  return loc.type === 'estacao_comboio' ? -26 : 0
}

export function getBuildingSprite(loc: Location, tileSize: number, lightsOn: boolean): HTMLCanvasElement {
  const key = `${loc.id}_${loc.housingKind ?? loc.type}_${loc.w}x${loc.h}_${loc.facadeColor}_${loc.accentColor}_${tileSize}_${lightsOn ? 'L' : 'D'}_v5`
  const cached = buildingCache.get(key)
  if (cached) return cached
  const w = loc.w * tileSize
  const h = loc.h * tileSize - buildingSpriteOffsetY(loc)
  const { canvas, ctx } = makeCanvas(w, h)
  const facade = loc.facadeColor ?? '#f6f1e7'
  const accent = loc.accentColor ?? '#2563a6'

  // sombra projetada suave
  const sh = ctx.createRadialGradient(w / 2, h - 4, 4, w / 2, h - 4, w * 0.58)
  sh.addColorStop(0, 'rgba(25,40,35,0.34)'); sh.addColorStop(1, 'rgba(25,40,35,0)')
  ctx.fillStyle = sh
  ctx.beginPath(); ctx.ellipse(w / 2 + 4, h - 4, w * 0.56, 9, 0, 0, Math.PI * 2); ctx.fill()

  if (loc.type === 'estacao_comboio') {
    // Edifício alto (sprite estende-se para norte), plataforma e carris à
    // frente; letreiro VALADARES grande, acima da altura do comboio.
    const platformY = h - 27
    // balastro + travessas + carris (continuam no terreno para lá da estação)
    ctx.fillStyle = '#8d8578'; ctx.fillRect(0, h - 15, w, 15)
    ctx.fillStyle = '#6b4a2f'
    for (let tx = 3; tx < w; tx += 11) ctx.fillRect(tx, h - 14, 5, 12)
    ctx.strokeStyle = '#c7ccd4'; ctx.lineWidth = 2.4
    ctx.beginPath(); ctx.moveTo(0, h - 12); ctx.lineTo(w, h - 12); ctx.moveTo(0, h - 4); ctx.lineTo(w, h - 4); ctx.stroke()
    // plataforma com faixa de segurança amarela
    // plataforma bem visível entre fachada e carris: laje clara, faixa
    // amarela e linha branca de segurança, face frontal sombreada
    ctx.fillStyle = '#d8cbb2'; rr(ctx, 0, platformY, w, 12, 2); ctx.fill()
    ctx.fillStyle = '#f4ead2'; ctx.fillRect(0, platformY, w, 3)
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, platformY + 7.5, w, 1.8)
    ctx.fillStyle = '#e8c33c'; ctx.fillRect(0, platformY + 9.6, w, 2.6)
    ctx.fillStyle = 'rgba(90,75,55,0.45)'; ctx.fillRect(0, platformY + 12, w, 2.4)
    const bw = w * 0.78, bx = (w - bw) / 2
    const wallY = 22
    ctx.fillStyle = facade; rr(ctx, bx, wallY, bw, platformY - wallY, 3); ctx.fill()
    ctx.fillStyle = shade(facade, -0.14); ctx.fillRect(bx + bw - 9, wallY, 9, platformY - wallY)
    ctx.fillStyle = accent; ctx.fillRect(bx, platformY - 7, bw, 7) // rodapé
    drawRoof(ctx, bx - 4, 4, bw + 8, 20, '#8a4a2b')
    // letreiro principal
    ctx.fillStyle = '#14335c'; rr(ctx, bx + bw / 2 - 41, wallY + 3, 82, 16, 3); ctx.fill()
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.4; ctx.stroke()
    ctx.fillStyle = '#ffffff'; ctx.font = '700 11.5px system-ui, sans-serif'; ctx.textAlign = 'center'
    ctx.fillText('VALADARES', bx + bw / 2, wallY + 15)
    // relógio da estação
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(bx + 11, wallY + 11, 6.5, 0, Math.PI * 2); ctx.fill()
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 1.4; ctx.stroke()
    ctx.beginPath(); ctx.moveTo(bx + 11, wallY + 11); ctx.lineTo(bx + 11, wallY + 6.5)
    ctx.moveTo(bx + 11, wallY + 11); ctx.lineTo(bx + 14.5, wallY + 12.5); ctx.stroke()
    drawWindow(ctx, bx + 9, platformY - 17, 12, 13, lightsOn, accent, 1)
    drawWindow(ctx, bx + bw - 21, platformY - 17, 12, 13, lightsOn, accent, 2)
    // porta central para a plataforma
    ctx.fillStyle = '#5c3b28'; rr(ctx, bx + bw / 2 - 8, platformY - 19, 16, 19, 6); ctx.fill()
    ctx.fillStyle = lightsOn ? '#ffe9a8' : '#9fc6da'; rr(ctx, bx + bw / 2 - 5, platformY - 16, 10, 8, 3); ctx.fill()
    // banco da plataforma e placa pendurada
    ctx.fillStyle = '#7a5a41'; ctx.fillRect(bx + bw - 34, platformY - 6, 20, 3.4); ctx.fillRect(bx + bw - 32, platformY - 2.6, 3, 3); ctx.fillRect(bx + bw - 19, platformY - 2.6, 3, 3)
    buildingCache.set(key, canvas); return canvas
  }

  if (loc.type === 'cais') {
    // pontão de madeira sobre a água, postes e barco (o balanço é dinâmico no mapa)
    ctx.fillStyle = '#8a6844'
    ctx.beginPath(); ctx.moveTo(6, h - 18); ctx.lineTo(w - 4, h - 26); ctx.lineTo(w - 4, h - 14); ctx.lineTo(6, h - 6); ctx.closePath(); ctx.fill()
    ctx.strokeStyle = 'rgba(70,45,25,0.5)'; ctx.lineWidth = 1.4
    for (let px = 12; px < w - 6; px += 10) { ctx.beginPath(); ctx.moveTo(px, h - 20 - (px / w) * 6); ctx.lineTo(px, h - 8 - (px / w) * 6); ctx.stroke() }
    ctx.fillStyle = '#5f4630'
    for (const px of [14, w / 2, w - 16]) ctx.fillRect(px, h - 22, 5, 20)
    ctx.fillStyle = '#e8e2d4'; rr(ctx, w - 34, 8, 30, 15, 3); ctx.fill()
    ctx.fillStyle = '#1e3a5f'; ctx.font = '700 8px system-ui, sans-serif'; ctx.textAlign = 'center'
    ctx.fillText('BARCO', w - 19, 18.5)
    ctx.fillStyle = '#5f4630'; ctx.fillRect(w - 21, 22, 3, 18)
    buildingCache.set(key, canvas); return canvas
  }

  if (loc.type === 'igreja') {
    const bodyY = h * 0.36
    ctx.fillStyle = facade; rr(ctx, 5, bodyY, w - 10, h - bodyY - 4, 3); ctx.fill()
    ctx.fillStyle = shade(facade, -0.13); ctx.fillRect(w - 16, bodyY, 11, h - bodyY - 4)
    // faixa de azulejo
    ctx.fillStyle = '#22558f'; ctx.fillRect(5, h - 20, w - 10, 15)
    ctx.fillStyle = '#d9e8f5'
    for (let px = 9; px < w - 12; px += 10) { ctx.save(); ctx.translate(px + 3, h - 12.5); ctx.rotate(Math.PI / 4); ctx.fillRect(-3, -3, 6, 6); ctx.restore() }
    drawRoof(ctx, 3, bodyY - 16, w - 6, 18, '#b4532a')
    // torre sineira
    const tw = Math.max(26, w * 0.3), tx = (w - tw) / 2
    ctx.fillStyle = '#fcfaf6'; rr(ctx, tx, 12, tw, bodyY + 8, 3); ctx.fill()
    ctx.fillStyle = 'rgba(0,0,0,0.10)'; ctx.fillRect(tx + tw - 7, 12, 7, bodyY + 8)
    ctx.fillStyle = '#22558f'; ctx.fillRect(tx, 12, tw, 6)
    drawRoof(ctx, tx - 3, 0, tw + 6, 14, '#22558f')
    // abertura do sino
    ctx.fillStyle = '#334155'; rr(ctx, tx + tw / 2 - 7, 22, 14, 18, 7); ctx.fill()
    ctx.fillStyle = '#d9a441'
    ctx.beginPath(); ctx.moveTo(tx + tw / 2 - 5, 36); ctx.quadraticCurveTo(tx + tw / 2, 24, tx + tw / 2 + 5, 36); ctx.closePath(); ctx.fill()
    ctx.fillStyle = '#475569'
    ctx.fillRect(w / 2 - 1.2, -0, 2.4, 0) // (cruz desenhada abaixo, dentro do canvas)
    ctx.fillRect(w / 2 - 1.2, 0, 2.4, 7); ctx.fillRect(w / 2 - 4.5, 2.4, 9, 2.2)
    // rosácea
    ctx.fillStyle = lightsOn ? '#ffd97a' : '#7fb2cc'
    ctx.beginPath(); ctx.arc(w / 2, bodyY + 16, 8, 0, Math.PI * 2); ctx.fill()
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.stroke()
    ctx.strokeStyle = 'rgba(34,85,143,0.8)'; ctx.lineWidth = 1.2
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 4; ctx.beginPath(); ctx.moveTo(w / 2 - Math.cos(a) * 8, bodyY + 16 - Math.sin(a) * 8); ctx.lineTo(w / 2 + Math.cos(a) * 8, bodyY + 16 + Math.sin(a) * 8); ctx.stroke() }
    // porta em arco
    ctx.fillStyle = '#5c3b28'; rr(ctx, w / 2 - 8, h - 30, 16, 26, 8); ctx.fill()
    ctx.strokeStyle = '#e8e2d4'; ctx.lineWidth = 2; ctx.stroke()
    buildingCache.set(key, canvas); return canvas
  }

  if (loc.type === 'pesca') {
    ctx.fillStyle = '#7a5a41'; rr(ctx, 8, h * 0.34, w - 26, h * 0.42, 3); ctx.fill()
    ctx.strokeStyle = 'rgba(60,40,25,0.45)'; ctx.lineWidth = 1.3
    for (let py = h * 0.34 + 7; py < h * 0.74; py += 7) { ctx.beginPath(); ctx.moveTo(9, py); ctx.lineTo(w - 19, py); ctx.stroke() }
    drawRoof(ctx, 5, h * 0.34 - 15, w - 20, 16, '#2b5f8f')
    drawWindow(ctx, 18, h * 0.46, 12, 12, lightsOn, '#2b5f8f', 1)
    // barco de Valadares no areal
    ctx.fillStyle = '#c0392b'
    ctx.beginPath(); ctx.moveTo(12, h - 20); ctx.lineTo(w - 22, h - 20); ctx.lineTo(w - 32, h - 8); ctx.lineTo(22, h - 8); ctx.closePath(); ctx.fill()
    ctx.fillStyle = '#f8fafc'; ctx.fillRect(12, h - 24, w - 34, 5)
    ctx.fillStyle = '#1e3a5f'; ctx.fillRect(20, h - 17, w - 50, 4)
    ctx.fillStyle = '#b9935a'
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(w - 16, h * 0.52 + i * 9, 6, 0, Math.PI * 2); ctx.strokeStyle = '#b9935a'; ctx.lineWidth = 1.6; ctx.stroke() }
    buildingCache.set(key, canvas); return canvas
  }

  if (loc.type === 'paragem_autocarro') {
    ctx.fillStyle = '#47687d'
    ctx.fillRect(9, 18, 4, h - 24); ctx.fillRect(w - 13, 18, 4, h - 24)
    const g = ctx.createLinearGradient(0, 18, 0, h - 8)
    g.addColorStop(0, lightsOn ? 'rgba(255,231,163,0.95)' : 'rgba(183,213,229,0.9)')
    g.addColorStop(1, lightsOn ? 'rgba(255,200,110,0.9)' : 'rgba(140,180,205,0.9)')
    ctx.fillStyle = g; rr(ctx, 13, 18, w - 26, h - 28, 3); ctx.fill()
    ctx.fillStyle = '#2e4756'; rr(ctx, 4, 10, w - 8, 9, 4); ctx.fill()
    ctx.fillStyle = '#7a5a41'; ctx.fillRect(16, h - 20, w - 32, 4) // banco
    ctx.fillStyle = '#f59e0b'; ctx.beginPath(); ctx.arc(w - 9, 8, 6, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#1e293b'; ctx.font = '700 8px system-ui'; ctx.textAlign = 'center'; ctx.fillText('BUS', w - 9, 11)
    buildingCache.set(key, canvas); return canvas
  }

  if (loc.type === 'cemiterio') {
    ctx.fillStyle = '#dfe6da'; rr(ctx, 4, 14, w - 8, h - 18, 4); ctx.fill()
    ctx.fillStyle = '#aebba8'
    for (let i = 0; i < 26; i++) { ctx.beginPath(); ctx.arc(10 + (i * 37) % (w - 20), 20 + (i * 53) % (h - 34), 5, 0, Math.PI * 2); ctx.fill() }
    ctx.strokeStyle = '#f4f1e8'; ctx.lineWidth = 4; rr(ctx, 4, 14, w - 8, h - 18, 4); ctx.stroke()
    ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1.4
    for (let gx = 12; gx < w - 8; gx += 9) { ctx.beginPath(); ctx.moveTo(gx, 12); ctx.lineTo(gx, 20); ctx.stroke() }
    for (let gx = 18; gx < w - 16; gx += 24) {
      for (let gy = 30; gy < h - 18; gy += 24) {
        ctx.fillStyle = '#e8ece7'; rr(ctx, gx, gy, 10, 13, 4); ctx.fill()
        ctx.strokeStyle = '#94a39a'; ctx.lineWidth = 1; ctx.stroke()
        ctx.fillStyle = '#64748b'; ctx.fillRect(gx + 4, gy + 3, 2, 7); ctx.fillRect(gx + 2, gy + 5, 6, 2)
      }
    }
    for (const cx of [13, w - 13]) {
      ctx.fillStyle = '#284b36'
      ctx.beginPath(); ctx.ellipse(cx, 30, 6, 17, 0, 0, Math.PI * 2); ctx.fill()
      ctx.fillStyle = '#35634a'
      ctx.beginPath(); ctx.ellipse(cx - 2, 26, 3.4, 12, 0, 0, Math.PI * 2); ctx.fill()
    }
    buildingCache.set(key, canvas); return canvas
  }

  if (loc.type === 'casa' && loc.housingKind === 'apartamentos') {
    // Prédio de apartamentos: cresce em altura no mesmo lote — 4 pisos,
    // varandas e janelas em grelha, cobertura plana, entrada comum.
    const floors = Math.max(2, loc.floors ?? 4)
    const sideW = Math.min(12, w * 0.13)
    const frontW = w - 10 - sideW
    const top = 8
    const floorH = (h - top - 10) / floors
    ctx.fillStyle = shade(facade, -0.18)
    ctx.beginPath()
    ctx.moveTo(5 + frontW, top + 5); ctx.lineTo(w - 5, top - 2); ctx.lineTo(w - 5, h - 11); ctx.lineTo(5 + frontW, h - 4)
    ctx.closePath(); ctx.fill()
    const wg = ctx.createLinearGradient(0, top, 0, h)
    wg.addColorStop(0, shade(facade, 0.06)); wg.addColorStop(1, shade(facade, -0.06))
    ctx.fillStyle = wg; rr(ctx, 5, top, frontW, h - top - 4, 3); ctx.fill()
    ctx.fillStyle = accent; rr(ctx, 2, top - 5, w - 4, 8, 3); ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(4, top - 4, w - 8, 2)
    for (let f = 0; f < floors; f++) {
      const y = top + f * floorH
      ctx.fillStyle = 'rgba(90,70,50,0.18)'; ctx.fillRect(5, y + floorH - 2, frontW, 2)
      const cols = frontW >= 72 ? 3 : 2
      for (let c = 0; c < cols; c++) {
        const cx = 5 + (frontW * (c + 0.5)) / cols
        const lit = lightsOn && (f + c) % 2 === 0
        ctx.fillStyle = lit ? '#ffd97a' : '#9fc6da'
        rr(ctx, cx - 7, y + 4, 14, Math.max(9, floorH - 10), 2); ctx.fill()
        ctx.strokeStyle = shade(accent, -0.15); ctx.lineWidth = 1.4; ctx.stroke()
        ctx.beginPath(); ctx.moveTo(cx, y + 4); ctx.lineTo(cx, y + floorH - 6); ctx.stroke()
        ctx.fillStyle = 'rgba(70,80,90,0.75)'
        ctx.fillRect(cx - 10, y + floorH - 7, 20, 2)
        for (let b = -8; b <= 8; b += 4) ctx.fillRect(cx + b, y + floorH - 12, 1.4, 5)
      }
    }
    const doorX = 5 + frontW / 2 - 8
    ctx.fillStyle = '#cbb99e'; rr(ctx, doorX - 3, h - 8, 22, 5, 2); ctx.fill()
    ctx.fillStyle = shade(accent, -0.3); rr(ctx, doorX, h - 30, 16, 26, 6); ctx.fill()
    ctx.fillStyle = lightsOn ? '#ffe9a8' : '#b9d6e4'; rr(ctx, doorX + 3, h - 27, 10, 9, 3); ctx.fill()
    buildingCache.set(key, canvas); return canvas
  }

  // Edifício padrão: parede frontal + lateral em sombra (2.5D), telhado, porta, janelas.
  // Casas variam deterministicamente: cor/forma/altura do telhado, chaminé e porta.
  const variant = houseVariant(loc.id)
  const roofH = Math.max(18, h * 0.34 * (loc.type === 'casa' ? variant.roofHeightScale : 1))
  const wallY = roofH + 2
  const wallH = h - wallY - 4
  const sideW = Math.min(13, w * 0.14)
  // lateral direita
  ctx.fillStyle = shade(facade, -0.18)
  ctx.beginPath()
  ctx.moveTo(w - 5 - sideW, wallY); ctx.lineTo(w - 5, wallY - 7); ctx.lineTo(w - 5, h - 11); ctx.lineTo(w - 5 - sideW, h - 4)
  ctx.closePath(); ctx.fill()
  // frontal com gradiente quente
  const wg = ctx.createLinearGradient(0, wallY, 0, h)
  wg.addColorStop(0, shade(facade, 0.05)); wg.addColorStop(1, shade(facade, -0.07))
  ctx.fillStyle = wg; rr(ctx, 5, wallY, w - 10 - sideW, wallH, 3); ctx.fill()
  // rodapé de azulejo
  ctx.fillStyle = accent; ctx.fillRect(5, h - 15, w - 10 - sideW, 11)
  ctx.fillStyle = 'rgba(255,255,255,0.75)'
  for (let px = 9; px < w - 18 - sideW; px += 11) { ctx.save(); ctx.translate(px + 3, h - 9.5); ctx.rotate(Math.PI / 4); ctx.fillRect(-2.6, -2.6, 5.2, 5.2); ctx.restore() }
  // faixa de cor sob o beiral
  ctx.fillStyle = accent; ctx.fillRect(5, wallY, w - 10 - sideW, 4)

  const roofBase = loc.type === 'oficina_grafica' ? '#54606e'
    : loc.type === 'centro_saude' ? '#2b7a78'
    : loc.type === 'agua' ? '#2471a3'
    : loc.type === 'luz' ? '#7d6608'
    : loc.type === 'escola' ? '#a04a28'
    : loc.type === 'quinta' ? '#9c4221'
    : loc.type === 'pecuaria' ? '#6d3b27'
    : loc.type === 'casa' ? variant.roofColor : '#b8542f'
  drawRoof(ctx, 2, 2, w - 4, roofH, roofBase, loc.type === 'casa' ? variant.roofShape : 'duas-aguas')
  // chaminé (casas e padaria) — o fumo é animado no mapa; lado varia por casa
  if (loc.type === 'casa' || loc.type === 'padaria') {
    const chimX = variant.chimneySide > 0 ? w - 26 : 14
    ctx.fillStyle = '#9a6a4a'; rr(ctx, chimX, 2, 10, 16, 2); ctx.fill()
    ctx.fillStyle = '#7c5238'; ctx.fillRect(chimX - 2, 0, 14, 5)
  }

  const frontW = w - 10 - sideW
  if (loc.type === 'cafe') drawAwning(ctx, 8, wallY + 7, frontW - 6, '#2563a6', '#ffffff')
  else if (loc.type === 'mercado') drawAwning(ctx, 8, wallY + 7, frontW - 6, '#2f6f55', '#f4e8c1')
  else if (loc.type === 'padaria') drawAwning(ctx, 8, wallY + 7, frontW - 6, '#d98a2b', '#fff3df')
  else if (loc.type === 'centro_saude') {
    ctx.fillStyle = '#ffffff'; rr(ctx, w / 2 - 11, 6, 22, 22, 4); ctx.fill()
    ctx.fillStyle = '#c53030'; ctx.fillRect(w / 2 - 3, 9, 6, 16); ctx.fillRect(w / 2 - 8, 14, 16, 6)
  } else if (loc.type === 'agua' || loc.type === 'luz') {
    ctx.fillStyle = '#ffffff'; rr(ctx, w / 2 - 11, 6, 22, 22, 4); ctx.fill()
    ctx.fillStyle = loc.type === 'agua' ? '#2471a3' : '#d4ac0d'
    ctx.font = '700 15px system-ui'; ctx.textAlign = 'center'
    ctx.fillText(loc.type === 'agua' ? '💧' : '⚡', w / 2, 23)
  } else if (loc.type === 'escola') {
    ctx.fillStyle = '#1e3a5f'; rr(ctx, frontW / 2 - 24, wallY + 5, 48, 13, 3); ctx.fill()
    ctx.fillStyle = '#fff'; ctx.font = '700 8px system-ui'; ctx.textAlign = 'center'; ctx.fillText('ESCOLA', frontW / 2, wallY + 14.5)
  } else if (loc.type === 'oficina_grafica') {
    ctx.fillStyle = '#1e293b'; rr(ctx, 10, wallY + 6, frontW - 10, 13, 3); ctx.fill()
    ctx.fillStyle = '#fbbf24'; ctx.font = '700 8px system-ui'; ctx.textAlign = 'center'; ctx.fillText('GRÁFICA', frontW / 2 + 3, wallY + 15.5)
  } else if (loc.type === 'quinta') {
    ctx.fillStyle = '#3f7d3a'; rr(ctx, 10, wallY + 6, frontW - 10, 13, 3); ctx.fill()
    ctx.fillStyle = '#fef08a'; ctx.font = '700 8px system-ui'; ctx.textAlign = 'center'; ctx.fillText('🌾 QUINTA', frontW / 2 + 3, wallY + 15.5)
    // faixas de cultivo estilizadas à frente
    ctx.fillStyle = '#d8b44c'; ctx.fillRect(10, h - 14, 18, 7)
    ctx.fillStyle = '#4e9a45'; ctx.fillRect(30, h - 14, 18, 7)
  } else if (loc.type === 'pecuaria') {
    ctx.fillStyle = '#8c5a32'; rr(ctx, 10, wallY + 6, frontW - 10, 13, 3); ctx.fill()
    ctx.fillStyle = '#fef3c7'; ctx.font = '700 8px system-ui'; ctx.textAlign = 'center'; ctx.fillText('🐄 PECUÁRIA', frontW / 2 + 3, wallY + 15.5)
    // pequena vedação com vaca/ovelha/galinha estilizadas
    ctx.fillStyle = '#f5f2eb'; ctx.beginPath(); ctx.arc(16, h - 10, 3.2, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#3a332d'; ctx.beginPath(); ctx.arc(15, h - 11, 1.3, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#f2efe4'; ctx.beginPath(); ctx.arc(26, h - 10, 2.7, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#e8a848'; ctx.beginPath(); ctx.arc(34, h - 9, 1.7, 0, Math.PI * 2); ctx.fill()
  }

  // porta com arco, degrau e maçaneta
  const doorX = 5 + frontW / 2 - 8
  ctx.fillStyle = '#cbb99e'; rr(ctx, doorX - 3, h - 8, 22, 5, 2); ctx.fill()
  ctx.fillStyle = loc.type === 'casa' ? variant.doorColor : shade(accent, -0.25)
  rr(ctx, doorX, h - 32, 16, 28, 7); ctx.fill()
  ctx.fillStyle = 'rgba(255,255,255,0.20)'; ctx.fillRect(doorX + 2, h - 30, 3, 24)
  ctx.fillStyle = '#e2c07d'; ctx.beginPath(); ctx.arc(doorX + 12.5, h - 18, 1.8, 0, Math.PI * 2); ctx.fill()

  const winY = wallY + (loc.type === 'casa' ? 13 : 26)
  const winW = 13, winH = 15
  if (frontW >= 64) {
    drawWindow(ctx, 15, winY, winW, winH, lightsOn, accent, loc.id.length)
    drawWindow(ctx, 5 + frontW - 15 - winW, winY, winW, winH, lightsOn, accent, loc.id.length + 1)
  }
  if (frontW >= 118 && loc.type !== 'casa') {
    drawWindow(ctx, 5 + frontW / 2 - winW / 2, winY, winW, winH, lightsOn, accent, 2)
  }
  // arbustos junto à fachada
  for (const bx of [12, 5 + frontW - 12]) {
    ctx.fillStyle = '#3f7a4e'
    ctx.beginPath(); ctx.arc(bx, h - 7, 7, 0, Math.PI * 2); ctx.arc(bx + 6, h - 5, 5.5, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#57965f'
    ctx.beginPath(); ctx.arc(bx - 2, h - 10, 4, 0, Math.PI * 2); ctx.fill()
  }
  buildingCache.set(key, canvas)
  return canvas
}

export interface SpriteMotion {
  phase: number
  facing: 1 | -1
  vertical: -1 | 0 | 1
  speed: number
}

/** Personagem ilustrado com ciclo de andar: pernas/braços alternados, balanço e direção. */
export function drawResidentSprite(
  ctx: CanvasRenderingContext2D,
  r: Resident,
  px: number,
  py: number,
  isSelected: boolean,
  timeMs: number,
  isMoving: boolean,
  motion?: SpriteMotion,
  reducedMotion = false,
  isPresident = false,
): void {
  const isChild = r.lifeStage === 'crianca' || r.lifeStage === 'bebe'
  const isElder = r.lifeStage === 'idoso' || r.age >= 72
  const scale = isChild ? 0.72 : isElder ? 0.94 : 1.06
  const phase = motion?.phase ?? timeMs / 95
  const facing = motion?.facing ?? 1
  const vertical = motion?.vertical ?? 1
  const speedT = Math.min(1, (motion?.speed ?? (isMoving ? 60 : 0)) / 90)
  const swing = isMoving && !reducedMotion ? Math.sin(phase) : 0
  const bob = reducedMotion ? 0 : isMoving ? Math.abs(Math.cos(phase)) * -2.2 * (0.5 + speedT * 0.7)
    : isChild ? -(Math.max(0, Math.sin(timeMs / 640 + px)) ** 3) * 3.4 // criança saltita
    : Math.sin(timeMs / 900 + px * 0.7) * 0.55
  const lean = isMoving && !reducedMotion ? facing * 0.06 * speedT + (isElder ? facing * 0.05 : 0) : 0

  ctx.save()
  ctx.translate(px, py)
  // sombra elíptica (encolhe quando salta no balanço)
  ctx.fillStyle = 'rgba(20,35,30,0.30)'
  ctx.beginPath(); ctx.ellipse(1, 7, 9 - Math.abs(bob) * 0.7, 3.4, 0, 0, Math.PI * 2); ctx.fill()
  if (isSelected) {
    const pulse = reducedMotion ? 0 : Math.sin(timeMs / 280) * 1.6
    ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 2.4
    ctx.beginPath(); ctx.ellipse(0, 7, 13 + pulse, 5.5 + pulse * 0.4, 0, 0, Math.PI * 2); ctx.stroke()
  }
  ctx.translate(0, bob)
  ctx.scale(scale * facing, scale)
  ctx.rotate(lean)

  const app = r.appearance
  const accessory = professionAccessory(r.profession)
  const legSwing = swing * 5.2
  const armSwing = -swing * 4.4

  // mochila (atrás do corpo)
  if (accessory === 'mochila') {
    ctx.fillStyle = '#2563a6'; rr(ctx, -9.5, -13, 6, 11, 3); ctx.fill()
    ctx.fillStyle = '#f59e0b'; rr(ctx, -9.5, -9, 6, 4, 2); ctx.fill()
  }

  // pernas com sapatos (alternam no andar; parado = juntas)
  ctx.lineCap = 'round'
  for (const side of [-1, 1] as const) {
    const hipX = side * 3.1
    const footX = hipX + (side < 0 ? legSwing : -legSwing)
    const lift = isMoving && !reducedMotion ? Math.max(0, side < 0 ? Math.cos(phase) : -Math.cos(phase)) * 2.6 : 0
    ctx.strokeStyle = app.pantsColor; ctx.lineWidth = 4.6
    ctx.beginPath(); ctx.moveTo(hipX, -3); ctx.lineTo(footX, 5.5 - lift); ctx.stroke()
    ctx.fillStyle = '#3b2f2a'
    ctx.beginPath(); ctx.ellipse(footX + 1.6, 6.4 - lift, 3.4, 1.9, 0, 0, Math.PI * 2); ctx.fill()
  }

  // braço de trás
  ctx.strokeStyle = shade(app.shirtColor, -0.18); ctx.lineWidth = 4.2
  ctx.beginPath(); ctx.moveTo(-5.4, -12.5); ctx.lineTo(-7 + armSwing * 0.8, -4.5); ctx.stroke()
  ctx.fillStyle = app.skinTone
  ctx.beginPath(); ctx.arc(-7 + armSwing * 0.8, -4, 2.3, 0, Math.PI * 2); ctx.fill()

  // tronco arredondado com sombra lateral
  const tg = ctx.createLinearGradient(-7, 0, 7, 0)
  tg.addColorStop(0, shade(app.shirtColor, 0.10)); tg.addColorStop(0.65, app.shirtColor); tg.addColorStop(1, shade(app.shirtColor, -0.16))
  ctx.fillStyle = tg
  rr(ctx, -6.8, -15.5, 13.6, 13.5, 5.5); ctx.fill()
  if (accessory === 'avental') {
    ctx.fillStyle = '#f8f4ea'; rr(ctx, -4.6, -12.5, 9.2, 11, 3); ctx.fill()
    ctx.strokeStyle = 'rgba(120,90,60,0.5)'; ctx.lineWidth = 1; ctx.stroke()
  } else if (accessory === 'bata') {
    ctx.fillStyle = '#f8fafc'; rr(ctx, -5.4, -15, 10.8, 13, 4); ctx.fill()
    ctx.fillStyle = '#c53030'; ctx.fillRect(2.4, -13.4, 3.4, 1.6); ctx.fillRect(3.3, -14.3, 1.6, 3.4)
  } else if (accessory === 'colarinho') {
    ctx.fillStyle = '#1f2937'; rr(ctx, -6.8, -15.5, 13.6, 13.5, 5.5); ctx.fill()
    ctx.fillStyle = '#ffffff'; ctx.fillRect(-1.8, -15.5, 3.6, 3.2)
  }
  if (r.pregnancy) {
    ctx.fillStyle = shade(app.shirtColor, 0.06)
    ctx.beginPath(); ctx.ellipse(2.5, -6, 5.6, 5, 0, 0, Math.PI * 2); ctx.fill()
  }

  // braço da frente (+ acessório na mão); parado, gesticula conforme o que faz
  ctx.strokeStyle = app.shirtColor; ctx.lineWidth = 4.4
  let handX = 7.2 - armSwing * 0.8, handY = -4.5
  if (!isMoving && !reducedMotion) {
    const seedG = (px * 0.37 + py * 0.11) % 6.28
    const wave = Math.sin(timeMs / 380 + seedG)
    if (r.statusIcon === 'socializing') { handX = 9.6; handY = -13.5 + wave * 2.6 } // acena/conversa com a mão
    else if (r.statusIcon === 'working') { handX = 9.2 + wave * 1.6; handY = -7.5 + Math.abs(Math.sin(timeMs / 300 + seedG)) * 3.4 } // martela/mexe
    else if (r.statusIcon === 'eating') { handX = 5.4; handY = -13.8 + Math.max(0, Math.sin(timeMs / 520 + seedG)) * 3.2 } // mão à boca
    else if (r.statusIcon === 'studying') { handX = 6.4; handY = -9.5 + Math.sin(timeMs / 900 + seedG) * 0.8 }
    else if (r.statusIcon === 'praying') { handX = 3.4; handY = -11.5 }
    else if (r.statusIcon === 'fishing') { handX = 10.4; handY = -8.6 + Math.sin(timeMs / 760 + seedG) * 1.8 } // segura a cana
    else if (r.statusIcon === 'in_love') { handX = 8.8; handY = -12.6 + wave * 1.8 }
    else { handX = 7.4 + Math.sin(timeMs / 1500 + seedG) * 1.1; handY = -4.5 + Math.sin(timeMs / 1100 + seedG * 2) * 1.3 } // respiração/gesto ocioso
  }
  ctx.beginPath(); ctx.moveTo(5.4, -12.5); ctx.lineTo(handX, handY); ctx.stroke()
  ctx.fillStyle = app.skinTone
  ctx.beginPath(); ctx.arc(handX, handY + 0.5, 2.4, 0, Math.PI * 2); ctx.fill()
  if (accessory === 'livro') {
    ctx.fillStyle = '#7c3aed'; rr(ctx, handX - 1, handY - 1, 7, 9, 1.5); ctx.fill()
    ctx.fillStyle = '#ffffff'; ctx.fillRect(handX + 1.6, handY + 0.5, 3.4, 1.4)
  } else if (accessory === 'rede') {
    ctx.strokeStyle = 'rgba(160,130,80,0.9)'; ctx.lineWidth = 1.1
    ctx.beginPath(); ctx.arc(handX + 3, handY + 5, 5.5, 0, Math.PI * 2); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(handX - 2, handY + 5); ctx.lineTo(handX + 8, handY + 5); ctx.moveTo(handX + 3, handY); ctx.lineTo(handX + 3, handY + 10); ctx.stroke()
  }
  if (!isMoving && r.statusIcon === 'fishing') { // cana com linha e boia a balançar
    const tipX = handX + 15, tipY = handY - 13 + (reducedMotion ? 0 : Math.sin(timeMs / 760) * 1.8)
    ctx.strokeStyle = '#7a5a41'; ctx.lineWidth = 1.7; ctx.lineCap = 'round'
    ctx.beginPath(); ctx.moveTo(handX - 3, handY + 3); ctx.lineTo(tipX, tipY); ctx.stroke()
    ctx.strokeStyle = 'rgba(226,232,240,0.85)'; ctx.lineWidth = 0.9
    ctx.beginPath(); ctx.moveTo(tipX, tipY); ctx.lineTo(tipX + 1.5, tipY + 15); ctx.stroke()
    ctx.fillStyle = '#dc2626'
    ctx.beginPath(); ctx.arc(tipX + 1.5, tipY + 15.6 + (reducedMotion ? 0 : Math.sin(timeMs / 500) * 1.1), 1.7, 0, Math.PI * 2); ctx.fill()
  }
  if (isElder) { // bengala
    ctx.strokeStyle = '#7a5a41'; ctx.lineWidth = 2
    ctx.beginPath(); ctx.moveTo(handX + 1, handY); ctx.lineTo(handX + 3.4, 7); ctx.stroke()
  }

  // cabeça
  const headY = -21.5
  ctx.fillStyle = app.skinTone
  ctx.beginPath(); ctx.arc(0, headY, 6.4, 0, Math.PI * 2); ctx.fill()
  ctx.fillStyle = 'rgba(0,0,0,0.08)'
  ctx.beginPath(); ctx.arc(2.6, headY + 1, 4.6, -0.6, 1.2); ctx.fill()
  // orelha
  ctx.fillStyle = app.skinTone
  ctx.beginPath(); ctx.arc(-6.2, headY + 0.6, 1.9, 0, Math.PI * 2); ctx.fill()

  // cabelo / lenço / chapéu
  if (app.hairStyle === 'lenco') {
    ctx.fillStyle = '#c53030'
    ctx.beginPath(); ctx.arc(0, headY - 1.4, 6.9, Math.PI * 0.95, Math.PI * 2.05); ctx.fill()
    ctx.beginPath(); ctx.moveTo(5.4, headY - 3); ctx.lineTo(8.6, headY + 4); ctx.lineTo(4.6, headY + 5); ctx.closePath(); ctx.fill()
    ctx.fillStyle = '#ffffff'
    for (const [dx, dy] of [[-3, -4], [1, -6], [4, -3]] as const) { ctx.beginPath(); ctx.arc(dx, headY + dy, 1.1, 0, Math.PI * 2); ctx.fill() }
  } else if (app.hairStyle === 'comprido') {
    ctx.fillStyle = app.hairColor
    ctx.beginPath(); ctx.arc(0, headY - 1.2, 7, Math.PI * 0.9, Math.PI * 2.1); ctx.fill()
    rr(ctx, -7.4, headY - 3, 3.6, 13, 1.8); ctx.fill()
    rr(ctx, 3.8, headY - 3, 3.6, 11, 1.8); ctx.fill()
  } else if (app.hairStyle === 'caracol') {
    ctx.fillStyle = app.hairColor
    for (const [dx, dy, rad] of [[-4.6, -3.4, 3.2], [-1.6, -5.6, 3.6], [1.8, -5.8, 3.6], [4.8, -3.6, 3.2], [0, -3.8, 3.8]] as const) {
      ctx.beginPath(); ctx.arc(dx, headY + dy, rad, 0, Math.PI * 2); ctx.fill()
    }
  } else if (app.hairStyle === 'careca') {
    ctx.fillStyle = app.hairColor
    ctx.beginPath(); ctx.arc(-5.6, headY - 1, 2, 0, Math.PI * 2); ctx.arc(5.6, headY - 1, 2, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,0.35)'
    ctx.beginPath(); ctx.ellipse(-1.8, headY - 4.2, 2.6, 1.5, -0.5, 0, Math.PI * 2); ctx.fill()
  } else {
    ctx.fillStyle = app.hairColor
    ctx.beginPath(); ctx.arc(0, headY - 1.6, 6.7, Math.PI * 1.02, Math.PI * 1.98); ctx.fill()
    rr(ctx, -6.7, headY - 4.4, 13.4, 3.4, 1.7); ctx.fill()
  }
  if (app.hasHat || accessory === 'bone') {
    ctx.fillStyle = accessory === 'bone' ? '#b91c1c' : '#1e3a5f'
    ctx.beginPath(); ctx.arc(0, headY - 3.4, 6.6, Math.PI, Math.PI * 2); ctx.fill()
    ctx.beginPath(); ctx.ellipse(4.6, headY - 3.2, 6.4, 2, 0, 0, Math.PI * 2); ctx.fill()
  }

  // rosto (não quando de costas)
  if (vertical !== -1) {
    const look = vertical === 0 ? 1.6 : 0
    ctx.fillStyle = '#1e293b'
    ctx.beginPath(); ctx.arc(-2.4 + look, headY + 0.4, 1.05, 0, Math.PI * 2); ctx.fill()
    if (vertical !== 0) { ctx.beginPath(); ctx.arc(2.4 + look, headY + 0.4, 1.05, 0, Math.PI * 2); ctx.fill() }
    ctx.strokeStyle = 'rgba(120,60,40,0.75)'; ctx.lineWidth = 1.1; ctx.lineCap = 'round'
    ctx.beginPath()
    if (r.isSick) ctx.arc(look, headY + 4.6, 2, Math.PI * 1.15, Math.PI * 1.85)
    else ctx.arc(look, headY + 2.2, 2.3, Math.PI * 0.15, Math.PI * 0.85)
    ctx.stroke()
    ctx.fillStyle = 'rgba(244,114,182,0.4)'
    ctx.beginPath(); ctx.arc(-4.2 + look, headY + 2.6, 1.7, 0, Math.PI * 2); ctx.fill()
    if (vertical !== 0) { ctx.beginPath(); ctx.arc(4.2, headY + 2.6, 1.7, 0, Math.PI * 2); ctx.fill() }
  } else {
    // nuca: cabelo cobre a parte de trás
    ctx.fillStyle = app.hairStyle === 'lenco' ? '#c53030' : app.hairColor
    ctx.beginPath(); ctx.arc(0, headY - 0.6, 6.5, Math.PI * 0.85, Math.PI * 2.15); ctx.fill()
  }
  ctx.restore()

  if (isPresident) {
    ctx.save()
    ctx.font = '700 8.5px system-ui, sans-serif'; ctx.textAlign = 'center'
    const label = '🏛️ Presidente da Junta'
    const tw = ctx.measureText(label).width + 10
    ctx.fillStyle = 'rgba(47,111,85,0.92)'
    rr(ctx, px - tw / 2, py - (isChild ? 40 : 48) + bob, tw, 13, 6.5); ctx.fill()
    ctx.fillStyle = '#ffffff'; ctx.fillText(label, px, py - (isChild ? 30.5 : 38.5) + bob)
    ctx.restore()
  }
  if (r.statusIcon !== 'none' || r.isSick) {
    const icon: StatusIcon = r.isSick ? 'sick' : r.statusIcon
    const floatY = reducedMotion ? 0 : Math.sin(timeMs / 620 + px) * 1.6
    drawStatusBadge(ctx, px + 11, py - (isChild ? 26 : 34) + bob + floatY, icon)
  }
}

/** Visitante externo como personagem (com mala), não emoji. */
export function drawVisitorSprite(
  ctx: CanvasRenderingContext2D,
  kind: string,
  firstName: string,
  px: number,
  py: number,
  timeMs: number,
  motion?: SpriteMotion,
  isMoving = false,
  reducedMotion = false,
): void {
  const fake = {
    lifeStage: 'adulto', age: 34, profession: '', isSick: false, statusIcon: 'none', pregnancy: null,
    appearance: {
      skinTone: '#e8b48c', hairColor: kind === 'circo' ? '#7c3aed' : '#4a3220',
      shirtColor: kind === 'circo' ? '#e11d48' : '#0e7490', pantsColor: '#334155',
      hairStyle: kind === 'circo' ? 'caracol' : 'curto', hasHat: kind !== 'circo',
    },
  } as unknown as Resident
  drawResidentSprite(ctx, fake, px, py, false, timeMs, isMoving, motion, reducedMotion)
  // mala com rodinhas
  const bob = isMoving && !reducedMotion ? Math.abs(Math.cos(motion?.phase ?? 0)) * -1.4 : 0
  ctx.save(); ctx.translate(px - 13, py + bob)
  ctx.fillStyle = 'rgba(20,35,30,0.28)'
  ctx.beginPath(); ctx.ellipse(0, 7, 6, 2.4, 0, 0, Math.PI * 2); ctx.fill()
  ctx.fillStyle = kind === 'circo' ? '#f59e0b' : '#b45309'
  rr(ctx, -5, -6, 10, 12, 2.5); ctx.fill()
  ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(-5, -2, 10, 2.4)
  ctx.strokeStyle = '#475569'; ctx.lineWidth = 1.6
  ctx.beginPath(); ctx.moveTo(3, -6); ctx.lineTo(9, -13); ctx.stroke()
  ctx.fillStyle = '#1e293b'
  ctx.beginPath(); ctx.arc(-3, 7, 1.8, 0, Math.PI * 2); ctx.arc(3, 7, 1.8, 0, Math.PI * 2); ctx.fill()
  ctx.restore()
  // nome
  ctx.save()
  ctx.font = '600 8.5px system-ui, sans-serif'; ctx.textAlign = 'center'
  const tw = ctx.measureText(firstName).width + 9
  ctx.fillStyle = 'rgba(255,252,245,0.88)'
  rr(ctx, px - tw / 2, py + 10, tw, 12, 6); ctx.fill()
  ctx.fillStyle = '#7c4a12'; ctx.fillText(firstName, px, py + 19)
  ctx.restore()
}

const ICON_EMOJI: Record<StatusIcon, string> = {
  none: '', sleeping: '💤', working: '💼', sick: '🤒', in_love: '❤️', eating: '🥖',
  socializing: '💬', grieving: '🕊️', fishing: '🎣', studying: '📚', praying: '🙏', traveling: '🚌',
}

function drawStatusBadge(ctx: CanvasRenderingContext2D, x: number, y: number, icon: StatusIcon): void {
  const symbol = ICON_EMOJI[icon]
  if (!symbol) return
  ctx.save()
  ctx.font = '10px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.fillStyle = 'rgba(255,252,246,0.95)'
  ctx.beginPath(); ctx.arc(x, y, 7.5, 0, Math.PI * 2); ctx.fill()
  ctx.strokeStyle = 'rgba(30,58,95,0.28)'; ctx.lineWidth = 1; ctx.stroke()
  ctx.fillText(symbol, x, y + 0.5)
  ctx.restore()
}

/** Árvore variada por semente: pinheiro marítimo, oliveira ou árvore de folha (outono dourado). */
export function drawTree(ctx: CanvasRenderingContext2D, x: number, y: number, seed = 0, season = 'primavera', timeMs = 0, reducedMotion = false, wind = 0.45): void {
  // copa a balançar com rajadas: amplitude cresce com o vento real
  const sway = reducedMotion ? 0
    : Math.sin(timeMs / 1600 + seed * 1.7) * (0.45 + Math.pow(Math.min(wind, 1.3), 1.6) * 1.9) + Math.sin(timeMs / 650 + seed * 3.1) * wind * 0.35 + wind * 0.7
  const s = 0.85 + ((seed * 37) % 40) / 100
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s)
  ctx.fillStyle = 'rgba(20,40,30,0.24)'
  ctx.beginPath(); ctx.ellipse(3, 4, 13, 4.2, 0, 0, Math.PI * 2); ctx.fill()
  const kind = seed % 3
  if (kind === 0) {
    // pinheiro marítimo: tronco inclinado e copa em guarda-chuva
    ctx.strokeStyle = '#6b4a33'; ctx.lineWidth = 4.6; ctx.lineCap = 'round'
    ctx.beginPath(); ctx.moveTo(0, 3); ctx.quadraticCurveTo(2, -12, 5 + sway, -22); ctx.stroke()
    const greens = season === 'inverno' ? ['#2c5240', '#38654e', '#477a5e'] : ['#2d5a43', '#3b7355', '#57965f']
    for (const [dx, dy, rx, ry, c] of [[-7, -25, 13, 6.5, greens[0]], [8, -26, 13, 6.5, greens[0]], [0, -31, 16, 7.5, greens[1]], [-3, -35, 11, 5.5, greens[2]]] as const) {
      ctx.fillStyle = c
      ctx.beginPath(); ctx.ellipse(dx + sway, dy, rx, ry, 0, 0, Math.PI * 2); ctx.fill()
    }
  } else if (kind === 1) {
    // oliveira / árvore redonda
    ctx.strokeStyle = '#7a5c42'; ctx.lineWidth = 5; ctx.lineCap = 'round'
    ctx.beginPath(); ctx.moveTo(0, 3); ctx.lineTo(sway * 0.4, -13); ctx.stroke()
    ctx.lineWidth = 3
    ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(-7 + sway, -16); ctx.moveTo(0, -9); ctx.lineTo(7 + sway, -17); ctx.stroke()
    const cols = season === 'outono' ? ['#c97b2d', '#e09a3e', '#edb45e'] : season === 'inverno' ? ['#5d7a5a', '#6d8a68', '#7f9a78'] : ['#3f7a4e', '#57965f', '#74b57c']
    for (const [dx, dy, rad, c] of [[-9, -19, 10, cols[0]], [9, -20, 10.5, cols[0]], [0, -27, 13, cols[1]], [-4, -31, 8.5, cols[2]]] as const) {
      ctx.fillStyle = c
      ctx.beginPath(); ctx.arc(dx + sway, dy, rad, 0, Math.PI * 2); ctx.fill()
    }
    if (season === 'primavera') {
      ctx.fillStyle = 'rgba(249,168,212,0.85)'
      for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.arc(-10 + ((i * 29 + seed * 7) % 21) + sway, -32 + ((i * 17) % 15), 1.9, 0, Math.PI * 2); ctx.fill() }
    }
  } else {
    // cipreste / pinheiro alto
    ctx.fillStyle = '#5c4033'; ctx.fillRect(-2.2, -6, 4.4, 9)
    const cols = ['#284b36', '#35634a', '#477a5e']
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = cols[i]
      const wdt = 17 - i * 4.5, yy = -12 - i * 10
      ctx.beginPath()
      ctx.moveTo(-wdt / 2 + sway * (i * 0.4), yy); ctx.lineTo(wdt / 2 + sway * (i * 0.4), yy); ctx.lineTo(sway * (i * 0.4 + 0.5), yy - 13)
      ctx.closePath(); ctx.fill()
    }
  }
  ctx.restore()
}

export function drawPineTree(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  drawTree(ctx, x, y, 0)
}

/**
 * Comboio regional a passar/parar na estação. `x` é o centro, `baseY` a linha
 * dos carris; viaja para oeste (frente à esquerda).
 */
export function drawTrain(ctx: CanvasRenderingContext2D, x: number, baseY: number, timeMs: number, moving: boolean, lightsOn: boolean, doorsOpen = false): void {
  const carW = 74, carH = 27, gap = 5
  const totalW = carW * 3 + gap * 2
  const startX = x - totalW / 2
  const topY = baseY - carH - 6
  ctx.save()
  // sombra sobre o balastro
  ctx.fillStyle = 'rgba(25,35,40,0.32)'
  ctx.beginPath(); ctx.ellipse(x, baseY + 2, totalW / 2, 5, 0, 0, Math.PI * 2); ctx.fill()
  for (let car = 0; car < 3; car++) {
    const cx0 = startX + car * (carW + gap)
    const isFront = car === 0
    // caixa com gradiente e faixa CP
    const g = ctx.createLinearGradient(0, topY, 0, topY + carH)
    g.addColorStop(0, '#e8edf2'); g.addColorStop(0.55, '#c9d4de'); g.addColorStop(1, '#9fb2c2')
    ctx.fillStyle = g
    rr(ctx, cx0, topY, carW, carH, isFront ? 9 : 5); ctx.fill()
    ctx.fillStyle = '#1d6f4e'; ctx.fillRect(cx0 + 2, topY + carH - 9, carW - 4, 5)
    ctx.fillStyle = '#e8c33c'; ctx.fillRect(cx0 + 2, topY + carH - 12, carW - 4, 2.4)
    // tejadilho e pantógrafo
    ctx.fillStyle = '#5b6b7a'; rr(ctx, cx0 + 6, topY - 3.4, carW - 12, 4.6, 2); ctx.fill()
    if (car === 1) {
      ctx.strokeStyle = '#3c4a57'; ctx.lineWidth = 1.8
      const px0 = cx0 + carW / 2
      ctx.beginPath()
      ctx.moveTo(px0 - 9, topY - 3); ctx.lineTo(px0, topY - 11); ctx.lineTo(px0 + 9, topY - 3)
      ctx.moveTo(px0 - 7, topY - 11.6); ctx.lineTo(px0 + 7, topY - 11.6)
      ctx.stroke()
    }
    // janelas (acesas à noite) e porta
    for (let i = 0; i < 4; i++) {
      const wx = cx0 + 8 + i * 15
      ctx.fillStyle = lightsOn ? '#ffd97a' : '#7fb2cc'
      rr(ctx, wx, topY + 6, 11, 9, 2); ctx.fill()
      ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(wx + 1.5, topY + 7, 3.4, 7)
    }
    if (doorsOpen) {
      ctx.fillStyle = '#ffe9a8'; rr(ctx, cx0 + carW - 12, topY + 4, 10, carH - 6, 2); ctx.fill()
      ctx.fillStyle = 'rgba(255,220,140,0.35)'
      ctx.beginPath(); ctx.ellipse(cx0 + carW - 7, baseY + 1, 11, 3.2, 0, 0, Math.PI * 2); ctx.fill()
    } else {
      ctx.fillStyle = '#8fa5b8'; rr(ctx, cx0 + carW - 11, topY + 5, 8, carH - 8, 2); ctx.fill()
    }
    // bogies/rodas
    ctx.fillStyle = '#2c3540'
    for (const bx of [cx0 + 10, cx0 + carW - 18]) {
      rr(ctx, bx, baseY - 7, 15, 6, 2); ctx.fill()
      ctx.beginPath(); ctx.arc(bx + 4, baseY - 1.6, 3, 0, Math.PI * 2); ctx.arc(bx + 11, baseY - 1.6, 3, 0, Math.PI * 2); ctx.fill()
    }
    if (isFront) {
      // cabine, para-brisas e farol
      ctx.fillStyle = '#33475c'; rr(ctx, cx0 + 1.5, topY + 4, 13, 12, 4); ctx.fill()
      ctx.fillStyle = lightsOn ? '#fff3b0' : '#e2e8f0'
      ctx.beginPath(); ctx.arc(cx0 + 4.5, topY + carH - 7, 3.1, 0, Math.PI * 2); ctx.fill()
      if (lightsOn || moving) {
        const flicker = 0.85 + Math.sin(timeMs / 160) * 0.15
        const beam = ctx.createRadialGradient(cx0 + 2, topY + carH - 7, 2, cx0 + 2, topY + carH - 7, 30)
        beam.addColorStop(0, `rgba(255,240,170,${0.5 * flicker})`); beam.addColorStop(1, 'rgba(255,240,170,0)')
        ctx.fillStyle = beam
        ctx.beginPath(); ctx.arc(cx0 + 2, topY + carH - 7, 30, 0, Math.PI * 2); ctx.fill()
      }
    }
  }
  ctx.restore()
}

/** Candeeiro com poste curvo e halo quente à noite. */
export function drawStreetLamp(ctx: CanvasRenderingContext2D, x: number, y: number, lightsOn: boolean, timeMs = 0, reducedMotion = false): void {
  if (lightsOn) {
    const flicker = reducedMotion ? 1 : 0.94 + Math.sin(timeMs / 340 + x) * 0.06
    const grad = ctx.createRadialGradient(x, y - 24, 2, x, y - 24, 52 * flicker)
    grad.addColorStop(0, 'rgba(255,224,130,0.50)')
    grad.addColorStop(0.5, 'rgba(255,205,110,0.18)')
    grad.addColorStop(1, 'rgba(255,205,110,0)')
    ctx.fillStyle = grad
    ctx.beginPath(); ctx.arc(x, y - 24, 52 * flicker, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = 'rgba(255,220,150,0.20)'
    ctx.beginPath(); ctx.ellipse(x, y + 2, 20, 6, 0, 0, Math.PI * 2); ctx.fill()
  }
  ctx.strokeStyle = '#2f3e4d'; ctx.lineWidth = 2.6; ctx.lineCap = 'round'
  ctx.beginPath(); ctx.moveTo(x, y + 2); ctx.lineTo(x, y - 20); ctx.quadraticCurveTo(x, y - 26, x + 6, y - 26); ctx.stroke()
  ctx.fillStyle = '#2f3e4d'; rr(ctx, x + 1.5, y - 29, 9, 6, 3); ctx.fill()
  ctx.fillStyle = lightsOn ? '#ffe484' : '#cbd5e1'
  ctx.beginPath(); ctx.arc(x + 6, y - 24.5, 2.8, 0, Math.PI * 2); ctx.fill()
  ctx.fillStyle = '#2f3e4d'; ctx.beginPath(); ctx.ellipse(x, y + 2.5, 4.4, 2, 0, 0, Math.PI * 2); ctx.fill()
}
