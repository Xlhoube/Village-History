import { CarFront, Ship, TrainFront } from 'lucide-react'
import { useEffect, useState } from 'react'
import { visitorAccessMissing, visitorKindLabel } from '../engine/visitors'
import { buildVillageAiContext, isAiEnabled, requestAiText } from '../engine/aiBrain'
import type { Visitor, WorldState } from '../types/simulation'
import { lodgingCapacity, lodgingOccupied } from '../engine/lodging'
import { eur } from '../format'

const aiVisitorCache = new Map<string, string>()

export function VisitorsPanel({ world }: { world: WorldState }) {
  const [selected, setSelected] = useState<Visitor | null>(null)
  const visitorCacheKey = selected ? `${world.villageName}:visitor:${selected.id}` : null
  const [aiVisitorNote, setAiVisitorNote] = useState<string | null>(
    () => (visitorCacheKey ? aiVisitorCache.get(visitorCacheKey) ?? null : null),
  )

  useEffect(() => {
    if (!selected || !visitorCacheKey) {
      setAiVisitorNote(null)
      return
    }
    const cached = aiVisitorCache.get(visitorCacheKey)
    if (cached) {
      setAiVisitorNote(cached)
      return
    }
    setAiVisitorNote(null)
    if (!isAiEnabled()) return
    let cancelled = false
    const facts = [
      `${selected.name}, ${selected.age} anos, ${visitorKindLabel(selected.kind)} de ${selected.origin}.`,
      `Veio de ${selected.transport} para ${selected.reason}.`,
      `Temperamento: ${selected.temperament}. Já gastou ${eur(selected.spent)}.`,
      selected.lodgingStatus === 'sem_cama' ? 'Não encontrou cama na aldeia.' : selected.lodgingStatus === 'hospedado' ? 'Está hospedado na pensão.' : '',
    ].filter(Boolean)
    void requestAiText('resumo', {
      facts,
      context: `Impressão curta (2 frases na 1.ª pessoa) de ${selected.name} sobre a sua visita a ${world.villageName}.`,
      village: buildVillageAiContext(world),
    }).then((res) => {
      if (cancelled || !res?.text) return
      aiVisitorCache.set(visitorCacheKey, res.text)
      setAiVisitorNote(res.text)
    }).catch(() => {})
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visitorCacheKey])
  const visitors = world.visitors ?? []
  const missingAccess = visitorAccessMissing(world)
  const hasStation = world.locations.some((l) => l.id === 'estacao_comboio')
  const hasPier = world.locations.some((l) => l.id === 'cais' && l.type === 'cais')
  const arrivalsText = hasStation && hasPier
    ? 'Chegadas de comboio (09:00/15:00) e barco (11:00/17:00)'
    : hasStation ? 'Chegadas de comboio (09:00/15:00) e de carrinha pela estrada'
    : hasPier ? 'Chegadas de barco (11:00/17:00) e de carrinha pela estrada'
    : 'Chegadas de carrinha pela estrada até à praça (ainda sem estação nem cais)'
  return (
    <div className="card">
      <div className="panel-header"><div>
        <h2 className="panel-title">Visitantes</h2>
        <div className="panel-subtitle">{arrivalsText} · {visitors.length}/{world.config.maxVisitors} presentes · alojamento: {lodgingCapacity(world) > 0 ? `${lodgingOccupied(world)}/${lodgingCapacity(world)} quartos ocupados` : 'sem pensão na aldeia'}{visitors.some(v=>v.lodgingStatus==='sem_cama') ? ` · ⚠️ ${visitors.filter(v=>v.lodgingStatus==='sem_cama').length} sem cama` : ''}</div>
      </div></div>
      {missingAccess.length > 0 && (
        <div className="info-box" style={{ marginBottom: 10, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
          🔒 Para receber visitantes (de comboio, autocarro ou carro próprio), a aldeia precisa de: <strong>{missingAccess.join(', ')}</strong>.
        </div>
      )}
      {visitors.length === 0 && <p style={{color:'var(--text-secondary)',fontSize:'0.85rem'}}>Sem visitantes agora. {missingAccess.length > 0 ? 'Assim que os acessos estiverem concluídos, começam a chegar.' : 'A aldeia aguarda a próxima chegada…'}</p>}
      {visitors.map(v => {
        const daysLeft = Math.max(0, Math.ceil((v.departureTick - world.clock.totalTicks)/24))
        const daysHere = Math.max(0, Math.floor((world.clock.totalTicks - v.arrivalTick)/24))
        const host = v.hostResidentId ? world.residents.find(r=>r.id===v.hostResidentId) : null
        return (
          <button type="button" key={v.id} className="list-item clickable" aria-pressed={selected?.id===v.id} onClick={()=>setSelected(v)}>
            <div><strong>{v.kind==='circo'?'🎪 ':''}{v.name}</strong>
              <div style={{fontSize:'0.72rem',color:'var(--text-secondary)'}}>
                {visitorKindLabel(v.kind)} de {v.origin} · {v.reason} · há {daysHere}d, parte em {daysLeft}d{host?` · anfitrião: ${host.name}`:v.lodgingStatus==='hospedado'?' · 🛏️ hospedado na pensão':v.lodgingStatus==='sem_cama'?' · ⚠️ sem alojamento':''}
              </div></div>
            <span className="badge">{v.transport==='comboio'?<TrainFront size={13}/>:v.transport==='barco'?<Ship size={13}/>:<CarFront size={13}/>} {v.transport}</span>
          </button>
        )
      })}
      {selected && (
        <div className="info-box" style={{marginTop:12}}>
          <div style={{fontWeight:700}}>{selected.name}, {selected.age} anos — {visitorKindLabel(selected.kind)}</div>
          <div style={{fontSize:'0.8rem',color:'var(--text-secondary)'}}>
            Veio de {selected.origin} de {selected.transport} para {selected.reason}. Temperamento {selected.temperament}.
            Já gastou {eur(selected.spent)} nos serviços locais{(selected.lodgingPaid??0)>0?` (inclui ${eur(selected.lodgingPaid??0)} de dormidas)`:''}. {selected.lodgingStatus==='sem_cama'?'⚠️ Sem cama na aldeia — desconfortável e a encurtar a estadia.':selected.lodgingStatus==='hospedado'?'🛏️ Hospedado na pensão.':selected.lodgingStatus==='anfitriao'?'Dorme em casa do anfitrião.':''}{selected.knownFace?' · cara conhecida na aldeia':''}
          </div>
          {aiVisitorNote && (
            <p style={{ fontSize: '0.8rem', color: 'var(--text-primary)', fontStyle: 'italic', margin: '6px 0 0' }}>
              ✉️ “{aiVisitorNote}”
            </p>
          )}
          <button type="button" className="btn" style={{marginTop:8}} onClick={()=>setSelected(null)}>Fechar ficha</button>
        </div>
      )}
    </div>
  )
}
