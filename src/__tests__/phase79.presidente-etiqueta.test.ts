import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createInitialWorld } from '../engine/simulation'
import { PRESIDENT_LABEL, isJuntaPresident, juntaPresident, juntaPresidentIdOf } from '../engine/government'
import { buildGodotState } from '../engine/godotMap'

const setup = { villageName: 'Valadares', biome: 'costa' as const, demonym: 'valadarenses' }

describe('phase79 etiqueta Presidente da Junta consistente', () => {
  it('fundação: António (mais velho) é presidente interino mesmo sem id gravado', () => {
    const w = createInitialWorld({}, 42, new Date('2026-12-22T10:00:00'), 'Valadares', setup)
    const antonio = w.residents.find((r) => r.firstName === 'António')!
    expect(antonio.age).toBe(Math.max(...w.residents.map((r) => r.age)))
    w.juntaPresidentId = null // save antigo / ainda sem eleição
    expect(juntaPresidentIdOf(w)).toBe(antonio.id)
    expect(isJuntaPresident(w, antonio.id)).toBe(true)
    expect(w.juntaPresidentId).toBeNull() // leitura pura, sem mutar
    expect(juntaPresident(w)?.id).toBe(antonio.id)
    // Interino separado do eleito: ler o presidente não o elege.
    expect(w.juntaPresidentId).toBeNull()
    expect(w.government?.interimPresidentId).toBe(antonio.id)
  })

  it('eleito válido manda; presidente morto/emigrado cai para interino', () => {
    const w = createInitialWorld({}, 42, new Date('2026-12-22T10:00:00'), 'Valadares', setup)
    const ze = w.residents.find((r) => r.firstName === 'Zé Manel')!
    const antonio = w.residents.find((r) => r.firstName === 'António')!
    w.juntaPresidentId = ze.id
    expect(juntaPresidentIdOf(w)).toBe(ze.id)
    ze.alive = false
    expect(juntaPresidentIdOf(w)).toBe(antonio.id)
  })

  it('mapa Godot marca exatamente um presidente, o mesmo do Governo', () => {
    const w = createInitialWorld({}, 42, new Date('2026-12-22T10:00:00'), 'Valadares', setup)
    w.juntaPresidentId = null
    const state = buildGodotState(w)
    const marked = state.residents.filter((r) => r.president)
    expect(marked).toHaveLength(1)
    expect(marked[0].id).toBe(juntaPresident(w)?.id)
    expect(marked[0].name).toBe('António')
  })

  it('lista, ficha, destaque, mapa clássico e Governo usam a mesma etiqueta/fonte', () => {
    const files = [
      'src/components/ResidentsList.tsx',
      'src/components/ResidentInspector.tsx',
      'src/App.tsx',
      'src/components/GovernmentModal.tsx',
    ]
    for (const f of files) {
      const src = readFileSync(f, 'utf8')
      expect(src, f).toContain('PRESIDENT_LABEL')
      expect(src, f).toMatch(/juntaPresidentIdOf|isJuntaPresident|juntaPresident\(/)
    }
    expect(PRESIDENT_LABEL).toBe('Presidente da Junta')
    const map = readFileSync('src/world/renderer/mapCanvas.ts', 'utf8')
    expect(map).toContain('juntaPresidentIdOf(world)')
    expect(map).toContain('r.id === presidentId')
    const sprites = readFileSync('src/world/renderer/sprites.ts', 'utf8')
    expect(sprites).toContain('🏛️ Presidente da Junta')
    const gd = readFileSync('godot/scripts/main.gd', 'utf8')
    expect(gd).toContain('Presidente da Junta')
    expect(gd).toContain('"president"')
  })
})
