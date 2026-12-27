import {describe,it,expect} from 'vitest'
import {createInitialWorld} from '../engine/simulation'
import {ACHIEVEMENT_CENTRAL_GOV_GRANT,stepAchievements} from '../engine/achievements'
import {ensureGovernment} from '../engine/government'
describe('E marcos',()=>{
  it('desbloqueia uma vez, credita 200€ do Governo Central e regista no diário',()=>{
    const w=createInitialWorld({},4,new Date('2026-12-22T08:00:00'))
    const gov=ensureGovernment(w)
    const before=gov.budget
    w.residents[0].money=6000
    const unlocked=stepAchievements(w,true)
    expect(unlocked).toBeGreaterThan(0)
    const n=w.achievements!.length
    expect(gov.budget).toBe(before+unlocked*ACHIEVEMENT_CENTRAL_GOV_GRANT)
    expect(gov.ledger?.some(l=>l.label.startsWith('Governo Central — Marco:')&&l.amount===ACHIEVEMENT_CENTRAL_GOV_GRANT)).toBe(true)
    expect(stepAchievements(w,true)).toBe(0)
    expect(w.achievements!.length).toBe(n)
    expect(gov.budget).toBe(before+unlocked*ACHIEVEMENT_CENTRAL_GOV_GRANT)
    expect(w.diary.some(d=>d.title.includes('Marco')&&d.text.includes('200€'))).toBe(true)
  })
})
