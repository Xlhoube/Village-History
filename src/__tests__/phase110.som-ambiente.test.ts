import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import app from '../App.tsx?raw'
import topBar from '../components/TopBar.tsx?raw'
import engine from '../engine/ambientSound.ts?raw'
import { ambientSceneFor, parseAmbientPrefs, readAmbientPrefs } from '../engine/ambientSound'

const base = { hour: 12, festival: false, wedding: false, circus: false }

describe('som ambiente sem músicas', () => {
  it('cenas: dia, noite, festa, casamento e circo com prioridades', () => {
    expect(ambientSceneFor(base)).toBe('dia')
    expect(ambientSceneFor({ ...base, hour: 23 })).toBe('noite')
    expect(ambientSceneFor({ ...base, hour: 3 })).toBe('noite')
    expect(ambientSceneFor({ ...base, festival: true })).toBe('festa')
    expect(ambientSceneFor({ ...base, festival: true, hour: 0 })).toBe('festa')
    expect(ambientSceneFor({ ...base, wedding: true, festival: true })).toBe('casamento')
    expect(ambientSceneFor({ ...base, circus: true, hour: 21 })).toBe('circo')
    expect(ambientSceneFor({ ...base, circus: true, hour: 12 })).toBe('dia')
    expect(ambientSceneFor({ ...base, wedding: true, circus: true, hour: 20 })).toBe('casamento')
  })

  it('preferências migram das antigas da música', () => {
    expect(parseAmbientPrefs(null)).toEqual({ enabled: true, volume: 0.55 })
    const storage = { getItem: (k: string) => (k === 'aldeia-viva-musica' ? '{"enabled":false,"volume":0.3,"trackId":"festa"}' : null) }
    expect(readAmbientPrefs(storage)).toEqual({ enabled: false, volume: 0.3 })
  })

  it('sem ficheiros de música nem player; só som ambiente procedural', () => {
    expect(existsSync('public/music')).toBe(false)
    expect(existsSync('src/engine/musicPlayer.ts')).toBe(false)
    expect(app).not.toContain('.mp3')
    expect(topBar).not.toContain('Player de música')
    expect(topBar).not.toContain('Próxima faixa')
    expect(topBar).toContain('Som ambiente da aldeia')
    expect(engine).toContain('AudioContext')
    expect(engine).not.toContain('.mp3')
  })

  it('comboio chega e parte; sinos, grilos e multidão nas cenas', () => {
    expect(engine).toContain('playTrainArrival')
    expect(engine).toContain('playTrainDeparture')
    expect(engine).toContain('churchBell')
    expect(engine).toContain('makeCrickets')
    expect(app).toContain('hour === 9 || hour === 15')
    expect(app).toContain('playTrainArrival()')
    expect(app).toContain('playTrainDeparture()')
  })
})
