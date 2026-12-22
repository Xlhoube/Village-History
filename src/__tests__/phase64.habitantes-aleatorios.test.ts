// Primeiros habitantes: gerar aleatório ou escrever nome a nome.
import { describe, expect, it } from 'vitest'
import setup from '../components/SetupMenu.tsx?raw'
import { INITIAL_RESIDENT_PREVIEW } from '../agents/initialResidents'
import {
  RANDOM_NAMES_F, RANDOM_NAMES_M, RANDOM_TEMPERAMENTS,
  generateRandomResidents, personalityForTemperament, rerollResident,
} from '../engine/randomResidents'
import { createInitialWorld } from '../engine/simulation'

/** RNG determinístico para testes reproduzíveis. */
function seededRng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

describe('phase64 primeiros habitantes aleatórios ou nome a nome', () => {
  it('gera nomes únicos, do género de cada lugar, com personalidade válida', () => {
    for (const seed of [1, 7, 42, 1234]) {
      const generated = generateRandomResidents(INITIAL_RESIDENT_PREVIEW, seededRng(seed))
      expect(generated).toHaveLength(INITIAL_RESIDENT_PREVIEW.length)
      const names = generated.map((r) => r.firstName)
      expect(new Set(names).size).toBe(names.length)
      generated.forEach((r, i) => {
        const pool = INITIAL_RESIDENT_PREVIEW[i].gender === 'F' ? RANDOM_NAMES_F : RANDOM_NAMES_M
        expect(pool).toContain(r.firstName)
        expect(RANDOM_TEMPERAMENTS).toContain(r.temperament)
        for (const v of Object.values(r.personality)) {
          expect(v).toBeGreaterThanOrEqual(0)
          expect(v).toBeLessThanOrEqual(100)
        }
      })
    }
  })

  it('gerar novos dá um conjunto diferente; regerar um não repete os outros', () => {
    const a = generateRandomResidents(INITIAL_RESIDENT_PREVIEW, seededRng(11))
    const b = generateRandomResidents(INITIAL_RESIDENT_PREVIEW, seededRng(99))
    expect(b.map((r) => r.firstName)).not.toEqual(a.map((r) => r.firstName))
    const taken = a.slice(1).map((r) => r.firstName)
    const one = rerollResident(INITIAL_RESIDENT_PREVIEW[0], taken, seededRng(5))
    expect(taken).not.toContain(one.firstName)
    expect(RANDOM_TEMPERAMENTS).toContain(one.temperament)
  })

  it('personalidade acompanha o temperamento (sociável extrovertido, reservado nem por isso)', () => {
    const sociavel = personalityForTemperament('sociavel', seededRng(3))
    const reservado = personalityForTemperament('reservado', seededRng(3))
    expect(sociavel.extroversao).toBeGreaterThan(reservado.extroversao)
    const calmo = personalityForTemperament('calmo', seededRng(3))
    const melancolico = personalityForTemperament('melancolico', seededRng(3))
    expect(calmo.neuroticismo).toBeLessThan(melancolico.neuroticismo)
  })

  it('fundar com habitantes gerados aplica nome, temperamento e personalidade', () => {
    const generated = generateRandomResidents(INITIAL_RESIDENT_PREVIEW, seededRng(2026))
    const w = createInitialWorld({}, 42, new Date(2026, 11, 22), 'Nova', {
      villageName: 'Nova', biome: 'montanha', difficulty: 'normal',
      residentOverrides: generated,
    })
    generated.forEach((g, i) => {
      expect(w.residents[i].firstName).toBe(g.firstName)
      expect(w.residents[i].name).toContain(g.firstName)
      expect(w.residents[i].temperament).toBe(g.temperament)
      expect(w.residents[i].personality).toEqual(g.personality)
    })
  })

  it('menu oferece a escolha, o botão de gerar novos e edição nome a nome', () => {
    expect(setup).toContain('Gerar aleatório')
    expect(setup).toContain('Escrever nome a nome')
    expect(setup).toContain('Gerar novos aleatórios')
    expect(setup).toContain('generateRandomResidents(INITIAL_RESIDENT_PREVIEW)')
    expect(setup).toContain('rerollResident')
    // Nome e personalidade continuam editáveis depois de gerar.
    expect(setup).toContain('aria-label={`Nome do habitante')
    expect(setup).toContain('aria-label={`Personalidade de')
  })
})
