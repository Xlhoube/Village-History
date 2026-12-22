import { useEffect, useRef, useState } from 'react'
import type { PhotoSnapshot, WorldState } from '../types/simulation'
import { WEATHER_LABELS } from '../engine/weather'
import { buildGodotState, parseGodotMessage } from '../engine/godotMap'

interface Props {
  world: WorldState
  onSelectResident: (id: string) => void
  onSelectLocation: (id: string) => void
  onCapturePhoto: (photo: PhotoSnapshot) => void
  onFallback: (reason: string) => void
}
declare global { interface Window { aldeiaStateJson?: string } }

/** Mapa Godot embutido — o único mapa, sem ecrã de apresentação.
 * Estado real via window.aldeiaStateJson; cliques/ready/foto do dia
 * por postMessage validado. Sem ready a tempo: onFallback (retry). */
export function GodotMap({ world, onSelectResident, onSelectLocation, onCapturePhoto, onFallback }: Props) {
  const [ready, setReady] = useState(false)
  const readyRef = useRef(false)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const lastPhotoKeyRef = useRef('')
  const worldRef = useRef(world); worldRef.current = world
  const cb = useRef({ onSelectResident, onSelectLocation, onCapturePhoto, onFallback })
  cb.current = { onSelectResident, onSelectLocation, onCapturePhoto, onFallback }

  useEffect(() => { window.aldeiaStateJson = JSON.stringify(buildGodotState(world)) }, [world])

  useEffect(() => {
    if (!ready) return
    const dateKey = `${world.clock.year}-${String(world.clock.month).padStart(2, '0')}-${String(world.clock.day).padStart(2, '0')}`
    if (lastPhotoKeyRef.current === dateKey || world.clock.hour < 10 || world.clock.hour > 16) return
    if (world.photos.some((p) => p.dateKey === dateKey)) { lastPhotoKeyRef.current = dateKey; return }
    const timer = setTimeout(() => {
      const win = frameRef.current?.contentWindow as (Window & { __aldeiaCapture?: boolean }) | null
      if (win) win.__aldeiaCapture = true
    }, 800)
    return () => clearTimeout(timer)
  }, [world, ready])

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return
      const msg = parseGodotMessage(e.data)
      if (!msg) return
      if (msg.type === 'ready') { readyRef.current = true; setReady(true) }
      else if (msg.type === 'photo') {
        const w = worldRef.current
        const dateKey = `${w.clock.year}-${String(w.clock.month).padStart(2, '0')}-${String(w.clock.day).padStart(2, '0')}`
        if (lastPhotoKeyRef.current === dateKey) return
        lastPhotoKeyRef.current = dateKey
        cb.current.onCapturePhoto({
          id: `photo_${Date.now()}`, dateKey,
          label: `${String(w.clock.day).padStart(2, '0')}/${String(w.clock.month).padStart(2, '0')}/${w.clock.year}`,
          year: w.clock.year, month: w.clock.month, day: w.clock.day, dataUrl: msg.dataUrl,
          caption: `${w.villageName} · ${WEATHER_LABELS[w.weather.condition]}, ${Math.round(w.weather.temperature)}°C${w.clock.activeHoliday ? ` · ${w.clock.activeHoliday}` : ''}`,
        })
      }
      else if (msg.kind === 'resident') cb.current.onSelectResident(msg.id)
      else cb.current.onSelectLocation(msg.id)
    }
    window.addEventListener('message', onMessage)
    const timer = setTimeout(() => {
      if (!readyRef.current) cb.current.onFallback('O mapa Godot não arrancou neste aparelho.')
    }, 25000)
    return () => { window.removeEventListener('message', onMessage); clearTimeout(timer) }
  }, [])

  return (
    <div className="godot-map-wrap">
      <iframe ref={frameRef} className={ready ? 'godot-map-frame is-ready' : 'godot-map-frame'}
        src="/godot/index.html?embed=1" title="Mapa da aldeia em Godot" allow="fullscreen" />
      {!ready && <span className="godot-map-spinner" role="status" aria-label="A carregar o mapa" />}
    </div>
  )
}
