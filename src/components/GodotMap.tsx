import { useEffect, useRef, useState } from 'react'
import type { PhotoSnapshot, WorldState } from '../types/simulation'
import { WEATHER_LABELS } from '../engine/weather'
import { buildGodotState, parseGodotMessage, type GodotState } from '../engine/godotMap'
import { APP_VERSION } from '../version'
import { villageTimeLabelOf } from '../engine/generations'

interface Props {
  /** Aldeia própria (com foto do dia)… */
  world?: WorldState
  /** …ou estado pronto de uma aldeia visitada (só leitura). */
  visitState?: GodotState
  onSelectResident: (id: string) => void
  onSelectLocation: (id: string) => void
  onCapturePhoto?: (photo: PhotoSnapshot) => void
  onFallback: (reason: string) => void
}
declare global { interface Window { aldeiaStateJson?: string; aldeiaVisitStateJson?: string; __aldeiaZoomCmd?: string } }

/** Mapa Godot embutido — o único mapa, sem ecrã de apresentação.
 * Estado real via window.aldeiaStateJson; cliques/ready/foto do dia
 * por postMessage validado.
 * Arranque fiável: o shell anuncia boot/progresso, o Godot repete o
 * ready até ack, a 1.ª carga (wasm ~8 MB comprimidos) tem 90 s e uma
 * falha/timeout tenta outra vez automaticamente (cache-bust) antes
 * de mostrar o painel de erro. */
export function GodotMap({ world, visitState, onSelectResident, onSelectLocation, onCapturePhoto, onFallback }: Props) {
  const [ready, setReady] = useState(false)
  const [slow, setSlow] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const readyRef = useRef(false)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const lastPhotoKeyRef = useRef('')
  const worldRef = useRef(world); worldRef.current = world
  const isVisit = Boolean(visitState)
  const cb = useRef({ onSelectResident, onSelectLocation, onCapturePhoto, onFallback })
  cb.current = { onSelectResident, onSelectLocation, onCapturePhoto, onFallback }

  useEffect(() => {
    // Chaves separadas: visitar uma vizinha nunca troca o mapa da
    // nossa aldeia por baixo do modal.
    if (visitState) window.aldeiaVisitStateJson = JSON.stringify(visitState)
    else if (world) window.aldeiaStateJson = JSON.stringify(buildGodotState(world))
  }, [world, visitState])
  useEffect(() => () => { if (isVisit) window.aldeiaVisitStateJson = undefined }, [isVisit])

  useEffect(() => {
    if (!ready || !world) return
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
    readyRef.current = false
    setReady(false)
    setSlow(false)
    let deadline = Date.now() + 90_000
    const fail = (reason: string) => {
      if (readyRef.current) return
      if (attempt === 0) setAttempt(1)
      else cb.current.onFallback(reason)
    }
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return
      const msg = parseGodotMessage(e.data)
      if (!msg) return
      if (msg.type === 'boot') {
        // Está a descarregar/compilar: dá-lhe tempo, não é falha.
        deadline = Math.max(deadline, Date.now() + 45_000)
      } else if (msg.type === 'error') {
        fail(`O mapa Godot não arrancou neste aparelho. (${msg.message})`)
      } else if (msg.type === 'ready') {
        readyRef.current = true; setReady(true)
        const win = frameRef.current?.contentWindow as (Window & { __aldeiaReadyAck?: boolean }) | null
        if (win) win.__aldeiaReadyAck = true
      } else if (msg.type === 'photo') {
        const w = worldRef.current
        if (!w || !cb.current.onCapturePhoto) return
        const dateKey = `${w.clock.year}-${String(w.clock.month).padStart(2, '0')}-${String(w.clock.day).padStart(2, '0')}`
        if (lastPhotoKeyRef.current === dateKey) return
        lastPhotoKeyRef.current = dateKey
        cb.current.onCapturePhoto({
          id: `photo_${Date.now()}`, dateKey,
           label: `${villageTimeLabelOf(w)} · ${String(w.clock.day).padStart(2, '0')}/${String(w.clock.month).padStart(2, '0')}/${w.clock.year}`,
          year: w.clock.year, month: w.clock.month, day: w.clock.day, dataUrl: msg.dataUrl,
          caption: `${w.villageName} · ${WEATHER_LABELS[w.weather.condition]}, ${Math.round(w.weather.temperature)}°C${w.clock.activeHoliday ? ` · ${w.clock.activeHoliday}` : ''}`,
        })
      }
      else if (msg.kind === 'resident') cb.current.onSelectResident(msg.id)
      else cb.current.onSelectLocation(msg.id)
    }
    window.addEventListener('message', onMessage)
    const slowTimer = setTimeout(() => { if (!readyRef.current) setSlow(true) }, 8_000)
    const tick = setInterval(() => {
      if (!readyRef.current && Date.now() > deadline) {
        clearInterval(tick)
        fail('O mapa Godot não arrancou neste aparelho.')
      }
    }, 2_000)
    return () => { window.removeEventListener('message', onMessage); clearTimeout(slowTimer); clearInterval(tick) }
  }, [attempt])

  // Botões de zoom no overlay: navegação garantida no telemóvel mesmo
  // se o browser roubar a pinça/arrasto ao canvas do Godot.
  const zoomCmd = (cmd: 'in' | 'out' | 'reset') => {
    const win = frameRef.current?.contentWindow as (Window & { __aldeiaZoomCmd?: string }) | null
    if (win) win.__aldeiaZoomCmd = cmd
  }
  return (
    <div className="godot-map-wrap">
      <iframe key={attempt} ref={frameRef} className={ready ? 'godot-map-frame is-ready' : 'godot-map-frame'}
        src={`/godot/index.html?embed=1&v=${APP_VERSION}&a=${attempt}${isVisit ? '&state=visit' : ''}`} title={isVisit ? "Mapa da aldeia visitada em Godot" : "Mapa da aldeia em Godot"} allow="fullscreen" />
      {ready && (
        <div className="godot-map-zoom" role="group" aria-label="Zoom do mapa">
          <button type="button" onClick={() => zoomCmd('in')} aria-label="Aproximar mapa" title="Aproximar">+</button>
          <button type="button" onClick={() => zoomCmd('out')} aria-label="Afastar mapa" title="Afastar">−</button>
          <button type="button" onClick={() => zoomCmd('reset')} aria-label="Ver aldeia inteira" title="Ver aldeia inteira">⌂</button>
        </div>
      )}
      {!ready && (
        <span className="godot-map-loading" role="status">
          <span className="godot-map-spinner" aria-hidden="true" />
          {slow && <span>A carregar o mapa… na primeira vez pode demorar um pouco.</span>}
        </span>
      )}
    </div>
  )
}
