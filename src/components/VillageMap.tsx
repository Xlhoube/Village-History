import { AlertTriangle, Crosshair, Maximize, Minimize, RotateCcw, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { PhotoSnapshot, WorldState } from '../types/simulation'
import '../fullscreen.css'
import { simulatedClockProgress } from '../engine/config'
import { GodotMap } from './GodotMap'
import { villageTimeLabelOf } from '../engine/generations'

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

/** Mapa da aldeia: só Godot (clássica removida a pedido do Silvio). */
export function VillageMap({ world, followResidentId, onSelectResident, onSelectLocation, onStopFollow, onCapturePhoto }: VillageMapProps) {
  const cardRef = useRef<HTMLDivElement>(null)
  const [dismissedEvents, setDismissedEvents] = useState<Set<string>>(new Set())
  const [godotError, setGodotError] = useState<string | null>(null)
  const [godotAttempt, setGodotAttempt] = useState(0)
  const [fullscreen, setFullscreen] = useState(false)
  const nativeFsRef = useRef(false)
  const [nowMs, setNowMs] = useState(() => Date.now())

  const enterFullscreen = async () => {
    setNowMs(Date.now()); setFullscreen(true)
    try { await cardRef.current?.requestFullscreen?.(); nativeFsRef.current = !!document.fullscreenElement }
    catch { nativeFsRef.current = false }
  }
  const exitFullscreen = async () => {
    setFullscreen(false)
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

  return (
    <div ref={cardRef} className={`map-card${fullscreen ? ' map-fullscreen' : ''}`} id="mapa-vivo">
      <div className="map-viewport">
        {godotError ? (
          <div className="godot-map-error" role="alert">
            <p>{godotError}</p>
            <p>A aldeia continua a viver e os menus funcionam — só o mapa está em pausa.</p>
            <button type="button" onClick={() => { setGodotError(null); setGodotAttempt((a) => a + 1) }}>
              <RotateCcw size={15} /> Tentar outra vez
            </button>
          </div>
        ) : (
          <GodotMap key={godotAttempt} world={world} onSelectResident={onSelectResident}
            onSelectLocation={onSelectLocation} onCapturePhoto={onCapturePhoto} onFallback={setGodotError} />
        )}
        {fullscreen && (
          <div className="map-fs-bar">
            <span className="map-fs-title">{world.villageName}</span>
            <span className="map-fs-clock" title={`Calendário: ${String(world.clock.day).padStart(2, '0')}/${String(world.clock.month).padStart(2, '0')}/${world.clock.year}`}>🌱 {villageTimeLabelOf(world)}{' · '}{simClock.label}<span className="map-fs-date">{' · '}{String(world.clock.day).padStart(2, '0')}/{String(world.clock.month).padStart(2, '0')}/{world.clock.year}</span></span>
            <span className="map-fs-spacer" />
            <button type="button" className="map-fs-btn" onClick={exitFullscreen} aria-label="Sair do ecrã inteiro"><Minimize size={14} /> Sair</button>
          </div>
        )}
        {followed && (
          <button type="button" className="event-banner follow-banner" onClick={onStopFollow}>
            <Crosshair size={13} /> A seguir {followed.firstName} (clique para parar)
          </button>
        )}
        <div className="map-overlay-bottom"><div className="map-events">
          {world.activeEvents.filter((ev) => !dismissedEvents.has(ev.id)).map((ev) => (
            <div key={ev.id} className="event-banner">
              <AlertTriangle size={13} /><span>{ev.title}</span>
              <button type="button" className="event-dismiss" aria-label={`Dispensar aviso: ${ev.title}`}
                onClick={() => setDismissedEvents((prev) => new Set(prev).add(ev.id))}><X size={13} /></button>
            </div>
          ))}
        </div></div>
        {!fullscreen && (
          <div className="zoom-controls map-zoom">
            <button type="button" className="zoom-btn" onClick={enterFullscreen} title="Ecrã inteiro" aria-label="Ecrã inteiro"><Maximize size={14} /></button>
          </div>
        )}
      </div>
      <div className="map-footer">
        <span><strong>{livingCount}</strong> residentes vivos · <strong>{openServices}/{world.services.length}</strong>{' '}
          serviços abertos agora · <strong>{world.locations.filter((l) => l.type === 'casa').length}</strong> habitações</span>
        <span><span aria-hidden="true" style={{ color: '#2f9e44' }}>●</span> aberto · <span aria-hidden="true" style={{ color: '#c92a2a' }}>●</span> fechado · Toca num residente ou edifício</span>
      </div>
    </div>
  )
}
