import { useState } from 'react'
import { X } from 'lucide-react'
import type { Location, WorldState } from '../types/simulation'
import { deceasedResidents, familyNames, graveLabel } from '../engine/cemetery'
import { useI18n } from '../i18n'

interface CemeteryPanelProps {
  location: Location
  world: WorldState
  onClose: () => void
  onSelectResident: (id: string) => void
}

/** Cemitério: consultar os mortos da aldeia e a sua informação.
 *  Tocar numa lápide abre a ficha completa do falecido. */
export function CemeteryPanel({ location, world, onClose, onSelectResident }: CemeteryPanelProps) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const dead = deceasedResidents(world).filter((r) =>
    !query || r.name.toLowerCase().includes(query.toLowerCase())
    || r.profession.toLowerCase().includes(query.toLowerCase())
    || (r.deathCause ?? '').toLowerCase().includes(query.toLowerCase()))
  const total = deceasedResidents(world).length

  return (
    <aside className="side-panel" id="cemetery-panel">
      <div className="panel-header">
        <div style={{ flex: 1 }}>
          <h2 className="panel-title">🪦 {location.name}</h2>
          <div className="panel-subtitle">
            {total === 0
              ? t('cemetery.emptySubtitle')
              : total === 1
                ? t('cemetery.buriedOne', { village: world.villageName })
                : t('cemetery.buriedMany', { count: total, village: world.villageName })}
          </div>
        </div>
        <button type="button" className="zoom-btn" onClick={onClose} title={t('cemetery.closeAria')} aria-label={t('cemetery.closeAria')}>
          <X size={15} />
        </button>
      </div>

      {total > 0 && (
        <input
          type="text"
          className="input"
          placeholder={t('cemetery.searchPlaceholder')}
          aria-label={t('cemetery.searchAria')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ width: '100%', marginBottom: 10 }}
        />
      )}

      {dead.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: 24 }}>
          {total === 0
            ? t('cemetery.emptyCard', { village: world.villageName })
            : t('cemetery.noMatches')}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {dead.map((r) => {
            const family = familyNames(world, r)
            return (
              <button
                type="button"
                key={r.id}
                className="card card-button"
                onClick={() => onSelectResident(r.id)}
                aria-label={t('cemetery.viewProfileAria', { name: r.name })}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                  <strong>† {r.name}</strong>
                  <span className="badge closed">{graveLabel(r)}</span>
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 4, lineHeight: 1.5 }}>
                  <div>{r.profession}{r.deathCause ? t('cemetery.causePrefix', { cause: r.deathCause }) : ''}</div>
                  {family.length > 0 && <div>👨‍👩‍👧 {family.join(' · ')}</div>}
                  {r.arrival && <div>🧭 {t('cemetery.arrivedFrom', { origin: r.arrival.origin, reason: r.arrival.reason })}</div>}
                  {r.lifeGoal && <div>🎯 {t('cemetery.lifeGoal', { goal: r.lifeGoal })}</div>}
                </div>
              </button>
            )
          })}
        </div>
      )}
    </aside>
  )
}
