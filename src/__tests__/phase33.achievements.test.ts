import {describe,it,expect} from 'vitest'
import {createInitialWorld} from '../engine/simulation'
import {ACHIEVEMENT_DEFS,stepAchievements} from '../engine/achievements'
import {ensureGovernment} from '../engine/government'
describe('E marcos',()=>{
  it('desbloqueia uma vez, credita o prémio do tier do Governo Central e regista no diário',()=>{
    const w=createInitialWorld({},4,new Date('2026-12-22T08:00:00'))
    const gov=ensureGovernment(w)
    const before=gov.budget
    w.residents[0].money=6000
    const unlocked=stepAchievements(w,true)
    expect(unlocked).toBeGreaterThan(0)
    const n=w.achievements!.length
    const expectedGrant=w.achievements!.slice(0,unlocked).reduce((sum,a)=>sum+(ACHIEVEMENT_DEFS.find(d=>d.id===a.id)?.reward??0),0)
    expect(gov.budget).toBe(before+expectedGrant)
    expect(gov.ledger?.some(l=>l.label.startsWith('Governo Central — Marco:')&&l.amount===200)).toBe(true)
    expect(stepAchievements(w,true)).toBe(0)
    expect(w.achievements!.length).toBe(n)
    expect(gov.budget).toBe(before+expectedGrant)
    expect(w.diary.some(d=>d.title.includes('Marco')&&d.text.includes('200€'))).toBe(true)
    const t1=ACHIEVEMENT_DEFS.find(d=>d.tier===1)!
    const t4=ACHIEVEMENT_DEFS.find(d=>d.tier===4)!
    expect(t4.reward).toBeGreaterThan(t1.reward)
  })
})
