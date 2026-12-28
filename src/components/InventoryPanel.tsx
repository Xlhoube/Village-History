import { AlertTriangle, Coins, Package, Store, Warehouse } from 'lucide-react'
import { useMemo, useState } from 'react'
import { biomeById } from '../engine/biomes'
import { eur } from '../format'
import type { WorldState } from '../types/simulation'
import { useI18n, tBiome } from '../i18n'

interface InventoryPanelProps {
  world: WorldState
  onOpenMarket?: () => void
}

function stockColor(ratio: number): string {
  if (ratio >= 0.5) return 'var(--pinhal)'
  if (ratio >= 0.25) return 'var(--ouro)'
  return 'var(--perigo)'
}

export function InventoryPanel({ world, onOpenMarket }: InventoryPanelProps) {
  const { t } = useI18n()
  const [filter, setFilter] = useState<'todos' | 'baixo'>('todos')

  const biomeId = world.villageProfile?.biome ?? world.config.biome ?? 'costa'
  const biome = biomeById(biomeId)
  const biomeLabel = tBiome(t, biomeId)
  const specialties = world.villageProfile?.specialties ?? biome.specialties
  const lacks = world.villageProfile?.lacks ?? biome.lacks

  const warehouseEntries = useMemo(() => {
    const raw = world.villageProfile?.resources ?? {}
    return Object.entries(raw).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-PT'))
  }, [world.villageProfile?.resources])

  const warehouseTotal = useMemo(
    () => warehouseEntries.reduce((sum, [, qty]) => sum + Math.max(0, Math.round(qty)), 0),
    [warehouseEntries],
  )

  const activeServices = useMemo(
    () => world.services.filter((s) => !s.permanentlyClosed),
    [world.services],
  )

  const { serviceStockTotal, lowStockCount, servicesCashTotal } = useMemo(() => {
    let stockSum = 0
    let lowCount = 0
    let cashSum = 0
    for (const s of activeServices) {
      cashSum += s.cash ?? 0
      for (const item of Object.values(s.stock ?? {})) {
        stockSum += Math.max(0, Math.round(item.quantity))
        if (item.maxQuantity > 0 && item.quantity / item.maxQuantity < 0.25) {
          lowCount += 1
        }
      }
    }
    return { serviceStockTotal: stockSum, lowStockCount: lowCount, servicesCashTotal: cashSum }
  }, [activeServices])

  const visibleServices = useMemo(() => {
    return activeServices
      .map((s) => {
        const items = Object.values(s.stock ?? {})
        const shown = filter === 'baixo'
          ? items.filter((item) => item.maxQuantity > 0 && item.quantity / item.maxQuantity < 0.25)
          : items
        return { service: s, items: shown }
      })
      .filter((entry) => entry.items.length > 0)
  }, [activeServices, filter])

  const juntaBudget = world.government?.budget ?? 0

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* KPIs */}
      <div className="kpi-row" style={{ marginBottom: 0 }}>
        <div className="info-box">
          <div className="info-label"><Warehouse size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />{t('inventory.kpiWarehouse')}</div>
          <div className="info-value">{t('inventory.units', { count: warehouseTotal })}</div>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
            {warehouseEntries.length === 1 ? t('inventory.resourceOne') : t('inventory.resourceMany', { count: warehouseEntries.length })}
          </div>
        </div>
        <div className="info-box">
          <div className="info-label"><Package size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />{t('inventory.kpiServiceStock')}</div>
          <div className="info-value">{t('inventory.units', { count: serviceStockTotal })}</div>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
            {activeServices.length === 1 ? t('inventory.activeServiceOne') : t('inventory.activeServiceMany', { count: activeServices.length })}
          </div>
        </div>
        <div className="info-box">
          <div className="info-label"><AlertTriangle size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />{t('inventory.kpiAlerts')}</div>
          <div className="info-value" style={{ color: lowStockCount > 0 ? 'var(--perigo)' : 'var(--pinhal)' }}>
            {lowStockCount}
          </div>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
            {lowStockCount === 0 ? t('inventory.allStocked') : t('inventory.below25')}
          </div>
        </div>
        <div className="info-box">
          <div className="info-label"><Coins size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />{t('inventory.kpiTreasury')}</div>
          <div className="info-value">{eur(juntaBudget + servicesCashTotal)}</div>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
            {t('inventory.treasuryBreakdown', { junta: eur(juntaBudget), cash: eur(servicesCashTotal) })}
          </div>
        </div>
      </div>

      {/* Armazém da aldeia */}
      <section className="card" aria-label={t('inventory.kpiWarehouse')}>
        <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div>
            <h2 className="panel-title">{t('inventory.warehouseTitle', { village: world.villageName })}</h2>
            <div className="panel-subtitle">
              {t('inventory.warehouseSubtitle', { icon: biome.icon, biome: biomeLabel })}
            </div>
          </div>
          {onOpenMarket && (
            <button type="button" className="btn primary" onClick={onOpenMarket}>
              {t('inventory.openMarket')}
            </button>
          )}
        </div>

        {warehouseEntries.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            {t('inventory.emptyWarehouse')}
          </p>
        ) : (
          <div className="cards-grid">
            {warehouseEntries.map(([name, qty]) => {
              const isSpec = specialties.some((s) => s.toLowerCase() === name.toLowerCase())
              const isLack = lacks.some((l) => l.toLowerCase() === name.toLowerCase())
              return (
                <div key={name} className="info-box" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.86rem', textTransform: 'capitalize' }}>{name}</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 3 }}>
                      {isSpec && <span className="badge open">{t('inventory.specialty')}</span>}
                      {isLack && <span className="badge warm">{t('inventory.scarce')}</span>}
                    </div>
                  </div>
                  <div style={{ fontWeight: 700, fontSize: '1.05rem', fontFamily: 'var(--font-mono)' }}>
                    {Math.round(qty)}
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {lacks.length > 0 && (
          <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              {t('inventory.lacksLabel')}
            </span>
            {lacks.map((item) => (
              <span key={item} className="badge closed" style={{ textTransform: 'capitalize' }}>
                {item}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Stock nos serviços locais */}
      <section className="card" aria-label={t('inventory.localServicesTitle')}>
        <div className="panel-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 className="panel-title"><Store size={16} style={{ verticalAlign: 'middle', marginRight: 6 }} />{t('inventory.localServicesTitle')}</h2>
            <div className="panel-subtitle">{t('inventory.localServicesSubtitle')}</div>
          </div>
          <div role="group" aria-label={t('inventory.filterAria')} style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className={`btn${filter === 'todos' ? ' primary' : ''}`}
              style={{ padding: '4px 10px', fontSize: '0.76rem' }}
              aria-pressed={filter === 'todos'}
              onClick={() => setFilter('todos')}
            >
              {t('inventory.filterAll')}
            </button>
            <button
              type="button"
              className={`btn${filter === 'baixo' ? ' primary' : ''}`}
              style={{ padding: '4px 10px', fontSize: '0.76rem' }}
              aria-pressed={filter === 'baixo'}
              onClick={() => setFilter('baixo')}
            >
              {t('inventory.filterLow', { count: lowStockCount })}
            </button>
          </div>
        </div>

        {visibleServices.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            {filter === 'baixo' ? t('inventory.emptyLow') : t('inventory.emptyServices')}
          </p>
        ) : (
          <div className="cards-grid">
            {visibleServices.map(({ service, items }) => (
              <article key={service.id} className="info-box" style={{ display: 'grid', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingBottom: 6, borderBottom: '1px solid var(--border)' }}>
                  <strong style={{ fontSize: '0.88rem' }}>{service.name}</strong>
                  <span className="badge blue" style={{ fontFamily: 'var(--font-mono)' }}>
                    {eur(service.cash ?? 0)}
                  </span>
                </div>
                <div style={{ display: 'grid', gap: 8 }}>
                  {items.map((item) => {
                    const ratio = item.maxQuantity > 0 ? Math.min(1, Math.max(0, item.quantity / item.maxQuantity)) : 0
                    const color = stockColor(ratio)
                    return (
                      <div key={item.id} style={{ display: 'grid', gap: 3 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 6, fontSize: '0.8rem' }}>
                          <span style={{ fontWeight: 600 }}>{item.name}</span>
                          <span style={{ color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}>
                            {Math.round(item.quantity)}/{Math.round(item.maxQuantity)} · {eur(item.unitPrice)}
                          </span>
                        </div>
                        <div
                          role="progressbar"
                          aria-valuenow={Math.round(item.quantity)}
                          aria-valuemin={0}
                          aria-valuemax={Math.round(item.maxQuantity)}
                          aria-label={t('inventory.stockProgressAria', { name: item.name })}
                          style={{ height: 6, borderRadius: 999, background: 'var(--bg-muted)', overflow: 'hidden' }}
                        >
                          <div style={{ height: '100%', width: `${Math.round(ratio * 100)}%`, background: color, borderRadius: 999 }} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
