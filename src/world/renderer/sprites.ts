// Sprites pixel-art desenhados 100% por código (offscreen canvases)
// Estética costeira portuguesa: cal branca, azulejo azul, telha terracota e pinheiros marítimos.

import type { Location, Resident, StatusIcon } from '../../types/simulation'

/** Cria um offscreen canvas pixel-art */
function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingEnabled = false
  return { canvas, ctx }
}

const buildingCache = new Map<string, HTMLCanvasElement>()

/** Devolve o sprite pixel-art em cache para um edifício */
export function getBuildingSprite(loc: Location, tileSize: number, lightsOn: boolean): HTMLCanvasElement {
  const key = `${loc.id}_${loc.w}x${loc.h}_${loc.facadeColor}_${loc.accentColor}_${tileSize}_${lightsOn ? 'L' : 'D'}`
  const cached = buildingCache.get(key)
  if (cached) return cached

  const w = loc.w * tileSize
  const h = loc.h * tileSize
  const { canvas, ctx } = makeCanvas(w, h)
  const facade = loc.facadeColor ?? '#f6f1e7'
  const accent = loc.accentColor ?? '#2563a6'
  const winColor = lightsOn ? '#ffd97a' : '#4a6b82'

  // Sombra suave no chão
  ctx.fillStyle = 'rgba(20, 32, 42, 0.22)'
  ctx.fillRect(3, h - 7, w - 4, 7)

  if (loc.type === 'igreja') {
    // Corpo branco da igreja matriz
    ctx.fillStyle = facade
    ctx.fillRect(4, Math.floor(h * 0.34), w - 8, Math.floor(h * 0.62))
    // Barra de azulejo azul típica de Gaia
    ctx.fillStyle = '#22558f'
    ctx.fillRect(4, h - 18, w - 8, 14)
    ctx.fillStyle = '#d9e8f5'
    for (let px = 6; px < w - 8; px += 8) {
      ctx.fillRect(px, h - 16, 4, 4)
    }
    // Telhado triangular terracota
    ctx.fillStyle = '#b4532a'
    ctx.fillRect(2, Math.floor(h * 0.26), w - 4, 12)
    ctx.fillStyle = '#923f1e'
    ctx.fillRect(2, Math.floor(h * 0.32), w - 4, 4)
    // Torre sineira central
    const tw = Math.floor(w * 0.34)
    const tx = Math.floor((w - tw) / 2)
    ctx.fillStyle = '#fcfaf6'
    ctx.fillRect(tx, 6, tw, Math.floor(h * 0.45))
    ctx.fillStyle = '#22558f'
    ctx.fillRect(tx, 6, tw, 5)
    // Sino
    ctx.fillStyle = '#c4962c'
    ctx.fillRect(tx + Math.floor(tw / 2) - 4, 16, 8, 9)
    // Cruz
    ctx.fillStyle = '#475569'
    ctx.fillRect(Math.floor(w / 2) - 1, 0, 2, 8)
    ctx.fillRect(Math.floor(w / 2) - 4, 2, 8, 2)
    // Porta em arco
    ctx.fillStyle = '#5c3b28'
    ctx.fillRect(Math.floor(w / 2) - 7, h - 22, 14, 18)
    // Rosácea
    ctx.fillStyle = winColor
    ctx.fillRect(Math.floor(w / 2) - 5, Math.floor(h * 0.48), 10, 10)
    buildingCache.set(key, canvas)
    return canvas
  }

  if (loc.type === 'pesca') {
    // Abrigo do Zé Manel + barco no areal
    ctx.fillStyle = '#6d4c3d'
    ctx.fillRect(6, Math.floor(h * 0.3), w - 18, Math.floor(h * 0.46))
    ctx.fillStyle = '#2b5f8f'
    ctx.fillRect(4, Math.floor(h * 0.24), w - 14, 9)
    // Barco pintado em azul/vermelho (estilo barco de Valadares)
    ctx.fillStyle = '#c0392b'
    ctx.fillRect(10, h - 22, w - 26, 12)
    ctx.fillStyle = '#f8fafc'
    ctx.fillRect(10, h - 25, w - 26, 4)
    ctx.fillStyle = '#1e3a5f'
    ctx.fillRect(14, h - 18, w - 34, 4)
    // Redes de pesca
    ctx.fillStyle = '#b9935a'
    ctx.fillRect(w - 18, Math.floor(h * 0.48), 12, 16)
    buildingCache.set(key, canvas)
    return canvas
  }

  if (loc.type === 'paragem_autocarro') {
    // Abrigo metálico verde/azul da linha para Gaia
    ctx.fillStyle = '#2e4756'
    ctx.fillRect(6, 10, w - 12, 6)
    ctx.fillStyle = '#47687d'
    ctx.fillRect(8, 16, 4, h - 24)
    ctx.fillRect(w - 12, 16, 4, h - 24)
    // Vidro traseiro
    ctx.fillStyle = lightsOn ? '#ffe7a3' : '#b7d5e5'
    ctx.fillRect(12, 16, w - 24, h - 26)
    // Poste de sinalização
    ctx.fillStyle = '#f59e0b'
    ctx.fillRect(w - 10, 4, 8, 8)
    buildingCache.set(key, canvas)
    return canvas
  }

  if (loc.type === 'cemiterio') {
    // Muro branco com gradeamento e ciprestes
    ctx.fillStyle = '#e2e8e0'
    ctx.fillRect(4, 12, w - 8, h - 16)
    ctx.fillStyle = '#9aa899'
    ctx.fillRect(4, 10, w - 8, 4)
    ctx.fillRect(4, h - 8, w - 8, 4)
    // Cruzes / lápides subtis
    ctx.fillStyle = '#cbd5d0'
    for (let gx = 16; gx < w - 14; gx += 22) {
      for (let gy = 26; gy < h - 16; gy += 22) {
        ctx.fillRect(gx, gy, 8, 10)
        ctx.fillStyle = '#64748b'
        ctx.fillRect(gx + 3, gy - 4, 2, 5)
        ctx.fillStyle = '#cbd5d0'
      }
    }
    // Ciprestes
    ctx.fillStyle = '#284b36'
    ctx.fillRect(10, 14, 7, 18)
    ctx.fillRect(w - 18, 14, 7, 18)
    buildingCache.set(key, canvas)
    return canvas
  }

  // Edifício padrão português (casas, café, padaria, mercado, escola, saúde, gráfica)
  const roofH = Math.floor(h * 0.36)
  // Corpo caiado
  ctx.fillStyle = facade
  ctx.fillRect(3, roofH, w - 6, h - roofH - 4)

  // Rodapé de azulejo/pedra
  ctx.fillStyle = accent
  ctx.fillRect(3, h - 14, w - 6, 10)

  // Telhado terracota às fiadas
  const roofBase = loc.type === 'oficina_grafica' ? '#4a5568' : loc.type === 'centro_saude' ? '#2b7a78' : '#b8542f'
  const roofShade = loc.type === 'oficina_grafica' ? '#2d3748' : loc.type === 'centro_saude' ? '#1f5a59' : '#963f20'
  ctx.fillStyle = roofBase
  ctx.fillRect(1, 5, w - 2, roofH - 2)
  ctx.fillStyle = roofShade
  for (let ry = 10; ry < roofH; ry += 6) {
    ctx.fillRect(2, ry, w - 4, 2)
  }
  ctx.fillStyle = '#d47448'
  ctx.fillRect(6, 4, w - 12, 3)

  // Pormenores específicos de cada negócio
  if (loc.type === 'cafe') {
    // Toldo às riscas azuis e brancas
    for (let ax = 6; ax < w - 6; ax += 8) {
      ctx.fillStyle = ((ax / 8) % 2 === 0) ? '#2563a6' : '#ffffff'
      ctx.fillRect(ax, roofH + 2, 8, 9)
    }
  } else if (loc.type === 'padaria') {
    // Chaminé com fumo quente
    ctx.fillStyle = '#8b5e3c'
    ctx.fillRect(w - 16, 0, 8, 12)
    ctx.fillStyle = '#d98a2b'
    ctx.fillRect(6, roofH + 2, w - 12, 6)
  } else if (loc.type === 'centro_saude') {
    // Cruz vermelha discreta
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(Math.floor(w / 2) - 8, 9, 16, 16)
    ctx.fillStyle = '#c53030'
    ctx.fillRect(Math.floor(w / 2) - 2, 11, 4, 12)
    ctx.fillRect(Math.floor(w / 2) - 6, 15, 12, 4)
  } else if (loc.type === 'mercado') {
    // Toldo verde de feira
    for (let ax = 6; ax < w - 6; ax += 8) {
      ctx.fillStyle = ((ax / 8) % 2 === 0) ? '#2f6f55' : '#f4e8c1'
      ctx.fillRect(ax, roofH + 2, 8, 8)
    }
  }

  // Porta central
  const doorX = Math.floor(w / 2) - 6
  ctx.fillStyle = '#5c3b28'
  ctx.fillRect(doorX, h - 22, 12, 18)
  ctx.fillStyle = '#e2c07d'
  ctx.fillRect(doorX + 9, h - 13, 2, 2)

  // Janelas iluminadas à noite
  const winY = roofH + 14
  if (w >= 72) {
    drawWindow(ctx, 11, winY, 12, 11, winColor, accent)
    drawWindow(ctx, w - 23, winY, 12, 11, winColor, accent)
  }
  if (w >= 100) {
    drawWindow(ctx, Math.floor(w / 2) - 6, winY - 2, 12, 9, winColor, accent)
  }

  buildingCache.set(key, canvas)
  return canvas
}

function drawWindow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  frame: string
): void {
  ctx.fillStyle = frame
  ctx.fillRect(x - 1, y - 1, w + 2, h + 2)
  ctx.fillStyle = fill
  ctx.fillRect(x, y, w, h)
  ctx.fillStyle = 'rgba(255,255,255,0.4)'
  ctx.fillRect(x + 1, y + 1, 3, h - 3)
  ctx.fillStyle = '#334155'
  ctx.fillRect(x + Math.floor(w / 2), y, 1, h)
  ctx.fillRect(x, y + Math.floor(h / 2), w, 1)
}

/** Desenha um residente em estilo pixel-art compacto com sombra e distinção por idade */
export function drawResidentSprite(
  ctx: CanvasRenderingContext2D,
  r: Resident,
  px: number,
  py: number,
  isSelected: boolean,
  timeMs: number,
  isMoving: boolean
): void {
  const isChild = r.lifeStage === 'crianca' || r.lifeStage === 'bebe'
  const scale = isChild ? 0.8 : 1.0
  const bob = isMoving ? Math.sin(timeMs / 95) * 1.8 : Math.sin(timeMs / 700 + px) * 0.4

  ctx.save()
  ctx.translate(Math.round(px), Math.round(py + bob))
  ctx.scale(scale, scale)

  // Halo se selecionado
  if (isSelected) {
    ctx.strokeStyle = '#f59e0b'
    ctx.lineWidth = 2.2
    ctx.beginPath()
    ctx.ellipse(0, 6, 11, 5, 0, 0, Math.PI * 2)
    ctx.stroke()
  }

  // Sombra
  ctx.fillStyle = 'rgba(15, 23, 42, 0.28)'
  ctx.fillRect(-5, 4, 10, 3)

  // Pernas
  ctx.fillStyle = r.appearance.pantsColor
  const legOffset = isMoving ? Math.round(Math.sin(timeMs / 95)) : 0
  ctx.fillRect(-4, -2 + legOffset, 3, 7)
  ctx.fillRect(1, -2 - legOffset, 3, 7)

  // Tronco / Camisola
  ctx.fillStyle = r.appearance.shirtColor
  ctx.fillRect(-5, -10, 10, 9)
  // Pequeno detalhe de sombra lateral
  ctx.fillStyle = 'rgba(0,0,0,0.14)'
  ctx.fillRect(3, -10, 2, 9)

  // Cabeça
  ctx.fillStyle = r.appearance.skinTone
  ctx.fillRect(-4, -17, 8, 7)

  // Cabelo / Lenço / Chapéu de pescador
  ctx.fillStyle = r.appearance.hairColor
  if (r.appearance.hairStyle === 'lenco') {
    ctx.fillStyle = '#c53030'
    ctx.fillRect(-5, -18, 10, 4)
    ctx.fillRect(3, -15, 2, 5)
  } else if (r.appearance.hairStyle === 'comprido') {
    ctx.fillRect(-5, -18, 10, 4)
    ctx.fillRect(-5, -15, 2, 6)
    ctx.fillRect(3, -15, 2, 6)
  } else if (r.appearance.hairStyle === 'careca') {
    ctx.fillRect(-4, -16, 1, 3)
    ctx.fillRect(3, -16, 1, 3)
  } else {
    ctx.fillRect(-4, -19, 8, 3)
  }

  if (r.appearance.hasHat) {
    ctx.fillStyle = '#1e3a5f'
    ctx.fillRect(-5, -20, 10, 3)
    ctx.fillStyle = '#0f2540'
    ctx.fillRect(-6, -18, 12, 1)
  }

  // Olhos
  ctx.fillStyle = '#1e293b'
  ctx.fillRect(-2, -14, 1, 2)
  ctx.fillRect(1, -14, 1, 2)

  ctx.restore()

  // Ícone de estado flutuante acima da cabeça
  if (r.statusIcon !== 'none' || r.isSick) {
    const icon: StatusIcon = r.isSick ? 'sick' : r.statusIcon
    drawStatusBadge(ctx, px, py - (isChild ? 22 : 27) + bob, icon)
  }
}

const ICON_EMOJI: Record<StatusIcon, string> = {
  none: '',
  sleeping: '💤',
  working: '💼',
  sick: '🤒',
  in_love: '❤️',
  eating: '🥖',
  socializing: '💬',
  grieving: '🕊️',
  fishing: '🎣',
  studying: '📚',
  praying: '🙏',
  traveling: '🚌',
}

function drawStatusBadge(ctx: CanvasRenderingContext2D, x: number, y: number, icon: StatusIcon): void {
  const symbol = ICON_EMOJI[icon]
  if (!symbol) return
  ctx.save()
  ctx.font = '10px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = 'rgba(255, 252, 246, 0.92)'
  ctx.beginPath()
  ctx.arc(x, y, 7, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(30, 58, 95, 0.25)'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillText(symbol, x, y + 0.5)
  ctx.restore()
}

/** Desenha um pinheiro costeiro estilizado */
export function drawPineTree(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.fillStyle = 'rgba(15, 23, 42, 0.16)'
  ctx.fillRect(x - 6, y + 2, 12, 4)
  ctx.fillStyle = '#5c4033'
  ctx.fillRect(x - 2, y - 5, 4, 8)
  ctx.fillStyle = '#2d5a43'
  ctx.fillRect(x - 8, y - 14, 16, 10)
  ctx.fillStyle = '#3b7355'
  ctx.fillRect(x - 6, y - 20, 12, 8)
  ctx.fillStyle = '#4e8d68'
  ctx.fillRect(x - 4, y - 24, 8, 5)
}

/** Desenha um candeeiro de rua com halo luminoso à noite */
export function drawStreetLamp(ctx: CanvasRenderingContext2D, x: number, y: number, lightsOn: boolean): void {
  if (lightsOn) {
    const grad = ctx.createRadialGradient(x, y - 16, 2, x, y - 16, 40)
    grad.addColorStop(0, 'rgba(255, 224, 130, 0.45)')
    grad.addColorStop(1, 'rgba(255, 224, 130, 0)')
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.arc(x, y - 16, 40, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.fillStyle = '#334155'
  ctx.fillRect(x - 1, y - 16, 2, 16)
  ctx.fillStyle = lightsOn ? '#ffe484' : '#cbd5e1'
  ctx.fillRect(x - 2, y - 19, 4, 4)
}
