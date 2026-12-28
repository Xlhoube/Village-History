// Visita só-leitura a uma aldeia vizinha: o mesmo mapa Three.js da nossa
// aldeia (edifícios e habitantes reais dela, navegável), mural e
// jornal. Nada aqui altera a aldeia visitada nem a nossa.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Eye, Heart, Map as MapIcon, Newspaper, X } from 'lucide-react'
import type { NeighborVillage } from '../engine/neighbors'
import { biomeById } from '../engine/biomes'
import { buildVisitWorld } from '../engine/visitWorld'
import { ThreeMap } from './ThreeMap'
import { useI18n, tBiome } from '../i18n'

export function VisitVillage({ village, onClose }: { village: NeighborVillage; onClose: () => void }) {
  const { t } = useI18n()
  const [tab, setTab] = useState<'mapa' | 'mural' | 'jornal'>('mapa')
  const [picked, setPicked] = useState<string | null>(null)
  const def = biomeById(village.biome)
  const biomeLabel = tBiome(t, village.biome)
  const visitWorld = useMemo(() => buildVisitWorld(village), [village])
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  // Esc fecha só a visita (volta à lista), sem fechar a janela por
  // baixo: captura antes do listener do Modal e trava a propagação.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      onCloseRef.current()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [])

  const pickResident = (id: string) => {
    const r = (village.residents ?? []).find((x) => x.id === id)
    if (r) {
      setPicked(`${r.president ? '🏛️ ' : ''}${t('neighbors.pickedResident', {
        name: r.name,
        age: r.age,
        action: r.action || t('neighbors.defaultAction'),
      })}`)
    }
  }
  const pickLocation = (id: string) => {
    const l = visitWorld.locations.find((x) => x.id === id)
    if (!l) return
    const svc = l.serviceId ? visitWorld.services.find((x) => x.id === l.serviceId) : null
    setPicked(`${l.name}${svc ? (svc.isOpen ? t('neighbors.openNow') : t('neighbors.closedNow')) : ''}`)
  }

  return (
    <div className="visit-overlay" role="dialog" aria-modal="true"
      aria-label={t('neighbors.visitAria', { name: village.name })}
      onClick={onClose}>
      <div className="visit-card" onClick={(e) => e.stopPropagation()}>
        <header className="visit-head">
          <div>
            <strong>{def.icon} {village.name}</strong>
            <span> {biomeLabel} · 🌱 {village.generation ?? '1ª Gen, dia 1 ano 1'} · {village.population} {village.demonym}{t('neighbors.headerProduces', { specialties: village.specialties.join(', ') })}</span>
          </div>
          <span className="visit-badge"><Eye size={13} /> {t('neighbors.readOnly')}</span>
          <button type="button" className="btn visit-close-btn" onClick={onClose} aria-label={t('neighbors.closeVisitAria')} title={t('neighbors.closeVisitTitle')}>
            <X size={16} /> {t('neighbors.back')}
          </button>
        </header>
        <nav className="visit-tabs" aria-label={t('neighbors.visitTabsAria')}>
          <button type="button" className={tab === 'mapa' ? 'active' : ''} onClick={() => setTab('mapa')}>
            <MapIcon size={14} /> {t('neighbors.tabMap')}</button>
          <button type="button" className={tab === 'mural' ? 'active' : ''} onClick={() => setTab('mural')}>
            {t('neighbors.tabWall')}</button>
          <button type="button" className={tab === 'jornal' ? 'active' : ''} onClick={() => setTab('jornal')}>
            <Newspaper size={14} /> {t('neighbors.tabNewspaper')}</button>
        </nav>

        {tab === 'mapa' && (
          <>
            <div className="visit-map">
              <ThreeMap
                world={visitWorld}
                label={t('neighbors.mapLabel', { name: village.name })}
                title={`${def.icon} ${village.name} · ${biomeLabel} · 🌱 ${village.generation ?? '1ª Gen, dia 1 ano 1'}`}
                onSelectResident={pickResident}
                onSelectLocation={pickLocation}
              />
            </div>
            <p className="setup-note">
              {picked ?? t('neighbors.mapHint')}
            </p>
          </>
        )}
        {tab === 'mural' && (
          <ul className="visit-posts">
            {village.wallPosts.map((post, i) => (
              <li key={i}>
                <strong>{post.author}</strong>
                <p>{post.text}</p>
                <span><Heart size={12} /> {post.likes}</span>
              </li>
            ))}
          </ul>
        )}
        {tab === 'jornal' && (
          <article className="visit-news">
            <h3>{t('neighbors.gazetteTitle', { name: village.name })}</h3>
            <p className="visit-headline">{village.newspaper.headline}</p>
            {village.newspaper.lines.map((line, i) => <p key={i}>{line}</p>)}
            <p className="setup-note">{t('neighbors.lacksNote', { lacks: village.lacks.join(', ') })}</p>
          </article>
        )}
      </div>
    </div>
  )
}
