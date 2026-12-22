import {describe,it,expect} from 'vitest'
import {createInitialWorld,stepTicks} from '../engine/simulation'
import {stepSocial} from '../engine/social'
describe('F eventos sociais+campanha',()=>{
 it('aniversário celebra e publica no mural',()=>{
  const w=createInitialWorld({},8,new Date('2026-12-22T08:00:00'));const r=w.residents[0];r.birthMonth=w.clock.month;r.birthDay=w.clock.day
  stepSocial(w,true);expect(w.diary.some(d=>d.title.includes('Aniversário'))).toBe(true);expect(w.wallPosts?.some(p=>p.text.includes('anos'))).toBe(true)
 })
 it('campanha arranca antes das eleições e ano corre',()=>{
  const w=createInitialWorld({},8,new Date('2026-10-05T08:00:00'));w.juntaPresidentId=null;stepSocial(w,true)
  expect(w.campaign?.candidateIds.length).toBeGreaterThan(0);stepTicks(w,24*10);expect(w.juntaPresidentId).toBeTruthy()
 })
})
