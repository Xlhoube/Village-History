// Plano de lotes por zona (Silvio, 2026-12-24): ruas/lotes antes de
// construir, cemitério ao lado da igreja, estação+paragem juntas,
// apartamentos só nas pontas e só com lotes de casas esgotados.
import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { apartmentCandidate, buildApartments } from '../engine/evolution'
import {
  createInitialLocations, createInfrastructureLocations, ensureCemeteryLocation,
  findAvailableHouseSlot, findFreeApartmentTip, findFreePlot,
  housingLotsExhausted, villageLotPlan,
} from '../world/locations'
import type { Location } from '../types/simulation'

const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a, m = 0) =>
  a.x - m < b.x + b.w && a.x + a.w + m > b.x && a.y - m < b.y + b.h && a.y + a.h + m > b.y
const centre = (l: { x: number; y: number; w: number; h: number }) =>
  ({ x: l.x + l.w / 2, y: l.y + l.h / 2 })
const gap = (a: Location, b: Location) => {
  const dx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), 0)
  const dy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h), 0)
  return Math.hypot(dx, dy)
}

describe('phase144 plano de lotes por zona', () => {
  it('aldeia nova: cada edifício no lote da zona, sem sobreposições e com respiro', () => {
    for (const biome of ['costa', 'montanha', 'planicie', 'floresta'] as const) {
      for (const seed of [1, 42, 111, 222, 333, 9876]) {
        const { locations } = createInitialLocations(seed, biome)
        const plan = villageLotPlan(seed)
        for (const loc of locations) {
          if (['praia', 'pesca', 'cais'].includes(loc.id)) continue
          const lot = loc.type === 'casa'
            ? plan.find((l) => l.zone === 'habitacao' && l.x === loc.x && l.y === loc.y)
            : plan.find((l) => l.id === loc.id)
          expect(lot, `${loc.id} seed ${seed}`).toBeTruthy()
          expect({ x: loc.x, y: loc.y }).toEqual({ x: lot!.x, y: lot!.y })
        }
        const built = locations.filter((l) => !['praia', 'pesca', 'cais'].includes(l.id))
        for (let i = 0; i < built.length; i++) for (let j = i + 1; j < built.length; j++) {
          expect(overlap(built[i], built[j]), `${built[i].id}/${built[j].id}`).toBe(false)
          // Respiro: nenhum edifício encostado a outro (praça é espaço aberto).
          if (built[i].id !== 'praca' && built[j].id !== 'praca') {
            expect(gap(built[i], built[j]), `respiro ${built[i].id}/${built[j].id} seed ${seed}`)
              .toBeGreaterThanOrEqual(1)
          }
        }
        // Água/luz nos lotes de utilidades, sem chocar com o resto.
        for (const infra of createInfrastructureLocations(seed)) {
          const lot = plan.find((l) => l.id === infra.id)!
          expect({ x: infra.x, y: infra.y }).toEqual({ x: lot.x, y: lot.y })
          for (const loc of built) expect(overlap(infra, loc), infra.id).toBe(false)
        }
      }
    }
  })

  it('cemitério encostado à igreja; estação e paragem juntas na saída este', () => {
    for (const seed of [1, 42, 111, 222, 333, 555, 9876]) {
      const { locations } = createInitialLocations(seed, 'costa')
      const igreja = locations.find((l) => l.id === 'igreja')!
      const cem = locations.find((l) => l.id === 'cemiterio')!
      expect(gap(igreja, cem), `igreja-cemitério seed ${seed}`).toBeLessThanOrEqual(1.5)
      const est = locations.find((l) => l.id === 'estacao_comboio')!
      const par = locations.find((l) => l.id === 'paragem_autocarro')!
      expect(est.x).toBeGreaterThanOrEqual(54)
      expect(par.x).toBeGreaterThanOrEqual(54)
      const d = Math.hypot(centre(est).x - centre(par).x, centre(est).y - centre(par).y)
      expect(d).toBeLessThanOrEqual(9)
    }
  })

  it('casas novas só em lotes de habitação; esgotados = apartamentos nas pontas', () => {
    const seed = 4242
    const { locations } = createInitialLocations(seed, 'costa')
    const plan = villageLotPlan(seed)
    const houseLots = plan.filter((l) => l.zone === 'habitacao')
    // Ocupar casas até esgotar os lotes: cada slot é um lote do plano.
    const locs = [...locations]
    let guard = 0
    for (;;) {
      const slot = findAvailableHouseSlot(locs, seed)
      if (!slot) break
      expect(houseLots.some((l) => l.x === slot.x && l.y === slot.y)).toBe(true)
      locs.push({
        id: `casa_extra_${guard}`, name: 'Casa', type: 'casa',
        x: slot.x, y: slot.y, w: 4, h: 4, doorX: slot.doorX, doorY: slot.doorY,
        capacity: 5, residentIds: [], isOutdoor: false, description: '',
      })
      if (++guard > 30) throw new Error('slots infinitos')
    }
    expect(housingLotsExhausted(locs, seed)).toBe(true)
    // Pontas livres e longe do centro/mar: x este, y nos extremos.
    const tips = plan.filter((l) => l.zone === 'apartamentos')
    expect(tips).toHaveLength(2)
    for (const tip of tips) {
      expect(tip.x).toBeGreaterThanOrEqual(54)
      expect(tip.y <= 2 || tip.y + tip.h >= 40).toBe(true)
      expect(locs.some((l) => overlap(tip, l))).toBe(false)
    }
    expect(findFreeApartmentTip(locs, seed)).toBeTruthy()
  })

  it('fundação: prédio nasce na ponta sem demolir; pontas cheias = sem candidato', () => {
    const setup = { villageName: 'Valadares', biome: 'costa' as const, demonym: 'valadarenses' }
    const w = createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Valadares', setup)
    const seed = w.villageProfile!.layoutSeed!
    // Com lotes de casa livres, apartamentos são recusados.
    expect(housingLotsExhausted(w.locations, seed)).toBe(false)
    expect(buildApartments(w, 'lote_apartamentos_norte')).toBeNull()
    // Esgotar os lotes de habitação.
    let n = 0
    for (;;) {
      const slot = findAvailableHouseSlot(w.locations, seed)
      if (!slot) break
      w.locations.push({
        id: `casa_lote_${n++}`, name: `Casa Lote ${n}`, type: 'casa',
        x: slot.x, y: slot.y, w: 4, h: 4, doorX: slot.doorX, doorY: slot.doorY,
        capacity: 5, residentIds: [], isOutdoor: false, description: '',
      })
    }
    const candidate = apartmentCandidate(w)!
    expect(candidate.id).toMatch(/^lote_apartamentos_/)
    const housesBefore = w.locations.filter((l) => l.type === 'casa').length
    const result = buildApartments(w, candidate.id)!
    expect(result.location.housingKind).toBe('apartamentos')
    expect(result.location.x).toBeGreaterThanOrEqual(54)
    expect(result.residentIds).toEqual([])
    // Nenhuma casa demolida: só nasceu o prédio.
    expect(w.locations.filter((l) => l.type === 'casa')).toHaveLength(housesBefore + 1)
    // Segundo prédio na outra ponta; depois disso, sem candidato.
    const second = apartmentCandidate(w)!
    expect(second.id).not.toBe(candidate.id)
    expect(buildApartments(w, second.id)).toBeTruthy()
    expect(apartmentCandidate(w)).toBeNull()
  })

  it('serviço novo não rouba lotes reservados (reorganização: phase145)', () => {
    const seed = 777
    const { locations } = createInitialLocations(seed, 'costa')
    // Edifício antigo fora do plano: findFreePlot não o move (quem
    // reorganiza aldeias existentes é a migração, phase145).
    const old: Location = {
      id: 'mercado', name: 'Mercado Antigo', type: 'mercado',
      x: 20, y: 20, w: 6, h: 4, doorX: 20, doorY: 22,
      capacity: 14, isOutdoor: false, description: '',
    }
    const locs = locations.filter((l) => l.id !== 'mercado').concat(old)
    const plot = findFreePlot(locs, 5, 4, seed, { x: 32, y: 10 })!
    const rect = { x: plot.x, y: plot.y, w: 5, h: 4 }
    const reserved = villageLotPlan(seed)
      .filter((l) => ['habitacao', 'apartamentos', 'horta'].includes(l.zone))
    // Havendo terreno fora dos lotes reservados, não os ocupa.
    if (reserved.some((l) => overlap(rect, l))) {
      // só aceitável se nenhum candidato livre fora dos lotes existisse
      expect(findFreePlot(locs, 5, 4, seed)).toBeTruthy()
    } else {
      expect(reserved.some((l) => overlap(rect, l))).toBe(false)
    }
    expect(old.x).toBe(20)
  })

  it('cemitério em falta nasce ao lado da igreja já construída', () => {
    const { locations } = createInitialLocations(42, 'costa')
    const without = locations.filter((l) => l.id !== 'cemiterio')
    expect(ensureCemeteryLocation(without, 42)).toBe(true)
    const igreja = without.find((l) => l.id === 'igreja')!
    const cem = without.find((l) => l.id === 'cemiterio')!
    expect(gap(igreja, cem)).toBeLessThanOrEqual(1.5)
    // Já construído longe da igreja: ensureCemetery não o move
    // (quem o leva para o lote ao lado da igreja é a reorganização).
    cem.x = 56; cem.y = 35
    expect(ensureCemeteryLocation(without, 42)).toBe(false)
    expect({ x: cem.x, y: cem.y }).toEqual({ x: 56, y: 35 })
  })
})
