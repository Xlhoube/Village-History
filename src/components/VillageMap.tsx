import { AlertTriangle, Maximize2, ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { WorldState } from '../types/simulation'
import { VillageCanvasController } from '../world/renderer/mapCanvas'

interface VillageMapProps {
  world: WorldState
  selectedResidentId: string | null
  selectedLocationId: string | null
  onSelectResident: (id: string) => void
  onSelectLocation: (id: string) => void
}

export function VillageMap({
  world,
  selectedResidentId,
  selectedLocationId,
  onSelectResident,
  onSelectLocation,
}: VillageMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const controllerRef = useRef<VillageCanvasController | null>(null)
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; moved: boolean }>({
    active: false,
    startX: 0,
    startY: 0,
    moved: false,
  })

  useEffect(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container) return

    const ctrl = new VillageCanvasController(canvas)
    controllerRef.current = ctrl

    const resize = () => {
      const rect = container.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      canvas.width = Math.max(1, Math.floor(rect.width * dpr))
      canvas.height = Math.max(1, Math.floor(rect.height * dpr))
      ctrl.fitToViewport(rect.width, rect.height)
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    controllerRef.current?.setWorld(world)
  }, [world])

  useEffect(() => {
    controllerRef.current?.setSelection(selectedResidentId, selectedLocationId)
  }, [selectedResidentId, selectedLocationId])

  const adjustZoom = (factor: number) => {
    const ctrl = controllerRef.current
    const container = containerRef.current
    if (!ctrl || !container) return
    const rect = container.getBoundingClientRect()
    const next = Math.max(0.55, Math.min(2.4, ctrl.scale * factor))
    const cx = rect.width / 2
    const cy = rect.height / 2
    ctrl.offsetX = cx - ((cx - ctrl.offsetX) / ctrl.scale) * next
    ctrl.offsetY = cy - ((cy - ctrl.offsetY) / ctrl.scale) * next
    ctrl.scale = next
  }

  const resetView = () => {
    const container = containerRef.current
    if (!container || !controllerRef.current) return
    const rect = container.getBoundingClientRect()
    controllerRef.current.fitToViewport(rect.width, rect.height)
  }

  const livingCount = world.residents.filter((r) => r.alive && !r.emigrated).length
  const openServices = world.services.filter((s) => s.isOpen && !s.permanentlyClosed).length

  return (
    <div className="map-card">
      <div
        ref={containerRef}
        className="map-viewport"
        onPointerDown={(e) => {
          dragRef.current = { active: true, startX: e.clientX, startY: e.clientY, moved: false }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!dragRef.current.active || !controllerRef.current) return
          const dx = e.clientX - dragRef.current.startX
          const dy = e.clientY - dragRef.current.startY
          if (Math.hypot(dx, dy) > 4) dragRef.current.moved = true
          controllerRef.current.offsetX += dx
          controllerRef.current.offsetY += dy
          dragRef.current.startX = e.clientX
          dragRef.current.startY = e.clientY
        }}
        onPointerUp={(e) => {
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
          adjustZoom(e.deltaY < 0 ? 1.12 : 0.89)
        }}
      >
        <canvas ref={canvasRef} id="village-map-canvas" />

        <div className="map-overlay-top">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {world.activeEvents.map((ev) => (
              <div key={ev.id} className="event-banner">
                <AlertTriangle size={13} />
                {ev.title}
              </div>
            ))}
          </div>

          <div className="zoom-controls">
            <button type="button" className="zoom-btn" onClick={() => adjustZoom(1.18)} title="Aproximar">
              <ZoomIn size={15} />
            </button>
            <button type="button" className="zoom-btn" onClick={() => adjustZoom(0.84)} title="Afastar">
              <ZoomOut size={15} />
            </button>
            <button type="button" className="zoom-btn" onClick={resetView} title="Centrar mapa">
              <Maximize2 size={14} />
            </button>
          </div>
        </div>
      </div>

      <div className="map-footer">
        <span>
          <strong>{livingCount}</strong> residentes vivos · <strong>{openServices}/{world.services.length}</strong>{' '}
          serviços abertos · <strong>{world.locations.filter((l) => l.type === 'casa').length}</strong> casas
        </span>
        <span>Clique num residente ou edifício para inspecionar · Arraste para mover</span>
      </div>
    </div>
  )
}
