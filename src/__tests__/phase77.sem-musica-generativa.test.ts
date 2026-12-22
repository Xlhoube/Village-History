import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import {
  autoTrackIdFor, crossfadeVolumes, effectiveTrackId, MUSIC_TRACKS, parseMusicPrefs,
} from '../engine/musicPlayer'

describe('phase77 sem música generativa', () => {
  it('motor generativo apagado e sem fallback no App', () => {
    expect(existsSync('src/engine/ambientMusic.ts')).toBe(false)
    const app = readFileSync('src/App.tsx', 'utf8')
    expect(app).not.toContain('AmbientMusicEngine')
    expect(app).not.toContain('ambientMusic')
    const config = readFileSync('src/components/ConfigModal.tsx', 'utf8')
    expect(config).not.toContain('generativa')
    expect(config).toContain('Aldeia à noite')
  })
  it('player só dia/noite/festa', () => {
    expect(MUSIC_TRACKS.map((t) => t.id)).toEqual(['dia', 'noite', 'festa'])
  })
  it('automática por hora e festa; manual sobrepõe-se', () => {
    expect(autoTrackIdFor({ hour: 10, festival: false })).toBe('dia')
    expect(autoTrackIdFor({ hour: 22, festival: false })).toBe('noite')
    expect(autoTrackIdFor({ hour: 3, festival: false })).toBe('noite')
    expect(autoTrackIdFor({ hour: 15, festival: true })).toBe('festa')
    expect(autoTrackIdFor({ hour: 23, festival: true })).toBe('festa')
    expect(effectiveTrackId({ trackId: 'festa', auto: false }, { hour: 10, festival: false })).toBe('festa')
    expect(effectiveTrackId({ trackId: 'festa' }, { hour: 10, festival: false })).toBe('dia')
  })
  it('preferências antigas generativas migram', () => {
    expect(parseMusicPrefs('{"trackId":"generativa","enabled":true}'))
      .toMatchObject({ trackId: 'dia', auto: true })
  })
  it('crossfade de potência constante', () => {
    expect(crossfadeVolumes(0)).toEqual([1, 0])
    const [a, b] = crossfadeVolumes(0.5)
    expect(a * a + b * b).toBeCloseTo(1)
    expect(crossfadeVolumes(1)[1]).toBeCloseTo(1)
  })
  it('barra tem botão automático', () => {
    const top = readFileSync('src/components/TopBar.tsx', 'utf8')
    expect(top).toContain('Música automática conforme a hora da aldeia')
    expect(top).toContain('auto: false')
  })
})
