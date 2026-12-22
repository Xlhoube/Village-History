// Visitar aldeias a partir da barra superior: lista as vizinhas reais
// da rede (incl. as de comparação) e abre a visita só-leitura
// (mapa/mural/jornal). Sem nuvem, caem as vizinhas procedurais.
import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { biomeById, suggestDemonym } from '../engine/biomes'
import {
  fetchCloudVillageVisit, listCloudVillages, readIdentity,
  type CloudVillageSummary,
} from '../engine/cloud'
import { generateNeighborVillages, type NeighborVillage } from '../engine/neighbors'
import { Modal } from './Modal'
import { VisitVillage } from './VisitVillage'

export function VisitNeighborsModal({ ownVillageId, onClose }: {
  ownVillageId?: string | null
  onClose: () => void
}) {
  const [visiting, setVisiting] = useState<NeighborVillage | null>(null)
  const [cloudVillages, setCloudVillages] = useState<CloudVillageSummary[]>([])
  const [loaded, setLoaded] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const neighbors = generateNeighborVillages()

  useEffect(() => {
    let alive = true
    const ownId = ownVillageId ?? readIdentity()?.villageId ?? null
    void listCloudVillages().then((result) => {
      if (!alive) return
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
          .slice(0, 12),
      )
      setLoaded(true)
    }).catch(() => { if (alive) setLoaded(true) })
    return () => { alive = false }
  }, [ownVillageId])

  const visitCloud = async (summary: CloudVillageSummary) => {
    setBusyId(summary.id)
    try {
      const village = await fetchCloudVillageVisit(summary.id)
      if (village) setVisiting(village)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Modal label="Visitar aldeias vizinhas" onClose={onClose}>
      <div className="panel-header">
        <h2 className="panel-title">🧭 Visitar aldeias</h2>
        <button type="button" className="zoom-btn modal-close-btn" aria-label="Fechar" title="Fechar" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      <p className="setup-note">
        Espreita o mapa, o mural e o jornal das vizinhas — só leitura,
        nada muda na tua aldeia nem na delas.
      </p>
      {!loaded ? (
        <p className="setup-note" role="status">A procurar aldeias na rede…</p>
      ) : cloudVillages.length > 0 ? (
        <div className="setup-grid">
          {cloudVillages.map((n) => (
            <button key={n.id} type="button" className="setup-card"
              disabled={busyId === n.id}
              onClick={() => { void visitCloud(n) }}
              aria-label={`Visitar ${n.name}, aldeia real de ${biomeById(n.biome).label}, só leitura`}>
              <strong>{biomeById(n.biome).icon} {n.name}</strong>
              <span>{biomeById(n.biome).label} · {n.population} {n.demonym ?? suggestDemonym(n.name)} · aldeia real</span>
              <small>Produz {n.specialties.join(', ') || '—'} · falta-lhe {n.lacks.join(', ') || '—'}</small>
              {busyId === n.id && <small role="status">A abrir a visita…</small>}
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className="setup-grid">
            {neighbors.map((n) => (
              <button key={n.id} type="button" className="setup-card"
                onClick={() => setVisiting(n)}
                aria-label={`Visitar ${n.name}, aldeia de ${biomeById(n.biome).label}, só leitura`}>
                <strong>{biomeById(n.biome).icon} {n.name}</strong>
                <span>{biomeById(n.biome).label} · {n.population} {n.demonym}</span>
                <small>Produz {n.specialties.join(', ')} · falta-lhe {n.lacks.join(', ')}</small>
              </button>
            ))}
          </div>
          <p className="setup-note">
            Ainda não há outras aldeias reais na rede — entretanto,
            visita as vizinhas da região.
          </p>
        </>
      )}
      {visiting && <VisitVillage village={visiting} onClose={() => setVisiting(null)} />}
    </Modal>
  )
}
