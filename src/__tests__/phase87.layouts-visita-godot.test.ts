// Layouts diferentes por aldeia + visita no mesmo mapa Godot.
import { describe, expect, it } from 'vitest'
import { createInitialLocations, findAvailableHouseSlot } from '../world/locations'
import { generateNeighborVillages } from '../engine/neighbors'
import { buildGodotStateFromNeighbor } from '../engine/godotMap'
import { publicSnapshot } from '../../api/_db.ts'
import visit from '../components/VisitVillage.tsx?raw'
import godotMap from '../components/GodotMap.tsx?raw'

const pos = (seed: number, biome: 'costa' | 'montanha' | 'planicie' | 'floresta' = 'costa') =>
  new Map(createInitialLocations(seed, biome).locations.map((l) => [l.id, `${l.x},${l.y}`]))

describe('phase87 layouts únicos', () => {
  it('edifícios nascem em sítios bem diferentes entre aldeias', () => {
    const a = pos(111), b = pos(222), c = pos(333)
    for (const id of ['cafe', 'padaria', 'mercado', 'igreja', 'escola', 'casa_1', 'casa_5', 'cemiterio']) {
      const spots = new Set([a.get(id), b.get(id), c.get(id)])
      expect(spots.size, id).toBeGreaterThan(1)
    }
    // A maioria dos edifícios muda de sítio entre duas aldeias.
    const moved = [...a.keys()].filter((id) => a.get(id) !== b.get(id))
    expect(moved.length).toBeGreaterThan(a.size / 2)
  })

  it('mesma semente = mesmo desenho; sem sobreposições; dentro do mapa', () => {
    expect(pos(4242)).toEqual(pos(4242))
    for (const seed of [1, 7, 99, 12345, 987654]) {
      const { locations } = createInitialLocations(seed, 'floresta')
      for (const l of locations) {
        expect(l.x).toBeGreaterThanOrEqual(0); expect(l.y).toBeGreaterThanOrEqual(0)
        expect(l.x + l.w).toBeLessThanOrEqual(64); expect(l.y + l.h).toBeLessThanOrEqual(42)
      }
      for (let i = 0; i < locations.length; i++) for (let j = i + 1; j < locations.length; j++) {
        const p = locations[i], q = locations[j]
        const overlap = p.x < q.x + q.w && p.x + p.w > q.x && p.y < q.y + q.h && p.y + p.h > q.y
        expect(overlap, `${p.id}/${q.id} seed ${seed}`).toBe(false)
      }
    }
  })

  it('casas novas também nascem em terrenos próprios da aldeia', () => {
    const base = createInitialLocations(555, 'costa').locations
    const s1 = findAvailableHouseSlot(base, 555)
    const s2 = findAvailableHouseSlot(base, 777)
    expect(s1).not.toBeNull(); expect(s2).not.toBeNull()
    expect(`${s1!.x},${s1!.y}`).not.toBe(`${s2!.x},${s2!.y}`)
  })
})

describe('phase87 visita como a própria aldeia', () => {
  it('vizinha procedural tem habitantes e estado Godot completo', () => {
    const [v] = generateNeighborVillages()
    const st = buildGodotStateFromNeighbor(v)
    expect(st.name).toBe(v.name)
    expect(st.locations.length).toBe(v.locations.length)
    expect(st.residents.length).toBeGreaterThan(0)
    expect(st.locations.every((l) => Number.isFinite(l.doorX))).toBe(true)
  })

  it('snapshot público leva habitantes/hora sem dados sensíveis', () => {
    const snap = publicSnapshot({
      villageName: 'Teste', villageProfile: { biome: 'costa', foundedYear: 2026 },
      clock: { hour: 15, dayPhase: 'tarde', year: 2026 },
      weather: { condition: 'sol' }, juntaPresidentId: 'res_1',
      locations: [{ id: 'praca', name: 'Praça', type: 'praca', x: 26, y: 18, w: 9, h: 7, doorX: 30, doorY: 21, isOutdoor: true }],
      services: [],
      residents: [{ id: 'res_1', firstName: 'Ana', x: 30, y: 22, gender: 'F', age: 34, currentAction: 'Na praça', statusIcon: '🙂', alive: true, money: 9999, memories: [] }],
      wallPosts: [], newspapers: [],
    } as unknown as Record<string, unknown>)
    const residents = snap.residents as Record<string, unknown>[]
    expect(residents[0].name).toBe('Ana')
    expect(residents[0].president).toBe(true)
    expect(residents[0]).not.toHaveProperty('money')
    expect(snap.hour).toBe(15)
    expect(JSON.stringify(snap)).not.toContain('9999')
  })

  it('visita usa GodotMap só leitura com chave separada', () => {
    expect(visit).toContain('<GodotMap visitState=')
    expect(visit).not.toContain('<svg')
    expect(godotMap).toContain('aldeiaVisitStateJson')
    expect(godotMap).toContain("state=visit")
  })
})
