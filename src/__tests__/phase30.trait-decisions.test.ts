import {describe,it,expect} from 'vitest'
import {createInitialWorld,stepTicks} from '../engine/simulation'
import {traitScoreFactor} from '../agents/utility'
import {addMemory} from '../agents/memory'
describe('B decisões por traços',()=>{
 it('extrovertido prefere local com gente; memória má afasta',()=>{
  const w=createInitialWorld({},3,new Date('2026-12-22T10:00:00'));const r=w.residents[0]
  w.residents.slice(1,6).forEach(x=>x.locationId='cafe'); r.locationId='praca'
  r.personality.extroversao=95; const social=traitScoreFactor(r,w,'cafe')
  r.personality.extroversao=5; const shy=traitScoreFactor(r,w,'cafe'); expect(social).toBeGreaterThan(shy)
  addMemory(w,r,{type:'conflito',summary:'Correu mal no café.',importance:9,valence:-9,locationId:'cafe'})
  expect(traitScoreFactor(r,w,'cafe')).toBeLessThan(shy)
 })
 it('semana simulada estável',()=>{const w=createInitialWorld({},9,new Date('2026-12-22T08:00:00'));stepTicks(w,24*7);expect(w.residents.some(r=>r.alive)).toBe(true)})
})
