import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createInitialWorld } from '../engine/simulation'
import { migrateWorldState } from '../engine/persistence'

const setup = { villageName: 'Pinhal Novo', biome: 'floresta' as const, demonym: 'pinhalenses' }
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v))

describe('fundação não nasce completa em nenhum caminho', () => {
  it('migração local/nuvem/importação não repõe edifícios da aldeia clássica', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Pinhal Novo', setup)
    const migrated = migrateWorldState(clone(s))
    expect(migrated.locations.map((l) => l.id).sort()).toEqual(['casa_1', 'casa_2', 'cemiterio', 'junta', 'praca'])
    expect(migrated.services).toHaveLength(0)
    expect(migrated.residents).toHaveLength(4)
    expect(migrated.edges.every((e) => ['casa_1', 'casa_2', 'cemiterio', 'junta', 'praca'].includes(e.from) && ['casa_1', 'casa_2', 'cemiterio', 'junta', 'praca'].includes(e.to))).toBe(true)
  })

  it('repara save de fundação já contaminado com edifícios sem serviço', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Pinhal Novo', setup)
    const classic = createInitialWorld({}, 42)
    const broken = clone(s)
    // simula o bug antigo: migração anterior injetou todas as localizações
    broken.locations = clone(classic.locations)
    broken.edges = clone(classic.edges)
    broken.residents[0].locationId = 'cafe'
    broken.residents[0].targetLocationId = 'padaria'
    const migrated = migrateWorldState(broken)
    expect(migrated.locations.map((l) => l.id).sort()).toEqual(['casa_1', 'casa_2', 'cemiterio', 'junta', 'praca'])
    expect(migrated.residents[0].locationId).toBe(migrated.residents[0].homeId)
    expect(migrated.residents[0].targetLocationId).toBe(migrated.residents[0].homeId)
  })

  it('mantém edifícios legítimos: casas construídas e serviços abertos', () => {
    const s = createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Pinhal Novo', setup)
    const grown = clone(s)
    const classic = createInitialWorld({}, 42)
    const mercadoLoc = classic.locations.find((l) => l.id === 'mercado')!
    const casa3 = { ...classic.locations.find((l) => l.id === 'casa_3')!, builtYear: 2026 }
    grown.locations.push(clone(mercadoLoc), clone(casa3))
    grown.services.push({
      id: 'srv_mercado', name: 'Mercado', type: 'mercado', locationId: 'mercado',
      ownerId: grown.residents[0].id, employeeIds: [], openHour: 9, closeHour: 19,
      openDays: [1, 2, 3, 4, 5, 6], isOpen: true, closedReason: null, stock: {},
      cash: 500, hourlyWage: 7, serviceFee: 5, dailyRevenue: 0, dailyExpenses: 0,
      todayCustomerIds: [], totalCustomers: 0, insolvencyDays: 0, permanentlyClosed: false,
    } as never)
    const migrated = migrateWorldState(grown)
    expect(migrated.locations.map((l) => l.id).sort()).toEqual(['casa_1', 'casa_2', 'casa_3', 'cemiterio', 'junta', 'mercado', 'praca'])
  })

  it('aldeia clássica continua a receber localizações em falta na migração', () => {
    const classic = createInitialWorld({}, 42)
    const raw = clone(classic)
    raw.locations = raw.locations.filter((l) => l.id !== 'cafe')
    const migrated = migrateWorldState(raw)
    expect(migrated.locations.some((l) => l.id === 'cafe')).toBe(true)
  })
})

describe('relva limpa, sem ruído de lente suja', () => {
  it('tile de relva sem grão denso nem flores brilhantes repetidas', () => {
    const src = readFileSync(new URL('../world/renderer/mapCanvas.ts', import.meta.url), 'utf8')
    const tile = src.slice(src.indexOf('private grassTile'), src.indexOf('private backdropGrass'))
    expect(tile).not.toContain('1100')
    expect(tile).not.toContain('#fbbf24')
    expect(tile).not.toContain('#f9a8d4')
  })

  it('tufos animados poucos, finos e suaves', async () => {
    const { ambientPlan } = await import('../world/renderer/ambient')
    const s = createInitialWorld({}, 42, new Date(2026, 5, 1, 10), 'Pinhal Novo', setup)
    expect(ambientPlan(s, 1000).grassTufts).toBeLessThanOrEqual(48)
    const src = readFileSync(new URL('../world/renderer/ambient.ts', import.meta.url), 'utf8')
    expect(src).not.toContain('ctx.lineWidth = 2.1')
  })
})
