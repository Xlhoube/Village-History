import { AlertTriangle, CheckCircle2, Store, Truck, UserCheck, X } from 'lucide-react'
import { useMemo } from 'react'
import { hasExternalTradeAccess, knownPartners } from '../engine/interactions'
import { eur } from '../format'
import type { PartnerVillage, WorldState } from '../types/simulation'
import { Modal } from './Modal'
import { useI18n } from '../i18n'

interface InterVillageMarketModalProps {
  world: WorldState
  onClose: () => void
}

export function InterVillageMarketModal({
  world,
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
    return knownPartners(world)
  }, [world, iv?.partners])

  const hasAccess = hasExternalTradeAccess(world)
  const hasTrain = world.locations.some((l) => l.id === 'estacao_comboio')
  const hasRoadBus =
    world.locations.some((l) => l.id === 'paragem_autocarro') ||
    world.services.some((s) => s.id === 'srv_autocarro' && !s.permanentlyClosed)
  const hasPier = world.locations.some((l) => l.id === 'cais' && l.type === 'cais')

  const activeAccesses = [
    hasRoadBus ? t('market.accessRoad') : null,
    hasTrain ? t('market.accessTrain') : null,
    hasPier ? t('market.accessPier') : null,
  ].filter((x): x is string => Boolean(x))

  const recentLogs = (iv?.log ?? []).slice(0, 8)
  const entrepostoLoc = world.locations.find((l) => l.id === 'entreposto')

  return (
    <Modal label={t('market.modalLabel')} onClose={onClose}>
      <div className="panel-header">
        <div style={{ minWidth: 0 }}>
          <h2 className="panel-title">{t('market.title')}</h2>
          <div className="panel-subtitle">{t('market.subtitle', { village: world.villageName })}</div>
        </div>
        <button type="button" className="zoom-btn modal-close-btn" aria-label={t('common.close')} onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      {/* Gestor do Entreposto */}
      <div className="info-box" style={{ marginBottom: 12, minWidth: 0, overflowWrap: 'anywhere' }}>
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
          <>
            <div style={{ fontSize: '0.84rem', fontWeight: 600 }}>
              {manager.name}{' '}
              <span style={{ fontWeight: 400, color: 'var(--text-secondary)' }}>
                {t('market.managerMeta', { age: manager.age, profession: manager.profession })}
              </span>
            </div>
            <p style={{ margin: '6px 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              {t('market.autonomousNote', { name: manager.firstName })}
            </p>
          </>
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

      {/* Acessos exteriores */}
      <div className="info-box" style={{ marginBottom: 12, minWidth: 0, overflowWrap: 'anywhere' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 6 }}>
          <div className="info-label">
            <Truck size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            {t('market.accessLabel')}
          </div>
          {hasAccess ? (
            <span className="badge open">
              <CheckCircle2 size={11} style={{ verticalAlign: 'middle', marginRight: 3 }} />
              {t('market.accessActive')}
            </span>
          ) : (
            <span className="badge warm">
              <AlertTriangle size={11} style={{ verticalAlign: 'middle', marginRight: 3 }} />
              {t('market.accessBlocked')}
            </span>
          )}
        </div>
        {hasAccess ? (
          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            {t('market.accessList', { list: activeAccesses.join(' · ') })}
          </p>
        ) : (
          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--perigo)' }}>
            {t('market.noExternalAccess')}
          </p>
        )}
      </div>

      {/* KPIs do comércio */}
      <div className="info-grid" style={{ marginBottom: 12 }}>
        <div className="info-box" style={{ minWidth: 0 }}>
          <div className="info-label">{t('market.exportRevenue')}</div>
          <div className="info-value" style={{ color: 'var(--pinhal)' }}>
            {eur(iv?.totalTradeRevenue ?? 0)}
          </div>
        </div>
        <div className="info-box" style={{ minWidth: 0 }}>
          <div className="info-label">{t('market.importSpent')}</div>
          <div className="info-value" style={{ color: 'var(--terracota)' }}>
            {eur(iv?.totalTradeSpent ?? 0)}
          </div>
        </div>
        <div className="info-box" style={{ minWidth: 0 }}>
          <div className="info-label">{t('market.partnerVillages')}</div>
          <div className="info-value">{partners.length}</div>
        </div>
      </div>

      {/* Registo recente */}
      <section className="info-box" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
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
