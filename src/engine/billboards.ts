// Billboards publicitários dos serviços, produzidos pela Oficina Gráfica.
// Painéis só onde o sítio existe mesmo (passeio marítimo na costa já
// crescida, estação com estação, estrada com paragem) e só com a gráfica
// aberta: sem gráfica não há painéis nem diário a creditá-la, e nenhum
// serviço anuncia duas vezes ao mesmo tempo. O anunciante paga à gráfica,
// ganha clientes e ânimo; campanhas especiais (festas, turistas, eleições)
// ocupam o painel da estação, quando ele existe.
import type { BillboardCampaign, Service, WorldState } from '../types/simulation'
import { addDiaryEntry } from './diary'
import { clamp } from './prng'
import { eur } from '../format'
import { ensureGovernment, recordLedger } from './government'

export interface BillboardPanel { id:string; label:string; x:number; y:number }
/** Posições em tiles (mapa 64×42), fora de edifícios e caminhos principais. */
export const BILLBOARD_PANELS: BillboardPanel[] = [
  { id:'praia', label:'Passeio marítimo', x:12.6, y:15.2 },
  { id:'estacao', label:'Estação', x:59.8, y:20.6 },
  { id:'estrada', label:'Estrada Principal', x:52.4, y:36.2 },
]

/**
 * Painéis cujo sítio existe nesta aldeia. Numa fundação o passeio
 * marítimo só surge com o crescimento (fase 2 do mapa: 10 habitantes
 * ou 3 serviços); estação e paragem só quando esses locais nascerem.
 */
export function availableBillboardPanels(state:WorldState):BillboardPanel[]{
  const biome=state.villageProfile?.biome ?? state.config.biome ?? 'costa'
  const founding=Boolean(state.villageProfile?.founding)
  const pop=state.residents.filter(r=>r.alive && !r.emigrated).length
  const services=state.services.filter(s=>!s.permanentlyClosed).length
  const promenade=biome==='costa' && (!founding || pop>=10 || services>=3)
  return BILLBOARD_PANELS.filter(p=>
    p.id==='praia' ? promenade
    : p.id==='estacao' ? state.locations.some(l=>l.id==='estacao_comboio')
    : state.locations.some(l=>l.id==='paragem_autocarro'))
}

const DURATION_TICKS = 3*24
const CAMPAIGN_COST = 45

const SLOGANS: Record<string,{slogan:string;color:string;price:(s:Service)=>string}> = {
  cafe:{ slogan:'O café que sabe a mar', color:'#2563a6', price:s=>`Café ${fmt(s.stock.cafe?.unitPrice ?? 2)}€` },
  padaria:{ slogan:'Pão quente desde as seis', color:'#b45309', price:s=>`Broa ${fmt(s.stock.pao?.unitPrice ?? 2.5)}€` },
  mercado:{ slogan:'Da maré para a sua mesa', color:'#15803d', price:s=>`Peixe ${fmt(s.stock.peixe?.unitPrice ?? 8.5)}€/kg` },
  pesca:{ slogan:'Peixe do dia, sem intermediários', color:'#0e7490', price:s=>`${fmt(s.stock.peixe?.unitPrice ?? 5.5)}€/kg` },
  autocarro:{ slogan:'A cidade a um salto daqui', color:'#7c3aed', price:s=>`Bilhete ${fmt(s.serviceFee)}€` },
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
    return { serviceId:'srv_cafe', slogan:`Bem-vindos a ${state.villageName}!`, special:'turistas' }
  if(state.clock.activeHoliday)
    return { serviceId:'srv_grafica', slogan:`${state.clock.activeHoliday} em ${state.villageName}!`, special:'festa' }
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
    cost:CAMPAIGN_COST, special,
  }
}

/**
 * Ocupa os painéis cujo sítio existe, só com a Oficina Gráfica aberta
 * (serviço e edifício). Campanhas fantasma de saves antigos — painel
 * sem sítio, serviço fechado/inexistente ou o mesmo serviço repetido —
 * são retiradas. Campanhas novas são pagas à gráfica (consome papel);
 * a rotação entre painéis faz-se a cada dia.
 * Devolve o número de campanhas criadas.
 */
export function ensureBillboards(state:WorldState,charge=true):number{
  state.billboards??=[]
  const tick=state.clock.totalTicks
  const grafica=state.services.find(s=>s.id==='srv_grafica' && !s.permanentlyClosed)
  const graficaExists=Boolean(grafica && state.locations.some(l=>l.id===grafica.locationId))
  const panels=graficaExists ? availableBillboardPanels(state) : []
  const panelIds=new Set(panels.map(p=>p.id))
  const seenServices=new Set<string>()
  state.billboards=state.billboards.filter(b=>{
    if(b.endTick<=tick || !panelIds.has(b.panelId) || seenServices.has(b.serviceId)) return false
    if(!state.services.some(s=>s.id===b.serviceId && !s.permanentlyClosed)) return false
    seenServices.add(b.serviceId)
    return true
  })
  if(!graficaExists || panels.length===0) return 0
  const pool=eligible(state)
  if(pool.length===0) return 0
  let created=0
  const installed:{name:string;panel:string}[]=[]
  const special=specialCampaign(state)

  for(const panel of panels){
    if(state.billboards.some(b=>b.panelId===panel.id)) continue
    const advertised=new Set(state.billboards.map(b=>b.serviceId))
    // Painel da estação recebe a campanha especial, quando existe.
    let service:Service|undefined
    let spec:string|undefined, slogan:string|undefined
    if(panel.id==='estacao' && special && !advertised.has(special.serviceId)
      && !state.billboards.some(b=>b.special===special.special)){
      service=state.services.find(s=>s.id===special.serviceId && !s.permanentlyClosed)
      spec=special.special; slogan=special.slogan
    }
    if(!service){
      // Rodízio determinístico por dia entre quem ainda não anuncia e
      // consegue pagar a campanha inteira: sem pagador, sem painel.
      const day=Math.floor(tick/24)
      const ranked=pool.filter(s=>!advertised.has(s.id)).sort((a,b)=>
        (hash(`${day}|${a.id}`)%97)-(hash(`${day}|${b.id}`)%97))
      service=ranked.find(s=>s.id===grafica!.id || s.cash-120>=CAMPAIGN_COST)
    }
    if(!service) continue
    const campaign=makeCampaign(state,service,panel.id,spec,slogan)
    if(charge && grafica && service.id!==grafica.id && campaign.cost>0){
      const gov=ensureGovernment(state)
      const payerCash=spec ? gov.budget : service.cash-120
      if(payerCash<campaign.cost) continue
      const paid=campaign.cost
      if(spec){ gov.budget=Math.round((gov.budget-paid)*100)/100; recordLedger(state,'Painel publicitário da aldeia',-paid) }
      else { service.cash-=paid; service.dailyExpenses+=paid }
      grafica.cash+=paid; grafica.dailyRevenue+=paid
      state.todayCashCirculation=Math.round((state.todayCashCirculation+paid)*100)/100
      if(grafica.stock.papel) grafica.stock.papel.quantity=clamp(grafica.stock.papel.quantity-3,0,grafica.stock.papel.maxQuantity)
    }
    state.billboards.push(campaign); created++
    installed.push({name:service.name,panel:panel.label.toLowerCase()})
    const owner=state.residents.find(r=>r.id===service.ownerId && r.alive)
    if(owner) owner.mood=clamp(owner.mood+4,-100,100)
  }
  if(created>0 && charge){
    // Só os anúncios agora instalados, cada um no sítio onde ficou.
    const list=installed.map(i=>`${i.name} (${i.panel})`).join(', ')
    addDiaryEntry(state,{category:'economia',title:'Novos painéis publicitários na aldeia',
      text:`A Oficina Gráfica instalou ${created===1?'um anúncio':'anúncios'}: ${list}.`,
      locationId:grafica!.locationId})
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
