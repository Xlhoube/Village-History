import {describe,it,expect} from 'vitest'
import {createInitialWorld} from '../engine/simulation'
import {stepAchievements} from '../engine/achievements'
describe('E marcos',()=>{it('desbloqueia uma vez e regista no diário',()=>{const w=createInitialWorld({},4,new Date('2026-12-22T08:00:00'));w.residents[0].money=6000;expect(stepAchievements(w,true)).toBeGreaterThan(0);const n=w.achievements!.length;stepAchievements(w,true);expect(w.achievements!.length).toBe(n);expect(w.diary.some(d=>d.title.includes('Marco'))).toBe(true)})})
