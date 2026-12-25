import { describe, expect, it } from 'vitest'
import threeMap from '../components/ThreeMap.tsx?raw'
import mapCanvas from '../world/renderer/mapCanvas.ts?raw'
import { createInitialWorld } from '../engine/simulation'
import {
  avenueGarlandXs, CHRISTMAS_TREE_RADIUS, christmasTreeSpot, isChristmasSeason,
} from '../engine/christmas'
import { AVENUE_CORRIDOR, AVENUE_Y } from '../world/locations'

// Silvio, 24 dez (cartão da Consoada): «Ficava muito giro» — avenida
// iluminada, árvore na praça, Junta quente. A decoração de Natal é
// sazonal pela data REAL (1 dez–6 jan), só visual, e entra na aldeia
// que já existe sem migração de save (render-level).
const setup = { villageName: 'Pinhal Novo', biome: 'floresta' as const, demonym: 'pinhalenses' }

describe('Fase 150 — Natal visual na aldeia', () => {
  it('época ativa de 1 dez a 6 jan e inativa fora dela', () => {
    expect(isChristmasSeason(new Date(2026, 11, 1))).toBe(true)
    expect(isChristmasSeason(new Date(2026, 11, 25))).toBe(true)
    expect(isChristmasSeason(new Date(2026, 11, 31))).toBe(true)
    expect(isChristmasSeason(new Date(2027, 0, 6))).toBe(true)
    expect(isChristmasSeason(new Date(2027, 0, 7))).toBe(false)
    expect(isChristmasSeason(new Date(2026, 10, 30))).toBe(false)
    expect(isChristmasSeason(new Date(2026, 5, 24))).toBe(false)
  })

  it('árvore dentro da praça, fora da avenida e de edifícios (várias aldeias)', () => {
    for (const seed of [1, 7, 42, 99, 1234, 2026]) {
      const world = createInitialWorld({}, seed, new Date(2026, 5, 1, 15), 'Pinhal Novo', setup)
      const praca = world.locations.find((l) => l.id === 'praca')!
      const spot = christmasTreeSpot(praca)
      const r = CHRISTMAS_TREE_RADIUS
      // dentro da praça (copa incluída, com folga de meia tile a norte)
      expect(spot.x - r, `seed ${seed}`).toBeGreaterThanOrEqual(praca.x)
      expect(spot.x + r, `seed ${seed}`).toBeLessThanOrEqual(praca.x + praca.w)
      expect(spot.y - r, `seed ${seed}`).toBeGreaterThanOrEqual(praca.y - 0.6)
      // nunca em cima da faixa da avenida
      expect(spot.y + r, `seed ${seed}`).toBeLessThanOrEqual(AVENUE_CORRIDOR.y)
      // nem dentro de um edifício fechado
      for (const loc of world.locations) {
        if (loc.isOutdoor || loc.id === 'praca') continue
        const overlap = spot.x + r > loc.x && spot.x - r < loc.x + loc.w
          && spot.y + r > loc.y && spot.y - r < loc.y + loc.h
        expect(overlap, `seed ${seed} ${loc.id}`).toBe(false)
      }
      // grinaldas: existem, postes nas bermas fora da avenida/edifícios
      const xs = avenueGarlandXs(world.locations)
      expect(xs.length, `seed ${seed}`).toBeGreaterThanOrEqual(2)
      for (const x of xs) {
        for (const y of [AVENUE_Y - 1.55, AVENUE_Y + 1.55]) {
          expect(y < AVENUE_CORRIDOR.y || y > AVENUE_CORRIDOR.y + AVENUE_CORRIDOR.h).toBe(true)
          const inside = world.locations.some((l) => !l.isOutdoor
            && x > l.x - 0.4 && x < l.x + l.w + 0.4 && y > l.y - 0.4 && y < l.y + l.h + 0.4)
          expect(inside, `seed ${seed} poste ${x},${y}`).toBe(false)
        }
      }
    }
  })

  it('aldeia existente ganha a decoração sem save novo (só render)', () => {
    // Mundo criado fora da época (junho): a decisão é da data real no
    // desenho, não de nenhum campo gravado — logo saves antigos veem-na.
    const world = createInitialWorld({}, 42, new Date(2026, 5, 1, 15), 'Pinhal Novo', setup)
    expect(JSON.stringify(world)).not.toContain('christmas')
    expect(isChristmasSeason(new Date(2026, 11, 25))).toBe(true)
    expect(avenueGarlandXs(world.locations).length).toBeGreaterThan(0)
    // chaves de rebuild incluem a época: entra/sai sem esperar por tick
    expect(threeMap).toContain("'#natal:' + (isChristmasSeason() ? '1' : '0')")
  })

  it('mapas 3D e 2D desenham árvore, avenida e Junta; sem árvore duplicada na festa', () => {
    expect(threeMap).toContain('Árvore de Natal da época')
    expect(threeMap).toContain('grinaldas de luzes quentes')
    expect(threeMap).toContain("loc.type === 'junta' && isChristmasSeason()")
    expect(threeMap).toContain("deco === 'natal' && !isChristmasSeason()")
    expect(mapCanvas).toContain('isChristmasSeason()')
    expect(mapCanvas).toContain('christmasTreeSpot(praca)')
    expect(mapCanvas).toContain('avenueGarlandXs(world.locations)')
    expect(mapCanvas).toContain("deco === 'natal' && !isChristmasSeason()")
  })
})
