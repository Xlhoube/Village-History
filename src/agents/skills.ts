// Competências por profissão: crescem com prática, afetam salário e reconhecimento
import type { Resident, WorldState } from '../types/simulation'
import { addMemory } from './memory'

function hashText(text:string):number{let h=2166136261;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,16777619)}return (h>>>0)/4294967295}
/**
 * Competência inicial individual: anos de experiência têm retorno decrescente
 * (não saturam todos no mesmo teto), educação e traços contam, e uma variação
 * determinística por pessoa/profissão evita fichas clonadas.
 */
export function baselineSkill(r:Resident):number{
  const years=Math.max(0,Math.min(r.age,72)-16)
  const experience=58*(1-Math.exp(-years/24))
  const education=Math.min(100,Math.max(0,r.educationLevel??0))/100*18 // educationLevel é 0..100
  const traits=((r.personality?.conscienciosidade??50)-50)*0.16+((r.personality?.abertura??50)-50)*0.07
  const individual=(hashText(`${r.id}|${r.name}|${r.profession}`)-0.5)*24
  const childCap=r.age<12?18:r.age<16?32:r.age<18?45:92
  const retirement=r.age>72?Math.min(10,(r.age-72)*0.35):0
  return Math.round(Math.max(3,Math.min(childCap,8+experience+education+traits+individual-retirement))*10)/10
}
export function skillOf(r:Resident):number{return typeof r.skillLevel==='number'&&Number.isFinite(r.skillLevel)?r.skillLevel:baselineSkill(r)}
export function skillTitle(r:Resident):string{const s=skillOf(r);return s>=90?'Mestre':s>=75?'Especialista':s>=50?'Experiente':s>=25?'Competente':'Aprendiz'}
export function wageMultiplier(r:Resident):number{return 0.85+skillOf(r)/200}
export function practiceSkill(state:WorldState,r:Resident):void{
  const before=skillOf(r); const formed=(r.education?.completedAreas.length??0)>0?1.35:1 // formação acelera a prática
  const gain=0.03*formed*(0.55+(r.personality.abertura+r.personality.conscienciosidade)/180)*(1-before/130)
  r.skillLevel=Math.min(100,Math.round((before+gain)*100)/100)
  for(const mark of [50,75,90]) if(before<mark&&r.skillLevel>=mark)
    addMemory(state,r,{type:'trabalho',summary:`Tornei-me ${skillTitle(r).toLowerCase()} em ${r.profession}. Anos de prática a dar frutos.`,importance:8,valence:8,locationId:r.locationId})
}
