// Movimento garantido no telemóvel: o Android pode anunciar
// prefers-reduced-motion (remover animações/poupança de bateria) e isso
// desligava toda a vida do mapa — o Silvio via tudo estático. Agora a
// preferência é da app (defeito: sempre a mexer, pedido dele), com
// watchdog se o rAF parar e qualidade adaptativa se o FPS cair.
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mapReducedMotion, readMotionPref, writeMotionPref, MOTION_PREF_KEY } from '../engine/motionPref'

const three = readFileSync('src/components/ThreeMap.tsx', 'utf8')
const canvas = readFileSync('src/world/renderer/mapCanvas.ts', 'utf8')
const config = readFileSync('src/components/ConfigModal.tsx', 'utf8')
const sw = readFileSync('public/sw.js', 'utf8')

function stubEnv(systemReduced: boolean) {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v) },
  })
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: systemReduced }),
    dispatchEvent: () => true,
  })
  return store
}

afterEach(() => vi.unstubAllGlobals())

describe('phase105 movimento garantido no telemóvel', () => {
  it('defeito: mexe sempre, mesmo com reduced-motion do telemóvel', () => {
    stubEnv(true)
    expect(readMotionPref()).toBe('sempre')
    expect(mapReducedMotion()).toBe(false)
  })

  it('«sistema» segue o telemóvel e «calmo» desliga', () => {
    stubEnv(true)
    writeMotionPref('sistema')
    expect(mapReducedMotion()).toBe(true)
    writeMotionPref('calmo')
    expect(mapReducedMotion()).toBe(true)
    writeMotionPref('sempre')
    expect(mapReducedMotion()).toBe(false)
    expect(localStorage.getItem(MOTION_PREF_KEY)).toBe('sempre')
  })

  it('«sistema» sem reduced-motion do telemóvel mexe', () => {
    stubEnv(false)
    writeMotionPref('sistema')
    expect(mapReducedMotion()).toBe(false)
  })

  it('mapas 3D e 2D leem a preferência da app, não o matchMedia direto', () => {
    expect(three).toContain('const reduced = mapReducedMotion()')
    expect(canvas).toContain('this.reducedMotion = mapReducedMotion()')
    expect(three).not.toContain("matchMedia?.('(prefers-reduced-motion")
  })

  it('watchdog retoma o rAF se parar com a página visível', () => {
    expect(three).toContain('const watchdog = window.setInterval')
    expect(three).toContain("document.visibilityState === 'visible' && performance.now() - lastFrameAt > 1500")
    expect(three).toContain("document.addEventListener('visibilitychange', onVisibility)")
    expect(three).toContain('window.clearInterval(watchdog)')
  })

  it('qualidade adaptativa: FPS baixo baixa resolução/sombras, dt em tempo real', () => {
    expect(three).toContain('if (fps < 24 && pixelStep < pixelSteps.length - 1)')
    expect(three).toContain('renderer.setPixelRatio(pixelSteps[pixelStep])')
    expect(three).toContain('sun.castShadow = false')
    expect(three).toContain('clampN((nowMs - last) / 1000, 0.001, 0.12)')
  })

  it('Definições têm o interruptor e avisa se o telemóvel pede reduzido', () => {
    expect(config).toContain('Movimento do mapa')
    expect(config).toContain('Sempre a mexer')
    expect(config).toContain('Seguir o telemóvel')
    expect(config).toContain('systemReducedMotion()')
    expect(three).toContain('MOTION_PREF_EVENT')
  })

  it('cache nova (v9) para não ficar preso numa versão antiga', () => {
    expect(sw).toContain('aldeia-viva-v9')
  })
})
