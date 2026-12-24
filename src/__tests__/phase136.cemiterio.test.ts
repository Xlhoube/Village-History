import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createInitialWorld } from '../engine/simulation'
import { migrateWorldState } from '../engine/persistence'
import { handleDeath } from '../engine/lifecycle'
import { deceasedResidents, familyNames, graveLabel } from '../engine/cemetery'

const setup = { villageName: 'Maré Nova', biome: 'costa' as const, demonym: 'marenovenses' }
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v))

describe('cemitério consultável', () => {
  it('existe desde a fundação, afastado da praça e sem serviços', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Maré Nova', setup)
    const cem = s.locations.find((l) => l.id === 'cemiterio')
    const praca = s.locations.find((l) => l.id === 'praca')!
    expect(cem).toBeTruthy()
    expect(Math.hypot(cem!.x + 3 - (praca.x + praca.w / 2), cem!.y + 3 - (praca.y + praca.h / 2))).toBeGreaterThanOrEqual(11)
    expect(s.services).toHaveLength(0)
    expect(s.edges.some((e) => e.from === 'cemiterio')).toBe(true)
    expect(deceasedResidents(s)).toHaveLength(0)
  })

  it('save antigo de fundação sem cemitério ganha o lote na migração', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Maré Nova', setup)
    const old = clone(s)
    old.locations = old.locations.filter((l) => l.id !== 'cemiterio')
    const migrated = migrateWorldState(old)
    expect(migrated.locations.some((l) => l.id === 'cemiterio')).toBe(true)
    expect(migrated.services).toHaveLength(0)
  })

  it('morte sepulta no cemitério e fica consultável com informação', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Maré Nova', setup)
    const r = s.residents[0]
    r.age = 80
    handleDeath(s, r, 'velhice')
    expect(r.locationId).toBe('cemiterio')
    const dead = deceasedResidents(s)
    expect(dead.map((d) => d.id)).toEqual([r.id])
    expect(graveLabel(r)).toContain('80 anos')
    expect(r.deathCause).toBe('velhice')
    expect(Array.isArray(familyNames(s, r))).toBe(true)
  })

  it('painel do cemitério lista falecidos e abre a ficha; mapa mostra campas reais', () => {
    const panel = readFileSync('src/components/CemeteryPanel.tsx', 'utf8')
    expect(panel).toContain('deceasedResidents')
    expect(panel).toContain('onSelectResident(r.id)')
    expect(panel).toContain('deathCause')
    const app = readFileSync('src/App.tsx', 'utf8')
    expect(app).toContain("selectedLocation?.type === 'cemiterio'")
    expect(app).toContain('<CemeteryPanel')
    const three = readFileSync('src/components/ThreeMap.tsx', 'utf8')
    expect(three).toContain("world.residents.filter((r) => !r.alive).length")
  })
})
