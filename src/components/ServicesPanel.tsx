import type { WorldState } from '../types/simulation'
import { eur } from '../format'
import { utilityConnections } from '../engine/government'

interface ServicesPanelProps {
  world: WorldState
  onInspectLocation: (locationId: string) => void
}

export function ServicesPanel({ world, onInspectLocation }: ServicesPanelProps) {
  return (
    <div className="cards-grid">
      {world.services.map((s) => {
        const owner = s.ownerId ? world.residents.find((r) => r.id === s.ownerId) : undefined
        return (
          <button type="button" key={s.id} className="card card-button" onClick={() => onInspectLocation(s.locationId)}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>{s.name}</div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  Responsável: {owner ? owner.name : 'Por preencher'}
                </div>
              </div>
              <span className={`badge ${s.isOpen ? 'open' : 'closed'}`}>
                {s.isOpen ? 'Aberto' : 'Fechado'}
              </span>
            </div>

            {!s.isOpen && s.closedReason && (
              <div style={{ fontSize: '0.75rem', color: 'var(--perigo)', marginTop: 6 }}>{s.closedReason}</div>
            )}

            <div className="info-grid" style={{ marginTop: 10 }}>
              <div className="info-box">
                <div className="info-label">Caixa</div>
                <div className="info-value">{eur(s.cash)}</div>
              </div>
              <div className="info-box">
                <div className="info-label">{s.type === 'agua' || s.type === 'luz' ? 'Clientes ligados' : 'Clientes hoje'}</div>
                <div className="info-value">{s.type === 'agua' || s.type === 'luz'
                  ? utilityConnections(world, s).households + utilityConnections(world, s).buildings
                  : s.todayCustomerIds.length}</div>
              </div>
            </div>

            <div style={{ marginTop: 8, fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
              {Object.values(s.stock).length > 0
                ? Object.values(s.stock)
                    .map((st) => `${st.name}: ${st.quantity}`)
                    .join(' · ')
                : 'Serviço comunitário sem stock físico'}
            </div>
          </button>
        )
      })}
    </div>
  )
}
