import { describe,it,expect } from 'vitest'
import { createInitialWorld, stepTicks } from '../engine/simulation'
import { addMemory, reflectWeekly, sentimentToward } from '../agents/memory'
import { migrateWorldState } from '../engine/persistence'
describe('A memória+reflexão',()=>{
 it('reflexão semanal conclui sobre quem ajudou',()=>{
  const w=createInitialWorld({},42,new Date('2026-12-22T08:00:00')); const [a,b]=w.residents
  addMemory(w,a,{type:'social',summary:'Ajudou-me.',importance:8,valence:8,relatedResidentId:b.id})
  addMemory(w,a,{type:'social',summary:'Conversámos.',importance:6,valence:6,relatedResidentId:b.id})
  expect(sentimentToward(a,b.id)).toBeGreaterThan(0); expect(reflectWeekly(w)).toBeGreaterThan(0)
  expect(a.reflections?.[0].text).toContain(b.firstName)
 })
 it('migração e semana simulada sem partir',()=>{
  const w=createInitialWorld({},7,new Date('2026-12-22T08:00:00')); stepTicks(w,24*8)
  const m=migrateWorldState(JSON.parse(JSON.stringify(w))); expect(m.residents.every(r=>Array.isArray(r.reflections))).toBe(true)
 })
})
