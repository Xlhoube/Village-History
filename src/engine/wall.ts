// Mural da aldeia: posts públicos dos habitantes (pensamentos, queixas, celebrações)
import type { Resident, WallPost, WorldState } from '../types/simulation'
import { chance, pickOne } from './prng'
import { demonymOf } from './biomes'

function hashText(text:string):number{let h=2166136261;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,16777619)}return h>>>0}
function makePost(state:WorldState,r:Resident,tick:number,variant=0):WallPost{
  const alive=state.residents.filter(x=>x.alive&&!x.emigrated&&x.age>=12)
  const refl=r.reflections?.[0]
  const ev=state.activeEvents?.[0]
  const milestone=state.diary.find(d=>d.isMilestone)
  let text:string
  if(variant===0&&refl) text=refl.text
  else if(variant===1&&milestone) text=`Ainda penso nisto: ${milestone.title}. ${state.villageName} guarda bem as suas histórias.`
  else if(ev&&variant===2) text=`${ev.title} — quem mais está a acompanhar isto em ${state.villageName}?`
  else if(state.weather.condition==='chuva'||state.weather.condition==='temporal') text=state.services.some(sv=>sv.id==='srv_cafe'&&!sv.permanentlyClosed)?`Chuva outra vez em ${state.villageName}. Café e conversa, é o remédio.`:`Chuva outra vez em ${state.villageName}. Conversa em casa, é o remédio.`
  else if(r.mood>35) text=pickOne(state,[`Bom dia, ${demonymOf(state)}! Hoje sinto-me capaz de tudo.`,`${r.currentAction} — e de coração cheio.`,'Há dias em que viver aqui sabe mesmo bem.'])
  else if(r.mood<-25) text=pickOne(state,['Dia difícil. Um abraço a quem também anda em baixo.',state.locations.some(l=>l.id==='praia')?'Preciso de mar, silêncio e tempo.':'Preciso de silêncio e tempo.'])
  else text=pickOne(state,[`${r.currentAction}. A vida segue em ${state.villageName}.`,state.services.some(sv=>sv.id==='srv_cafe'&&!sv.permanentlyClosed)?'Alguém para um café mais logo?':'Alguém para uma conversa na praça mais logo?',state.locations.some(l=>l.id==='praia')?'O mar estava bonito hoje de manhã.':'A praça estava bonita hoje de manhã.',`Entre ${r.profession.toLowerCase()} e a vida da aldeia, não me falta que fazer.`])
  const friends=alive.filter(x=>x.id!==r.id&&(r.relationships[x.id]?.friendship??0)>25)
  const comments=friends.slice(0,2).map(f=>({residentName:f.firstName,text:pickOne(state,['Concordo!','Estou contigo.','😄',state.services.some(sv=>sv.id==='srv_cafe'&&!sv.permanentlyClosed)?'Aparece no café e falamos.':'Aparece na praça e falamos.'])}))
  return {id:`wall_${tick}_${r.id}_${variant}`,tick,residentId:r.id,residentName:r.name,text,mood:Math.round(r.mood),likes:Math.min(20,friends.length+Math.max(0,Math.round(r.mood/12))),comments}
}
/** Garante posts visíveis em saves antigos/novos, sem duplicar os existentes. */
export function ensureWallPosts(state:WorldState,minimum=6):number{
  state.wallPosts??=[]
  if(state.wallPosts.length>=minimum) return 0
  const alive=state.residents.filter(r=>r.alive&&!r.emigrated&&r.age>=12)
    .sort((a,b)=>(b.personality.extroversao-a.personality.extroversao)||a.id.localeCompare(b.id))
  if(alive.length===0) return 0
  let added=0
  while(state.wallPosts.length<minimum){
    const i=state.wallPosts.length
    const r=alive[(i*2+hashText(state.villageName)%Math.max(1,alive.length))%alive.length]
    const tick=Math.max(0,state.clock.totalTicks-(minimum-i)*24+9)
    const post=makePost(state,r,tick,i%4)
    if(state.wallPosts.some(p=>p.id===post.id)) post.id=`${post.id}_bf${i}`
    state.wallPosts.push(post); added++
  }
  state.wallPosts.sort((a,b)=>b.tick-a.tick)
  return added
}
export function stepWall(state:WorldState,newDay:boolean):void{
  if(!newDay) return
  state.wallPosts??=[]
  const alive=state.residents.filter(r=>r.alive&&!r.emigrated&&r.age>=12)
  if(alive.length===0) return
  // Rotação diária determinística: há sempre 2-3 posts/dia (antes, o acaso
  // podia deixar o mural vazio durante dias, sobretudo em saves migrados).
  const day=Math.floor(state.clock.totalTicks/24)
  const ranked=[...alive].sort((a,b)=>hashText(`${day}|${a.id}`)-hashText(`${day}|${b.id}`))
  const count=Math.min(alive.length,2+(chance(state,0.55)?1:0))
  const posters=ranked.slice(0,count)
  posters.forEach((r,i)=>{
    if(state.wallPosts!.some(p=>p.residentId===r.id&&Math.floor(p.tick/24)===day)) return
    state.wallPosts!.unshift(makePost(state,r,state.clock.totalTicks,i))
  })
  state.wallPosts=state.wallPosts.slice(0,60)
}
