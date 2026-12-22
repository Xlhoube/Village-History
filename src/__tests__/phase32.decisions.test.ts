import {describe,it,expect} from 'vitest'
import {createInitialWorld} from '../engine/simulation'
import {stepDecisions,resolveDecision} from '../engine/decisions'
describe('D cartas decisão',()=>{
 it('serviço em dificuldades gera carta; aprovar gasta ponto e ajuda',()=>{
  const w=createInitialWorld({},5,new Date('2026-12-22T08:00:00')); w.services[0].cash=10; const pts=w.destiny.points
  stepDecisions(w,true); expect(w.pendingDecision?.kind).toBe('subsidio_servico')
  expect(resolveDecision(w,true).ok).toBe(true); expect(w.destiny.points).toBe(pts-1); expect(w.services[0].cash).toBeGreaterThan(200); expect(w.pendingDecision).toBeNull()
 })
 it('rejeitar é grátis e sem carta não resolve',()=>{
  const w=createInitialWorld({},6,new Date('2026-12-22T08:00:00')); expect(resolveDecision(w,true).ok).toBe(false)
  w.residents.find(r=>r.age>=18)!.money=1; w.services.forEach(s=>s.cash=999); stepDecisions(w,true)
  const pts=w.destiny.points; expect(resolveDecision(w,false).ok).toBe(true); expect(w.destiny.points).toBe(pts)
 })
})
