// Tempo da aldeia: «1ª Gen, dia 1 ano 1» em barra, mapa, diário,
// Gazeta e visitas; data real só secundária.
import { describe, expect, it } from 'vitest'
import { generationForTicks, generationLabelForDate, generationLabelForTick, villageTimeLabelOf } from '../engine/generations'
import { createInitialWorld } from '../engine/simulation'
import { generateWeeklyNewspaper } from '../engine/summaries'
import { buildGodotState, buildGodotStateFromNeighbor } from '../engine/godotMap'
import { generateNeighborVillages } from '../engine/neighbors'
import topbar from '../components/TopBar.tsx?raw'
import villageMap from '../components/VillageMap.tsx?raw'
import diary from '../components/DiaryPanel.tsx?raw'
import newspaper from '../components/NewspaperPanel.tsx?raw'
import visit from '../components/VisitVillage.tsx?raw'
import landing from '../components/LandingPage.tsx?raw'
import db from '../../api/_db.ts?raw'

describe('phase90 tempo da aldeia', () => {
  it('fundação é 1ª Gen, dia 1 ano 1; dia/ano/geração avançam desde aí', () => {
    expect(generationForTicks(0).label).toBe('1ª Gen, dia 1 ano 1')
    expect(generationForTicks(24).label).toBe('1ª Gen, dia 2 ano 1')
    expect(generationForTicks(24 * 364).label).toBe('1ª Gen, dia 365 ano 1')
    expect(generationForTicks(24 * 365).label).toBe('1ª Gen, dia 1 ano 2')
    expect(generationForTicks(24 * 365 * 25).label).toBe('2ª Gen, dia 1 ano 1')
    expect(generationForTicks(24 * 365 * 100).label).toBe('5ª Gen, dia 1 ano 1')
    expect(generationLabelForTick(24 * 40)).toBe('1ª Gen, dia 41 ano 1')
  })

  it('aldeia nova (mesmo fundada em dezembro) começa no dia 1 ano 1', () => {
    const world = createInitialWorld({}, 42, new Date(2026, 11, 22, 10))
    expect(villageTimeLabelOf(world)).toBe('1ª Gen, dia 1 ano 1')
    world.clock.totalTicks = 24 * 2
    expect(villageTimeLabelOf(world)).toBe('1ª Gen, dia 3 ano 1')
    // Data antiga derivada da distância ao relógio atual
    expect(generationLabelForDate(world, world.clock.year, world.clock.month, world.clock.day))
      .toBe('1ª Gen, dia 3 ano 1')
  })

  it('Gazeta e mapa Godot levam o tempo da aldeia; data real secundária', () => {
    const world = createInitialWorld({}, 42, new Date(2026, 11, 22, 10))
    const ed = generateWeeklyNewspaper(world)
    expect(ed.dateRange).toContain('Semana até 1ª Gen, dia 1 ano 1')
    expect(ed.dateRange).toContain('22/12/2026')
    expect(buildGodotState(world).generation).toBe('1ª Gen, dia 1 ano 1')
  })

  it('visitas: procedural e snapshot do servidor no mesmo formato', () => {
    const vizinha = generateNeighborVillages()[0]
    expect(vizinha.generation).toBe('1ª Gen, dia 1 ano 1')
    expect(buildGodotStateFromNeighbor(vizinha).generation).toBe('1ª Gen, dia 1 ano 1')
    expect(db).toContain('ª Gen, dia ${dayInYear} ano')
    expect(visit).toContain('village.generation')
  })

  it('barra, mapa, diário, Gazeta e landing usam o rótulo principal', () => {
    expect(topbar).toContain('villageTimeLabelOf(world)')
    expect(villageMap).toContain('villageTimeLabelOf(world)')
    expect(diary).toContain('generationLabelForTick(entry.tick)')
    expect(newspaper).toContain('generationLabelForDate(world, ed.year, ed.month, ed.day)')
    expect(landing).toContain('villageTimeLabelOf(world)')
  })
})
