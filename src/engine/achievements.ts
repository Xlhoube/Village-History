// Marcos/conquistas da aldeia
import type { WorldState } from '../types/simulation'
import { addDiaryEntry } from './diary'
const DEFS:{id:string;title:string;description:string;test:(w:WorldState)=>boolean}[]=[
 {id:'pop20',title:'Aldeia a crescer',description:'20 residentes vivos',test:w=>w.residents.filter(r=>r.alive&&!r.emigrated).length>=20},
 {id:'pop30',title:'Quase uma vila',description:'30 residentes vivos',test:w=>w.residents.filter(r=>r.alive&&!r.emigrated).length>=30},
 {id:'primeiro_bebe',title:'Primeiro bebé',description:'Nasceu uma criança na aldeia',test:w=>w.diary.some(d=>d.category==='nascimento')},
 {id:'primeiro_casamento',title:'Primeiro casamento',description:'Celebrou-se um casamento',test:w=>w.diary.some(d=>d.category==='casamento')},
 {id:'ano1',title:'Um ano de história',description:'A crónica fez um ano',test:w=>w.clock.totalTicks>=24*365},
 {id:'jornal10',title:'Gazeta consolidada',description:'10 edições da Gazeta',test:w=>w.newspapers.length>=10},
 {id:'album7',title:'Semana em imagens',description:'7 fotos diárias no álbum',test:w=>w.photos.length>=7},
 {id:'mural20',title:'Mural animado',description:'20 posts no mural',test:w=>(w.wallPosts?.length??0)>=20},
 {id:'presidente',title:'Junta eleita',description:'Há presidente da Junta',test:w=>Boolean(w.juntaPresidentId)},
 {id:'rico',title:'Prosperidade',description:'Um residente passou dos 5000€',test:w=>w.residents.some(r=>r.alive&&r.money>=5000)},
]
export function stepAchievements(state:WorldState,newDay:boolean):number{
  if(!newDay) return 0
  state.achievements??=[]; let n=0
  for(const d of DEFS){ if(state.achievements.some(a=>a.id===d.id)||!d.test(state)) continue
    state.achievements.unshift({id:d.id,title:d.title,description:d.description,tick:state.clock.totalTicks}); n++
    addDiaryEntry(state,{category:'evolucao',title:`🏆 Marco: ${d.title}`,text:d.description,isMilestone:true})
  }
  return n
}
export const ACHIEVEMENT_TOTAL=DEFS.length
