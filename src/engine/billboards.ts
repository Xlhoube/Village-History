// Billboards publicitários dos serviços, produzidos pela Oficina Gráfica.
// Três painéis (passeio marítimo, estação, estrada para Gaia) com anúncios
// rotativos: o anunciante paga à gráfica, ganha clientes e ânimo; campanhas
// especiais (festas, turistas, eleições) ocupam um painel.
import type { BillboardCampaign, Service, WorldState } from '../types/simulation'
import { addDiaryEntry } from './diary'
import { clamp } from './prng'
import { eur } from '../format'

export interface BillboardPanel { id:string; label:string; x:number; y:number }
/** Posições em tiles (mapa 64×42), fora de edifícios e caminhos principais. */
export const BILLBOARD_PANELS: BillboardPanel[] = [
  { id:'praia', label:'Passeio marítimo', x:12.6, y:15.2 },
  { id:'estacao', label:'Estação', x:59.8, y:20.6 },
  { id:'estrada', label:'Estrada para Gaia', x:52.4, y:36.2 },
]

const DURATION_TICKS = 3*24
const CAMPAIGN_COST = 45

const SLOGANS: Record<string,{slogan:string;color:string;price:(s:Service)=>string}> = {
  cafe:{ slogan:'O café que sabe a mar', color:'#2563a6', price:s=>`Café ${fmt(s.stock.cafe?.unitPrice ?? 2)}€` },
  padaria:{ slogan:'Pão quente desde as seis', color:'#b45309', price:s=>`Broa ${fmt(s.stock.pao?.unitPrice ?? 2.5)}€` },
  mercado:{ slogan:'Da maré para a sua mesa', color:'#15803d', price:s=>`Peixe ${fmt(s.stock.peixe?.unitPrice ?? 8.5)}€/kg` },
  pesca:{ slogan:'Peixe do dia, sem intermediários', color:'#0e7490', price:s=>`${fmt(s.stock.peixe?.unitPrice ?? 5.5)}€/kg` },
  autocarro:{ slogan:'Gaia a um salto daqui', color:'#7c3aed', price:s=>`Bilhete ${fmt(s.serviceFee)}€` },
  oficina_grafica:{ slogan:'Imprimimos a aldeia inteira', color:'#be185d', price:()=>'Cartazes e painéis' },
  centro_saude:{ slogan:'Cuide de si, nós tratamos do resto', color:'#dc2626', price:()=>'Consultas abertas' },
}
function fmt(n:number):string{ return eur(n).replace(/€$/,'') }

function eligible(state:WorldState):Service[]{
  return state.services.filter(s=>!s.permanentlyClosed && SLOGANS[s.type] && s.type!=='centro_saude')
}

/** Campanha especial do momento (festa, turistas, eleições), se existir. */
function specialCampaign(state:WorldState):{serviceId:string;slogan:string;special:string}|null{
  if(state.campaign) return { serviceId:'srv_grafica', slogan:'Eleições na aldeia — vote!', special:'eleicoes' }
  if(state.activeEvents.some(e=>e.type==='turistas_verao'))
    return { serviceId:'srv_cafe', slogan:'Bem-vindos a Valadares!', special:'turistas' }
  if(state.clock.activeHoliday)
    return { serviceId:'srv_grafica', slogan:`${state.clock.activeHoliday} em Valadares!`, special:'festa' }
  return null
}

function makeCampaign(state:WorldState,service:Service,panelId:string,special?:string,sloganOverride?:string):BillboardCampaign{
  const def=SLOGANS[service.type]
  const tick=state.clock.totalTicks
  return {
    id:`bb_${tick}_${service.id}_${panelId}`,
    serviceId:service.id, serviceName:service.name,
    slogan:sloganOverride ?? def.slogan,
    priceLabel:def.price(service), color:def.color,
    panelId, startTick:tick, endTick:tick+DURATION_TICKS,
    cost: special?0:CAMPAIGN_COST, special,
  }
}

/**
 * Garante 3 painéis ocupados. Campanhas novas são pagas à Oficina Gráfica
 * (consome papel); a rotação entre painéis faz-se a cada dia.
 * Devolve o número de campanhas criadas.
 */
export function ensureBillboards(state:WorldState,charge=true):number{
  state.billboards??=[]
  const tick=state.clock.totalTicks
  state.billboards=state.billboards.filter(b=>b.endTick>tick)
  const grafica=state.services.find(s=>s.id==='srv_grafica')
  const pool=eligible(state)
  if(pool.length===0) return 0
  let created=0
  const special=specialCampaign(state)

  for(const panel of BILLBOARD_PANELS){
    if(state.billboards.some(b=>b.panelId===panel.id)) continue
    const advertised=new Set(state.billboards.map(b=>b.serviceId))
    // Painel da estação recebe a campanha especial, quando existe.
    let service:Service|undefined
    let spec:string|undefined, slogan:string|undefined
    if(panel.id==='estacao' && special && !state.billboards.some(b=>b.special===special.special)){
      service=state.services.find(s=>s.id===special.serviceId && !s.permanentlyClosed)
      spec=special.special; slogan=special.slogan
    }
    if(!service){
      // Rodízio determinístico por dia, preferindo quem ainda não anuncia
      // e quem tem caixa para pagar; serviços em dificuldades anunciam grátis
      // (a gráfica faz preço de amigo uma vez por ciclo).
      const day=Math.floor(tick/24)
      const ranked=[...pool].sort((a,b)=>
        (advertised.has(a.id)?1:0)-(advertised.has(b.id)?1:0) ||
        ((hash(`${day}|${a.id}`)%97)-(hash(`${day}|${b.id}`)%97)))
      service=ranked[0]
    }
    if(!service) continue
    const campaign=makeCampaign(state,service,panel.id,spec,slogan)
    if(charge && grafica && !grafica.permanentlyClosed && service.id!==grafica.id && campaign.cost>0){
      const paid=Math.min(campaign.cost,Math.max(0,service.cash-120))
      if(paid>0){
        service.cash-=paid; service.dailyExpenses+=paid
        grafica.cash+=paid; grafica.dailyRevenue+=paid
        state.todayCashCirculation=Math.round((state.todayCashCirculation+paid)*100)/100
      }
      campaign.cost=paid
      if(grafica.stock.papel) grafica.stock.papel.quantity=clamp(grafica.stock.papel.quantity-3,0,grafica.stock.papel.maxQuantity)
    }
    state.billboards.push(campaign); created++
    const owner=state.residents.find(r=>r.id===service.ownerId && r.alive)
    if(owner) owner.mood=clamp(owner.mood+4,-100,100)
  }
  if(created>0 && charge){
    const names=state.billboards.map(b=>b.serviceName).join(', ')
    addDiaryEntry(state,{category:'economia',title:'Novos painéis publicitários na aldeia',
      text:`A Oficina Gráfica instalou anúncios de ${names} no passeio marítimo, na estação e na estrada para Gaia.`,
      locationId:'oficina_grafica'})
  }
  return created
}

function hash(text:string):number{let h=2166136261;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,16777619)}return h>>>0}

/** Multiplicador de procura para um serviço anunciado (1 = sem anúncio). */
export function adBoostFactor(state:WorldState,serviceId:string):number{
  const tick=state.clock.totalTicks
  return (state.billboards??[]).some(b=>b.serviceId===serviceId && b.endTick>tick) ? 1.35 : 1
}

/** Passo horário: renova campanhas expiradas e traz clientes de passagem. */
export function stepBillboards(state:WorldState,newDay:boolean):void{
  ensureBillboards(state)
  if(newDay){
    // Rotação diária dos painéis: cada anúncio muda de sítio.
    const boards=state.billboards??[]
    if(boards.length>1){
      const panels=boards.map(b=>b.panelId)
      boards.forEach((b,i)=>{ b.panelId=panels[(i+1)%panels.length] })
    }
  }
  // Clientes atraídos pelo painel: receita de passagem enquanto aberto.
  const tick=state.clock.totalTicks
  for(const b of state.billboards??[]){
    if(b.endTick<=tick || b.special) continue
    const s=state.services.find(x=>x.id===b.serviceId)
    if(!s || !s.isOpen || s.type==='oficina_grafica') continue
    const extra=1.5+((hash(`${tick}|${s.id}`)%30)/10) // 1,5–4,4 €/h
    s.cash+=extra; s.dailyRevenue+=extra; s.totalCustomers+=1
    state.todayCashCirculation=Math.round((state.todayCashCirculation+extra)*100)/100
  }
}
