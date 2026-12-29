import { useState } from 'react'
import type { WorldState } from '../types/simulation'
import { PRESIDENT_INTERIM_LABEL, PRESIDENT_LABEL, isInterimPresident, juntaPresidentIdOf } from '../engine/government'
import { eur } from '../format'
import { useI18n, tTemperament } from '../i18n'

interface ResidentsListProps {
  world: WorldState
  onSelectResident: (id: string) => void
}

export function ResidentsList({ world, onSelectResident }: ResidentsListProps) {
  const { t } = useI18n()
  const [filter, setFilter] = useState<'vivos' | 'todos' | 'falecidos'>('vivos')
  const [query, setQuery] = useState('')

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

  return (
    <div>
      <div className="filter-bar">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <input
            type="text"
            className="input"
            placeholder={t('residents.searchPlaceholder')}
            aria-label={t('residents.searchAria')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select className="select" aria-label={t('residents.filterAria')} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
            <option value="vivos">{t('residents.filterAlive', { count: world.residents.filter((r) => r.alive).length })}</option>
            <option value="falecidos">{t('residents.filterDeceased', { count: world.residents.filter((r) => !r.alive).length })}</option>
            <option value="todos">{t('residents.filterAll', { count: world.residents.length })}</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: 28 }}>
          {filter === 'falecidos'
            ? t('residents.emptyDeceased', { village: world.villageName })
            : t('residents.emptySearch')}
        </div>
      ) : (
        <div className="cards-grid">
          {filtered.map((r) => (
            <button type="button" key={r.id} className="card card-button" onClick={() => onSelectResident(r.id)}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>{r.name}</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    {t('residents.ageProfession', { age: r.age, profession: r.profession })}
                  </div>
                  {r.age < 18 && r.arrival && r.arrival.kind !== 'nascimento' && (
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                      🧭 Chegou de {r.arrival.origin} com os pais
                    </div>
                  )}
                </div>
                <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                  {r.id === presidentId && r.alive && <span className="badge open">🏛️ {isInterimPresident(world, r.id) ? PRESIDENT_INTERIM_LABEL : PRESIDENT_LABEL}</span>}
                  <span className={`badge ${r.alive ? 'blue' : 'closed'}`}>
                    {r.alive ? tTemperament(t, r.temperament) : `† ${r.deathYear}`}
                  </span>
                </span>
              </div>

              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', margin: '8px 0' }}>
                {r.currentAction}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', fontFamily: 'var(--font-mono)' }}>
                <span>{t('residents.balance', { amount: eur(r.money) })}</span>
                <span>{t('residents.mood', { value: Math.round(r.mood) })}</span>
                <span>{t('residents.health', { value: Math.round(r.needs.saude) })}</span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
