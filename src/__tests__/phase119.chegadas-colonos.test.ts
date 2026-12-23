import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { resolveDecision } from '../engine/decisions'
import { ensureResidentArrivals } from '../engine/arrivals'
import { migrateWorldState } from '../engine/persistence'
import { addCustomResident } from '../engine/lifecycle'
import { readFileSync } from 'node:fs'

const setup = { villageName: 'Pinhal Novo', biome: 'floresta' as const, demonym: 'pinhalenses' }
const founding = () => createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Pinhal Novo', setup)

describe('chegadas registadas: quem/quando/de onde/como', () => {
  it('fundadores têm chegada no dia 1, com origem e transporte', () => {
    const s = founding()
    expect(s.residents).toHaveLength(4)
    for (const r of s.residents) {
      expect(r.arrival?.kind).toBe('fundador')
      expect(r.arrival?.tick).toBe(0)
      expect(r.arrival?.origin).toBeTruthy()
      expect(r.arrival?.origin).not.toBe('Pinhal Novo')
      expect(r.arrival?.transport).toContain('carrinha')
      expect(r.arrival?.companionNames?.length).toBe(1)
    }
    // Casal partilha origem; o diário da fundação diz de onde vieram.
    const [a, b] = s.residents
    expect(a.arrival?.origin).toBe(b.arrival?.origin)
    const start = s.diary.find((d) => d.title.startsWith('Início da crónica'))
    expect(start?.text).toContain('Chegaram')
    expect(start?.text).toContain(a.arrival!.origin)
  })

  it('novos colonos: família registada no diário e na ficha de cada um', () => {
    const s = founding()
    for (let day = 0; day < 12; day++) {
      stepTicks(s, 24)
      if (s.pendingDecision) resolveDecision(s, true)
    }
    const colonists = s.residents.filter((r) => r.arrival?.kind === 'colono')
    expect(colonists.length).toBeGreaterThanOrEqual(4)
    for (const r of colonists) {
      expect(r.arrival?.origin).toBeTruthy()
      expect(r.arrival?.transport).toBeTruthy()
      expect(r.arrival?.reason).toBeTruthy()
      expect(r.arrival?.tick).toBeGreaterThan(0)
      // Sem autocarro/comboio/barco que ainda não existam na fundação.
      if (!s.services.some((x) => x.id === 'srv_autocarro')) {
        expect(r.arrival?.transport).not.toContain('autocarro')
      }
      expect(r.memories.some((m) => m.summary.includes(r.arrival!.origin))).toBe(true)
    }
    const entries = s.diary.filter((d) => d.title.startsWith('Novos colonos'))
    expect(entries.length).toBeGreaterThanOrEqual(2)
    for (const e of entries) {
      expect(e.text).toMatch(/vindos de .+, de /)
      expect(e.residentIds.length).toBeGreaterThanOrEqual(2)
      const first = s.residents.find((r) => r.id === e.residentIds[0])!
      expect(e.text).toContain(first.arrival!.origin)
      expect(first.arrival!.tick).toBe(e.tick)
    }
    // Uma só entrada por família (sem duplicados por pessoa).
    expect(s.diary.some((d) => / chegou a Pinhal Novo$/.test(d.title))).toBe(false)
  }, 60000)

  it('save antigo sem registo: migração completa a partir do diário', () => {
    const s = founding()
    for (let day = 0; day < 7; day++) {
      stepTicks(s, 24)
      if (s.pendingDecision) resolveDecision(s, true)
    }
    expect(s.residents.length).toBeGreaterThanOrEqual(8)
    // Simula save anterior a esta funcionalidade.
    const raw = structuredClone(s)
    for (const r of raw.residents) delete r.arrival
    for (const d of raw.diary) d.text = d.text.replace(/ Vieram de .*$/, '').replace(/ Chegaram .*$/, '')
    const migrated = migrateWorldState(raw)
    for (const r of migrated.residents) {
      expect(r.arrival, r.name).toBeTruthy()
      expect(r.arrival?.origin).toBeTruthy()
      expect(r.arrival?.transport).toBeTruthy()
    }
    const colonists = migrated.residents.filter((r) => r.arrival?.kind === 'colono')
    expect(colonists.length).toBeGreaterThanOrEqual(4)
    const entry = migrated.diary.find((d) => d.title.startsWith('Novos colonos'))!
    expect(entry.text).toContain('Vieram de ')
    // Idempotente: segunda passagem não duplica frases nem muda origens.
    const originsBefore = migrated.residents.map((r) => r.arrival?.origin)
    expect(ensureResidentArrivals(migrated)).toBe(0)
    expect(migrated.residents.map((r) => r.arrival?.origin)).toEqual(originsBefore)
    expect(entry.text.match(/Vieram de /g)).toHaveLength(1)
  }, 60000)

  it('mudança genérica também regista origem/transporte no diário', () => {
    const s = createInitialWorld({}, 42)
    expect(s.residents.every((r) => r.arrival)).toBe(true)
    expect(s.residents.filter((r) => r.age >= 18).every((r) => r.arrival?.kind === 'habitante_inicial')).toBe(true)
    const r = addCustomResident(s, {
      firstName: 'Teste', lastName: 'Chegada', gender: 'F', age: 30,
      profession: 'Artesã', homeId: s.locations.find((l) => l.type === 'casa')!.id,
      workplaceServiceId: null, temperament: 'calmo', lifeGoal: 'Recomeçar',
    })
    expect(r.arrival?.kind).toBe('mudanca')
    expect(r.arrival?.origin).toBeTruthy()
    const entry = s.diary.find((d) => d.title === 'Teste chegou a Valadares')
    expect(entry?.text).toContain(r.arrival!.origin)
  })

  it('ficha mostra a chegada', () => {
    const inspector = readFileSync(new URL('../components/ResidentInspector.tsx', import.meta.url), 'utf8')
    expect(inspector).toContain('Chegada à aldeia')
    expect(inspector).toContain('De onde')
    expect(inspector).toContain('arrivalWhenLabel')
  })
})
