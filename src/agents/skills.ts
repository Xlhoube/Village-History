// Competências por profissão: crescem com prática, afetam salário e reconhecimento
import type { Resident, WorldState } from '../types/simulation'
import { addMemory } from './memory'
export function skillOf(r:Resident):number{ return r.skillLevel??Math.min(70,Math.max(5,(r.age-16)*1.2+r.educationLevel*6)) }
export function skillTitle(r:Resident):string{const s=skillOf(r);return s>=90?'Mestre':s>=75?'Especialista':s>=50?'Experiente':s>=25?'Competente':'Aprendiz'}
export function wageMultiplier(r:Resident):number{return 0.85+skillOf(r)/200}
export function practiceSkill(state:WorldState,r:Resident):void{
  const before=skillOf(r); const gain=0.03*(0.6+r.personality.abertura/90)*(1-before/130)
  r.skillLevel=Math.min(100,Math.round((before+gain)*100)/100)
  for(const mark of [50,75,90]) if(before<mark&&r.skillLevel>=mark)
    addMemory(state,r,{type:'trabalho',summary:`Tornei-me ${skillTitle(r).toLowerCase()} em ${r.profession}. Anos de prática a dar frutos.`,importance:8,valence:8,locationId:r.locationId})
}
