import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { generateDailySummary, generateWeeklyNewspaper } from '../engine/summaries'
import { detectVillageProblems } from '../engine/problems'
import { APP_VERSION } from '../version'

const setup = { villageName: 'Pinhal Novo', biome: 'floresta' as const, demonym: 'pinhalenses' }
const founding = () => createInitialWorld({}, 42, new Date(2026, 5, 1, 9), 'Pinhal Novo', setup)

describe('textos só com serviços reais + versão visível (auditoria madrugada)', () => {
  it('resumo e Gazeta de aldeia sem serviços não falam de café/pesca/comércio', () => {
    const s = founding()
    expect(s.services).toHaveLength(0)
    const summary = generateDailySummary(s, 2026, 6, 2)
    expect(summary.narrative).not.toMatch(/café|mar/)
    const paper = generateWeeklyNewspaper(s)
    expect(paper.leadBody).not.toMatch(/pesca|café/)
    expect(paper.highlights.join(' ')).not.toMatch(/café|comércio abastecido/)
  })

  it('colonos sem serviço não contam como desemprego elevado', () => {
    const s = founding()
    stepTicks(s, 24 * 14)
    const problems = detectVillageProblems(s)
    expect(problems.some((p) => p.kind === 'desemprego' && p.severity >= 2)).toBe(false)
  }, 60_000)

  it('versão visível no Menu e coerente com version.json', () => {
    const topbar = readFileSync('src/components/TopBar.tsx', 'utf8')
    expect(topbar).toContain('Aldeia Viva v{APP_VERSION}')
    const versionJson = JSON.parse(readFileSync('public/version.json', 'utf8'))
    expect(versionJson.version).toBe(APP_VERSION)
  })
})
