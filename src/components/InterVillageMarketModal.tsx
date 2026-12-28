import { ArrowLeftRight, Package, Store, Truck, UserCheck, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { biomeById } from '../engine/biomes'
import { GOODS, MAX_EXCHANGE_PRICE, MAX_EXCHANGE_QUANTITY, realTransport, type RealTransport } from '../engine/interactions'
import { generateNeighborVillages } from '../engine/neighbors'
import { eur } from '../format'
import type { PartnerVillage, WorldState } from '../types/simulation'
import { Modal } from './Modal'
import { useI18n, tBiome } from '../i18n'

export interface DispatchShipmentParams {
  partner: PartnerVillage
  good: string
  quantity: number
  price: number
  transport: RealTransport
  managerName: string
}

interface InterVillageMarketModalProps {
  world: WorldState
  onDispatchShipment: (params: DispatchShipmentParams) => Promise<string | null>
  onClose: () => void
}

export function InterVillageMarketModal({
  world,
  onDispatchShipment,
  onClose,
}: InterVillageMarketModalProps) {
  const { t } = useI18n()
  const iv = world.interVillage
  const adults = useMemo(
    () =>
      world.residents
        .filter((r) => r.alive && !r.emigrated && r.age >= 18)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-PT')),
    [world.residents],
  )

  const manager = useMemo(
    () => (iv?.managerResidentId ? adults.find((r) => r.id === iv.managerResidentId) ?? null : null),
    [adults, iv?.managerResidentId],
  )

  const partners = useMemo<PartnerVillage[]>(() => {
    if (iv?.partners && iv.partners.length > 0) return iv.partners
    return generateNeighborVillages().map((n) => ({
      id: n.id,
      name: n.name,
      biome: n.biome,
      specialties: n.specialties,
      lacks: n.lacks,
      population: n.population,
      real: false,
    }))
  }, [iv?.partners])

  const availableGoods = useMemo(() => {
    const raw = world.villageProfile?.resources ?? {}
    return Object.entries(raw)
      .filter(([, qty]) => Math.floor(qty) >= 5)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-PT'))
  }, [world.villageProfile?.resources])

  const [partnerId, setPartnerId] = useState<string>(() => partners[0]?.id ?? '')
  const [good, setGood] = useState<string>(() => availableGoods[0]?.[0] ?? '')
  const [quantity, setQuantity] = useState<number>(10)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const selectedPartner = partners.find((p) => p.id === partnerId) ?? partners[0] ?? null
  const selectedGoodEntry = availableGoods.find(([g]) => g === good) ?? availableGoods[0] ?? null
  const maxQty = selectedGoodEntry ? Math.min(MAX_EXCHANGE_QUANTITY, Math.floor(selectedGoodEntry[1])) : 0
  const safeQty = maxQty >= 5 ? Math.min(maxQty, Math.max(5, quantity)) : 0

  const partnerLacksGood = Boolean(
    selectedPartner &&
      selectedGoodEntry &&
      selectedPartner.lacks.some((l) => l.toLowerCase() === selectedGoodEntry[0].toLowerCase()),
  )
  const unitBase = selectedGoodEntry ? (GOODS[selectedGoodEntry[0]]?.basePrice ?? 3.5) : 0
  const totalPrice = Math.min(
    MAX_EXCHANGE_PRICE,
    Math.round(unitBase * safeQty * (partnerLacksGood ? 1.15 : 1) * 100) / 100,
  )
  const transport = selectedPartner ? realTransport(world, selectedPartner.biome) : 'carrinha'

  const transportText = (tr: RealTransport): string => {
    if (tr === 'comboio') return t('market.transportTrain')
    if (tr === 'barco') return t('market.transportBoat')
    if (tr === 'autocarro') return t('market.transportBus')
    return t('market.transportVan')
  }

  const handleDispatch = async () => {
    if (!manager || !selectedPartner || !selectedGoodEntry || safeQty < 5) return
    setBusy(true)
    setMsg(null)
    setErr(null)
    try {
      const error = await onDispatchShipment({
        partner: selectedPartner,
        good: selectedGoodEntry[0],
        quantity: safeQty,
        price: totalPrice,
        transport,
        managerName: manager.name,
      })
      if (error) {
        setErr(error)
      } else {
        setMsg(
          t('market.dispatchedOk', {
            manager: manager.firstName,
            qty: safeQty,
            good: selectedGoodEntry[0],
            partner: selectedPartner.name,
            price: eur(totalPrice),
          }),
        )
      }
    } finally {
      setBusy(false)
    }
  }

  const recentLogs = (iv?.log ?? []).slice(0, 8)
  const entrepostoLoc = world.locations.find((l) => l.id === 'entreposto')

  return (
    <Modal label={t('market.modalLabel')} onClose={onClose}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title">{t('market.title')}</h2>
          <div className="panel-subtitle">{t('market.subtitle', { village: world.villageName })}</div>
        </div>
        <button type="button" className="zoom-btn modal-close-btn" aria-label={t('common.close')} onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      {/* Gestor do Entreposto */}
      <div className="info-box" style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 6 }}>
          <div className="info-label">
            <UserCheck size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            {t('market.managerLabel')}
          </div>
          {manager ? (
            <span className="badge open">{t('market.managedBy', { name: manager.firstName })}</span>
          ) : (
            <span className="badge warm">{t('market.awaitingAppointment')}</span>
          )}
        </div>
        {manager ? (
          <div style={{ fontSize: '0.84rem', fontWeight: 600 }}>
            {manager.name} <span style={{ fontWeight: 400, color: 'var(--text-secondary)' }}>{t('market.managerMeta', { age: manager.age, profession: manager.profession })}</span>
          </div>
        ) : (
          <p style={{ margin: '6px 0 0', fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
            {t('market.managerAutoNote')}
          </p>
        )}
        {entrepostoLoc && (
          <p style={{ margin: '6px 0 0', fontSize: '0.76rem', color: 'var(--pinhal)' }}>
            {t('market.buildingOnMap', { name: entrepostoLoc.name })}
          </p>
        )}
      </div>

      {/* KPIs do comércio */}
      <div className="info-grid" style={{ marginBottom: 12 }}>
        <div className="info-box">
          <div className="info-label">{t('market.exportRevenue')}</div>
          <div className="info-value" style={{ color: 'var(--pinhal)' }}>
            {eur(iv?.totalTradeRevenue ?? 0)}
          </div>
        </div>
        <div className="info-box">
          <div className="info-label">{t('market.importSpent')}</div>
          <div className="info-value" style={{ color: 'var(--terracota)' }}>
            {eur(iv?.totalTradeSpent ?? 0)}
          </div>
        </div>
        <div className="info-box">
          <div className="info-label">{t('market.partnerVillages')}</div>
          <div className="info-value">{partners.length}</div>
        </div>
      </div>

      {/* Despachar remessa */}
      <section className="info-box" style={{ marginBottom: 12, display: 'grid', gap: 10 }}>
        <div className="info-label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <ArrowLeftRight size={13} /> {t('market.dispatchTitle')}
        </div>

        {!selectedPartner ? (
          <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            {t('market.noPartners')}
          </p>
        ) : availableGoods.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            {t('market.noGoods')}
          </p>
        ) : (
          <>
            <div className="form-row" style={{ marginBottom: 0 }}>
              <label htmlFor="mkt-partner">{t('market.destVillage')}</label>
              <select
                id="mkt-partner"
                className="select"
                value={selectedPartner.id}
                onChange={(e) => setPartnerId(e.target.value)}
              >
                {partners.map((p) => {
                  const b = biomeById(p.biome)
                  return (
                    <option key={p.id} value={p.id}>
                      {b.icon} {p.name} ({tBiome(t, p.biome)}{p.real ? t('market.partnerReal') : t('market.partnerNeighbor')})
                    </option>
                  )
                })}
              </select>
            </div>

            <div className="form-row" style={{ marginBottom: 0 }}>
              <label htmlFor="mkt-good">{t('market.warehouseProduct')}</label>
              <select
                id="mkt-good"
                className="select"
                value={selectedGoodEntry?.[0] ?? ''}
                onChange={(e) => setGood(e.target.value)}
              >
                {availableGoods.map(([g, qty]) => {
                  const needed = selectedPartner.lacks.some((l) => l.toLowerCase() === g.toLowerCase())
                  return (
                    <option key={g} value={g}>
                      {t('market.availableUnits', { good: g, qty: Math.floor(qty) })}{needed ? t('market.highDemand') : ''}
                    </option>
                  )
                })}
              </select>
            </div>

            <div className="form-row" style={{ marginBottom: 0 }}>
              <label htmlFor="mkt-qty">
                {t('market.quantityLabel')}<strong>{t('inventory.units', { count: safeQty })}</strong>{t('market.quantityMax', { max: maxQty })}
              </label>
              <input
                id="mkt-qty"
                type="range"
                min={5}
                max={Math.max(5, maxQty)}
                value={safeQty}
                onChange={(e) => setQuantity(Number(e.target.value))}
              />
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingTop: 6, borderTop: '1px solid var(--border)', fontSize: '0.82rem' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--text-secondary)' }}>
                <Truck size={14} /> {transportText(transport)}
              </span>
              <strong>{t('market.revenueLabel', { amount: eur(totalPrice) })}</strong>
            </div>

            <button
              type="button"
              className="btn primary"
              disabled={!manager || safeQty < 5 || busy}
              onClick={() => void handleDispatch()}
            >
              <Package size={14} /> {busy ? t('market.dispatching') : t('market.dispatchButton')}
            </button>
          </>
        )}

        {msg && <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--pinhal)' }}>{msg}</p>}
        {err && <p role="alert" style={{ margin: 0, fontSize: '0.8rem', color: 'var(--perigo)' }}>{err}</p>}
      </section>

      {/* Registo recente */}
      <section className="info-box">
        <div className="info-label" style={{ marginBottom: 6 }}>
          <Store size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
          {t('market.recentLogTitle')}
        </div>
        {recentLogs.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            {t('market.emptyLog')}
          </p>
        ) : (
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'grid', gap: 4 }}>
            {recentLogs.map((entry, idx) => (
              <li key={`${entry.tick}-${idx}`}>{entry.text}</li>
            ))}
          </ul>
        )}
      </section>
    </Modal>
  )
}
