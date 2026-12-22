import {describe,it,expect} from 'vitest'
import {createInitialWorld} from '../engine/simulation'
import {stepDecisions,resolveDecision} from '../engine/decisions'
import {ensureGovernment} from '../engine/government'
describe('Governo Local — pedidos à Junta',()=>{
 it('serviço em dificuldades gera pedido; aprovar gasta orçamento e ajuda',()=>{
  const w=createInitialWorld({},5,new Date('2026-12-22T08:00:00')); w.services[0].cash=10
  const budget=ensureGovernment(w).budget
  stepDecisions(w,true); expect(w.pendingDecision?.kind).toBe('subsidio_servico')
  expect(w.pendingDecision?.requesterName).toBeTruthy(); expect(w.pendingDecision?.budgetCost).toBe(250)
  expect(resolveDecision(w,true).ok).toBe(true)
  expect(ensureGovernment(w).budget).toBe(budget-250); expect(w.services[0].cash).toBeGreaterThan(200); expect(w.pendingDecision).toBeNull()
  expect(w.diary.some(d=>d.category==='governo')).toBe(true)
 })
 it('rejeitar é grátis e sem pedido não resolve',()=>{
  const w=createInitialWorld({},6,new Date('2026-12-22T08:00:00')); expect(resolveDecision(w,true).ok).toBe(false)
  w.residents.find(r=>r.age>=18)!.money=1; w.services.forEach(s=>s.cash=999); stepDecisions(w,true)
  const budget=ensureGovernment(w).budget; expect(resolveDecision(w,false).ok).toBe(true); expect(ensureGovernment(w).budget).toBe(budget)
 })
 it('sem orçamento não aprova e o pedido fica à espera',()=>{
  const w=createInitialWorld({},7,new Date('2026-12-22T08:00:00')); w.services[0].cash=10; stepDecisions(w,true)
  ensureGovernment(w).budget=10
  expect(resolveDecision(w,true).ok).toBe(false); expect(w.pendingDecision).not.toBeNull()
 })
})
