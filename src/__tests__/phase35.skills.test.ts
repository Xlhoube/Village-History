import {describe,it,expect} from 'vitest'
import {createInitialWorld,stepTicks} from '../engine/simulation'
import {practiceSkill,skillOf,wageMultiplier,skillTitle} from '../agents/skills'
describe('G competências',()=>{
 it('prática faz crescer e salário acompanha',()=>{
  const w=createInitialWorld({},2,new Date('2026-12-22T08:00:00'));const r=w.residents.find(x=>x.age>30)!;r.skillLevel=20
  const before=wageMultiplier(r);for(let i=0;i<500;i++)practiceSkill(w,r)
  expect(skillOf(r)).toBeGreaterThan(20);expect(wageMultiplier(r)).toBeGreaterThan(before);expect(skillTitle(r).length).toBeGreaterThan(0)
 })
 it('trabalho na simulação desenvolve competência',()=>{
  const w=createInitialWorld({},2,new Date('2026-12-22T08:00:00'));w.residents.forEach(r=>r.skillLevel=10);stepTicks(w,24*14)
  expect(Math.max(...w.residents.map(r=>r.skillLevel??0))).toBeGreaterThan(10)
 })
})
