import { useState } from 'react'
import { TEMPERAMENT_LABELS } from '../agents/personality'
import type { WorldState } from '../types/simulation'

interface ResidentsListProps {
  world: WorldState
  onSelectResident: (id: string) => void
}

export function ResidentsList({ world, onSelectResident }: ResidentsListProps) {
  const [filter, setFilter] = useState<'vivos' | 'todos' | 'falecidos'>('vivos')
  const [query, setQuery] = useState('')

  const filtered = world.residents.filter((r) => {
    if (filter === 'vivos' && !r.alive) return false
    if (filter === 'falecidos' && r.alive) return false
    if (query && !r.name.toLowerCase().includes(query.toLowerCase()) && !r.profession.toLowerCase().includes(query.toLowerCase())) {
      return false
    }
    return true
  })

  return (
    <div>
      <div className="filter-bar">
        <input
          type="text"
          className="input"
          placeholder="Pesquisar residente ou profissão..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select className="select" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="vivos">Vivos ({world.residents.filter((r) => r.alive).length})</option>
          <option value="falecidos">Falecidos ({world.residents.filter((r) => !r.alive).length})</option>
          <option value="todos">Todos ({world.residents.length})</option>
        </select>
      </div>

      <div className="cards-grid">
        {filtered.map((r) => (
          <div key={r.id} className="card" style={{ cursor: 'pointer' }} onClick={() => onSelectResident(r.id)}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>{r.name}</div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  {r.age} anos · {r.profession}
                </div>
              </div>
              <span className={`badge ${r.alive ? 'blue' : 'closed'}`}>
                {r.alive ? TEMPERAMENT_LABELS[r.temperament] : `† ${r.deathYear}`}
              </span>
            </div>

            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', margin: '8px 0' }}>
              {r.currentAction}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', fontFamily: 'var(--font-mono)' }}>
              <span>Saldo: {Math.round(r.money)}€</span>
              <span>Humor: {Math.round(r.mood)}</span>
              <span>Saúde: {Math.round(r.needs.saude)}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
