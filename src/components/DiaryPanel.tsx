import { useMemo, useState } from 'react'
import type { DiaryCategory, WorldState } from '../types/simulation'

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
  morte: 'Falecimento',
  casamento: 'Casamento',
  saude: 'Saúde',
  tempo: 'Tempo',
  evolucao: 'Evolução',
}

export function DiaryPanel({ world, onSelectResident }: DiaryPanelProps) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<string>('todos')
  const [year, setYear] = useState<string>('todos')
  const [residentId, setResidentId] = useState<string>('todos')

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

  return (
    <div>
      <div className="filter-bar">
        <input
          type="text"
          className="input"
          placeholder="Pesquisar na crónica..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ minWidth: 220 }}
        />
        <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="todos">Todos os tipos</option>
          {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <select className="select" value={year} onChange={(e) => setYear(e.target.value)}>
          <option value="todos">Todos os anos</option>
          {years.map((y) => (
            <option key={y} value={String(y)}>
              {y}
            </option>
          ))}
        </select>
        <select className="select" value={residentId} onChange={(e) => setResidentId(e.target.value)}>
          <option value="todos">Todos os residentes</option>
          {world.residents.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="card">Nenhum acontecimento encontrado para os filtros selecionados.</div>
      ) : (
        filtered.slice(0, 120).map((entry) => (
          <article key={entry.id} className={`diary-entry ${entry.isMilestone ? 'milestone' : ''}`}>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginBottom: 4 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className={`badge ${entry.isMilestone ? 'blue' : ''}`}>
                  {CATEGORY_LABELS[entry.category]}
                </span>
                <strong>{entry.title}</strong>
              </div>
              <span style={{ fontSize: '0.75rem', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                {String(entry.day).padStart(2, '0')}/{String(entry.month).padStart(2, '0')}/{entry.year}{' '}
                {String(entry.hour).padStart(2, '0')}:00
              </span>
            </div>
            <p style={{ margin: '2px 0 6px', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>{entry.text}</p>
            {entry.residentIds.length > 0 && (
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
            )}
          </article>
        ))
      )}
    </div>
  )
}
