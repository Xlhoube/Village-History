// Veículos visíveis: autocarro para Gaia, barco de passageiros e reforço do
// comboio. Linhas do tempo puras (testáveis) + desenho canvas. A simulação
// não espera pelas animações; são a camada visual de chegadas/partidas.

export interface VehiclePhase {
  /** deslocamento em px face ao ponto de paragem (0 = parado a embarcar) */
  offset: number
  phase: 'entrar' | 'parado' | 'partir'
  /** 0..1 do embarque durante a paragem (0 fora dela) */
  boarding: number
  doorsOpen: boolean
}

export const VEHICLE_ENTER = 2.6
export const VEHICLE_DWELL = 3.4
export const VEHICLE_LEAVE = 2.6
export const VEHICLE_TOTAL = VEHICLE_ENTER + VEHICLE_DWELL + VEHICLE_LEAVE

/**
 * Linha do tempo genérica: entra de `fromOffset`, pára (portas abertas,
 * embarque) e parte para `toOffset`. Null fora da janela.
 */
export function vehiclePhaseAt(
  elapsedSec: number,
  fromOffset: number,
  toOffset: number,
): VehiclePhase | null {
  if (elapsedSec < 0 || elapsedSec > VEHICLE_TOTAL) return null
  if (elapsedSec < VEHICLE_ENTER) {
    const t = elapsedSec / VEHICLE_ENTER
    const ease = 1 - Math.pow(1 - t, 3)
    return { offset: fromOffset * (1 - ease), phase: 'entrar', boarding: 0, doorsOpen: false }
  }
  if (elapsedSec < VEHICLE_ENTER + VEHICLE_DWELL) {
    const boarding = (elapsedSec - VEHICLE_ENTER) / VEHICLE_DWELL
    return { offset: 0, phase: 'parado', boarding, doorsOpen: true }
  }
  const t = (elapsedSec - VEHICLE_ENTER - VEHICLE_DWELL) / VEHICLE_LEAVE
  return { offset: toOffset * t * t, phase: 'partir', boarding: 1, doorsOpen: false }
}

/** Autocarro: entra de oeste, pára na paragem, parte para este (Gaia). */
export const busPhaseAt = (s: number) => vehiclePhaseAt(s, -340, 380)
/** Barco: vem do mar (oeste), atraca no cais, volta ao mar. */
export const boatPhaseAt = (s: number) => vehiclePhaseAt(s, -300, -340)
/** Comboio reforçado: mesma janela, portas abertas na paragem. */
export const trainPhaseAt = (s: number) => vehiclePhaseAt(s, 320, -360)

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r)
}

/** Autocarro para Gaia, vista lateral, frente para este (direita). */
export function drawBus(
  ctx: CanvasRenderingContext2D, x: number, baseY: number,
  timeMs: number, phase: VehiclePhase, lightsOn: boolean,
): void {
  const w = 86, h = 34, top = baseY - h - 7
  const moving = phase.phase !== 'parado'
  const bob = moving ? Math.sin(timeMs / 90) * 0.7 : 0
  ctx.save(); ctx.translate(0, bob)
  ctx.fillStyle = 'rgba(25,35,40,0.30)'
  ctx.beginPath(); ctx.ellipse(x, baseY + 2, w / 2, 5, 0, 0, Math.PI * 2); ctx.fill()
  // caixa
  const g = ctx.createLinearGradient(0, top, 0, top + h)
  g.addColorStop(0, '#f4f7f5'); g.addColorStop(0.6, '#dbe7df'); g.addColorStop(1, '#b9cdc0')
  ctx.fillStyle = g; rr(ctx, x - w / 2, top, w, h, 8); ctx.fill()
  ctx.fillStyle = '#1d6f4e'; ctx.fillRect(x - w / 2 + 2, top + h - 10, w - 4, 6)
  ctx.fillStyle = '#e8c33c'; ctx.fillRect(x - w / 2 + 2, top + h - 13, w - 4, 2.6)
  // destino
  ctx.fillStyle = '#22303c'; rr(ctx, x + w / 2 - 34, top + 3, 30, 9, 2); ctx.fill()
  ctx.fillStyle = '#ffd97a'; ctx.font = '700 7px system-ui, sans-serif'; ctx.textAlign = 'center'
  ctx.fillText('GAIA', x + w / 2 - 19, top + 10)
  // janelas com passageiros
  for (let i = 0; i < 5; i++) {
    const wx = x - w / 2 + 7 + i * 13.5
    ctx.fillStyle = lightsOn ? '#ffd97a' : '#8fc3d9'; rr(ctx, wx, top + 6, 11, 11, 2); ctx.fill()
    if (i % 2 === 0) { ctx.fillStyle = 'rgba(60,45,35,0.75)'; ctx.beginPath(); ctx.arc(wx + 5.5, top + 13, 3.2, 0, Math.PI * 2); ctx.fill() }
  }
  // para-brisas e farol
  ctx.fillStyle = '#33475c'; rr(ctx, x + w / 2 - 12, top + 13, 10, 13, 3); ctx.fill()
  ctx.fillStyle = lightsOn ? '#fff3b0' : '#e2e8f0'
  ctx.beginPath(); ctx.arc(x + w / 2 - 3, top + h - 7, 3, 0, Math.PI * 2); ctx.fill()
  // porta (abre na paragem: folha recolhida + luz interior)
  const doorX = x + 12
  if (phase.doorsOpen) {
    ctx.fillStyle = '#ffe9a8'; rr(ctx, doorX, top + 5, 13, h - 7, 2); ctx.fill()
    ctx.fillStyle = '#9db8a8'; rr(ctx, doorX + 10, top + 5, 3.4, h - 7, 1.5); ctx.fill()
    ctx.fillStyle = 'rgba(255,220,140,0.35)'
    ctx.beginPath(); ctx.ellipse(doorX + 6, baseY + 1, 13, 3.6, 0, 0, Math.PI * 2); ctx.fill()
  } else {
    ctx.fillStyle = 'rgba(120,150,135,0.55)'; rr(ctx, doorX, top + 5, 13, h - 7, 2); ctx.fill()
    ctx.strokeStyle = 'rgba(70,95,80,0.7)'; ctx.lineWidth = 1
    ctx.beginPath(); ctx.moveTo(doorX + 6.5, top + 5); ctx.lineTo(doorX + 6.5, top + h - 2); ctx.stroke()
  }
  // rodas a girar
  for (const wx of [x - w / 2 + 16, x + w / 2 - 17]) {
    ctx.fillStyle = '#232a31'; ctx.beginPath(); ctx.arc(wx, baseY - 4, 7, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#aeb9c2'; ctx.beginPath(); ctx.arc(wx, baseY - 4, 3.2, 0, Math.PI * 2); ctx.fill()
    if (moving) {
      const a = timeMs / 70
      ctx.strokeStyle = '#5b6b7a'; ctx.lineWidth = 1.6
      ctx.beginPath(); ctx.moveTo(wx - Math.cos(a) * 3, baseY - 4 - Math.sin(a) * 3)
      ctx.lineTo(wx + Math.cos(a) * 3, baseY - 4 + Math.sin(a) * 3); ctx.stroke()
    }
  }
  ctx.restore()
}

/** Barco de passageiros a atracar no cais, proa para este. */
export function drawFerry(
  ctx: CanvasRenderingContext2D, x: number, waterY: number,
  timeMs: number, phase: VehiclePhase, lightsOn: boolean, reducedMotion = false,
): void {
  const t = reducedMotion ? 0 : timeMs
  const bob = Math.sin(t / 850) * 2
  const moving = phase.phase !== 'parado'
  ctx.save(); ctx.translate(x, waterY + bob); ctx.rotate(Math.sin(t / 1200) * 0.03)
  // esteira
  ctx.fillStyle = 'rgba(255,255,255,0.38)'
  ctx.beginPath(); ctx.ellipse(-8, 12, moving ? 62 : 44, 5, 0, 0, Math.PI * 2); ctx.fill()
  ctx.fillStyle = 'rgba(255,255,255,0.20)'
  ctx.beginPath(); ctx.ellipse(-14, 15, moving ? 80 : 56, 6, 0, 0, Math.PI * 2); ctx.fill()
  // casco
  ctx.fillStyle = '#1d5f8a'
  ctx.beginPath(); ctx.moveTo(-46, -2); ctx.lineTo(38, -2); ctx.lineTo(52, 4); ctx.lineTo(34, 12); ctx.lineTo(-34, 12); ctx.closePath(); ctx.fill()
  ctx.fillStyle = '#f8fafc'; ctx.fillRect(-46, -6, 92, 4.4)
  ctx.fillStyle = '#e11d48'; ctx.fillRect(-46, 7, 84, 3)
  // cabine e janelas com passageiros
  ctx.fillStyle = '#f3ede0'; rr(ctx, -32, -24, 58, 19, 4); ctx.fill()
  ctx.fillStyle = '#7a4a21'; rr(ctx, -35, -28, 64, 5, 2.4); ctx.fill()
  for (let i = 0; i < 5; i++) {
    const wx = -27 + i * 11.5
    ctx.fillStyle = lightsOn ? '#ffd97a' : '#8fc3d9'; rr(ctx, wx, -20, 9, 10, 2); ctx.fill()
    if (i % 2 === 1) { ctx.fillStyle = 'rgba(60,45,35,0.75)'; ctx.beginPath(); ctx.arc(wx + 4.5, -13, 2.8, 0, Math.PI * 2); ctx.fill() }
  }
  // porta de embarque a este
  if (phase.doorsOpen) {
    ctx.fillStyle = '#ffe9a8'; rr(ctx, 28, -22, 11, 20, 2); ctx.fill()
    ctx.strokeStyle = '#8a6b45'; ctx.lineWidth = 2.4
    ctx.beginPath(); ctx.moveTo(39, -4); ctx.lineTo(56, 2); ctx.stroke() // prancha
  } else {
    ctx.fillStyle = 'rgba(120,150,170,0.6)'; rr(ctx, 28, -22, 11, 20, 2); ctx.fill()
  }
  // mastro, bandeira e luz de navegação
  ctx.strokeStyle = '#5f4630'; ctx.lineWidth = 2.2
  ctx.beginPath(); ctx.moveTo(-38, -6); ctx.lineTo(-38, -36); ctx.stroke()
  ctx.fillStyle = '#1d6f4e'
  ctx.beginPath(); ctx.moveTo(-38, -36); ctx.lineTo(-26 + Math.sin(t / 260) * 1.8, -33); ctx.lineTo(-38, -30); ctx.closePath(); ctx.fill()
  ctx.fillStyle = lightsOn ? '#ffe484' : '#cbd5e1'
  ctx.beginPath(); ctx.arc(-38, -38, 2.6, 0, Math.PI * 2); ctx.fill()
  ctx.restore()
}
