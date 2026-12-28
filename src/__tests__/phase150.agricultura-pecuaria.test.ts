import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { COURSES, courseOf } from '../engine/education'
import { NEW_BUSINESSES, openNextBusiness } from '../engine/evolution'
import { stepEconomy } from '../engine/economy'

function makeWorld(seed = 150) {
  return createInitialWorld({}, seed, new Date('2026-12-28T08:00:00'))
}

describe('Agricultor (Quinta Agrícola) e Criador de animais (Quinta Pecuária)', () => {
  it('regista os novos negócios e cursos de formação', () => {
    expect(NEW_BUSINESSES.some((b) => b.id === 'srv_quinta' && b.type === 'quinta' && b.area === 'agricultura')).toBe(true)
    expect(NEW_BUSINESSES.some((b) => b.id === 'srv_pecuaria' && b.type === 'pecuaria' && b.area === 'pecuaria')).toBe(true)
    expect(courseOf('agricultura').serviceTypes).toContain('quinta')
    expect(COURSES.some((c) => c.area === 'pecuaria' && c.serviceTypes.includes('pecuaria'))).toBe(true)
    expect(courseOf('pecuaria').title).toEqual(['Criador de animais', 'Criadora de animais'])
  })

  it('openNextBusiness cria Quinta Agrícola e define profissão Agricultor/Agricultora', () => {
    const w = makeWorld(150)
    const founder = w.residents.find((r) => r.alive && !r.emigrated && !w.services.some((s) => s.ownerId === r.id))!
    founder.gender = 'M'
    const srv = openNextBusiness(w, founder, 'srv_quinta')
    expect(srv).toBeTruthy()
    expect(srv!.type).toBe('quinta')
    expect(srv!.stock.cereais).toBeTruthy()
    expect(srv!.stock.vegetais).toBeTruthy()
    expect(srv!.stock.frutas).toBeTruthy()
    expect(founder.profession).toBe('Agricultor')
    expect(w.locations.some((l) => l.id === 'quinta' && l.type === 'quinta')).toBe(true)
  })

  it('openNextBusiness cria Quinta Pecuária e define profissão Criador/Criadora de animais', () => {
    const w = makeWorld(151)
    const founder = w.residents.find((r) => r.alive && !r.emigrated && !w.services.some((s) => s.ownerId === r.id))!
    founder.gender = 'F'
    const srv = openNextBusiness(w, founder, 'srv_pecuaria')
    expect(srv).toBeTruthy()
    expect(srv!.type).toBe('pecuaria')
    expect(srv!.stock.leite).toBeTruthy()
    expect(srv!.stock.la).toBeTruthy()
    expect(srv!.stock.ovos).toBeTruthy()
    expect(founder.profession).toBe('Criadora de animais')
    expect(w.locations.some((l) => l.id === 'pecuaria' && l.type === 'pecuaria')).toBe(true)
  })

  it('stepEconomy produz cereais/vegetais/frutas e leite/lã/ovos e abastece padaria e mercado', () => {
    const w = makeWorld(152)
    const candidates = w.residents.filter((r) => r.alive && !r.emigrated && !w.services.some((s) => s.ownerId === r.id))
    const quinta = openNextBusiness(w, candidates[0], 'srv_quinta')!
    const pecuaria = openNextBusiness(w, candidates[1], 'srv_pecuaria')!
    const padaria = w.services.find((s) => s.id === 'srv_padaria')!
    const mercado = w.services.find((s) => s.id === 'srv_mercado')!

    padaria.cash = 500
    padaria.stock.farinha.quantity = 10
    mercado.cash = 500
    mercado.stock.mantimentos.quantity = 10

    quinta.cash = 200
    quinta.isOpen = true
    quinta.openHour = 6
    quinta.closeHour = 20
    quinta.openDays = [0, 1, 2, 3, 4, 5, 6]
    const quintaBefore = quinta.cash
    w.clock.hour = 8
    stepEconomy(w, false)
    expect(quinta.cash).toBeGreaterThan(quintaBefore)
    expect(padaria.stock.farinha.quantity).toBeGreaterThan(10)
    expect(mercado.stock.mantimentos.quantity).toBeGreaterThan(10)

    pecuaria.cash = 200
    pecuaria.isOpen = true
    pecuaria.openHour = 6
    pecuaria.closeHour = 20
    pecuaria.openDays = [0, 1, 2, 3, 4, 5, 6]
    const pecuariaBefore = pecuaria.cash
    w.clock.hour = 16
    stepEconomy(w, false)
    expect(pecuaria.cash).toBeGreaterThan(pecuariaBefore)
  })
})
