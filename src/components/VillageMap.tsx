import { AlertTriangle, Crosshair, Maximize, Maximize2, Minimize, X, ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { PhotoSnapshot, WorldState } from '../types/simulation'
import '../fullscreen.css'
import { WEATHER_LABELS } from '../engine/weather'
import { simulatedClockProgress } from '../engine/config'
import { VillageCanvasController } from '../world/renderer/mapCanvas'
import { GodotMap } from './GodotMap'
import { MAP_MODE_KEY, parseMapMode, type MapMode } from '../engine/godotMap'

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

export function VillageMap({
  world,
  selectedResidentId,
  selectedLocationId,
  followResidentId,
  resetCameraSignal,
  onSelectResident,
  onSelectLocation,
  onStopFollow,
  onCapturePhoto,
}: VillageMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const controllerRef = useRef<VillageCanvasController | null>(null)
  const lastPhotoKeyRef = useRef<string>('')
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; moved: boolean }>({
    active: false,
    startX: 0,
    startY: 0,
    moved: false,
  })
  const [dismissedEvents, setDismissedEvents] = useState<Set<string>>(new Set())
  // Mapa Godot (estado real) ou clássico (canvas). Preferência guardada;
  // se o Godot falhar, cai para o clássico e avisa no rodapé.
  const [mapMode, setMapMode] = useState<MapMode>(() => {
    try { return parseMapMode(localStorage.getItem(MAP_MODE_KEY)) } catch { return 'godot' }
  })
  const [godotNotice, setGodotNotice] = useState<string | null>(null)
  const chooseMapMode = (mode: MapMode) => {
    setMapMode(mode)
    setGodotNotice(null)
    try { localStorage.setItem(MAP_MODE_KEY, mode) } catch { /* sem storage */ }
  }
  const cardRef = useRef<HTMLDivElement>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const nativeFsRef = useRef(false)
  // Em ecrã total a aldeia preenche o ecrã (cover); Centrar alterna
  // entre preencher e ver a aldeia inteira.
  const [fsFitAll, setFsFitAll] = useState(false)
  // Relógio vivo na barra de ecrã inteiro (minutos a avançar entre ticks).
  const [nowMs, setNowMs] = useState(() => Date.now())
  const fullscreenRef = useRef(false)
  const fsFitAllRef = useRef(false)
  fullscreenRef.current = fullscreen
  fsFitAllRef.current = fsFitAll

  const enterFullscreen = async () => {
    setNowMs(Date.now())
    setFsFitAll(false)
    setFullscreen(true)
    try {
      await cardRef.current?.requestFullscreen?.()
      nativeFsRef.current = !!document.fullscreenElement
    } catch { nativeFsRef.current = false /* fallback CSS */ }
  }
  const exitFullscreen = async () => {
    setFsFitAll(false)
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
  // Ao entrar/sair do ecrã total (e ao alternar Centrar), sincronizar o
  // bitmap do canvas com o novo tamanho e reenquadrar: cover a preencher
  // em ecrã total, fit normal ao sair (sem faixa azul residual). Vários
  // tempos porque o Fullscreen nativo assenta o layout depois do evento.
  useEffect(() => {
    const frame = () => {
      const c = containerRef.current
      const canvas = canvasRef.current
      if (!c || !canvas || !controllerRef.current) return
      const r = c.getBoundingClientRect()
      if (r.width < 10 || r.height < 10) return
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      // Só mexer no bitmap se o tamanho mudou: atribuir width/height
      // apaga o canvas (mapa em branco até ao próximo frame).
      const bw = Math.max(1, Math.floor(r.width * dpr))
      const bh = Math.max(1, Math.floor(r.height * dpr))
      if (canvas.width !== bw) canvas.width = bw
      if (canvas.height !== bh) canvas.height = bh
      if (fullscreen && !fsFitAll) controllerRef.current.coverViewport(r.width, r.height)
      else controllerRef.current.fitToViewport(r.width, r.height, true)
    }
    const timers = [0, 80, 300, 700].map((ms) => setTimeout(frame, ms))
    return () => timers.forEach(clearTimeout)
  }, [fullscreen, fsFitAll])
  const pointersRef = useRef(new Map<number, { x: number; y: number }>())
  const pinchRef = useRef<number | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container) return

    const ctrl = new VillageCanvasController(canvas)
    controllerRef.current = ctrl

    let lastW = 0
    let lastH = 0
    const resize = () => {
      const rect = container.getBoundingClientRect()
      if (rect.width < 10 || rect.height < 10) return // ainda sem layout (PWA a abrir)
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const bw = Math.max(1, Math.floor(rect.width * dpr))
      const bh = Math.max(1, Math.floor(rect.height * dpr))
      if (canvas.width !== bw) canvas.width = bw
      if (canvas.height !== bh) canvas.height = bh
      const sizeChanged = Math.abs(rect.width - lastW) > 1 || Math.abs(rect.height - lastH) > 1
      lastW = rect.width; lastH = rect.height
      if (fullscreenRef.current && sizeChanged) {
        // Ecrã total: qualquer assentamento de tamanho (fullscreen nativo,
        // barra do browser a esconder, rotação) volta a preencher o ecrã.
        // Sem isto, o cover calculado com a altura intermédia ficava uma
        // faixa central com relva/mar vazios em cima e em baixo.
        if (fsFitAllRef.current) ctrl.fitToViewport(rect.width, rect.height, true)
        else ctrl.coverViewport(rect.width, rect.height)
      } else {
        ctrl.fitToViewport(rect.width, rect.height)
      }
    }

    ctrl.setWorld(world)
    resize()
    ctrl.start()

    const ro = new ResizeObserver(resize)
    ro.observe(container)

    return () => {
      ro.disconnect()
      ctrl.stop()
      controllerRef.current = null
    }
    // Remonta ao voltar do Godot para o clássico (canvas novo).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapMode])

  useEffect(() => {
    controllerRef.current?.setWorld(world)
    controllerRef.current?.wake() // novo tick horário anima as deslocações
    // Capturar automaticamente uma "Foto do Dia" leve (máx 1 por dia simulado)
    const dateKey = `${world.clock.year}-${String(world.clock.month).padStart(2, '0')}-${String(world.clock.day).padStart(2, '0')}`
    if (
      controllerRef.current &&
      lastPhotoKeyRef.current !== dateKey &&
      world.clock.hour >= 10 &&
      world.clock.hour <= 16 &&
      !world.photos.some((p) => p.dateKey === dateKey)
    ) {
      const dataUrl = controllerRef.current.captureThumbnail()
      if (!dataUrl) {
        // Canvas ainda sem frame útil: tentar de novo daqui a pouco,
        // sem marcar o dia como fotografado.
        const retry = setTimeout(() => {
          if (lastPhotoKeyRef.current === dateKey || !controllerRef.current) return
          const retryUrl = controllerRef.current.captureThumbnail()
          if (!retryUrl) return
          lastPhotoKeyRef.current = dateKey
          onCapturePhoto({
            id: `photo_${Date.now()}`,
            dateKey,
            label: `${String(world.clock.day).padStart(2, '0')}/${String(world.clock.month).padStart(2, '0')}/${world.clock.year}`,
            year: world.clock.year,
            month: world.clock.month,
            day: world.clock.day,
            dataUrl: retryUrl,
            caption: `${world.villageName} · ${WEATHER_LABELS[world.weather.condition]}, ${Math.round(world.weather.temperature)}°C${world.clock.activeHoliday ? ` · ${world.clock.activeHoliday}` : ''}`,
          })
        }, 600)
        return () => clearTimeout(retry)
      }
      lastPhotoKeyRef.current = dateKey
      if (dataUrl) {
        onCapturePhoto({
          id: `photo_${Date.now()}`,
          dateKey,
          label: `${String(world.clock.day).padStart(2, '0')}/${String(world.clock.month).padStart(2, '0')}/${world.clock.year}`,
          year: world.clock.year,
          month: world.clock.month,
          day: world.clock.day,
          dataUrl,
          caption: `${world.villageName} · ${WEATHER_LABELS[world.weather.condition]}, ${Math.round(world.weather.temperature)}°C${world.clock.activeHoliday ? ` · ${world.clock.activeHoliday}` : ''}`,
        })
      }
    }
  }, [world, onCapturePhoto])

  useEffect(() => {
    controllerRef.current?.setSelection(selectedResidentId, selectedLocationId)
  }, [selectedResidentId, selectedLocationId])

  useEffect(() => {
    controllerRef.current?.setFollowResident(followResidentId)
  }, [followResidentId])

  useEffect(() => {
    if (resetCameraSignal === 0) return
    const container = containerRef.current
    if (!container || !controllerRef.current) return
    const rect = container.getBoundingClientRect()
    controllerRef.current.fitToViewport(rect.width, rect.height, true)
  }, [resetCameraSignal])

  const adjustZoom = (factor: number) => {
    const ctrl = controllerRef.current
    const container = containerRef.current
    if (!ctrl || !container) return
    const rect = container.getBoundingClientRect()
    ctrl.zoomAt(rect.width / 2, rect.height / 2, factor)
  }

  const resetView = () => {
    onStopFollow()
    if (fullscreen) { setFsFitAll((v) => !v); return } // alterna preencher / ver tudo
    const container = containerRef.current
    if (!container || !controllerRef.current) return
    const rect = container.getBoundingClientRect()
    controllerRef.current.fitToViewport(rect.width, rect.height, true)
  }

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
      {mapMode === 'godot' ? (
        <GodotMap
          world={world}
          onSelectResident={onSelectResident}
          onSelectLocation={onSelectLocation}
          onFallback={(reason) => { setGodotNotice(reason); chooseMapMode('classico'); setGodotNotice(reason) }}
        />
      ) : (
      <div
        ref={containerRef}
        className="map-viewport"
        onPointerDown={(e) => {
          pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
          if (pointersRef.current.size === 2) {
            const [a, b] = [...pointersRef.current.values()]
            pinchRef.current = Math.hypot(a.x - b.x, a.y - b.y)
            dragRef.current.moved = true
          }
          dragRef.current = { active: true, startX: e.clientX, startY: e.clientY, moved: dragRef.current.moved }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (pointersRef.current.has(e.pointerId)) pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
          if (pointersRef.current.size === 2 && pinchRef.current) {
            const [a, b] = [...pointersRef.current.values()]
            const dist = Math.hypot(a.x - b.x, a.y - b.y)
            if (dist > 0 && controllerRef.current && containerRef.current) {
              const rect = containerRef.current.getBoundingClientRect()
              controllerRef.current.zoomAt((a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top, dist / pinchRef.current)
            }
            pinchRef.current = dist
            dragRef.current.startX = e.clientX
            dragRef.current.startY = e.clientY
            return
          }
          if (!dragRef.current.active || !controllerRef.current) return
          const dx = e.clientX - dragRef.current.startX
          const dy = e.clientY - dragRef.current.startY
          if (Math.hypot(dx, dy) > 4) {
            dragRef.current.moved = true
            if (followResidentId) onStopFollow()
          }
          controllerRef.current.panBy(dx, dy)
          dragRef.current.startX = e.clientX
          dragRef.current.startY = e.clientY
        }}
        onPointerUp={(e) => {
          pointersRef.current.delete(e.pointerId)
          if (pointersRef.current.size < 2) pinchRef.current = null
          const moved = dragRef.current.moved
          dragRef.current.active = false
          if (!moved && controllerRef.current) {
            const hit = controllerRef.current.pickAt(e.clientX, e.clientY)
            if (hit.residentId) onSelectResident(hit.residentId)
            else if (hit.locationId) onSelectLocation(hit.locationId)
          }
        }}
        onWheel={(e) => {
          e.preventDefault()
          const rect = e.currentTarget.getBoundingClientRect()
          controllerRef.current?.zoomAt(e.clientX - rect.left, e.clientY - rect.top, e.deltaY < 0 ? 1.12 : 0.89)
        }}
      >
        <canvas ref={canvasRef} id="village-map-canvas" role="img" aria-label="Mapa vivo da aldeia. Alternativa operável por teclado: separadores Residentes e Serviços." />

        {fullscreen && (
          <div className="map-fs-bar" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
            <span className="map-fs-title">{world.villageName}</span>
            <span className="map-fs-clock">
              <span className="map-fs-date">{String(world.clock.day).padStart(2, '0')}/{String(world.clock.month).padStart(2, '0')}/{world.clock.year}{' · '}</span>
              {simClock.label}
            </span>
            <span className="map-fs-spacer" />
            <button type="button" className="map-fs-btn" onClick={exitFullscreen} aria-label="Sair do ecrã inteiro">
              <Minimize size={14} /> Sair
            </button>
          </div>
        )}
        {/* Faixa superior livre: seguir fica pequeno no topo; avisos e zoom
            vão para baixo, sem tapar mar/praia/estação. */}
        {followed && (
          <button
            type="button"
            className="event-banner follow-banner"
            onClick={onStopFollow}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
          >
            <Crosshair size={13} /> A seguir {followed.firstName} (clique para parar)
          </button>
        )}
        <div className="map-overlay-bottom" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
          <div className="map-events">
            {world.activeEvents.filter((ev) => !dismissedEvents.has(ev.id)).map((ev) => (
              <div key={ev.id} className="event-banner">
                <AlertTriangle size={13} />
                <span>{ev.title}</span>
                <button
                  type="button"
                  className="event-dismiss"
                  aria-label={`Dispensar aviso: ${ev.title}`}
                  title="Dispensar aviso"
                  onClick={() => setDismissedEvents((prev) => new Set(prev).add(ev.id))}
                >
                  <X size={13} />
                </button>
              </div>
            ))}
          </div>

        </div>
        <div className="zoom-controls map-zoom" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
          <button type="button" className="zoom-btn" onClick={() => adjustZoom(1.18)} title="Aproximar" aria-label="Aproximar">
            <ZoomIn size={15} />
          </button>
          <button type="button" className="zoom-btn" onClick={() => adjustZoom(0.84)} title="Afastar" aria-label="Afastar">
            <ZoomOut size={15} />
          </button>
          <button type="button" className="zoom-btn" onClick={resetView} title={fullscreen ? (fsFitAll ? 'Preencher o ecrã' : 'Ver a aldeia inteira') : 'Centrar mapa'} aria-label={fullscreen ? (fsFitAll ? 'Preencher o ecrã' : 'Ver a aldeia inteira') : 'Centrar mapa'}>
            <Maximize2 size={14} />
          </button>
          {!fullscreen && (
          <button type="button" className="zoom-btn" onClick={enterFullscreen}
            title="Ecrã inteiro" aria-label="Ecrã inteiro">
            <Maximize size={14} />
          </button>
          )}
        </div>
      </div>
      )}

      <div className="map-footer">
        <span>
          <strong>{livingCount}</strong> residentes vivos · <strong>{openServices}/{world.services.length}</strong>{' '}
          serviços abertos agora · <strong>{world.locations.filter((l) => l.type === 'casa').length}</strong> casas
        </span>
        <span className="map-mode-toggle" role="group" aria-label="Tipo de mapa">
          <button type="button" className={mapMode === 'godot' ? 'active' : ''} aria-pressed={mapMode === 'godot'} onClick={() => chooseMapMode('godot')}>🎮 Godot</button>
          <button type="button" className={mapMode === 'classico' ? 'active' : ''} aria-pressed={mapMode === 'classico'} onClick={() => chooseMapMode('classico')}>🗺️ Clássico</button>
        </span>
        <span><span aria-hidden="true" style={{color:'#2f9e44'}}>●</span> aberto · <span aria-hidden="true" style={{color:'#c92a2a'}}>●</span> fechado · Toca num residente ou edifício{mapMode === 'classico' ? ' · Arrasta para mover' : ''}</span>
        {godotNotice && <span role="status" className="map-godot-notice">{godotNotice}</span>}
      </div>
    </div>
  )
}
