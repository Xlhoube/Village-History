import { describe, expect, it } from 'vitest'
import { createInitialWorld } from '../engine/simulation'
import { mapGrowth } from '../world/renderer/growth'

const setup = { villageName: 'Maré Nova', biome: 'costa' as const, demonym: 'marenovenses' }

describe('mapa de fundação por fases', () => {
  it('dia 1: praça, 2 casas, cemitério e Junta (avenida central) — sem campo, painéis, candeeiros nem passeio', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Maré Nova', setup)
    expect(s.locations.map((l) => l.id).sort()).toEqual(['casa_1', 'casa_2', 'cemiterio', 'junta', 'praca'])
    const g = mapGrowth(s)
    expect(g.phase).toBe(0)
    expect(g.lamps).toBe(0)
    expect(g.football).toBe(false)
    expect(g.billboards).toBe(false)
    expect(g.fountain).toBe(false)
    expect(g.gardens).toBe(false)
    expect(g.promenade).toBe(false)
    expect(g.umbrellas).toBe(false)
    expect(g.trails).toBe(false)
    // caminhos nascem dos edifícios: cada casa ligada à praça
    expect(s.edges).toHaveLength(4)
    expect(s.edges.every((e) => e.to === 'praca')).toBe(true)
  })

  it('infraestrutura surge com população/serviços; painéis só com gráfica', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Maré Nova', setup)
    const addResidents = (n: number) => {
      for (let i = 0; i < n; i++) s.residents.push({ ...s.residents[0], id: `extra_${s.residents.length}` })
    }
    addResidents(2) // 6 habitantes
    let g = mapGrowth(s)
    expect(g.phase).toBe(1)
    expect(g.lamps).toBe(0) // sem rede elétrica não há candeeiros
    expect(g.gardens).toBe(false) // horta só depois de semeada/paga na Junta
    expect(g.communityGarden).toBe(false)
    expect(g.football).toBe(false)
    expect(g.billboards).toBe(false)

    addResidents(4) // 10 habitantes
    g = mapGrowth(s)
    expect(g.phase).toBe(2)
    expect(g.promenade).toBe(true)
    expect(g.football).toBe(false)

    addResidents(4) // 14 habitantes
    g = mapGrowth(s)
    expect(g.phase).toBe(3)
    expect(g.football).toBe(true)
    expect(g.lamps).toBe(0) // crescida mas ainda sem rede elétrica
    expect(g.billboards).toBe(false) // ainda sem Oficina Gráfica

    s.services.push({ id: 'srv_grafica' } as never)
    expect(mapGrowth(s).billboards).toBe(true)
  })

  it('aldeia clássica/existente mantém toda a infraestrutura', () => {
    const s = createInitialWorld({}, 42)
    const g = mapGrowth(s)
    expect(g.phase).toBe(3)
    expect(g.lamps).toBe(9)
    expect(g.football).toBe(true)
    expect(g.billboards).toBe(true)
    expect(g.promenade).toBe(true)
  })
})
