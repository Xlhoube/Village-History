import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { EARLY_CHOICES } from '../engine/earlyGame'
import { triggerEvent } from '../engine/events'
import { isPracaFestivalActive, pracaFestivalTitle } from '../engine/festival'
import { decideNextAction } from '../agents/utility'
import { ambientSceneFor } from '../engine/ambientSound'

// Silvio, 24 dez: «Festa na praça tem de ser Visual». Antes: a festa
// do arranque só mexia no ânimo (sem evento), o mapa 3D não tinha
// decoração nenhuma e o som de festa só tocava em feriados.
const setup = { villageName: 'Pinhal Novo', biome: 'floresta' as const, demonym: 'pinhalenses' }
const founding = () => createInitialWorld({}, 42, new Date(2026, 5, 1, 15), 'Pinhal Novo', setup)

describe('festa na praça visual', () => {
  it('festa do arranque (A e B) cria evento ativo visível na praça', () => {
    for (const choseA of [true, false]) {
      const s = founding()
      s.weather.isSevereStorm = false
      const def = EARLY_CHOICES.find((d) => d.id === 'festa_praca')!
      const text = def.apply(s, choseA)
      expect(isPracaFestivalActive(s)).toBe(true)
      expect(pracaFestivalTitle(s)).toContain('Festa')
      expect(text).toContain('praça')
    }
  })

  it('festa adiada pelo temporal não é festa visual', () => {
    const s = founding()
    s.weather.isSevereStorm = true
    const ev = triggerEvent(s, 'festa')
    expect(ev?.title).toContain('adiada')
    expect(isPracaFestivalActive(s)).toBe(false)
    const def = EARLY_CHOICES.find((d) => d.id === 'festa_praca')!
    expect(def.apply(s, true)).toContain('adiar')
  })

  it('feriado não adiado conta; adiado não', () => {
    const s = founding()
    s.clock.activeHoliday = 'Santo António'
    s.clock.holidayPostponed = false
    expect(isPracaFestivalActive(s)).toBe(true)
    s.clock.holidayPostponed = true
    expect(isPracaFestivalActive(s)).toBe(false)
  })

  it('habitantes vão para a praça durante a festa da Junta/arranque', () => {
    const s = founding()
    s.weather.isSevereStorm = false
    s.clock.hour = 15
    triggerEvent(s, 'festa')
    let praca = 0
    const alive = s.residents.filter((r) => r.alive && r.lifeStage !== 'bebe')
    for (const r of alive) {
      r.isSick = false
      decideNextAction(r, s)
      if (r.locationId === 'praca') praca++
    }
    expect(praca).toBeGreaterThanOrEqual(Math.ceil(alive.length / 2))
  })

  it('som de festa segue a mesma regra (evento conta, não só feriado)', () => {
    const s = founding()
    s.weather.isSevereStorm = false
    triggerEvent(s, 'festa')
    expect(ambientSceneFor({
      hour: 16, festival: isPracaFestivalActive(s), wedding: false, circus: false,
    })).toBe('festa')
    const app = readFileSync('src/App.tsx', 'utf8')
    const top = readFileSync('src/components/TopBar.tsx', 'utf8')
    expect(app).toContain('festival: isPracaFestivalActive(w)')
    expect(top).toContain('festival: isPracaFestivalActive(world)')
  })

  it('mapas 3D e 2D desenham a festa (bandeirinhas, palco, bancas, dança)', () => {
    const three = readFileSync('src/components/ThreeMap.tsx', 'utf8')
    expect(three).toContain('isPracaFestivalActive(world)')
    expect(three).toContain('Festa na praça VISÍVEL')
    expect(three).toContain('palco do arraial')
    expect(three).toContain('bancas da festa')
    expect(three).toContain('braços levantados a dançar')
    // festa entra/sai sem esperar pelo próximo tick
    expect(three).toContain("isPracaFestivalActive(world) ? 'festa' : '-'")
    const two = readFileSync('src/world/renderer/mapCanvas.ts', 'utf8')
    expect(two).toContain('if (isPracaFestivalActive(world))')
    expect(two).toContain('palco do arraial')
    expect(two).toContain('confetti')
  })
})
