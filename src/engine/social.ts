// Eventos sociais planeados + campanha eleitoral visível
import type { WorldState } from '../types/simulation'
import { addMemory } from '../agents/memory'
import { shiftMood } from '../agents/personality'
import { addDiaryEntry } from './diary'
import { pickOne } from './prng'
import { ensureGovernment } from './government'
function promisesFor(state:WorldState):string[]{
  const has=(id:string)=>state.services.some(sv=>sv.id===id&&!sv.permanentlyClosed)
  const out=['mais bancos e sombra na praça','festas populares todo o ano','caminhos e passeios arranjados']
  if(has('srv_pesca')&&has('srv_mercado')) out.push('apoiar a pesca e o mercado')
  else if(has('srv_mercado')) out.push('apoiar o mercado da aldeia')
  if(state.locations.some(l=>l.id==='praia')) out.push('arranjar os caminhos para a praia')
  if(has('srv_cafe')) out.push('um café com preços justos para todos')
  if(!has('srv_agua')) out.push('água canalizada para todas as casas')
  if(!has('srv_luz')) out.push('luz nas ruas e nas casas')
  if(!has('srv_saude')) out.push('um posto de saúde na aldeia')
  return out
}
export function stepSocial(state:WorldState,newDay:boolean):void{
  if(!newDay) return
  const alive=state.residents.filter(r=>r.alive&&!r.emigrated)
  // Aniversários
  for(const r of alive.filter(x=>x.birthMonth===state.clock.month&&x.birthDay===state.clock.day)){
    const guests=alive.filter(x=>x.id!==r.id&&((r.relationships[x.id]?.friendship??0)>20||r.parentIds.includes(x.id)||r.childIds.includes(x.id)||r.partnerId===x.id))
    shiftMood(r,18); guests.forEach(g=>shiftMood(g,7))
    addMemory(state,r,{type:'familia',summary:`Fiz ${r.age} anos rodeado de quem gosto.`,importance:8,valence:8,locationId:'praca'})
    addDiaryEntry(state,{category:'evento',title:`🎂 Aniversário de ${r.firstName} (${r.age} anos)`,text:guests.length?`${guests.map(g=>g.firstName).join(', ')} juntaram-se na praça para cantar os parabéns a ${r.name}.`:`${r.name} celebrou o aniversário em família${state.services.some(sv=>sv.id==='srv_padaria'&&!sv.permanentlyClosed)?', com bolo da padaria':''}.`,residentIds:[r.id,...guests.map(g=>g.id)],locationId:'praca'})
    state.wallPosts?.unshift({id:`wall_bday_${state.clock.totalTicks}_${r.id}`,tick:state.clock.totalTicks,residentId:r.id,residentName:r.name,text:`Hoje faço ${r.age} anos! Obrigado a quem passou pela praça 🎂`,mood:Math.round(r.mood),likes:guests.length+3,comments:guests.slice(0,2).map(g=>({residentName:g.firstName,text:'Parabéns! 🎉'}))})
  }
  // Jantar de sexta entre amigos (anfitrião rotativo)
  if(state.clock.weekday===5){
    const hosts=alive.filter(r=>r.age>=18); const host=hosts.length?hosts[Math.floor(state.clock.totalTicks/24)%hosts.length]:undefined
    if(host){ const guests=alive.filter(x=>x.id!==host.id&&(host.relationships[x.id]?.friendship??0)>15).slice(0,4)
      if(guests.length>=2){ shiftMood(host,10); guests.forEach(g=>{shiftMood(g,9); const rel=host.relationships[g.id]; if(rel) rel.friendship=Math.min(100,rel.friendship+3)})
        addDiaryEntry(state,{category:'evento',title:`Jantar em casa de ${host.firstName}`,text:`${guests.map(g=>g.firstName).join(', ')} jantaram em casa de ${host.name} — conversa até tarde.`,residentIds:[host.id,...guests.map(g=>g.id)],locationId:host.homeId}) } }
  }
  // Campanha eleitoral: semana antes das eleições de 12 de outubro
  const electionYear=ensureGovernment(state).nextElectionYear===state.clock.year
  if(electionYear&&state.clock.month===10&&state.clock.day>=5&&state.clock.day<12){
    if(!state.campaign||state.campaign.year!==state.clock.year){
      const cands=[...alive].filter(r=>r.age>=25).sort((a,b)=>(b.personality.extroversao+b.personality.amabilidade)-(a.personality.extroversao+a.personality.amabilidade)).slice(0,3)
      state.campaign={year:state.clock.year,candidateIds:cands.map(c=>c.id),promises:Object.fromEntries(cands.map(c=>[c.id,pickOne(state,promisesFor(state))]))}
      addDiaryEntry(state,{category:'evento',title:'Começou a campanha para a Junta',text:cands.map(c=>`${c.name} promete ${state.campaign!.promises[c.id]}`).join('; ')+'.',residentIds:cands.map(c=>c.id),locationId:'praca',isMilestone:true})
    } else {
      const cands=state.campaign.candidateIds.map(id=>alive.find(r=>r.id===id)).filter(Boolean)
      const speaker=cands[state.clock.day%cands.length]
      if(speaker) addDiaryEntry(state,{category:'evento',title:`Comício de ${speaker.firstName} na praça`,text:`Cartazes, megafone e promessa de ${state.campaign.promises[speaker.id]}. A aldeia ouviu — e opinou.`,residentIds:[speaker.id],locationId:'praca'})
    }
  }
  if(state.clock.month===10&&state.clock.day>12&&state.campaign?.year===state.clock.year) state.campaign=null
}
