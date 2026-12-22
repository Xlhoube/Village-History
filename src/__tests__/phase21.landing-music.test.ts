import app from '../App.tsx?raw'
import css from '../index.css?raw'
import landing from '../components/LandingPage.tsx?raw'
import setupMenu from '../components/SetupMenu.tsx?raw'
import canvas from '../world/renderer/mapCanvas.ts?raw'
import villageMap from '../components/VillageMap.tsx?raw'
import { describe, expect, it } from 'vitest'
import { simulatedClockProgress } from '../engine/config'
import { parseMusicPrefs } from '../engine/musicPlayer'
import { createInitialWorld, stepTicks } from '../engine/simulation'

describe('correções da verificação ao vivo', () => {
  it('tick horário preserva a âncora: minutos contam desde o início da hora', () => {
    const world = { clock: { hour: 20 }, lastRealTimestampMs: 1_000_000 }
    // 22 min simulados = 22*2500ms reais decorridos
    expect(simulatedClockProgress(world, 1_000_000 + 22 * 2500).label).toBe('20:22')
    world.clock.hour = 21
    world.lastRealTimestampMs += 150_000
    expect(simulatedClockProgress(world, 1_000_000 + 150_000 + 22 * 2500).label).toBe('21:22')
  })

  it('noite: toda a gente em casa a dormir, sem diálogos de rua', () => {
    const world = createInitialWorld(undefined, 42, new Date(2025, 6, 14, 20, 0))
    stepTicks(world, 4) // 20h → 00h
    expect(world.clock.hour).toBe(0)
    const awakeOut = world.residents.filter(
      (r) => r.alive && !r.emigrated && r.lifeStage !== 'bebe' &&
        !(r.statusIcon === 'sleeping' && r.locationId === r.homeId) &&
        !(r.isSick && r.sicknessSeverity >= 2),
    )
    expect(awakeOut).toEqual([])
    expect(world.activeDialogues).toEqual([])
    // renderer: a dormir em casa não fica na rua; balões nunca à noite
    expect(canvas).toContain('asleepAtHome')
    expect(canvas).toContain("world.clock.hour >= 22 || world.clock.hour < 6")
  })

  it('novo tick acorda o loop de animação; zoom compacto; sem faixa azul', () => {
    expect(villageMap).toContain('controllerRef.current?.wake()')
    expect(canvas).toContain('wake(): void')
    expect(css).toContain('.zoom-btn { width:34px')
    expect(canvas).toContain('fitCamera(width, height, mapPxW, mapPxH, 8, 10)')
  })

  it('re-navegar #mapa não repete o scroll', () => {
    expect(app).toContain("if (tab === 'mapa' && changed) scrollMapIntoView()")
    expect(app).toContain("if (tab === 'mapa' && changed) {")
  })
})

describe('música da aldeia (só ficheiros)', () => {
  it('preferências: defaults dia/automática, limites e lixo tolerado', () => {
    expect(parseMusicPrefs(null)).toEqual({ enabled: true, volume: 0.55, trackId: 'dia', loop: true, auto: true })
    expect(parseMusicPrefs('{"enabled":false,"volume":2}')).toEqual({ enabled: false, volume: 1, trackId: 'dia', loop: true, auto: true })
    expect(parseMusicPrefs('não-json')).toEqual({ enabled: true, volume: 0.55, trackId: 'dia', loop: true, auto: true })
    // faixa generativa antiga migra para dia + automático
    expect(parseMusicPrefs('{"trackId":"generativa"}')).toMatchObject({ trackId: 'dia', auto: true })
  })
})

describe('landing page', () => {
  it('primeira visita mostra entrada; quem já entrou vai direto; botão Entrada volta', () => {
    expect(app).toContain("localStorage.getItem(ENTERED_KEY) !== '1'")
    expect(app).toContain('onOpenLanding')
    // menu inicial (SetupMenu dentro da landing): continuar a aldeia
    // guardada ou fundar uma nova, com controlo de música
    expect(landing).toContain('<SetupMenu')
    expect(setupMenu).toContain('Continuar {currentVillageName')
    expect(setupMenu).toContain('Fundar uma nova aldeia')
    expect(setupMenu).toContain("Música {music.enabled ? 'ligada' : 'desligada'}")
    expect(css).toContain('.landing-hero')
    expect(css).toContain('@media (max-width:820px)')
  })

  it('estado da aldeia na entrada: data, população, tempo e último acontecimento', () => {
    expect(landing).toContain('formatDateFull(world.clock)')
    expect(landing).toContain('residentes')
    expect(landing).toContain('leadHeadline')
    expect(landing).toContain('Último acontecimento')
  })
})
