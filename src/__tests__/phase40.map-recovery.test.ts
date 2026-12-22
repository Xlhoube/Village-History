import { describe, expect, it, vi } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { migrateWorldState } from '../engine/persistence'
import { VillageCanvasController } from '../world/renderer/mapCanvas'
import { clampCamera } from '../world/renderer/layout'

// Regressão 22 dez: «na minha PWA desapareceu tudo no mapa».
// O render tem de sobreviver a câmara NaN, save sem dimensões e
// exceções num frame — sem apagar progresso.

function fakeCtx(calls: string[]) {
  const grad = { addColorStop: () => {} }
  return new Proxy({}, {
    get(_t, prop) {
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => grad
      if (prop === 'createPattern') return () => ({})
      if (prop === 'measureText') return (s: string) => ({ width: s.length * 6 })
      if (prop === 'getImageData') return () => ({ data: new Uint8ClampedArray(320 * 210 * 4).fill(120) })
      if (typeof prop === 'string') return () => { calls.push(prop) }
      return undefined
    },
    set() { return true },
  })
}
function fakeCanvas(calls: string[]) {
  return {
    width: 780, height: 1400, style: {},
    getContext: () => fakeCtx(calls),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 700 }),
    toDataURL: () => 'data:image/jpeg;base64,' + 'x'.repeat(5000),
  } as unknown as HTMLCanvasElement
}

describe('recuperação do mapa (PWA mapa vazio)', () => {
  it('clampCamera sanitiza NaN/Infinity em vez de propagar', () => {
    for (const bad of [
      { scale: NaN, offsetX: 0, offsetY: 0 },
      { scale: 1, offsetX: NaN, offsetY: Infinity },
      { scale: 0, offsetX: 0, offsetY: 0 },
    ]) {
      const cam = clampCamera(bad, 390, 260, 1024, 672, 8)
      expect(Number.isFinite(cam.scale) && cam.scale > 0).toBe(true)
      expect(Number.isFinite(cam.offsetX)).toBe(true)
      expect(Number.isFinite(cam.offsetY)).toBe(true)
    }
  })

  it('migração repõe dimensões do mapa em save antigo, sem perder progresso', () => {
    const world = createInitialWorld()
    stepTicks(world, 48)
    const raw = { ...world } as Record<string, unknown>
    delete raw.mapWidth; delete raw.mapHeight
    const migrated = migrateWorldState(raw as never)
    expect(migrated.mapWidth).toBe(64)
    expect(migrated.mapHeight).toBe(42)
    expect(migrated.clock.totalTicks).toBe(world.clock.totalTicks)
    expect(migrated.residents.length).toBe(world.residents.length)
  })

  it('render real executa (fit, cover, noite/chuva) e recupera de câmara NaN', () => {
    const calls: string[] = []
    vi.stubGlobal('document', { createElement: () => fakeCanvas(calls) })
    vi.stubGlobal('window', { devicePixelRatio: 2, matchMedia: () => ({ matches: false }) })
    const world = createInitialWorld()
    stepTicks(world, 24 * 30)
    const ctrl = new VillageCanvasController(fakeCanvas(calls))
    ctrl.setWorld(world)
    ctrl.fitToViewport(390, 260, true)
    ;(ctrl as unknown as { render: (n: number, d: number) => void }).render(performance.now(), 0.016)
    ctrl.coverViewport(390, 844)
    ;(ctrl as unknown as { render: (n: number, d: number) => void }).render(performance.now() + 100, 0.016)
    // câmara corrompida: o próximo render reenquadra em vez de ficar vazio
    ctrl.scale = NaN; ctrl.offsetX = NaN; ctrl.offsetY = Infinity
    ;(ctrl as unknown as { render: (n: number, d: number) => void }).render(performance.now() + 200, 0.016)
    expect(Number.isFinite(ctrl.scale) && ctrl.scale > 0).toBe(true)
    expect(calls.length).toBeGreaterThan(1000)
    vi.unstubAllGlobals()
  })
})
