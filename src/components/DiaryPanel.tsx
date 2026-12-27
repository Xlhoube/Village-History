import { Calendar, Camera, ScrollText } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { groupDiaryEntries, visitorGroupSummary } from '../engine/diaryGroups'
import { ACHIEVEMENT_DEFS } from '../engine/achievements'
import { isLikelyBlankPhotoDataUrl } from '../engine/persistence'
import { generationLabelForDate, generationLabelForTick, generationOf } from '../engine/generations'
import type { DiaryCategory, DiaryEntry, WorldState } from '../types/simulation'
import { eur } from '../format'

interface DiaryPanelProps {
  world: WorldState
  onSelectResident: (id: string) => void
}

const CATEGORY_LABELS: Record<DiaryCategory, string> = {
  conversa: 'Conversa',
  evento: 'Evento',
  economia: 'Economia',
  relacao: 'Relação',
  nascimento: 'Nascimento',
  gravidez: 'Gravidez',
  morte: 'Falecimento',
  casamento: 'Casamento',
  saude: 'Saúde',
  tempo: 'Tempo',
  evolucao: 'Evolução',
  destino: 'Governo Local',
  governo: 'Governo Local',
  visitante: 'Visitantes',
}

export function DiaryPanel({ world, onSelectResident }: DiaryPanelProps) {
  const [subTab, setSubTab] = useState<'cronica' | 'resumos' | 'album'>('cronica')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<string>('todos')
  const [year, setYear] = useState<string>('todos')
  const [residentId, setResidentId] = useState<string>('todos')
  const [summaryDate, setSummaryDate] = useState<string>('')
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(new Set())
  const [timelapseIdx, setTimelapseIdx] = useState<number|null>(null)
  const validPhotos = useMemo(()=>world.photos.filter(p=>!isLikelyBlankPhotoDataUrl(p.dataUrl)),[world.photos])
  const chronoPhotos = useMemo(()=>[...validPhotos].reverse(),[validPhotos])
  useEffect(()=>{ if(timelapseIdx===null) return; const id=setInterval(()=>setTimelapseIdx(i=>i===null?null:(i+1)%Math.max(1,chronoPhotos.length)),900); return ()=>clearInterval(id) },[timelapseIdx!==null,chronoPhotos.length])
  const toggleGroup = (id: string) =>
    setOpenGroups((curr) => {
      const next = new Set(curr)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const years = useMemo(() => {
    const set = new Set(world.diary.map((d) => d.year))
    return Array.from(set).sort((a, b) => b - a)
  }, [world.diary])

  const filtered = useMemo(() => {
    return world.diary.filter((entry) => {
      if (category !== 'todos' && entry.category !== category) return false
      if (year !== 'todos' && String(entry.year) !== year) return false
      if (residentId !== 'todos' && !entry.residentIds.includes(residentId)) return false
      if (query) {
        const q = query.toLowerCase()
        if (!entry.title.toLowerCase().includes(q) && !entry.text.toLowerCase().includes(q)) return false
      }
      return true
    })
  }, [world.diary, category, year, residentId, query])

  // Chegadas/partidas do mesmo dia juntas (só apresentação; filtros já aplicados)
  const listItems = useMemo(() => groupDiaryEntries(filtered), [filtered])

  const filteredSummaries = useMemo(() => {
    if (!summaryDate) return world.dailySummaries
    return world.dailySummaries.filter((s) => s.dateKey === summaryDate)
  }, [world.dailySummaries, summaryDate])

  const residentLinks = (entry: DiaryEntry) =>
    entry.residentIds.length > 0 ? (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: '0.75rem' }}>
        {entry.residentIds.map((rid) => {
          const res = world.residents.find((r) => r.id === rid)
          if (!res) return null
          return (
            <button key={rid} type="button" className="link-btn" onClick={() => onSelectResident(rid)}>
              {res.firstName}
            </button>
          )
        })}
      </div>
    ) : null

  const renderEntry = (entry: DiaryEntry) => (
    <article key={entry.id} className={`diary-entry ${entry.isMilestone ? 'milestone' : ''} ${entry.category === 'destino' ? 'destiny-entry' : ''}`}>
      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginBottom: 4 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className={`badge ${entry.category === 'destino' ? 'warm' : entry.isMilestone ? 'blue' : ''}`}>
            {CATEGORY_LABELS[entry.category]}
          </span>
          <strong>{entry.title}</strong>
        </div>
        <span style={{ fontSize: '0.75rem', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}
          title={`Calendário: ${String(entry.day).padStart(2, '0')}/${String(entry.month).padStart(2, '0')}/${entry.year}`}>
          🌱 {generationLabelForTick(entry.tick)} · {String(entry.hour).padStart(2, '0')}:00
          <span style={{ opacity: 0.75 }}> · {String(entry.day).padStart(2, '0')}/{String(entry.month).padStart(2, '0')}/{entry.year}</span>
        </span>
      </div>
      <p style={{ margin: '2px 0 6px', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>{entry.text}</p>
      {residentLinks(entry)}
    </article>
  )

  return (
    <div>
      <div className="subtab-bar">
        <button type="button" className={`btn ${subTab === 'cronica' ? 'primary' : ''}`} aria-pressed={subTab === 'cronica'} onClick={() => setSubTab('cronica')}>
          <ScrollText size={14} /> Crónica ({world.diary.length})
        </button>
        <button type="button" className={`btn ${subTab === 'resumos' ? 'primary' : ''}`} aria-pressed={subTab === 'resumos'} onClick={() => setSubTab('resumos')}>
          <Calendar size={14} /> Resumo do Dia ({world.dailySummaries.length})
        </button>
        <button type="button" className={`btn ${subTab === 'album' ? 'primary' : ''}`} aria-pressed={subTab === 'album'} onClick={() => setSubTab('album')}>
          <Camera size={14} /> Álbum ({validPhotos.length})
        </button>
      </div>

      <section className="card" aria-label="Marcos da aldeia" style={{marginBottom:14}}>
        <h3 style={{marginTop:0}}>🏆 Marcos ({world.achievements?.length ?? 0}/{ACHIEVEMENT_DEFS.length})</h3>
        <p style={{margin:'0 0 10px',fontSize:'0.86rem',color:'var(--text-secondary)'}}>🌱 {world.villageName} vai em {generationOf(world).label} — cada geração dura 25 anos (365 dias por ano, desde a fundação). Cada marco conquistado recebe <strong>+200€ do Governo Central</strong> para a Junta.</p>
        <div style={{display:'grid',gap:8}}>
          {ACHIEVEMENT_DEFS.map(def=>{
            const unlocked=world.achievements?.some(a=>a.id===def.id)
            const [current,target]=def.progress(world)
            const shown=target>=1000?`${eur(Math.floor(current))}/${eur(target)}`:`${Math.min(current,target)}/${target}`
            return (<div key={def.id} style={{display:'flex',justifyContent:'space-between',gap:10,flexWrap:'wrap',opacity:unlocked?1:0.72}}>
              <span>{unlocked?'🏆':'🔒'} <strong>{def.title}</strong> <span style={{color:'var(--text-secondary)',fontSize:'0.82rem'}}>— {def.description}</span></span>
              <span className={`badge ${unlocked?'open':''}`}>{unlocked?'Conquistado':shown}</span>
            </div>)
          })}
        </div>
      </section>

      {subTab === 'cronica' && (
        <>
          <div className="filter-bar">
            <input
              type="text"
              className="input"
              placeholder="Pesquisar na crónica..." aria-label="Pesquisar na crónica"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ minWidth: 220 }}
            />
            <select className="select" aria-label="Filtrar por tipo" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="todos">Todos os tipos</option>
              {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <select className="select" aria-label="Filtrar por ano" value={year} onChange={(e) => setYear(e.target.value)}>
              <option value="todos">Todos os anos</option>
              {years.map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>
            <select className="select" aria-label="Filtrar por residente" value={residentId} onChange={(e) => setResidentId(e.target.value)}>
              <option value="todos">Todos os residentes</option>
              {world.residents.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          {filtered.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: 24 }}>
              Nenhum acontecimento encontrado para os filtros selecionados.
              <div style={{marginTop:10}}><button type="button" className="btn" onClick={() => { setQuery(''); setCategory('todos'); setYear('todos'); setResidentId('todos') }}>Limpar filtros</button></div>
            </div>
          ) : (
            listItems.slice(0, 140).map((item) => {
              if (item.kind === 'entrada') return renderEntry(item.entry)
              const open = openGroups.has(item.id)
              const summary = visitorGroupSummary(item)
              return (
                <article key={item.id} className="diary-entry">
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginBottom: 4 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span className="badge">{CATEGORY_LABELS.visitante}</span>
                      <strong>Visitantes: {summary}</strong>
                    </div>
                    <span style={{ fontSize: '0.75rem', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}
                      title={`Calendário: ${String(item.day).padStart(2, '0')}/${String(item.month).padStart(2, '0')}/${item.year}`}>
                      🌱 {generationLabelForTick(item.entries[0]?.tick ?? 0)}
                    </span>
                  </div>
                  <p style={{ margin: '2px 0 6px', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                    {item.entries.map((e) => e.title).join(' · ')}
                  </p>
                  <button
                    type="button"
                    className="btn"
                    aria-expanded={open}
                    aria-label={`${open ? 'Fechar' : 'Ver'} detalhes dos visitantes de ${String(item.day).padStart(2, '0')}/${String(item.month).padStart(2, '0')}/${item.year}: ${summary}`}
                    onClick={() => toggleGroup(item.id)}
                  >
                    {open ? 'Fechar detalhes' : `Ver detalhes (${item.entries.length})`}
                  </button>
                  {open && (
                    <ul className="diary-group-list">
                      {item.entries.map((entry) => (
                        <li key={entry.id}>
                          <strong>
                            {String(entry.hour).padStart(2, '0')}:00 — {entry.title}
                          </strong>
                          <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>{entry.text}</div>
                          {residentLinks(entry)}
                        </li>
                      ))}
                    </ul>
                  )}
                </article>
              )
            })
          )}
        </>
      )}

      {subTab === 'resumos' && (
        <>
          <div className="filter-bar">
            <input
              type="date"
              className="input"
              value={summaryDate}
              onChange={(e) => setSummaryDate(e.target.value)}
            />
            {summaryDate && (
              <button type="button" className="btn" onClick={() => setSummaryDate('')}>
                Ver todos os dias
              </button>
            )}
          </div>

          {filteredSummaries.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: 24 }}>
              Sem resumos diários para a data selecionada.
            </div>
          ) : (
            <div className="cards-grid">
              {filteredSummaries.map((s, idx) => (
                <article key={s.id} className="card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                    <span className="badge blue">
                      {idx === 0 && !summaryDate ? 'Mais recente' : idx === 1 && !summaryDate ? 'Ontem' : s.dateKey}
                    </span>
                    <span style={{ fontSize: '0.74rem', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}
                      title={`Calendário: ${String(s.day).padStart(2, '0')}/${String(s.month).padStart(2, '0')}/${s.year}`}>
                      🌱 {generationLabelForDate(world, s.year, s.month, s.day)}
                    </span>
                  </div>
                  <h3 style={{ margin: '0 0 6px', fontFamily: 'var(--font-display)', fontSize: '1.05rem' }}>{s.headline}</h3>
                  <p style={{ margin: 0, fontSize: '0.83rem', color: 'var(--text-secondary)' }}>{s.narrative}</p>
                </article>
              ))}
            </div>
          )}
        </>
      )}

      {subTab === 'album' && (
        validPhotos.length === 0 ? (
          <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: 28 }}>
            O álbum "Foto do Dia" ainda está vazio. A primeira fotografia é tirada automaticamente entre as 10h e as 16h no Mapa Vivo.
          </div>
        ) : (
          <div>
            <div style={{display:'flex',gap:8,alignItems:'center',marginBottom:10}}>
              <button type="button" className="btn primary" onClick={()=>setTimelapseIdx(timelapseIdx===null?0:null)}>{timelapseIdx===null?'▶ Timelapse':'⏸ Parar timelapse'}</button>
              <span style={{color:'var(--text-secondary)',fontSize:'0.82rem'}}>{chronoPhotos.length} fotos diárias, da mais antiga à mais recente</span>
            </div>
            {timelapseIdx!==null && chronoPhotos[timelapseIdx] && (
              <figure className="card" style={{margin:'0 0 12px',padding:10}}>
                <img src={chronoPhotos[timelapseIdx].dataUrl} alt={chronoPhotos[timelapseIdx].caption} style={{width:'100%',borderRadius:6,display:'block'}}/>
                <figcaption style={{marginTop:8,fontWeight:700}}>{chronoPhotos[timelapseIdx].label} · {timelapseIdx+1}/{chronoPhotos.length}</figcaption>
              </figure>)}
          <div className="cards-grid">
            {validPhotos.map((photo) => (
              <figure key={photo.id} className="card" style={{ margin: 0, padding: 10 }}>
                <img
                  src={photo.dataUrl}
                  alt={photo.caption}
                  style={{ width: '100%', borderRadius: 6, display: 'block', border: '1px solid var(--border)' }}
                />
                <figcaption style={{ marginTop: 8 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.82rem' }}>{photo.label}</div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>{photo.caption}</div>
                </figcaption>
              </figure>
            ))}
          </div></div>
        )
      )}
    </div>
  )
}
