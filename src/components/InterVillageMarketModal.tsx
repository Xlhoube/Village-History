import { ArrowLeftRight, Package, Store, Truck, UserCheck, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { biomeById } from '../engine/biomes'
import { GOODS, MAX_EXCHANGE_PRICE, MAX_EXCHANGE_QUANTITY, realTransport, type RealTransport } from '../engine/interactions'
import { generateNeighborVillages } from '../engine/neighbors'
import { eur } from '../format'
import type { PartnerVillage, WorldState } from '../types/simulation'
import { Modal } from './Modal'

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
  onAssignManager: (residentId: string | null) => void
  onDispatchShipment: (params: DispatchShipmentParams) => Promise<string | null>
  onClose: () => void
}

function transportText(t: RealTransport): string {
  if (t === 'comboio') return 'Comboio'
  if (t === 'barco') return 'Barco'
  if (t === 'autocarro') return 'Autocarro'
  return 'Carrinha pela estrada'
}

export function InterVillageMarketModal({
  world,
  onAssignManager,
  onDispatchShipment,
  onClose,
}: InterVillageMarketModalProps) {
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
          `✅ ${manager.firstName} despachou ${safeQty} un. de ${selectedGoodEntry[0]} para ${selectedPartner.name} (${eur(totalPrice)}).`,
        )
      }
    } finally {
      setBusy(false)
    }
  }

  const recentLogs = (iv?.log ?? []).slice(0, 8)
  const entrepostoLoc = world.locations.find((l) => l.id === 'entreposto')

  return (
    <Modal label="Mercado Inter-Aldeias (Entreposto)" onClose={onClose}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title">🏪 Mercado Inter-Aldeias</h2>
          <div className="panel-subtitle">Entreposto comercial de {world.villageName} com aldeias vizinhas</div>
        </div>
        <button type="button" className="zoom-btn modal-close-btn" aria-label="Fechar" onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      {/* Gestor do Entreposto */}
      <div className="info-box" style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 6 }}>
          <div className="info-label">
            <UserCheck size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Gestor do entreposto
          </div>
          {manager ? (
            <span className="badge open">Gerido por {manager.firstName}</span>
          ) : (
            <span className="badge warm">Sem gestor nomeado</span>
          )}
        </div>
        <select
          className="select"
          style={{ width: '100%' }}
          aria-label="Escolher gestor do entreposto"
          value={manager?.id ?? ''}
          onChange={(e) => onAssignManager(e.target.value || null)}
        >
          <option value="">— Selecionar habitante adulto —</option>
          {adults.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name} ({r.age} anos · {r.profession})
            </option>
          ))}
        </select>
        {!manager && !entrepostoLoc && (
          <p style={{ margin: '6px 0 0', fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
            Nomeia um habitante adulto para construir o edifício do Entreposto no mapa e poder despachar mercadorias para outras aldeias.
          </p>
        )}
        {entrepostoLoc && (
          <p style={{ margin: '6px 0 0', fontSize: '0.76rem', color: 'var(--pinhal)' }}>
            Edifício construído no mapa: {entrepostoLoc.name}
          </p>
        )}
      </div>

      {/* KPIs do comércio */}
      <div className="info-grid" style={{ marginBottom: 12 }}>
        <div className="info-box">
          <div className="info-label">Receita exportação</div>
          <div className="info-value" style={{ color: 'var(--pinhal)' }}>
            {eur(iv?.totalTradeRevenue ?? 0)}
          </div>
        </div>
        <div className="info-box">
          <div className="info-label">Gasto importação</div>
          <div className="info-value" style={{ color: 'var(--terracota)' }}>
            {eur(iv?.totalTradeSpent ?? 0)}
          </div>
        </div>
        <div className="info-box">
          <div className="info-label">Aldeias parceiras</div>
          <div className="info-value">{partners.length}</div>
        </div>
      </div>

      {/* Despachar remessa */}
      <section className="info-box" style={{ marginBottom: 12, display: 'grid', gap: 10 }}>
        <div className="info-label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <ArrowLeftRight size={13} /> Despachar remessa (exportação)
        </div>

        {!selectedPartner ? (
          <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            Sem aldeias parceiras disponíveis agora.
          </p>
        ) : availableGoods.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            O armazém não tem nenhum bem com pelo menos 5 unidades para exportar.
          </p>
        ) : (
          <>
            <div className="form-row" style={{ marginBottom: 0 }}>
              <label htmlFor="mkt-partner">Aldeia destino</label>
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
                      {b.icon} {p.name} ({b.label}{p.real ? ' · real' : ' · vizinha'})
                    </option>
                  )
                })}
              </select>
            </div>

            <div className="form-row" style={{ marginBottom: 0 }}>
              <label htmlFor="mkt-good">Produto do armazém</label>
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
                      {g} — {Math.floor(qty)} un. disponíveis{needed ? ' ⭐ procura alta (+15%)' : ''}
                    </option>
                  )
                })}
              </select>
            </div>

            <div className="form-row" style={{ marginBottom: 0 }}>
              <label htmlFor="mkt-qty">
                Quantidade: <strong>{safeQty} un.</strong> (máx. {maxQty})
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
              <strong>Receita: {eur(totalPrice)}</strong>
            </div>

            <button
              type="button"
              className="btn primary"
              disabled={!manager || safeQty < 5 || busy}
              onClick={() => void handleDispatch()}
            >
              <Package size={14} /> {busy ? 'A despachar…' : 'Despachar remessa'}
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
          Registo recente do entreposto
        </div>
        {recentLogs.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            Ainda sem remessas registadas.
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
