import { CarFront, Ship, TrainFront } from 'lucide-react'
import { useEffect, useState } from 'react'
import { hasVisitorAccess, visitorKindLabel } from '../engine/visitors'
import { buildVillageAiContext, isAiEnabled, requestAiText } from '../engine/aiBrain'
import type { Visitor, WorldState } from '../types/simulation'
import { lodgingCapacity, lodgingOccupied } from '../engine/lodging'
import { eur } from '../format'
import { useI18n } from '../i18n'

const aiVisitorCache = new Map<string, string>()

export function VisitorsPanel({ world }: { world: WorldState }) {
  const { t } = useI18n()
  const [selected, setSelected] = useState<Visitor | null>(null)
  const visitorCacheKey = selected ? `${world.villageName}:visitor:${selected.id}` : null
  const [aiVisitorNote, setAiVisitorNote] = useState<string | null>(
    () => (visitorCacheKey ? aiVisitorCache.get(visitorCacheKey) ?? null : null),
  )

  useEffect(() => {
    if (!selected || !visitorCacheKey) {
      setAiVisitorNote(null)
      return
    }
    const cached = aiVisitorCache.get(visitorCacheKey)
    if (cached) {
      setAiVisitorNote(cached)
      return
    }
    setAiVisitorNote(null)
    if (!isAiEnabled()) return
    let cancelled = false
    const facts = [
      `${selected.name}, ${selected.age} anos, ${visitorKindLabel(selected.kind)} de ${selected.origin}.`,
      `Veio de ${selected.transport} para ${selected.reason}.`,
      `Temperamento: ${selected.temperament}. Já gastou ${eur(selected.spent)}.`, // i18n-ignore
      selected.lodgingStatus === 'sem_cama' ? 'Não encontrou cama na aldeia.' : selected.lodgingStatus === 'hospedado' ? 'Está hospedado na pensão.' : '', // i18n-ignore
    ].filter(Boolean)
    void requestAiText('resumo', {
      facts,
      context: `Impressão curta (2 frases na 1.ª pessoa) de ${selected.name} sobre a sua visita a ${world.villageName}.`, // i18n-ignore
      village: buildVillageAiContext(world),
    }).then((res) => {
      if (cancelled || !res?.text) return
      aiVisitorCache.set(visitorCacheKey, res.text)
      setAiVisitorNote(res.text)
    }).catch(() => {})
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visitorCacheKey])
  const visitors = world.visitors ?? []
  const hasAccess = hasVisitorAccess(world)
  const hasStation = world.locations.some((l) => l.id === 'estacao_comboio')
  const hasPier = world.locations.some((l) => l.id === 'cais' && l.type === 'cais')
  const arrivalsText = hasStation && hasPier
    ? t('visitors.arrivalsBoth')
    : hasStation ? t('visitors.arrivalsTrain')
    : hasPier ? t('visitors.arrivalsPier')
    : t('visitors.arrivalsRoad')
  const lodgingText = lodgingCapacity(world) > 0
    ? t('visitors.roomsOccupied', { occupied: lodgingOccupied(world), capacity: lodgingCapacity(world) })
    : t('visitors.noInn')
  const withoutBedCount = visitors.filter((v) => v.lodgingStatus === 'sem_cama').length
  return (
    <div className="card">
      <div className="panel-header"><div>
        <h2 className="panel-title">{t('visitors.title')}</h2>
        <div className="panel-subtitle">
          {t('visitors.subtitleSummary', {
            arrivals: arrivalsText,
            count: visitors.length,
            max: world.config.maxVisitors,
            lodging: lodgingText,
          })}
          {withoutBedCount > 0 ? t('visitors.withoutBed', { count: withoutBedCount }) : ''}
        </div>
      </div></div>
      {!hasAccess && (
        <div className="info-box" style={{ marginBottom: 10, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
          {t('visitors.noAccessPrefix')}<strong>{t('visitors.noAccessStrong')}</strong>.
        </div>
      )}
      {visitors.length === 0 && (
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
          {!hasAccess ? t('visitors.emptyNoAccess') : t('visitors.emptyWaiting')}
        </p>
      )}
      {visitors.map((v) => {
        const daysLeft = Math.max(0, Math.ceil((v.departureTick - world.clock.totalTicks) / 24))
        const daysHere = Math.max(0, Math.floor((world.clock.totalTicks - v.arrivalTick) / 24))
        const host = v.hostResidentId ? world.residents.find((r) => r.id === v.hostResidentId) : null
        return (
          <button type="button" key={v.id} className="list-item clickable" aria-pressed={selected?.id === v.id} onClick={() => setSelected(v)}>
            <div><strong>{v.kind === 'circo' ? '🎪 ' : ''}{v.name}</strong>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                {t('visitors.listMeta', { kind: visitorKindLabel(v.kind), origin: v.origin, reason: v.reason, daysHere, daysLeft })}
                {host
                  ? t('visitors.metaHost', { name: host.name })
                  : v.lodgingStatus === 'hospedado'
                    ? t('visitors.metaInn')
                    : v.lodgingStatus === 'sem_cama'
                      ? t('visitors.metaNoLodging')
                      : ''}
              </div></div>
            <span className="badge">{v.transport === 'comboio' ? <TrainFront size={13} /> : v.transport === 'barco' ? <Ship size={13} /> : <CarFront size={13} />} {v.transport}</span>
          </button>
        )
      })}
      {selected && (
        <div className="info-box" style={{ marginTop: 12 }}>
          <div style={{ fontWeight: 700 }}>{t('visitors.detailHeader', { name: selected.name, age: selected.age, kind: visitorKindLabel(selected.kind) })}</div>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            {t('visitors.detailBody', {
              origin: selected.origin,
              transport: selected.transport,
              reason: selected.reason,
              temperament: selected.temperament,
              spent: eur(selected.spent),
            })}
            {(selected.lodgingPaid ?? 0) > 0 ? t('visitors.detailLodgingPaid', { amount: eur(selected.lodgingPaid ?? 0) }) : ''}.
            {selected.lodgingStatus === 'sem_cama'
              ? t('visitors.detailNoBed')
              : selected.lodgingStatus === 'hospedado'
                ? t('visitors.detailInn')
                : selected.lodgingStatus === 'anfitriao'
                  ? t('visitors.detailHost')
                  : ''}
            {selected.knownFace ? t('visitors.detailKnownFace') : ''}
          </div>
          {aiVisitorNote && (
            <p style={{ fontSize: '0.8rem', color: 'var(--text-primary)', fontStyle: 'italic', margin: '6px 0 0' }}>
              ✉️ “{aiVisitorNote}”
            </p>
          )}
          <button type="button" className="btn" style={{ marginTop: 8 }} onClick={() => setSelected(null)}>{t('visitors.closeProfile')}</button>
        </div>
      )}
    </div>
  )
}
