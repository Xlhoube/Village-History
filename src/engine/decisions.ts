// Cartas de decisão raras: grandes momentos para aprovar/rejeitar.
// Aprovar consome 1 ponto da Mão do Destino (limitada); nunca força relações nem destinos pessoais.
import type { DecisionCard, WorldState } from '../types/simulation'
import { addDiaryEntry } from './diary'
import { chance, pickOne } from './prng'
import { triggerEvent } from './events'
import { spawnVisitor } from './visitors'
import { shiftMood } from '../agents/personality'
export function stepDecisions(state:WorldState,newDay:boolean):void{
  if(state.pendingDecision && state.clock.totalTicks>state.pendingDecision.expiresTick){
    addDiaryEntry(state,{category:'destino',title:'Carta de decisão expirou',text:`“${state.pendingDecision.title}” ficou sem resposta e a aldeia seguiu o seu caminho.`})
    state.pendingDecision=null; state.lastDecisionTick=state.clock.totalTicks
  }
  if(!newDay||state.pendingDecision) return
  if(state.clock.totalTicks-(state.lastDecisionTick??-9999)<24*10) return
  const struggling=state.services.find(s=>!s.permanentlyClosed&&(s.cash<60||s.insolvencyDays>0))
  const poor=state.residents.find(r=>r.alive&&!r.emigrated&&r.age>=18&&r.money<25)
  let card:DecisionCard|null=null
  const base={id:`dec_${state.clock.totalTicks}`,tick:state.clock.totalTicks,expiresTick:state.clock.totalTicks+24*3,cost:1}
  if(struggling) card={...base,kind:'subsidio_servico',targetId:struggling.id,title:`${struggling.name} em dificuldades`,body:`A tesouraria de ${struggling.name} está fraca. Um pequeno subsídio da Junta (1 ponto do Destino) daria fôlego ao serviço.`,approveLabel:'Apoiar o serviço',rejectLabel:'Deixar correr'}
  else if(poor) card={...base,kind:'ajuda_residente',targetId:poor.id,title:`${poor.firstName} anda apertado`,body:`${poor.name} está quase sem dinheiro. Um cabaz de apoio discreto (1 ponto do Destino) ajudaria sem humilhar.`,approveLabel:'Enviar cabaz',rejectLabel:'Não intervir'}
  else if(chance(state,0.05)) card={...base,kind:chance(state,0.5)?'festa':'visita',title:'Uma oportunidade para a aldeia',body:'Surgiu uma oportunidade rara: animar a praça ou trazer uma visita inesperada (1 ponto do Destino).',approveLabel:'Aproveitar',rejectLabel:'Passar'}
  if(card) state.pendingDecision=card
}
export function resolveDecision(state:WorldState,approve:boolean):{ok:boolean;message:string}{
  const card=state.pendingDecision; if(!card) return {ok:false,message:'Sem carta pendente.'}
  state.pendingDecision=null; state.lastDecisionTick=state.clock.totalTicks
  if(!approve){ addDiaryEntry(state,{category:'destino',title:`Decisão: não intervir — ${card.title}`,text:'O observador deixou a aldeia seguir o seu caminho.'}); return {ok:true,message:'Decisão registada: não intervir.'} }
  if(!state.config.destinyCooldownDisabled && state.destiny.points<card.cost){ state.pendingDecision=card; return {ok:false,message:'Sem pontos do Destino — a carta continua à espera.'} }
  if(!state.config.destinyCooldownDisabled) state.destiny.points-=card.cost
  state.destiny.totalInterventions+=1
  let msg=''
  if(card.kind==='subsidio_servico'){const s=state.services.find(x=>x.id===card.targetId); if(s){s.cash+=250;s.insolvencyDays=0;msg=`Subsídio entregue a ${s.name}.`}}
  else if(card.kind==='ajuda_residente'){const r=state.residents.find(x=>x.id===card.targetId); if(r){r.money+=120;shiftMood(r,14);msg=`Cabaz entregue a ${r.firstName}.`}}
  else if(card.kind==='festa'){triggerEvent(state,'festa');msg='Festa na praça aprovada!'}
  else {const v=spawnVisitor(state,pickOne(state,['comboio','barco'] as const));msg=v?`${v.name} chegou de visita.`:'A aldeia já tem visitantes que cheguem.'}
  addDiaryEntry(state,{category:'destino',title:`Carta aprovada: ${card.title}`,text:msg+' (1 ponto da Mão do Destino)',isMilestone:true})
  return {ok:true,message:msg}
}
