import { describe, expect, it } from 'vitest'
// @ts-expect-error tipos node só nos testes
import { readFileSync } from 'node:fs'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { isValidWorldState, parseWorldJson } from '../engine/persistence'
import { clientIp, isRequestAllowed, getBrainConfig } from '../../api/_brain'

describe('Auditoria 22dez — correções', () => {
  it('API: sem Origin recusado; x-real-ip tem prioridade sobre x-forwarded-for', () => {
    const req = (headers: Record<string,string>) => ({ method:'POST', headers }) as never
    expect(isRequestAllowed(req({}), getBrainConfig({}))).toBe(false)
    expect(clientIp(req({'x-real-ip':'1.2.3.4','x-forwarded-for':'9.9.9.9'}))).toBe('1.2.3.4')
  })
  it('save importado com forma certa mas campos errados é rejeitado', () => {
    const s = createInitialWorld({ initialResidentCount: 14 }, 42)
    expect(isValidWorldState(JSON.parse(JSON.stringify(s)))).toBe(true)
    const bad = JSON.parse(JSON.stringify(s)); bad.residents[0].age = 'velho'
    expect(isValidWorldState(bad)).toBe(false)
    const bad2 = JSON.parse(JSON.stringify(s)); bad2.clock.totalTicks = -5
    expect(isValidWorldState(bad2)).toBe(false)
    expect(() => parseWorldJson('x'.repeat(13*1024*1024))).toThrow(/demasiado grande/)
  })
  it('escola (público) não monopoliza pedidos de subsídio à Junta', () => {
    const s = createInitialWorld({ initialResidentCount: 14 }, 42)
    stepTicks(s, 24*365)
    const escolaSubs = s.diary.filter(d=>d.title.includes('Subsídio para Escola'))
    expect(escolaSubs.length).toBe(0)
  }, 60000)
  it('headers de segurança e code-splitting presentes', () => {
    const vercel = readFileSync('vercel.json','utf8')
    expect(vercel).toContain('X-Content-Type-Options')
    expect(vercel).toContain('Permissions-Policy')
    const app = readFileSync('src/App.tsx','utf8')
    expect(app).toContain("lazy(() => import('./components/DiaryPanel')")
  })
})

import { eur } from '../format'
import { temperamentLabel } from '../agents/personality'
import { estimateLocalTaxes } from '../engine/government'
describe('Auditoria ao vivo — P0/P1', () => {
  it('decimais pt-PT e género', () => {
    expect(eur(1234.5)).toContain(',50')
    const s = createInitialWorld({ initialResidentCount: 14 }, 42)
    const f = s.residents.find(r=>r.gender==='F')!; f.temperament='calmo'
    expect(temperamentLabel(f)).toBe('Calma')
  })
  it('estimativa de imposto reconcilia com teto do orçamento', () => {
    const s = createInitialWorld({ initialResidentCount: 14 }, 42)
    s.government!.budget = 5000
    const est = estimateLocalTaxes(s)
    expect(est.total).toBe(0); expect(est.taxpayers).toBe(0); expect(est.cappedByBudget).toBe(true)
  })
  it('fullscreen sem Menu duplicado; modal regresso com fallback; reset com nome', () => {
    expect(readFileSync('src/components/VillageMap.tsx','utf8')).not.toContain('aria-label="Menu"')
    expect(readFileSync('src/App.tsx','utf8')).toContain('Dias calmos em')
    expect(readFileSync('src/components/ConfigModal.tsx','utf8')).toContain('resetTyped')
    expect(readFileSync('src/components/GovernmentModal.tsx','utf8')).toContain('Confirmar {Math.round(pendingRate*100)}%')
  })
})
