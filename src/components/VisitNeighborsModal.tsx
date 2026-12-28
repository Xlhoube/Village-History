// Visitar aldeias a partir da barra superior: lista as vizinhas reais
// da rede (incl. as de comparação) e abre a visita só-leitura
// (mapa/mural/jornal). Sem nuvem, caem as vizinhas procedurais.
import { useCallback, useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { biomeById, suggestDemonym } from '../engine/biomes'
import {
  fetchCloudVillageVisit, listCloudVillages, readIdentity,
  type CloudVillageSummary,
} from '../engine/cloud'
import { generateNeighborVillages, type NeighborVillage } from '../engine/neighbors'
import { Modal } from './Modal'
import { VisitVillage } from './VisitVillage'
import { useI18n, tBiome } from '../i18n'

export function VisitNeighborsModal({ ownVillageId, onClose }: {
  ownVillageId?: string | null
  onClose: () => void
}) {
  const { t } = useI18n()
  const [visiting, setVisiting] = useState<NeighborVillage | null>(null)
  const [cloudVillages, setCloudVillages] = useState<CloudVillageSummary[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [visitError, setVisitError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const neighbors = generateNeighborVillages()

  const loadList = useCallback(async () => {
    setLoaded(false)
    setLoadError(null)
    const ownId = ownVillageId ?? readIdentity()?.villageId ?? null
    try {
      const result = await listCloudVillages()
      if (result.error) {
        setCloudVillages([])
        setLoadError(t('neighbors.networkError'))
        return
      }
      // Sem duplicadas (nome+bioma, maior população) e sem a nossa aldeia.
      const byKey = new Map<string, CloudVillageSummary>()
      for (const v of result.villages) {
        if (ownId && v.id === ownId) continue
        const key = `${v.name.trim().toLowerCase()}|${v.biome}`
        const prev = byKey.get(key)
        if (!prev || v.population > prev.population) byKey.set(key, v)
      }
      setCloudVillages(
        [...byKey.values()]
          .sort((a, b) => b.population - a.population || a.name.localeCompare(b.name, 'pt-PT'))
          .slice(0, 50),
      )
    } catch {
      setCloudVillages([])
      setLoadError(t('neighbors.networkError'))
    } finally {
      setLoaded(true)
    }
  }, [ownVillageId, t])

  useEffect(() => {
    void loadList()
  }, [loadList])

  const visitCloud = async (summary: CloudVillageSummary) => {
    setBusyId(summary.id)
    setVisitError(null)
    try {
      const village = await fetchCloudVillageVisit(summary.id)
      if (village) setVisiting(village)
      else setVisitError(t('neighbors.openError'))
    } catch {
      setVisitError(t('neighbors.openError'))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <>
      <Modal label={t('neighbors.modalLabel')} onClose={onClose}>
        <div className="panel-header">
          <h2 className="panel-title">{t('neighbors.title')}</h2>
          <button type="button" className="zoom-btn modal-close-btn" aria-label={t('common.close')} title={t('common.close')} onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <p className="setup-note">{t('neighbors.intro')}</p>
        {visitError && (
          <p className="setup-note" role="alert" style={{ color: 'var(--perigo)' }}>
            {visitError}
          </p>
        )}
        {!loaded ? (
          <p className="setup-note" role="status">{t('neighbors.searching')}</p>
        ) : cloudVillages.length > 0 ? (
          <div className="setup-grid">
            {cloudVillages.map((n) => {
              const biomeLabel = tBiome(t, n.biome)
              return (
                <button key={n.id} type="button" className="setup-card"
                  disabled={busyId === n.id}
                  onClick={() => { void visitCloud(n) }}
                  aria-label={t('neighbors.visitCloudAria', { name: n.name, biome: biomeLabel })}>
                  <strong>{biomeById(n.biome).icon} {n.name}</strong>
                  <span>{biomeLabel} · {n.population} {n.demonym ?? suggestDemonym(n.name)} · {t('neighbors.realVillage')}</span>
                  <small>{t('neighbors.producesLacks', { specialties: n.specialties.join(', ') || '—', lacks: n.lacks.join(', ') || '—' })}</small>
                  {busyId === n.id && <small role="status">{t('neighbors.openingVisit')}</small>}
                </button>
              )
            })}
          </div>
        ) : (
          <>
            {loadError && (
              <div role="alert" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <span className="setup-note" style={{ color: 'var(--perigo)', margin: 0 }}>{loadError}</span>
                <button type="button" className="btn" onClick={() => { void loadList() }}>
                  {t('common.retry')}
                </button>
              </div>
            )}
            <div className="setup-grid">
              {neighbors.map((n) => {
                const biomeLabel = tBiome(t, n.biome)
                return (
                  <button key={n.id} type="button" className="setup-card"
                    onClick={() => setVisiting(n)}
                    aria-label={t('neighbors.visitLocalAria', { name: n.name, biome: biomeLabel })}>
                    <strong>{biomeById(n.biome).icon} {n.name}</strong>
                    <span>{biomeLabel} · {n.population} {n.demonym}</span>
                    <small>{t('neighbors.producesLacks', { specialties: n.specialties.join(', '), lacks: n.lacks.join(', ') })}</small>
                  </button>
                )
              })}
            </div>
            <p className="setup-note">
              {loadError ? t('neighbors.fallbackAfterError') : t('neighbors.fallbackEmpty')}
            </p>
          </>
        )}
      </Modal>
      {visiting && <VisitVillage village={visiting} onClose={() => setVisiting(null)} />}
    </>
  )
}
