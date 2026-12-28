import { AlertTriangle, Crosshair, Maximize, Minimize, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { PhotoSnapshot, WorldState } from '../types/simulation'
import '../fullscreen.css'
import { simulatedClockProgress } from '../engine/config'
import { ThreeMap } from './ThreeMap'
import { villageTimeLabelOf } from '../engine/generations'
import { useI18n } from '../i18n'

interface VillageMapProps {
  world: WorldState
  selectedResidentId: string | null
  selectedLocationId: string | null
  followResidentId: string | null
  resetCameraSignal: number
  onSelectResident: (id: string) => void
  onSelectLocation: (id: string) => void
  onStopFollow: () => void
  onCapturePhoto: (photo: PhotoSnapshot) => void
}

/** Mapa da aldeia: Three.js com movimento, navegação clássica arrastar/pinça, fallback 2D se o WebGL falhar. */
export function VillageMap({
  world, selectedResidentId, selectedLocationId, followResidentId, resetCameraSignal,
  onSelectResident, onSelectLocation, onStopFollow, onCapturePhoto,
}: VillageMapProps) {
  const { t } = useI18n()
  const cardRef = useRef<HTMLDivElement>(null)
  const [dismissedEvents, setDismissedEvents] = useState<Set<string>>(new Set())
  const [fullscreen, setFullscreen] = useState(false)
  const [fsFitAll, setFsFitAll] = useState(false)
  const nativeFsRef = useRef(false)
  const [nowMs, setNowMs] = useState(() => Date.now())

  const enterFullscreen = async () => {
    setNowMs(Date.now()); setFsFitAll(false); setFullscreen(true)
    try { await cardRef.current?.requestFullscreen?.(); nativeFsRef.current = !!document.fullscreenElement }
    catch { nativeFsRef.current = false }
  }
  const exitFullscreen = async () => {
    setFullscreen(false); setFsFitAll(false)
    if (document.fullscreenElement) { try { await document.exitFullscreen() } catch { /* já saiu */ } }
    nativeFsRef.current = false
  }
  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement && nativeFsRef.current) { nativeFsRef.current = false; setFullscreen(false) } }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFullscreen(false) }
    document.addEventListener('fullscreenchange', onChange)
    window.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('fullscreenchange', onChange); window.removeEventListener('keydown', onKey) }
  }, [])
  useEffect(() => {
    if (!fullscreen) return
    const id = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(id)
  }, [fullscreen])
  const simClock = simulatedClockProgress(world, nowMs)
  const livingCount = world.residents.filter((r) => r.alive && !r.emigrated).length
  const openServices = world.services.filter((s) => s.isOpen && !s.permanentlyClosed).length
  const followed = followResidentId ? world.residents.find((r) => r.id === followResidentId) : null

  const dateStr = `${String(world.clock.day).padStart(2, '0')}/${String(world.clock.month).padStart(2, '0')}/${world.clock.year}`

  return (
    <div ref={cardRef} className={`map-card${fullscreen ? ' map-fullscreen' : ''}`} id="mapa-vivo">
      <div className="map-viewport">
        <ThreeMap
          world={world}
          label={t('map.liveMapOf', { village: world.villageName })}
          selectedResidentId={selectedResidentId}
          selectedLocationId={selectedLocationId}
          followResidentId={followResidentId}
          resetCameraSignal={resetCameraSignal}
          cover={fullscreen && !fsFitAll}
          onSelectResident={onSelectResident}
          onSelectLocation={onSelectLocation}
          onStopFollow={onStopFollow}
          onHome={() => {
            if (!fullscreen) return false
            setFsFitAll((v) => !v) // alterna preencher / ver a aldeia inteira
            return true
          }}
          onCapturePhoto={onCapturePhoto}
        />
        {fullscreen && (
          <div className="map-fs-bar">
            <span className="map-fs-title">{world.villageName}</span>
            <span className="map-fs-clock" title={t('map.calendarTitle', { date: dateStr })}>🌱 {villageTimeLabelOf(world)}{' · '}{simClock.label}<span className="map-fs-date">{' · '}{dateStr}</span></span>
            <span className="map-fs-spacer" />
            <button type="button" className="map-fs-btn" onClick={exitFullscreen} aria-label={t('map.exitFullscreenAria')}><Minimize size={14} /> {t('map.exitFullscreen')}</button>
          </div>
        )}
        {followed && (
          <button type="button" className="event-banner follow-banner" onClick={onStopFollow}
            onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
            <Crosshair size={13} /> {t('map.following', { name: followed.firstName })}
          </button>
        )}
        <div className="map-overlay-bottom"><div className="map-events">
          {world.activeEvents.filter((ev) => !dismissedEvents.has(ev.id)).map((ev) => (
            <div key={ev.id} className="event-banner">
              <AlertTriangle size={13} /><span>{ev.title}</span>
              <button type="button" className="event-dismiss" aria-label={t('map.dismissEventAria', { title: ev.title })}
                onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}
                onClick={() => setDismissedEvents((prev) => new Set(prev).add(ev.id))}><X size={13} /></button>
            </div>
          ))}
        </div></div>
        {!fullscreen && (
          <div className="zoom-controls map-zoom">
            <button type="button" className="zoom-btn" onClick={enterFullscreen} title={t('map.fullscreen')} aria-label={t('map.fullscreen')}><Maximize size={14} /></button>
          </div>
        )}
      </div>
      <div className="map-footer">
        <span><strong>{livingCount}</strong> {t('map.livingResidents')} · <strong>{openServices}/{world.services.length}</strong>{' '}
          {t('map.openServicesNow')} · <strong>{world.locations.filter((l) => l.type === 'casa').length}</strong> {t('map.homes')}</span>
        <span><span aria-hidden="true" style={{ color: '#2f9e44' }}>●</span> {t('map.legendOpen')} · <span aria-hidden="true" style={{ color: '#c92a2a' }}>●</span> {t('map.legendClosed')} · {t('map.legendHint')}</span>
      </div>
    </div>
  )
}
