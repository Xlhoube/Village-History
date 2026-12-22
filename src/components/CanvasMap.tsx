// Mapa 2D leve da aldeia (Canvas): arte ilustrada
// do renderer clássico e a navegação que o Silvio conhece — arrastar
// move já, pinça/roda/botões fazem zoom suave, toque curto seleciona.
// Serve a nossa aldeia e as visitas (só leitura) com o mesmo desenho.
import { useEffect, useRef } from 'react'
import type { PhotoSnapshot, WorldState } from '../types/simulation'
import { VillageCanvasController } from '../world/renderer/mapCanvas'
import { WEATHER_LABELS } from '../engine/weather'
import { villageTimeLabelOf } from '../engine/generations'
import { biomeById } from '../engine/biomes'

interface Props {
  world: WorldState
  /** Rótulo acessível do mapa. */
  label: string
  selectedResidentId?: string | null
  selectedLocationId?: string | null
  followResidentId?: string | null
  /** Incrementar para recentrar na aldeia inteira. */
  resetCameraSignal?: number
  /** Ecrã total: preencher (cover) em vez de ver a aldeia inteira. */
  cover?: boolean
  onSelectResident: (id: string) => void
  onSelectLocation: (id: string) => void
  onStopFollow?: () => void
  /** Botão ⌂: devolver true se tratou (ex.: alternar cover/fit). */
  onHome?: () => boolean
  /** Título sobre o mapa (omissão: nome · bioma · tempo da aldeia). */
  title?: string
  /** Foto do dia automática (só na nossa aldeia). */
  onCapturePhoto?: (photo: PhotoSnapshot) => void
}

export function CanvasMap({
  world, label, selectedResidentId = null, selectedLocationId = null,
  followResidentId = null, resetCameraSignal = 0, cover = false,
  onSelectResident, onSelectLocation, onStopFollow, onHome, onCapturePhoto, title,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const ctrlRef = useRef<VillageCanvasController | null>(null)
  const lastPhotoKeyRef = useRef('')
  const coverRef = useRef(cover); coverRef.current = cover
  const cb = useRef({ onSelectResident, onSelectLocation, onStopFollow, onHome, onCapturePhoto })
  cb.current = { onSelectResident, onSelectLocation, onStopFollow, onHome, onCapturePhoto }
  const pointersRef = useRef(new Map<number, { x: number; y: number }>())
  const pinchRef = useRef<number | null>(null)
  const dragRef = useRef({ active: false, startX: 0, startY: 0, moved: false, startT: 0 })
  const lastTapRef = useRef({ t: 0, x: 0, y: 0 })

  const frame = (force = false) => {
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    const ctrl = ctrlRef.current
    if (!wrap || !canvas || !ctrl) return
    const rect = wrap.getBoundingClientRect()
    if (rect.width < 10 || rect.height < 10) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const bw = Math.max(1, Math.floor(rect.width * dpr))
    const bh = Math.max(1, Math.floor(rect.height * dpr))
    if (canvas.width !== bw) canvas.width = bw
    if (canvas.height !== bh) canvas.height = bh
    if (coverRef.current) ctrl.coverViewport(rect.width, rect.height)
    else ctrl.fitToViewport(rect.width, rect.height, force)
  }

  // Arranque: controlador + resize. Sem downloads, sem espera.
  useEffect(() => {
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    if (!canvas || !wrap) return
    const ctrl = new VillageCanvasController(canvas)
    ctrlRef.current = ctrl
    ctrl.setWorld(world)
    frame(true)
    ctrl.start()
    let lastW = 0
    let lastH = 0
    const ro = new ResizeObserver(() => {
      const rect = wrap.getBoundingClientRect()
      const changed = Math.abs(rect.width - lastW) > 1 || Math.abs(rect.height - lastH) > 1
      lastW = rect.width; lastH = rect.height
      // Em cover, qualquer assentamento de tamanho volta a preencher.
      frame(coverRef.current && changed)
    })
    ro.observe(wrap)
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const rect = wrap.getBoundingClientRect()
      ctrl.zoomAt(e.clientX - rect.left, e.clientY - rect.top, e.deltaY < 0 ? 1.12 : 0.89)
    }
    wrap.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      ro.disconnect()
      wrap.removeEventListener('wheel', onWheel)
      ctrl.stop()
      ctrlRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Novo estado da simulação: figuras animam até aos novos sítios.
  useEffect(() => {
    const ctrl = ctrlRef.current
    if (!ctrl) return
    ctrl.setWorld(world)
    ctrl.wake()
    if (!cb.current.onCapturePhoto) return
    const dateKey = `${world.clock.year}-${String(world.clock.month).padStart(2, '0')}-${String(world.clock.day).padStart(2, '0')}`
    if (lastPhotoKeyRef.current === dateKey || world.clock.hour < 10 || world.clock.hour > 16) return
    if (world.photos.some((p) => p.dateKey === dateKey)) { lastPhotoKeyRef.current = dateKey; return }
    const capture = () => {
      if (lastPhotoKeyRef.current === dateKey) return
      const dataUrl = ctrlRef.current?.captureThumbnail()
      if (!dataUrl) return
      lastPhotoKeyRef.current = dateKey
      cb.current.onCapturePhoto?.({
        id: `photo_${Date.now()}`,
        dateKey,
        label: `${villageTimeLabelOf(world)} · ${String(world.clock.day).padStart(2, '0')}/${String(world.clock.month).padStart(2, '0')}/${world.clock.year}`,
        year: world.clock.year, month: world.clock.month, day: world.clock.day,
        dataUrl,
        caption: `${world.villageName} · ${WEATHER_LABELS[world.weather.condition]}, ${Math.round(world.weather.temperature)}°C${world.clock.activeHoliday ? ` · ${world.clock.activeHoliday}` : ''}`,
      })
    }
    capture()
    if (lastPhotoKeyRef.current !== dateKey) {
      const retry = setTimeout(capture, 700)
      return () => clearTimeout(retry)
    }
  }, [world])

  useEffect(() => { ctrlRef.current?.setSelection(selectedResidentId, selectedLocationId) }, [selectedResidentId, selectedLocationId])
  useEffect(() => { ctrlRef.current?.setFollowResident(followResidentId) }, [followResidentId])
  useEffect(() => { if (resetCameraSignal > 0) frame(true) }, [resetCameraSignal]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // Entrar/sair do cover assenta em vários tempos (fullscreen nativo).
    const timers = [0, 80, 300, 700].map((ms) => setTimeout(() => frame(true), ms))
    return () => timers.forEach(clearTimeout)
  }, [cover]) // eslint-disable-line react-hooks/exhaustive-deps

  const zoomButtons = (factor: number) => {
    const wrap = wrapRef.current
    if (!wrap || !ctrlRef.current) return
    const rect = wrap.getBoundingClientRect()
    ctrlRef.current.zoomAt(rect.width / 2, rect.height / 2, factor)
  }
  const home = () => {
    if (cb.current.onHome?.()) return
    cb.current.onStopFollow?.()
    frame(true)
  }

  const biome = biomeById(world.villageProfile?.biome ?? world.config.biome ?? 'costa')

  return (
    <div className="canvas-map-shell">
    <div
      ref={wrapRef}
      className="canvas-map-wrap"
      role="application"
      aria-label={`${label}. Arrasta para navegar, pinça ou botões +/− para zoom, toca num habitante ou edifício. Alternativa operável por teclado: separadores Residentes e Serviços.`}
      tabIndex={0}
      onKeyDown={(e) => {
        const ctrl = ctrlRef.current
        if (!ctrl) return
        if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomButtons(1.3) }
        else if (e.key === '-') { e.preventDefault(); zoomButtons(1 / 1.3) }
        else if (e.key === '0') { e.preventDefault(); home() }
        else if (e.key.startsWith('Arrow')) {
          e.preventDefault()
          const step = 60
          ctrl.panBy(e.key === 'ArrowLeft' ? step : e.key === 'ArrowRight' ? -step : 0,
            e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0)
        }
      }}
      onPointerDown={(e) => {
        pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
        if (pointersRef.current.size === 2) {
          const [a, b] = [...pointersRef.current.values()]
          pinchRef.current = Math.hypot(a.x - b.x, a.y - b.y)
          dragRef.current.moved = true
        }
        dragRef.current = { active: true, startX: e.clientX, startY: e.clientY, moved: dragRef.current.moved, startT: performance.now() }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        const ctrl = ctrlRef.current
        if (!ctrl) return
        if (pointersRef.current.has(e.pointerId)) pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
        if (pointersRef.current.size === 2 && pinchRef.current) {
          const [a, b] = [...pointersRef.current.values()]
          const dist = Math.hypot(a.x - b.x, a.y - b.y)
          const rect = e.currentTarget.getBoundingClientRect()
          if (dist > 0) ctrl.zoomAt((a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top, dist / pinchRef.current)
          pinchRef.current = dist
          dragRef.current.startX = e.clientX
          dragRef.current.startY = e.clientY
          return
        }
        if (!dragRef.current.active) return
        const dx = e.clientX - dragRef.current.startX
        const dy = e.clientY - dragRef.current.startY
        if (Math.hypot(dx, dy) > 4) {
          if (!dragRef.current.moved && followResidentId) cb.current.onStopFollow?.()
          dragRef.current.moved = true
        }
        if (dragRef.current.moved) ctrl.panBy(dx, dy)
        dragRef.current.startX = e.clientX
        dragRef.current.startY = e.clientY
      }}
      onPointerUp={(e) => {
        pointersRef.current.delete(e.pointerId)
        if (pointersRef.current.size < 2) pinchRef.current = null
        const { moved, startT } = dragRef.current
        dragRef.current.active = false
        dragRef.current.moved = false
        if (moved || performance.now() - startT > 600 || !ctrlRef.current) return
        const rect = e.currentTarget.getBoundingClientRect()
        const x = e.clientX - rect.left
        const y = e.clientY - rect.top
        const now = performance.now()
        if (now - lastTapRef.current.t < 350 && Math.hypot(x - lastTapRef.current.x, y - lastTapRef.current.y) < 48) {
          lastTapRef.current = { t: 0, x: 0, y: 0 }
          // Duplo toque: aproxima; já perto, volta à aldeia inteira.
          if (ctrlRef.current.scale > 1.6) frame(true)
          else ctrlRef.current.zoomAt(x, y, 1.9)
          return
        }
        lastTapRef.current = { t: now, x, y }
        const hit = ctrlRef.current.pickAt(e.clientX, e.clientY)
        if (hit.residentId) cb.current.onSelectResident(hit.residentId)
        else if (hit.locationId) cb.current.onSelectLocation(hit.locationId)
      }}
      onPointerCancel={(e) => {
        pointersRef.current.delete(e.pointerId)
        if (pointersRef.current.size < 2) pinchRef.current = null
        dragRef.current.active = false
        dragRef.current.moved = false
      }}
    >
      <canvas ref={canvasRef} className="canvas-map" role="img" aria-label={label} />
      <span className="canvas-map-title" aria-hidden="true">
        {title ?? `${biome.icon} ${world.villageName} · ${biome.label} · 🌱 ${villageTimeLabelOf(world)}`}
      </span>
    </div>
    {/* Botões FORA da área do mapa: não tapam a aldeia e nenhum
        arrasto/captura de ponteiro do mapa lhes rouba o toque. */}
    <div className="canvas-map-toolbar">
      <span className="canvas-map-hint" aria-hidden="true">Arrasta para navegar · pinça ou botões +/− para zoom</span>
      <div className="canvas-map-zoom" role="group" aria-label="Zoom do mapa">
        <button type="button" onClick={() => zoomButtons(1.45)} aria-label="Aproximar mapa" title="Aproximar">+</button>
        <button type="button" onClick={() => zoomButtons(1 / 1.45)} aria-label="Afastar mapa" title="Afastar">−</button>
        <button type="button" onClick={home} aria-label="Ver aldeia inteira" title="Ver aldeia inteira">⌂</button>
      </div>
    </div>
    </div>
  )
}
