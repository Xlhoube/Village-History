// Reorganização de TODAS as aldeias existentes para o plano de lotes
// (Silvio, 2026-12-24: «Sim em todas»): migração segura, sem perder
// habitantes nem serviços, idempotente, também no servidor.
import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { migrateWorldState } from '../engine/persistence'
import { advanceVillageOnServer } from '../engine/serverSim'
import {
  createInitialLocations, reorganizeLocationsToLotPlan, villageLotPlan,
} from '../world/locations'
import type { Location } from '../types/simulation'

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v))
const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
const gap = (a: Location, b: Location) => Math.hypot(
  Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), 0),
  Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h), 0),
)
const LANDSCAPE = ['praia', 'pesca', 'cais']
const expectNoOverlaps = (locations: Location[]) => {
  const built = locations.filter((l) => !LANDSCAPE.includes(l.id))
  for (let i = 0; i < built.length; i++) {
    for (let j = i + 1; j < built.length; j++) {
      expect(overlap(built[i], built[j]), `${built[i].id}/${built[j].id}`).toBe(false)
    }
  }
}

/** Aldeia clássica antiga, edifícios todos encostados/sobrepostos. */
const scrambledClassic = () => {
  const w = createInitialWorld({}, 7, new Date(2026, 5, 1, 9), 'Valadares')
  // Casas a mais para os lotes (16 moradias) + prédio no centro.
  for (let n = 8; n <= 16; n++) {
    w.locations.push({
      id: `casa_${n}`, name: `Casa Extra ${n}`, type: 'casa',
      x: 30, y: 20, w: 4, h: 4, doorX: 30, doorY: 22,
      capacity: 5, residentIds: [], isOutdoor: false, description: '',
    })
  }
  w.locations.push({
    id: 'predio_1', name: 'Edifício Central', type: 'casa',
    x: 28, y: 19, w: 4, h: 4, doorX: 28, doorY: 21,
    capacity: 20, residentIds: [], housingKind: 'apartamentos',
    floors: 4, units: 4, isOutdoor: false, description: '',
  })
  let i = 0
  for (const loc of w.locations) {
    if (LANDSCAPE.includes(loc.id)) continue
    loc.x = 18 + (i % 5); loc.y = 18 + Math.floor(i / 5)
    loc.doorX = loc.x; loc.doorY = loc.y
    i++
  }
  return w
}

describe('phase145 reorganizar aldeias existentes para os lotes', () => {
  it('clássica antiga: tudo nos lotes, sem perder habitantes nem serviços', () => {
    const w = scrambledClassic()
    const residentsBefore = w.residents.map((r) => [r.id, r.name, r.homeId, r.workplaceServiceId])
    const servicesBefore = w.services.map((s) => [s.id, s.ownerId, s.locationId, s.cash])
    const locationIdsBefore = w.locations.map((l) => l.id).sort()

    const m = migrateWorldState(clone(w))

    // Ninguém nem nenhum serviço se perdeu ou mudou de casa/emprego.
    expect(m.residents.map((r) => [r.id, r.name, r.homeId, r.workplaceServiceId]))
      .toEqual(residentsBefore)
    expect(m.services.map((s) => [s.id, s.ownerId, s.locationId, s.cash]))
      .toEqual(servicesBefore)
    expect(m.locations.map((l) => l.id).sort()).toEqual(locationIdsBefore)
    expectNoOverlaps(m.locations)

    // Semente determinística gravada; edifícios nomeados no seu lote.
    const seed = m.villageProfile!.layoutSeed!
    expect(seed).toBeGreaterThan(0)
    const plan = villageLotPlan(seed)
    for (const loc of m.locations) {
      if (LANDSCAPE.includes(loc.id) || loc.type === 'casa') continue
      const lot = plan.find((l) => l.id === loc.id)!
      expect({ x: loc.x, y: loc.y, w: loc.w, h: loc.h }, loc.id)
        .toEqual({ x: lot.x, y: lot.y, w: lot.w, h: lot.h })
    }
    // Cemitério ao lado da igreja; estação+paragem juntas a este.
    const igreja = m.locations.find((l) => l.id === 'igreja')!
    const cem = m.locations.find((l) => l.id === 'cemiterio')!
    expect(gap(igreja, cem)).toBeLessThanOrEqual(1.5)
    expect(m.locations.find((l) => l.id === 'estacao_comboio')!.x).toBeGreaterThanOrEqual(54)
    expect(m.locations.find((l) => l.id === 'paragem_autocarro')!.x).toBeGreaterThanOrEqual(54)
    // Prédio saiu do centro para uma ponta; casas fundadoras nos lotes delas.
    const predio = m.locations.find((l) => l.id === 'predio_1')!
    expect(predio.x).toBeGreaterThanOrEqual(54)
    expect(predio.y <= 2 || predio.y + predio.h >= 40).toBe(true)
    expect(predio.capacity).toBe(20)
    const founding = plan.filter((l) => ['lote_casa_7', 'lote_casa_8'].includes(l.id))
    for (const [id, lot] of [['casa_1', founding[0]], ['casa_2', founding[1]]] as const) {
      const casa = m.locations.find((l) => l.id === id)!
      expect({ x: casa.x, y: casa.y }).toEqual({ x: lot.x, y: lot.y })
    }
    // Diário regista a reorganização uma vez; caminhos regenerados.
    expect(m.diary.filter((d) => d.title === 'Aldeia reorganizada por lotes')).toHaveLength(1)
    expect(m.edges.length).toBeGreaterThan(0)

    // Idempotente: migrar outra vez não move nada nem duplica o diário.
    const again = migrateWorldState(clone(m))
    expect(again.locations.map((l) => [l.id, l.x, l.y, l.w, l.h]))
      .toEqual(m.locations.map((l) => [l.id, l.x, l.y, l.w, l.h]))
    expect(again.diary.filter((d) => d.title === 'Aldeia reorganizada por lotes')).toHaveLength(1)
    expect(again.villageProfile!.layoutSeed).toBe(seed)
  })

  it('fundação antiga: reorganiza sem ressuscitar serviços nem perder colonos', () => {
    const setup = { villageName: 'Valadares', biome: 'costa' as const, demonym: 'valadarenses' }
    const w = createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Valadares', setup)
    const residentsBefore = w.residents.map((r) => [r.id, r.name, r.homeId])
    // Mapa antigo confuso: praça, casas e cemitério todos no mesmo sítio.
    for (const loc of w.locations) { loc.x = 30; loc.y = 20; loc.doorX = 30; loc.doorY = 20 }
    const m = migrateWorldState(clone(w))
    expect(m.residents.map((r) => [r.id, r.name, r.homeId])).toEqual(residentsBefore)
    expect(m.services).toHaveLength(0)
    // Nada de edifícios clássicos ressuscitados.
    expect(m.locations.some((l) => l.id === 'escola')).toBe(false)
    expect(m.locations.some((l) => l.id === 'mercado')).toBe(false)
    expectNoOverlaps(m.locations)
    const plan = villageLotPlan(m.villageProfile!.layoutSeed)
    const praca = m.locations.find((l) => l.id === 'praca')!
    const pracaLot = plan.find((l) => l.id === 'praca')!
    expect({ x: praca.x, y: praca.y }).toEqual({ x: pracaLot.x, y: pracaLot.y })
    const cem = m.locations.find((l) => l.id === 'cemiterio')!
    const cemLot = plan.find((l) => l.id === 'cemiterio')!
    expect({ x: cem.x, y: cem.y }).toEqual({ x: cemLot.x, y: cemLot.y })
  })

  it('excedentes além dos lotes ficam em terreno livre, nunca apagados', () => {
    const seed = 4242
    const { locations } = createInitialLocations(seed, 'costa')
    const locs = clone(locations)
    // 20 moradias + 3 prédios: mais do que os 14 lotes + 2 pontas.
    for (let n = 0; n < 13; n++) {
      locs.push({
        id: `casa_extra_${n}`, name: 'Casa', type: 'casa',
        x: 30, y: 20, w: 4, h: 4, doorX: 30, doorY: 22,
        capacity: 5, residentIds: [], isOutdoor: false, description: '',
      })
    }
    for (let n = 1; n <= 3; n++) {
      locs.push({
        id: `predio_${n}`, name: `Edifício ${n}`, type: 'casa',
        x: 31, y: 21, w: 4, h: 4, doorX: 31, doorY: 23,
        capacity: 20, residentIds: [], housingKind: 'apartamentos',
        isOutdoor: false, description: '',
      })
    }
    const countBefore = locs.length
    const result = reorganizeLocationsToLotPlan(locs, seed)
    expect(result.moved).toBeGreaterThan(0)
    expect(locs).toHaveLength(countBefore)
    expectNoOverlaps(locs)
    const tips = villageLotPlan(seed).filter((l) => l.zone === 'apartamentos')
    const atTips = locs.filter((l) => l.housingKind === 'apartamentos'
      && tips.some((t) => t.x === l.x && t.y === l.y))
    expect(atTips).toHaveLength(2)
    // Idempotente também com excedentes.
    expect(reorganizeLocationsToLotPlan(locs, seed).moved).toBe(0)
  })

  it('servidor: aldeia só no servidor também fica reorganizada', () => {
    const w = scrambledClassic()
    const residentsBefore = w.residents.map((r) => [r.id, r.name, r.homeId])
    const servicesBefore = w.services.map((s) => s.id)
    // Sem tempo devido: reorganiza na mesma, sem avançar ticks.
    const result = advanceVillageOnServer(w, w.lastRealTimestampMs)
    expect(result.ticksRun).toBe(0)
    expect(w.residents.map((r) => [r.id, r.name, r.homeId])).toEqual(residentsBefore)
    expect(w.services.map((s) => s.id)).toEqual(servicesBefore)
    expectNoOverlaps(w.locations)
    expect(w.diary.filter((d) => d.title === 'Aldeia reorganizada por lotes')).toHaveLength(1)
    // Segunda corrida: nada mais se move nem regista.
    advanceVillageOnServer(w, w.lastRealTimestampMs)
    expect(w.diary.filter((d) => d.title === 'Aldeia reorganizada por lotes')).toHaveLength(1)
  })
})
