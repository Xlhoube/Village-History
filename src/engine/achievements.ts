// Marcos/conquistas da aldeia
import type { WorldState } from '../types/simulation'
import { addDiaryEntry } from './diary'
import { BUDGET_CAP, ensureGovernment } from './government'

export const ACHIEVEMENT_CENTRAL_GOV_GRANT = 200
export interface AchievementDef{id:string;title:string;description:string;test:(w:WorldState)=>boolean;progress:(w:WorldState)=>[number,number]}
const alive=(w:WorldState)=>w.residents.filter(r=>r.alive&&!r.emigrated).length
/** Nascimento a sério: anúncio de gravidez («esperam um bebé») não conta. */
export const hasRealBirth=(w:WorldState)=>w.diary.some(d=>d.category==='nascimento'&&d.title.startsWith('Nascimento de'))
export const ACHIEVEMENT_DEFS:AchievementDef[]=[
 {id:'pop20',title:'Aldeia a crescer',description:'20 residentes vivos',test:w=>alive(w)>=20,progress:w=>[alive(w),20]},
 {id:'pop30',title:'Quase uma vila',description:'30 residentes vivos',test:w=>alive(w)>=30,progress:w=>[alive(w),30]},
 {id:'primeiro_bebe',title:'Primeiro bebé',description:'Nasceu uma criança na aldeia',test:w=>hasRealBirth(w),progress:w=>[hasRealBirth(w)?1:0,1]},
 {id:'primeiro_casamento',title:'Primeiro casamento',description:'Celebrou-se um casamento',test:w=>w.diary.some(d=>d.category==='casamento'),progress:w=>[w.diary.some(d=>d.category==='casamento')?1:0,1]},
 {id:'ano1',title:'Um ano de história',description:'A crónica fez um ano',test:w=>w.clock.totalTicks>=24*365,progress:w=>[Math.min(365,Math.floor(w.clock.totalTicks/24)),365]},
 {id:'jornal10',title:'Gazeta consolidada',description:'10 edições da Gazeta',test:w=>w.newspapers.length>=10,progress:w=>[w.newspapers.length,10]},
 {id:'album7',title:'Semana em imagens',description:'7 fotos diárias no álbum',test:w=>w.photos.length>=7,progress:w=>[w.photos.length,7]},
 {id:'mural20',title:'Mural animado',description:'20 posts no mural',test:w=>(w.wallPosts?.length??0)>=20,progress:w=>[w.wallPosts?.length??0,20]},
 {id:'presidente',title:'Junta eleita',description:'Há presidente da Junta',test:w=>Boolean(w.juntaPresidentId),progress:w=>[w.juntaPresidentId?1:0,1]},
 {id:'rico',title:'Prosperidade',description:'Um residente passou dos 5000€',test:w=>w.residents.some(r=>r.alive&&r.money>=5000),progress:w=>[Math.min(5000,Math.max(0,...w.residents.filter(r=>r.alive).map(r=>r.money))),5000]},
]
export function stepAchievements(state:WorldState,newDay:boolean,silent=false):number{
  if(!newDay) return 0
  state.achievements??=[]; let n=0
  for(const d of ACHIEVEMENT_DEFS){ if(state.achievements.some(a=>a.id===d.id)||!d.test(state)) continue
    state.achievements.unshift({id:d.id,title:d.title,description:d.description,tick:state.clock.totalTicks}); n++
    if(!silent){
      const gov=ensureGovernment(state)
      gov.budget=Math.min(BUDGET_CAP,Math.round((gov.budget+ACHIEVEMENT_CENTRAL_GOV_GRANT)*100)/100)
      gov.ledger=gov.ledger??[]
      gov.ledger.unshift({tick:state.clock.totalTicks,label:`Governo Central — Marco: ${d.title}`,amount:ACHIEVEMENT_CENTRAL_GOV_GRANT})
      addDiaryEntry(state,{category:'evolucao',title:`🏆 Marco: ${d.title}`,text:`${d.description} (+${ACHIEVEMENT_CENTRAL_GOV_GRANT}€ do Governo Central para a Junta)`,isMilestone:true})
    }
  }
  return n
}
/** Saves antigos: desbloquear já o que a história passada já cumpriu, sem spam no diário. */
export function backfillAchievements(state:WorldState):number{
  // Saves antigos desbloquearam «Primeiro bebé» só com a gravidez: retirar até nascer mesmo.
  if(!hasRealBirth(state)) state.achievements=(state.achievements??[]).filter(a=>a.id!=='primeiro_bebe')
  return stepAchievements(state,true,true)
}
export const ACHIEVEMENT_TOTAL=ACHIEVEMENT_DEFS.length
