import { describe, expect, it } from 'vitest'
import { removeResidentById, renameResidentById } from '../engine/lifecycle'
import { parseWorldJson } from '../engine/persistence'
import { createInitialWorld } from '../engine/simulation'
import inspector from '../components/ResidentInspector.tsx?raw'
import bridge from '../engine/simBridge.ts?raw'
import worker from '../engine/simWorker.ts?raw'
import setup from '../components/SetupMenu.tsx?raw'

describe('colonos imutáveis após a fundação', () => {
  it('motor recusa renomear e remover', () => {
    const state = createInitialWorld({}, 7)
    const r = state.residents[0]
    const before = r.name
    expect(renameResidentById(state, r.id, 'Outro', 'Nome')).toBe(false)
    expect(removeResidentById(state, r.id)).toBe(false)
    expect(state.residents.find((x) => x.id === r.id)?.name).toBe(before)
  })

  it('UI e API não oferecem renomear/remover', () => {
    expect(inspector).not.toContain('Renomear')
    expect(inspector).not.toContain('Remover')
    expect(bridge).not.toContain('renameResident')
    expect(bridge).not.toContain('removeResident')
    expect(worker).not.toContain('RENAME_RESIDENT')
    expect(worker).not.toContain('REMOVE_RESIDENT')
  })

  it('fundação continua editável antes de criar', () => {
    expect(setup).toContain('Primeiros habitantes')
    const state = createInitialWorld({}, 7, undefined, 'Teste', {
      villageName: 'Teste',
      biome: 'costa',
      residentOverrides: [{ firstName: 'Escolhido' }],
    })
    expect(state.residents.some((r) => r.firstName === 'Escolhido')).toBe(true)
  })

  it('importação que apaga ou renomeia um colono é recusada', () => {
    const current = createInitialWorld({}, 7)
    const removed = JSON.parse(JSON.stringify(current))
    removed.residents = removed.residents.slice(1)
    expect(() => parseWorldJson(JSON.stringify(removed), current)).toThrow(/desapareceria/)

    const renamed = JSON.parse(JSON.stringify(current))
    renamed.residents[0].firstName = 'Trocado'
    renamed.residents[0].name = `Trocado ${renamed.residents[0].lastName}`
    expect(() => parseWorldJson(JSON.stringify(renamed), current)).toThrow(/não pode ser mudado/)

    // O mesmo save, intacto, importa sem problema.
    expect(parseWorldJson(JSON.stringify(current), current).residents.length)
      .toBe(current.residents.length)
  })
})
