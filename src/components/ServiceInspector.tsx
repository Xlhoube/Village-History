import { X } from 'lucide-react'
import type { Location, WorldState } from '../types/simulation'
import { eur } from '../format'
import { serviceDemand } from '../engine/staffing'
import { serviceDailyAccount, utilityConnections, PUBLIC_DAILY_FUNDING } from '../engine/government'
import { useI18n } from '../i18n'

interface ServiceInspectorProps {
  location: Location
  world: WorldState
  onClose: () => void
  onSelectResident: (id: string) => void
}

export function ServiceInspector({ location, world, onClose, onSelectResident }: ServiceInspectorProps) {
  const { t } = useI18n()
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
                {service.isOpen
                  ? t('services.openNow')
                  : service.closedReason
                    ? t('services.closedWithReason', { reason: service.closedReason })
                    : t('services.closed')}
              </span>
              <span className="badge mono">
                {String(service.openHour).padStart(2, '0')}h–{String(service.closeHour).padStart(2, '0')}h
              </span>
            </div>
          )}
        </div>
        <button type="button" className="zoom-btn" onClick={onClose} title={t('services.closePanelAria')} aria-label={t('services.closePanelAria')}>
          <X size={15} />
        </button>
      </div>

      {service && (
        <>
          <div className="info-grid">
            <div className="info-box">
              <div className="info-label">{t('services.currentCash')}</div>
              <div className="info-value">{eur(service.cash)}</div>
            </div>
            {service.type === 'agua' || service.type === 'luz' ? (
              <>
                <div className="info-box">
                  <div className="info-label">{t('services.connectedClients')}</div>
                  <div className="info-value">{utilityConnections(world, service).households + utilityConnections(world, service).buildings}</div>
                </div>
                <div className="info-box">
                  <div className="info-label">{t('services.invoicesToday')}</div>
                  <div className="info-value" style={{ color: 'var(--pinhal)' }}>
                    +{eur(service.utilityAccounts?.revenue ?? 0)}
                  </div>
                </div>
              </>
            ) : service.id in PUBLIC_DAILY_FUNDING ? (
              <>
                <div className="info-box">
                  <div className="info-label">{t('services.freeJuntaPays')}</div>
                  <div className="info-value">{eur(PUBLIC_DAILY_FUNDING[service.id])}</div>
                </div>
                <div className="info-box">
                  <div className="info-label">{t('services.incomeToday')}</div>
                  <div className="info-value" style={{ color: 'var(--pinhal)' }}>
                    +{eur(serviceDailyAccount(service).revenue)}
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="info-box">
                  <div className="info-label">{t('services.clientsToday')}</div>
                  <div className="info-value">{service.todayCustomerIds.length}</div>
                </div>
                <div className="info-box">
                  <div className="info-label">{t('services.revenueToday')}</div>
                  <div className="info-value" style={{ color: 'var(--pinhal)' }}>
                    +{eur(service.dailyRevenue)}
                  </div>
                </div>
              </>
            )}
            <div className="info-box">
              <div className="info-label">{t('services.expenseToday')}</div>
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
                <strong>{t('services.currentAccountToday')}</strong>
                {row(t('services.entries'), acc.revenue, 'var(--pinhal)')}
                {row(t('services.expenses'), -acc.expenses, 'var(--terracota)')}
                {row(t('services.result'), acc.result, acc.result >= 0 ? 'var(--pinhal)' : 'var(--terracota)')}
              </div>
            )
          })()}
          {(service.type === 'agua' || service.type === 'luz') && (() => {
            const c = utilityConnections(world, service)
            return (
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 8 }}>
                {t('services.utilitySummary', {
                  households: c.households,
                  buildings: c.buildings,
                  arrears: c.arrears > 0 ? t('services.utilityArrears', { amount: eur(c.arrears) }) : '',
                  expected: eur(c.expectedDaily),
                })}
              </div>
            )
          })()}
          {Object.values(service.payrollDue ?? {}).reduce((a, b) => a + b, 0) > 0 && (
            <div style={{ fontSize: '0.78rem', color: 'var(--terracota)', marginTop: 8 }}>
              {t('services.payrollDue', { amount: eur(Object.values(service.payrollDue ?? {}).reduce((a, b) => a + b, 0)) })}
            </div>
          )}
          {service.type !== 'igreja' && (() => {
            const info = serviceDemand(world, service)
            return (
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 8 }}>
                {t('services.demandLine', { demand: Math.round(info.demand), capacity: info.capacity })}
                {info.demand > info.capacity ? t('services.demandHiring') : ''}
                {info.queue > 0 ? t('services.demandQueue', { queue: info.queue }) : ''}
              </div>
            )
          })()}
          <div className="section-heading">{t('services.teamSection')}</div>
          {owner ? (
            <button type="button" className="list-item clickable" onClick={() => onSelectResident(owner.id)}>
              <span>
                <strong>{owner.name}</strong> <span className="badge blue">{t('services.ownerBadge')}</span>
              </span>
              {owner.isSick && <span className="badge closed">{t('services.sickBadge')}</span>}
            </button>
          ) : (
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{t('services.noOwnerAssigned')}</div>
          )}
          {staff.map((emp) => (
            <button type="button" key={emp.id} className="list-item clickable" onClick={() => onSelectResident(emp.id)}>
              <span>{emp.name}</span>
              <span className="badge">{emp.isSick ? t('services.sickBadge') : t('services.wagePerHour', { wage: eur(service.hourlyWage) })}</span>
            </button>
          ))}

          {Object.keys(service.stock).length > 0 && (
            <>
              <div className="section-heading">{t('services.stockPricesSection')}</div>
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
            {location.housingKind === 'apartamentos' ? t('services.apartmentsPrefix', { units: location.units ?? 4, floors: location.floors ?? 4 }) : ''}
            {t('services.residentsHeader', { count: houseResidents.length, capacity: location.capacity })}
            {location.apartmentYear
              ? t('services.apartmentBuilt', { year: location.apartmentYear, replaced: location.replacedHouseName ?? '' })
              : t('services.houseBuilt', { year: location.builtYear ?? '' })}
          </div>
          {houseResidents.length === 0 ? (
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              {location.housingKind === 'apartamentos' ? t('services.buildingUninhabited') : t('services.houseUninhabited')}
            </div>
          ) : (
            houseResidents.map((r) => (
              <button type="button" key={r.id} className="list-item clickable" onClick={() => onSelectResident(r.id)}>
                <span>{r.name}</span>
                <span className="badge">{t('services.ageYears', { age: r.age })}</span>
              </button>
            ))
          )}
        </>
      )}

      <div className="section-heading">{t('services.presentNow', { count: residentsHere.length })}</div>
      {residentsHere.length === 0 ? (
        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{t('services.nobodyHere')}</div>
      ) : (
        residentsHere.map((r) => (
          <button type="button" key={r.id} className="list-item clickable" onClick={() => onSelectResident(r.id)}>
            <div>
              <strong>{r.firstName}</strong>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{r.currentAction}</div>
            </div>
            <span className="badge">{t('services.ageShort', { age: r.age })}</span>
          </button>
        ))
      )}
    </aside>
  )
}
