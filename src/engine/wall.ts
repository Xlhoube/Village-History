// Mural da aldeia: posts públicos dos habitantes (pensamentos, queixas, celebrações)
import type { WorldState } from '../types/simulation'
import { chance, pickOne } from './prng'
export function stepWall(state:WorldState,newDay:boolean):void{
  if(!newDay) return
  state.wallPosts??=[]
  const alive=state.residents.filter(r=>r.alive&&!r.emigrated&&r.age>=12)
  const posters=alive.filter(r=>chance(state,0.08+r.personality.extroversao/600)).slice(0,3)
  for(const r of posters){
    const refl=r.reflections?.[0]
    const ev=state.activeEvents[0]
    let text:string
    if(refl&&chance(state,0.45)) text=refl.text
    else if(ev&&chance(state,0.4)) text=`${ev.title} — quem mais está a acompanhar isto em ${state.villageName}?`
    else if(state.weather.condition==='chuva'||state.weather.condition==='temporal') text=`Chuva outra vez em ${state.villageName}. Café e conversa, é o remédio.`
    else if(r.mood>35) text=pickOne(state,[`Bom dia, ${state.villageName}! Hoje sinto-me capaz de tudo.`,`${r.currentAction} — e de coração cheio.`,'Há dias em que viver aqui sabe mesmo bem.'])
    else if(r.mood<-25) text=pickOne(state,['Dia difícil. Um abraço a quem também anda em baixo.','Preciso de mar, silêncio e tempo.'])
    else text=pickOne(state,[`${r.currentAction}. A vida segue em ${state.villageName}.`,'Alguém para um café mais logo?','O mar estava bonito hoje de manhã.'])
    const friends=alive.filter(x=>x.id!==r.id&&(r.relationships[x.id]?.friendship??0)>25)
    const comments=friends.slice(0,2).map(f=>({residentName:f.firstName,text:pickOne(state,['Concordo!','Estou contigo.','😄','Aparece no café e falamos.'])}))
    state.wallPosts.unshift({id:`wall_${state.clock.totalTicks}_${r.id}`,tick:state.clock.totalTicks,residentId:r.id,residentName:r.name,text,mood:Math.round(r.mood),likes:Math.min(20,friends.length+Math.max(0,Math.round(r.mood/12))),comments})
  }
  state.wallPosts=state.wallPosts.slice(0,60)
}
