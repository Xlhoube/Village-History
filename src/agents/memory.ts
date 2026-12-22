// Gestão de memória episódica dos residentes (guarda acontecimentos com importância e poda automática)

import type { Memory, MemoryType, Resident, WorldState } from '../types/simulation'

/** Regista uma nova memória episódica no residente e poda se ultrapassar o limite */
export function addMemory(
  state: WorldState,
  resident: Resident,
  params: {
    type: MemoryType
    summary: string
    importance: number
    valence: number
    relatedResidentId?: string
    locationId?: string
  }
): Memory {
  state.counters.memory += 1
  const memory: Memory = {
    id: `mem_${state.counters.memory}`,
    tick: state.clock.totalTicks,
    year: state.clock.year,
    day: state.clock.day,
    month: state.clock.month,
    type: params.type,
    summary: params.summary,
    importance: Math.max(1, Math.min(10, Math.round(params.importance))),
    valence: Math.max(-10, Math.min(10, Math.round(params.valence))),
    relatedResidentId: params.relatedResidentId,
    locationId: params.locationId,
  }

  resident.memories.unshift(memory)
  pruneMemories(resident, state.config.maxMemoriesPerResident)
  return memory
}

/** Mantém o limite de memórias preservando as mais importantes e mais recentes */
export function pruneMemories(resident: Resident, maxCount: number): void {
  if (resident.memories.length <= maxCount) return
  const scored = resident.memories.map((m, idx) => ({
    m,
    score: m.importance * 12 - Math.min(idx, 60) * 0.6,
  }))
  scored.sort((a, b) => b.score - a.score)
  resident.memories = scored
    .slice(0, maxCount)
    .map((s) => s.m)
    .sort((a, b) => b.tick - a.tick)
}

/** Recupera memórias relevantes envolvendo outro residente ou local */
export function recallMemories(
  resident: Resident,
  filter: { relatedResidentId?: string; locationId?: string; type?: MemoryType; limit?: number }
): Memory[] {
  const limit = filter.limit ?? 5
  return resident.memories
    .filter((m) => {
      if (filter.relatedResidentId && m.relatedResidentId !== filter.relatedResidentId) return false
      if (filter.locationId && m.locationId !== filter.locationId) return false
      if (filter.type && m.type !== filter.type) return false
      return true
    })
    .sort((a, b) => b.importance * 2 + b.tick / 10000 - (a.importance * 2 + a.tick / 10000))
    .slice(0, limit)
}

/** Calcula o peso emocional das memórias ligadas a um local (ex.: evitar após susto, preferir após alegria) */
export function locationMemoryBias(resident: Resident, locationId: string): number {
  let bias = 0
  for (const m of resident.memories) {
    if (m.locationId === locationId) {
      bias += m.valence * (m.importance / 6)
    }
  }
  return Math.max(-18, Math.min(18, bias))
}

/** Bias emocional por local, calculado numa só passagem pelas memórias */
export function locationMemoryBiasMap(resident: Resident): Map<string, number> {
  const map = new Map<string, number>()
  for (const m of resident.memories) {
    if (!m.locationId) continue
    map.set(m.locationId, (map.get(m.locationId) ?? 0) + m.valence * (m.importance / 6))
  }
  for (const [k, v] of map) map.set(k, Math.max(-18, Math.min(18, v)))
  return map
}

function reflectionText(state:WorldState,r:Resident,memories:Memory[]):{text:string,sentiment:number,aboutResidentId?:string}{
  if(memories.length===0){
    const sentiment=r.mood>=25?3:r.mood<=-25?-3:0
    const text=sentiment>0?`Tenho andado bem em ${state.villageName}. Quero continuar atrás do meu objetivo: ${r.lifeGoal.toLowerCase()}.`
      :sentiment<0?`Nem todos os dias têm sido fáceis. Preciso de abrandar e cuidar de mim, sem perder de vista ${r.lifeGoal.toLowerCase()}.`
      :`A vida em ${state.villageName} segue o seu ritmo. ${r.currentAction} — e penso no que quero a seguir: ${r.lifeGoal.toLowerCase()}.`
    return {text,sentiment}
  }
  const sentiment=Math.round(memories.reduce((a,m)=>a+m.valence*m.importance,0)/Math.max(1,memories.reduce((a,m)=>a+m.importance,0))*10)/10
  const byPerson=new Map<string,number>()
  for(const m of memories) if(m.relatedResidentId) byPerson.set(m.relatedResidentId,(byPerson.get(m.relatedResidentId)??0)+m.valence*m.importance)
  const top=[...byPerson.entries()].sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]))[0]
  const other=top?state.residents.find(x=>x.id===top[0]):undefined
  const strongest=[...memories].sort((a,b)=>b.importance-a.importance||b.tick-a.tick)[0]
  let text:string
  if(other&&top&&top[1]>=8) text=`${other.firstName} tem sido uma presença boa na minha vida. Quero retribuir.`
  else if(other&&top&&top[1]<=-8) text=`Ainda me custa o que se passou com ${other.firstName}. Preciso de distância — ou de uma conversa a sério.`
  else if(sentiment>=3) text=`Foi uma semana boa. ${strongest.summary} Fica-me na cabeça pelas melhores razões.`
  else if(sentiment<=-3) text=`Semana pesada. ${strongest.summary} Tenho de cuidar melhor de mim.`
  else text=`Semana tranquila em ${state.villageName}. ${strongest.summary}`
  return {text,sentiment,aboutResidentId:other?.id}
}
/** Reflexão semanal (Smallville). Pode ser chamada diariamente: só reflete quem não reflete há 7 dias. */
export function reflectWeekly(state: WorldState): number {
  let made=0
  for (const r of state.residents) {
    if(!r.alive||r.emigrated||r.lifeStage==='bebe') continue
    const last=r.reflections?.[0]?.tick
    if(last!==undefined&&state.clock.totalTicks-last<24*7) continue
    let recent=r.memories.filter(m=>state.clock.totalTicks-m.tick<=24*7)
    // Sem memórias recentes (save antigo/semana calma): usar as mais fortes
    // que existirem, em vez de deixar a ficha sem reflexão para sempre.
    if(recent.length<2) recent=[...r.memories].sort((a,b)=>b.importance-a.importance||b.tick-a.tick).slice(0,8)
    const refl=reflectionText(state,r,recent)
    r.reflections=[{tick:state.clock.totalTicks,...refl},...(r.reflections??[])].slice(0,12)
    made++
  }
  return made
}
/** Backfill para saves anteriores às reflexões: todos passam a ter uma visível. */
export function ensureReflections(state:WorldState,ageTicks=0):number{
  let made=0
  for(const r of state.residents){
    if(!r.alive||r.emigrated||r.lifeStage==='bebe') continue
    if((r.reflections?.length??0)>0) continue
    const memories=[...r.memories].sort((a,b)=>b.importance-a.importance||b.tick-a.tick).slice(0,8)
    r.reflections=[{tick:state.clock.totalTicks-ageTicks,...reflectionText(state,r,memories)}]
    made++
  }
  return made
}
/** Sentimento acumulado face a outra pessoa, a partir das memórias (quem ajudou/magoou). */
export function sentimentToward(resident:Resident, otherId:string):number{
  return resident.memories.filter(m=>m.relatedResidentId===otherId).reduce((a,m)=>a+m.valence*(m.importance/5),0)
}
