import { X } from 'lucide-react'
import type { Location, WorldState } from '../types/simulation'
import { eur } from '../format'
import { serviceDemand } from '../engine/staffing'
import { serviceDailyAccount, utilityConnections, PUBLIC_DAILY_FUNDING } from '../engine/government'

interface ServiceInspectorProps {
  location: Location
  world: WorldState
  onClose: () => void
  onSelectResident: (id: string) => void
}

export function ServiceInspector({ location, world, onClose, onSelectResident }: ServiceInspectorProps) {
  const service = location.serviceId ? world.services.find((s) => s.id === location.serviceId) : undefined
  const owner = service?.ownerId ? world.residents.find((r) => r.id === service.ownerId) : undefined
  const staff = (service?.employeeIds ?? [])
    .map((id) => world.residents.find((r) => r.id === id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r))

  const residentsHere = world.residents.filter((r) => r.alive && !r.emigrated && r.locationId === location.id)
  const houseResidents = (location.residentIds ?? [])
    .map((id) => world.residents.find((r) => r.id === id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r))

  return (
    <aside className="side-panel" id="service-inspector">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">{service ? service.name : location.name}</h2>
          <div className="panel-subtitle">{location.description}</div>
          {service && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
              <span className={`badge ${service.isOpen ? 'open' : 'closed'}`}>
                {service.isOpen ? 'Aberto agora' : `Fechado${service.closedReason ? `: ${service.closedReason}` : ''}`}
              </span>
              <span className="badge mono">
                {String(service.openHour).padStart(2, '0')}h–{String(service.closeHour).padStart(2, '0')}h
              </span>
            </div>
          )}
        </div>
        <button type="button" className="zoom-btn" onClick={onClose} title="Fechar painel" aria-label="Fechar painel">
          <X size={15} />
        </button>
      </div>

      {service && (
        <>
          <div className="info-grid">
            <div className="info-box">
              <div className="info-label">Caixa atual</div>
              <div className="info-value">{eur(service.cash)}</div>
            </div>
            {service.type === 'agua' || service.type === 'luz' ? (
              <>
                <div className="info-box">
                  <div className="info-label">Clientes ligados</div>
                  <div className="info-value">{utilityConnections(world, service).households + utilityConnections(world, service).buildings}</div>
                </div>
                <div className="info-box">
                  <div className="info-label">Faturas hoje</div>
                  <div className="info-value" style={{ color: 'var(--pinhal)' }}>
                    +{eur(service.utilityAccounts?.revenue ?? 0)}
                  </div>
                </div>
              </>
            ) : service.id in PUBLIC_DAILY_FUNDING ? (
              <>
                <div className="info-box">
                  <div className="info-label">Grátis · Junta paga/dia</div>
                  <div className="info-value">{eur(PUBLIC_DAILY_FUNDING[service.id])}</div>
                </div>
                <div className="info-box">
                  <div className="info-label">Entradas hoje</div>
                  <div className="info-value" style={{ color: 'var(--pinhal)' }}>
                    +{eur(serviceDailyAccount(service).revenue)}
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="info-box">
                  <div className="info-label">Clientes hoje</div>
                  <div className="info-value">{service.todayCustomerIds.length}</div>
                </div>
                <div className="info-box">
                  <div className="info-label">Receita hoje</div>
                  <div className="info-value" style={{ color: 'var(--pinhal)' }}>
                    +{eur(service.dailyRevenue)}
                  </div>
                </div>
              </>
            )}
            <div className="info-box">
              <div className="info-label">Despesa hoje</div>
              <div className="info-value" style={{ color: 'var(--terracota)' }}>
                -{eur(service.dailyExpenses)}
              </div>
            </div>
          </div>

          {(service.type === 'agua' || service.type === 'luz' || service.id in PUBLIC_DAILY_FUNDING) && (() => {
            const acc = serviceDailyAccount(service)
            const row = (label: string, value: number, color: string) => (
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ color: 'var(--text-muted)' }}>{label}</span>
                <strong style={{ color }}>{value > 0 ? '+' : value < 0 ? '−' : ''}{eur(Math.abs(value))}</strong>
              </div>
            )
            return (
              <div style={{ fontSize: '0.8rem', marginTop: 10, display: 'flex', flexDirection: 'column', gap: 2 }}>
                <strong>Conta corrente — hoje</strong>
                {row('Entradas', acc.revenue, 'var(--pinhal)')}
                {row('Despesas', -acc.expenses, 'var(--terracota)')}
                {row('Resultado', acc.result, acc.result >= 0 ? 'var(--pinhal)' : 'var(--terracota)')}
              </div>
            )
          })()}
          {(service.type === 'agua' || service.type === 'luz') && (() => {
            const c = utilityConnections(world, service)
            return (
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 8 }}>
                {c.households} casa(s) e {c.buildings} edifício(s) ligados{c.arrears > 0 ? ` · ${eur(c.arrears)} em atraso` : ''} — faturas diárias de cerca de {eur(c.expectedDaily)} entram na caixa de quem gere a rede.
              </div>
            )
          })()}
          {Object.values(service.payrollDue ?? {}).reduce((a, b) => a + b, 0) > 0 && (
            <div style={{ fontSize: '0.78rem', color: 'var(--terracota)', marginTop: 8 }}>
              Salários por pagar: {eur(Object.values(service.payrollDue ?? {}).reduce((a, b) => a + b, 0))} (pagamento diário; atraso fica registado)
            </div>
          )}
          {service.type !== 'igreja' && (() => {
            const info = serviceDemand(world, service)
            return (
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 8 }}>
                Demanda ≈ {Math.round(info.demand)}/dia · capacidade da equipa {info.capacity}/dia
                {info.demand > info.capacity ? ' — acima da produção, a contratar' : ''}
                {info.queue > 0 ? ` · fila agora: ${info.queue}` : ''}
              </div>
            )
          })()}
          <div className="section-heading">Equipa</div>
          {owner ? (
            <button type="button" className="list-item clickable" onClick={() => onSelectResident(owner.id)}>
              <span>
                <strong>{owner.name}</strong> <span className="badge blue">Responsável</span>
              </span>
              {owner.isSick && <span className="badge closed">Doente</span>}
            </button>
          ) : (
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Sem responsável atribuído.</div>
          )}
          {staff.map((emp) => (
            <button type="button" key={emp.id} className="list-item clickable" onClick={() => onSelectResident(emp.id)}>
              <span>{emp.name}</span>
              <span className="badge">{emp.isSick ? 'Doente' : `${eur(service.hourlyWage)}/h`}</span>
            </button>
          ))}

          {Object.keys(service.stock).length > 0 && (
            <>
              <div className="section-heading">Stock e Preços</div>
              {Object.values(service.stock).map((item) => {
                const pct = Math.round((item.quantity / Math.max(1, item.maxQuantity)) * 100)
                return (
                  <div key={item.id} style={{ marginBottom: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', marginBottom: 3 }}>
                      <span>{item.name}</span>
                      <span style={{ fontFamily: 'var(--font-mono)' }}>
                        {item.quantity}/{item.maxQuantity} · {eur(item.unitPrice)}
                      </span>
                    </div>
                    <div className="bar-track">
                      <div
                        className="bar-fill"
                        style={{
                          width: `${pct}%`,
                          background: pct < 20 ? '#b8542f' : '#2f6f55',
                        }}
                      />
                    </div>
                  </div>
                )
              })}
            </>
          )}
        </>
      )}

      {location.type === 'casa' && (
        <>
          <div className="section-heading">
            {location.housingKind === 'apartamentos' ? `Apartamentos · ${location.units ?? 4} frações · ${location.floors ?? 4} pisos · ` : ''}Moradores ({houseResidents.length}/{location.capacity}){location.apartmentYear ? ` · Prédio de ${location.apartmentYear} no lugar de ${location.replacedHouseName}` : ` · Construída em ${location.builtYear}`}
          </div>
          {houseResidents.length === 0 ? (
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{location.housingKind === 'apartamentos' ? 'Prédio atualmente desabitado.' : 'Casa atualmente desabitada.'}</div>
          ) : (
            houseResidents.map((r) => (
              <button type="button" key={r.id} className="list-item clickable" onClick={() => onSelectResident(r.id)}>
                <span>{r.name}</span>
                <span className="badge">{r.age} anos</span>
              </button>
            ))
          )}
        </>
      )}

      <div className="section-heading">Presentes agora ({residentsHere.length})</div>
      {residentsHere.length === 0 ? (
        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Ninguém neste local neste momento.</div>
      ) : (
        residentsHere.map((r) => (
          <button type="button" key={r.id} className="list-item clickable" onClick={() => onSelectResident(r.id)}>
            <div>
              <strong>{r.firstName}</strong>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{r.currentAction}</div>
            </div>
            <span className="badge">{r.age}a</span>
          </button>
        ))
      )}
    </aside>
  )
}
