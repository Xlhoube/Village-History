import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createInitialWorld } from '../engine/simulation'
import { spawnBaby } from '../engine/lifecycle'
import { migrateWorldState } from '../engine/persistence'
import { ACHIEVEMENT_DEFS, hasRealBirth } from '../engine/achievements'

const founding = () =>
  createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Pinhal Novo', {
    villageName: 'Pinhal Novo', biome: 'floresta' as const, demonym: 'pinhalenses',
  })

describe('bebé do diário vs árvore genealógica', () => {
  it('gravidez antiga deixa de contar como nascimento e retira o marco falso', () => {
    const s = founding()
    const [a, b] = s.residents
    const mother = a.gender === 'F' ? a : b
    const father = mother === a ? b : a
    mother.pregnancy = { partnerId: father.id, monthsRemaining: 7, conceivedTick: 0 }
    s.diary.push({
      id: 'diario_teste_gravidez', tick: 10, year: s.clock.year, month: 1, day: 1, hour: 9,
      category: 'nascimento', title: `${mother.firstName} e ${father.firstName} esperam um bebé`,
      text: `Boas notícias: ${mother.name} está grávida!`,
      residentIds: [mother.id, father.id], isMilestone: true,
    })
    s.achievements = [{ id: 'primeiro_bebe', title: 'Primeiro bebé', description: 'Nasceu uma criança na aldeia', tick: 10 }]

    const migrated = migrateWorldState(structuredClone(s))
    const entry = migrated.diary.find((d) => d.id === 'diario_teste_gravidez')!
    expect(entry.category).toBe('gravidez')
    expect(entry.text).toContain('a caminho')
    expect(hasRealBirth(migrated)).toBe(false)
    expect(migrated.achievements!.some((x) => x.id === 'primeiro_bebe')).toBe(false)
    // Ainda não nasceu: nenhum bebé fantasma nos residentes.
    expect(migrated.residents.some((r) => r.lifeStage === 'bebe')).toBe(false)
  })

  it('nascimento a sério entra na família dos dois pais e desbloqueia o marco', () => {
    const s = founding()
    const [a, b] = s.residents
    const mother = a.gender === 'F' ? a : b
    const father = mother === a ? b : a
    const baby = spawnBaby(s, mother, father)
    expect(baby.parentIds).toEqual([mother.id, father.id])
    expect(mother.childIds.filter((id) => id === baby.id)).toHaveLength(1)
    expect(father.childIds.filter((id) => id === baby.id)).toHaveLength(1)
    expect(s.diary.some((d) => d.category === 'nascimento' && d.title.startsWith('Nascimento de'))).toBe(true)
    expect(hasRealBirth(s)).toBe(true)
    expect(ACHIEVEMENT_DEFS.find((d) => d.id === 'primeiro_bebe')!.test(s)).toBe(true)

    // Ligações desencontradas num save são reparadas na migração.
    const raw = structuredClone(s)
    raw.residents.find((r) => r.id === mother.id)!.childIds = []
    raw.residents.find((r) => r.id === baby.id)!.parentIds = [mother.id]
    const migrated = migrateWorldState(raw)
    expect(migrated.residents.find((r) => r.id === mother.id)!.childIds).toContain(baby.id)
    expect(migrated.residents.find((r) => r.id === father.id)!.childIds).toContain(baby.id)
    expect(migrated.residents.find((r) => r.id === baby.id)!.parentIds).toEqual(
      expect.arrayContaining([mother.id, father.id]),
    )
  })

  it('árvore mostra «bebé a caminho» ligado aos pais durante a gravidez', () => {
    const tree = readFileSync('src/components/FamilyTreePanel.tsx', 'utf8')
    expect(tree).toContain('esperado_')
    expect(tree).toContain('Bebé a caminho')
    expect(tree).toContain('a caminho · faltam')
    const lifecycle = readFileSync('src/engine/lifecycle.ts', 'utf8')
    expect(lifecycle).toContain("category: 'gravidez'")
  })
})
