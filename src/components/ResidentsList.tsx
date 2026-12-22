import { UserPlus, X } from 'lucide-react'
import { useState } from 'react'
import { TEMPERAMENT_LABELS } from '../agents/personality'
import { Modal } from './Modal'
import type { NewResidentInput, Temperament, WorldState } from '../types/simulation'
import { PRESIDENT_INTERIM_LABEL, PRESIDENT_LABEL, isInterimPresident, juntaPresidentIdOf } from '../engine/government'
import { eur } from '../format'

interface ResidentsListProps {
  world: WorldState
  onSelectResident: (id: string) => void
  onAddResident: (input: NewResidentInput) => void
}

export function ResidentsList({ world, onSelectResident, onAddResident }: ResidentsListProps) {
  const [filter, setFilter] = useState<'vivos' | 'todos' | 'falecidos'>('vivos')
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)

  const houses = world.locations.filter((l) => l.type === 'casa')
  const [draft, setDraft] = useState<NewResidentInput>({
    firstName: '',
    lastName: '',
    gender: 'F',
    age: 28,
    profession: 'Artesã',
    homeId: houses[0]?.id ?? 'casa_1',
    workplaceServiceId: null,
    temperament: 'alegre',
    lifeGoal: `Viver bem em ${world.villageName}`,
  })

  const presidentId = juntaPresidentIdOf(world)
  const filtered = world.residents.filter((r) => {
    if (filter === 'vivos' && !r.alive) return false
    if (filter === 'falecidos' && r.alive) return false
    if (
      query &&
      !r.name.toLowerCase().includes(query.toLowerCase()) &&
      !r.profession.toLowerCase().includes(query.toLowerCase()) &&
      !(r.id === presidentId && PRESIDENT_LABEL.toLowerCase().includes(query.toLowerCase()))
    ) {
      return false
    }
    return true
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!draft.firstName.trim()) return
    onAddResident(draft)
    setAdding(false)
    setDraft({ ...draft, firstName: '', lastName: '' })
  }

  return (
    <div>
      <div className="filter-bar" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <input
            type="text"
            className="input"
            placeholder="Pesquisar residente ou profissão..." aria-label="Pesquisar residente ou profissão"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select className="select" aria-label="Filtrar residentes" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
            <option value="vivos">Vivos ({world.residents.filter((r) => r.alive).length})</option>
            <option value="falecidos">Falecidos ({world.residents.filter((r) => !r.alive).length})</option>
            <option value="todos">Todos ({world.residents.length})</option>
          </select>
        </div>

        <button id="add-resident-btn" type="button" className="btn primary" onClick={() => setAdding(true)}>
          <UserPlus size={14} /> Novo residente
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: 28 }}>
          {filter === 'falecidos'
            ? `Ainda não houve falecimentos registados em ${world.villageName}.`
            : 'Nenhum residente corresponde à pesquisa atual.'}
        </div>
      ) : (
        <div className="cards-grid">
          {filtered.map((r) => (
            <button type="button" key={r.id} className="card card-button" onClick={() => onSelectResident(r.id)}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>{r.name}</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    {r.age} anos · {r.profession}
                  </div>
                </div>
                <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                  {r.id === presidentId && r.alive && <span className="badge open">🏛️ {isInterimPresident(world, r.id) ? PRESIDENT_INTERIM_LABEL : PRESIDENT_LABEL}</span>}
                  <span className={`badge ${r.alive ? 'blue' : 'closed'}`}>
                    {r.alive ? TEMPERAMENT_LABELS[r.temperament] : `† ${r.deathYear}`}
                  </span>
                </span>
              </div>

              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', margin: '8px 0' }}>
                {r.currentAction}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', fontFamily: 'var(--font-mono)' }}>
                <span>Saldo: {eur(r.money)}</span>
                <span>Humor: {Math.round(r.mood)}</span>
                <span>Saúde: {Math.round(r.needs.saude)}</span>
              </div>
            </button>
          ))}
        </div>
      )}

      {adding && (
        <Modal label="Adicionar novo residente" onClose={() => setAdding(false)}>
          <form onSubmit={handleSubmit}>
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Adicionar Novo Residente</h2>
                <div className="panel-subtitle">Escolha nome, idade, profissão, casa e temperamento</div>
              </div>
              <button type="button" className="zoom-btn" aria-label="Fechar" onClick={() => setAdding(false)}>
                <X size={15} />
              </button>
            </div>

            <div className="info-grid">
              <div className="form-row">
                <label>Nome próprio *</label>
                <input
                  className="input"
                  required
                  value={draft.firstName}
                  onChange={(e) => setDraft({ ...draft, firstName: e.target.value })}
                />
              </div>
              <div className="form-row">
                <label>Apelido</label>
                <input
                  className="input"
                  value={draft.lastName}
                  onChange={(e) => setDraft({ ...draft, lastName: e.target.value })}
                />
              </div>
              <div className="form-row">
                <label>Género</label>
                <select
                  className="select"
                  value={draft.gender}
                  onChange={(e) => setDraft({ ...draft, gender: e.target.value as 'F' | 'M' })}
                >
                  <option value="F">Feminino</option>
                  <option value="M">Masculino</option>
                </select>
              </div>
              <div className="form-row">
                <label>Idade</label>
                <input
                  className="input"
                  type="number"
                  min={0}
                  max={95}
                  value={draft.age}
                  onChange={(e) => setDraft({ ...draft, age: Number(e.target.value) })}
                />
              </div>
            </div>

            <div className="form-row">
              <label>Profissão</label>
              <input
                className="input"
                value={draft.profession}
                onChange={(e) => setDraft({ ...draft, profession: e.target.value })}
              />
            </div>

            <div className="info-grid">
              <div className="form-row">
                <label>Casa</label>
                <select className="select" value={draft.homeId} onChange={(e) => setDraft({ ...draft, homeId: e.target.value })}>
                  {houses.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-row">
                <label>Temperamento</label>
                <select
                  className="select"
                  value={draft.temperament}
                  onChange={(e) => setDraft({ ...draft, temperament: e.target.value as Temperament })}
                >
                  {Object.entries(TEMPERAMENT_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-row">
              <label>Local de trabalho (opcional)</label>
              <select
                className="select"
                value={draft.workplaceServiceId ?? ''}
                onChange={(e) => setDraft({ ...draft, workplaceServiceId: e.target.value || null })}
              >
                <option value="">Sem trabalho fixo / Reformado / Estudante</option>
                {world.services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-row">
              <label>Objetivo de vida</label>
              <input
                className="input"
                value={draft.lifeGoal}
                onChange={(e) => setDraft({ ...draft, lifeGoal: e.target.value })}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
              <button type="button" className="btn" onClick={() => setAdding(false)}>
                Cancelar
              </button>
              <button type="submit" className="btn primary">
                Criar residente
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
