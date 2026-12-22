import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { residentConcerns } from '../engine/problems'

describe('Governo Local: preocupações dos habitantes', () => {
  it('aldeia em fundação mostra os serviços mínimos em falta', () => {
    const setup = { villageName: 'Pinhal Novo', biome: 'floresta' as const, demonym: 'pinhalenses' }
    const w = createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Pinhal Novo', setup)
    const concerns = residentConcerns(w)
    expect(concerns[0].title).toBe('Faltam serviços mínimos')
    expect(concerns[0].detail).toContain('água, luz, saúde')
    expect(concerns.length).toBeLessThanOrEqual(5)
  })

  it('doença, fome e falta de dinheiro aparecem em linguagem simples', () => {
    const w = createInitialWorld({}, 43, new Date('2026-12-22T08:00:00'))
    const living = w.residents.filter((r) => r.alive && !r.emigrated)
    living[0].isSick = true
    living[0].sicknessSeverity = 2
    living[1].needs.fome = 10
    const adult = living.find((r) => r.age >= 18)!
    adult.money = 10
    adult.needs.dinheiro = 10
    const titles = residentConcerns(w).map((c) => c.title)
    expect(titles.some((t) => t.includes('doente'))).toBe(true)
    expect(titles.some((t) => t.includes('fome'))).toBe(true)
    expect(titles.some((t) => t.includes('sem dinheiro'))).toBe(true)
  })

  it('página mantém saldo, entradas, saídas e pedido', () => {
    const src = readFileSync('src/components/GovernmentModal.tsx', 'utf8')
    expect(src).toContain('Preocupações dos habitantes')
    expect(src).toContain('Saldo da Junta')
    expect(src).toContain('Entradas')
    expect(src).toContain('Saídas')
    expect(src).toContain('Pedido de')
    expect(src).not.toContain('Problemas detetados')
  })
})
