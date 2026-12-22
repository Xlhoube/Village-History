// Anos por gerações: 25 anos por geração desde a fundação.
import { describe, expect, it } from 'vitest'
import { generationForYear, generationOf, YEARS_PER_GENERATION } from '../engine/generations'
import { createInitialWorld, stepTick } from '../engine/simulation'
import { generateWeeklyNewspaper } from '../engine/summaries'
import topbar from '../components/TopBar.tsx?raw'
import landing from '../components/LandingPage.tsx?raw'
import diary from '../components/DiaryPanel.tsx?raw'

describe('phase68 anos por gerações', () => {
  it('fundação é ano 1 da 1.ª geração; 25 anos por geração', () => {
    expect(YEARS_PER_GENERATION).toBe(25)
    expect(generationForYear(2026, 2026)).toMatchObject({ generation: 1, yearInGeneration: 1, yearsSinceFounding: 1 })
    expect(generationForYear(2050, 2026)).toMatchObject({ generation: 1, yearInGeneration: 25 })
    expect(generationForYear(2051, 2026)).toMatchObject({ generation: 2, yearInGeneration: 1, yearsSinceFounding: 26 })
    // Em 100 anos: 5.ª geração, ano 1 — continua legível.
    expect(generationForYear(2126, 2026).label).toBe('5.ª geração · ano 1')
    expect(generationForYear(2053, 2026).longLabel).toBe('2.ª geração, ano 3 (ano 28 desde a fundação)')
  })

  it('aldeia nova guarda ano de fundação; save antigo estima dos ticks', () => {
    const world = createInitialWorld({}, 42, new Date(2026, 11, 22, 10))
    expect(world.villageProfile?.foundedYear).toBe(2026)
    expect(generationOf(world).label).toBe('1.ª geração · ano 1')

    delete world.villageProfile!.foundedYear
    world.clock.year = 2053
    world.clock.totalTicks = 24 * 365 * 27
    expect(generationOf(world)).toMatchObject({ generation: 2, yearInGeneration: 3 })
  })

  it('mudança de geração vira marco no diário (uma só vez)', () => {
    const world = createInitialWorld({}, 42, new Date(2026, 11, 22, 10))
    // Véspera do ano 26 desde a fundação: 31 dez 2050, 23h.
    Object.assign(world.clock, { year: 2050, month: 12, day: 31, hour: 23, weekday: 6 })
    stepTick(world)
    const marks = world.diary.filter((d) => d.title.includes('2.ª geração'))
    expect(marks).toHaveLength(1)
    expect(marks[0].isMilestone).toBe(true)
    expect(marks[0].text).toContain('ano 26 desde a fundação')
    stepTick(world)
    expect(world.diary.filter((d) => d.title.includes('2.ª geração'))).toHaveLength(1)
  })

  it('Gazeta, topo, landing e diário mostram a geração', () => {
    const world = createInitialWorld({}, 42, new Date(2026, 11, 22, 10))
    const ed = generateWeeklyNewspaper(world)
    expect(ed.dateRange).toContain('1.ª geração · ano 1')
    expect(topbar).toContain('generationOf(world).label')
    expect(landing).toContain('generationOf(world).longLabel')
    expect(diary).toContain('generationLabelForYear(world, entry.year)')
  })
})
