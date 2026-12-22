import { describe, expect, it } from 'vitest'
import { readFileSync, statSync } from 'node:fs'
import { MUSIC_TRACKS, nextTrackId, trackById } from '../engine/musicPlayer'
import { parseMusicPrefs } from '../engine/ambientMusic'

describe('phase73 player de música na barra', () => {
  it('playlist tem generativa + faixas em ficheiro preparadas', () => {
    expect(MUSIC_TRACKS[0].kind).toBe('generativa')
    expect(MUSIC_TRACKS.filter((t) => t.kind === 'ficheiro').map((t) => t.src))
      .toEqual(['/music/aldeia-dia.mp3', '/music/aldeia-noite.mp3', '/music/aldeia-festa.mp3'])
  })
  it('faixas dia, noite e festa existem no repo e é um MP3 leve', () => {
    const st = statSync('public/music/aldeia-dia.mp3')
    expect(st.size).toBeGreaterThan(500_000)
    expect(st.size).toBeLessThan(3_000_000)
    for (const f of ['public/music/aldeia-dia.mp3', 'public/music/aldeia-noite.mp3', 'public/music/aldeia-festa.mp3']) {
      const fst = statSync(f)
      expect(fst.size).toBeGreaterThan(500_000)
      expect(fst.size).toBeLessThan(3_000_000)
      const head = readFileSync(f).subarray(0, 3).toString('latin1')
      expect(head === 'ID3' || head.charCodeAt(0) === 0xff).toBe(true)
    }
  })
  it('próxima faixa avança e dá a volta', () => {
    expect(nextTrackId('generativa')).toBe('dia')
    expect(nextTrackId('festa')).toBe('generativa')
    expect(nextTrackId('inexistente')).toBe('generativa')
    expect(trackById('lixo').id).toBe('generativa')
  })
  it('preferências guardam faixa e loop, com defaults sãos', () => {
    expect(parseMusicPrefs('{"enabled":true,"volume":0.5,"trackId":"noite","loop":false,"auto":false}'))
      .toMatchObject({ trackId: 'noite', loop: false, auto: false })
    expect(parseMusicPrefs(null)).toMatchObject({ trackId: 'generativa', loop: true })
    expect(parseMusicPrefs('{"trackId":7,"loop":"sim"}')).toMatchObject({ trackId: 'generativa', loop: true })
  })
  it('barra tem play/pause, faixa, próxima, loop e volume acessíveis', () => {
    const top = readFileSync('src/components/TopBar.tsx', 'utf8')
    for (const label of ['Parar música', 'Próxima faixa', 'Repetir faixa em loop', 'Volume da música', 'music-track'])
      expect(top).toContain(label)
    const css = readFileSync('src/index.css', 'utf8')
    expect(css).toContain('.music-player')
    expect(css).not.toMatch(/\.music-player\{[^}]*position:\s*(fixed|absolute)/)
  })
})
