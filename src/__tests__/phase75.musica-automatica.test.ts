import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  autoTrackIdFor,
  crossfadeVolumes,
  effectiveTrackId,
  fileVolumeFor,
  MUSIC_CROSSFADE_MS,
} from '../engine/musicPlayer'
import { parseMusicPrefs } from '../engine/ambientMusic'

describe('phase75 música automática por altura da aldeia', () => {
  it('dia, noite e madrugada conforme a hora', () => {
    expect(autoTrackIdFor({ hour: 6, festival: false })).toBe('dia')
    expect(autoTrackIdFor({ hour: 12, festival: false })).toBe('dia')
    expect(autoTrackIdFor({ hour: 20, festival: false })).toBe('dia')
    expect(autoTrackIdFor({ hour: 21, festival: false })).toBe('noite')
    expect(autoTrackIdFor({ hour: 23, festival: false })).toBe('noite')
    expect(autoTrackIdFor({ hour: 0, festival: false })).toBe('noite')
    expect(autoTrackIdFor({ hour: 5, festival: false })).toBe('noite')
  })

  it('festa/feriado manda durante o dia e a noite de festa, não de madrugada', () => {
    expect(autoTrackIdFor({ hour: 10, festival: true })).toBe('festa')
    expect(autoTrackIdFor({ hour: 22, festival: true })).toBe('festa')
    expect(autoTrackIdFor({ hour: 0, festival: true })).toBe('festa')
    expect(autoTrackIdFor({ hour: 3, festival: true })).toBe('noite')
    expect(autoTrackIdFor({ hour: 7, festival: true })).toBe('dia')
  })

  it('automático ligado por defeito; manual sobrepõe-se', () => {
    expect(parseMusicPrefs(null).auto).toBe(true)
    // Preferências antigas sem o campo migram para automático.
    expect(parseMusicPrefs('{"enabled":true,"volume":0.5,"trackId":"generativa"}').auto).toBe(true)
    expect(parseMusicPrefs('{"auto":false,"trackId":"noite"}')).toMatchObject({ auto: false, trackId: 'noite' })
    expect(parseMusicPrefs('{"auto":"sim"}').auto).toBe(true)

    // Automático: manda a altura, mesmo com faixa manual guardada.
    expect(effectiveTrackId({ auto: true, trackId: 'generativa' }, { hour: 12, festival: false })).toBe('dia')
    expect(effectiveTrackId({ trackId: 'festa' }, { hour: 23, festival: false })).toBe('noite')
    // Manual: manda a escolha do utilizador a qualquer hora.
    expect(effectiveTrackId({ auto: false, trackId: 'generativa' }, { hour: 23, festival: true })).toBe('generativa')
    expect(effectiveTrackId({ auto: false, trackId: 'lixo' }, { hour: 12, festival: false })).toBe('generativa')
  })

  it('crossfade de potência constante, sem buraco de volume', () => {
    expect(MUSIC_CROSSFADE_MS).toBeGreaterThanOrEqual(2000)
    expect(crossfadeVolumes(0)).toEqual([1, 0])
    const [outEnd, inEnd] = crossfadeVolumes(1)
    expect(outEnd).toBeCloseTo(0)
    expect(inEnd).toBeCloseTo(1)
    for (const p of [0.25, 0.5, 0.75]) {
      const [outGain, inGain] = crossfadeVolumes(p)
      expect(outGain ** 2 + inGain ** 2).toBeCloseTo(1)
    }
    expect(crossfadeVolumes(-1)).toEqual([1, 0])
    expect(fileVolumeFor(0)).toBe(0)
    expect(fileVolumeFor(1)).toBe(1)
    expect(fileVolumeFor(2)).toBe(1)
  })

  it('player tem botão automático e próxima faixa passa a manual', () => {
    const top = readFileSync('src/components/TopBar.tsx', 'utf8')
    expect(top).toContain('Música automática conforme a hora da aldeia')
    expect(top).toContain('effectiveTrackId')
    expect(top).toContain('auto: false, trackId: nextTrackId(currentTrack.id)')
    expect(top).toContain("' · auto'")
    const app = readFileSync('src/App.tsx', 'utf8')
    expect(app).toContain('autoMusicCtxRef')
    expect(app).toContain('crossfadeVolumes')
    // Ficheiro em falta cai para a generativa.
    expect(app).toContain('generativa em vez de silêncio')
  })
})
