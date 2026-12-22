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
declare global { interface Window { aldeiaStateJson?: string; aldeiaVisitStateJson?: string; __aldeiaZoomCmd?: string; __aldeiaCam?: (cmd: string) => void; __aldeiaCamQueue?: string[] } }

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
  const [lowQuality, setLowQuality] = useState(false)
  const [recovering, setRecovering] = useState(false)
  const readyRef = useRef(false)
  const recoveringRef = useRef(false)
  const contextRecoveriesRef = useRef(0)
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
        fail('O mapa não conseguiu arrancar neste aparelho.')
      } else if (msg.type === 'context-lost') {
        // O browser retirou o contexto WebGL (memória/GPU). Sem alerta:
        // desmonta o iframe para libertar o contexto antigo e remonta
        // em qualidade leve. Duas tentativas; depois painel em pt-PT.
        if (recoveringRef.current) return
        if (contextRecoveriesRef.current >= 2) {
          cb.current.onFallback('O mapa perdeu o contexto gráfico neste aparelho.')
          return
        }
        contextRecoveriesRef.current += 1
        recoveringRef.current = true
        readyRef.current = false
        setReady(false)
        setLowQuality(true)
        setRecovering(true)
        setSlow(true)
        window.setTimeout(() => {
          recoveringRef.current = false
          setRecovering(false)
          setAttempt((a) => a + 1)
        }, 450)
      } else if (msg.type === 'context-restored') {
        // Mesmo com o contexto restaurado, os recursos do Godot já não
        // são fiáveis: a remontagem leve acima é a recuperação.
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

  // Navegação como o mapa clássico: Pointer Events no DOM (overlay
  // sobre o iframe) — arrastar, pinça, roda e botões não dependem de
  // o browser entregar gestos ao canvas do Godot no telemóvel.
  // Comandos vão pelo callback direto do Godot (__aldeiaCam) ou, se
  // ele não registou, por fila drenada a cada frame.
  const navRef = useRef<HTMLDivElement>(null)
  const pointersRef = useRef(new Map<number, { x: number; y: number }>())
  const pinchRef = useRef<number | null>(null)
  const dragRef = useRef({ active: false, startX: 0, startY: 0, moved: false, startT: 0 })
  const lastTapRef = useRef({ t: 0, x: 0, y: 0 })
  const sendCam = (cmd: unknown[]) => {
    const win = frameRef.current?.contentWindow as (Window & { __aldeiaCam?: (c: string) => void; __aldeiaCamQueue?: string[] }) | null
    if (!win) return
    const raw = JSON.stringify(cmd)
    try {
      if (typeof win.__aldeiaCam === 'function') { win.__aldeiaCam(raw); return }
    } catch { /* cai para a fila */ }
    win.__aldeiaCamQueue = win.__aldeiaCamQueue ?? []
    win.__aldeiaCamQueue.push(raw)
  }
  const zoomCmd = (cmd: 'in' | 'out' | 'reset') => {
    const rect = navRef.current?.getBoundingClientRect()
    if (cmd === 'reset' || !rect) { sendCam(['reset']); return }
    sendCam(['zoom', rect.width / 2, rect.height / 2, cmd === 'in' ? 1.45 : 1 / 1.45, rect.width, rect.height])
  }
  useEffect(() => {
    const el = navRef.current
    if (!el || !ready) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      sendCam(['zoom', e.clientX - rect.left, e.clientY - rect.top, e.deltaY < 0 ? 1.12 : 0.89, rect.width, rect.height])
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])
  return (
    <div className="godot-map-wrap">
      {!recovering && (
        <iframe key={attempt} ref={frameRef} className={ready ? 'godot-map-frame is-ready' : 'godot-map-frame'}
          src={`/godot/index.html?embed=1&v=${APP_VERSION}&a=${attempt}${isVisit || lowQuality ? '&quality=low' : ''}${isVisit ? '&state=visit' : ''}`} title={isVisit ? "Mapa da aldeia visitada em Godot" : "Mapa da aldeia em Godot"} allow="fullscreen" />
      )}
      {ready && (
        <div ref={navRef} className="godot-map-nav" role="application"
          aria-label="Mapa da aldeia. Arrasta para navegar, pinça ou botões para zoom. Alternativa operável por teclado: separadores Residentes e Serviços."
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
            const rect = e.currentTarget.getBoundingClientRect()
            if (pointersRef.current.has(e.pointerId)) pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
            if (pointersRef.current.size === 2 && pinchRef.current) {
              const [a, b] = [...pointersRef.current.values()]
              const dist = Math.hypot(a.x - b.x, a.y - b.y)
              if (dist > 0) sendCam(['zoom', (a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top, dist / pinchRef.current, rect.width, rect.height])
              pinchRef.current = dist
              dragRef.current.startX = e.clientX
              dragRef.current.startY = e.clientY
              return
            }
            if (!dragRef.current.active) return
            const dx = e.clientX - dragRef.current.startX
            const dy = e.clientY - dragRef.current.startY
            if (Math.hypot(dx, dy) > 4) dragRef.current.moved = true
            if (dragRef.current.moved) sendCam(['pan', dx, dy, rect.width, rect.height])
            dragRef.current.startX = e.clientX
            dragRef.current.startY = e.clientY
          }}
          onPointerUp={(e) => {
            pointersRef.current.delete(e.pointerId)
            if (pointersRef.current.size < 2) pinchRef.current = null
            const { moved, startT } = dragRef.current
            dragRef.current.active = false
            dragRef.current.moved = false
            if (moved || performance.now() - startT > 600) return
            const rect = e.currentTarget.getBoundingClientRect()
            const x = e.clientX - rect.left
            const y = e.clientY - rect.top
            const now = performance.now()
            if (now - lastTapRef.current.t < 350 && Math.hypot(x - lastTapRef.current.x, y - lastTapRef.current.y) < 48) {
              lastTapRef.current = { t: 0, x: 0, y: 0 }
              sendCam(['dbl', x, y, rect.width, rect.height])
            } else {
              lastTapRef.current = { t: now, x, y }
              sendCam(['tap', x, y, rect.width, rect.height])
            }
          }}
          onPointerCancel={(e) => {
            pointersRef.current.delete(e.pointerId)
            if (pointersRef.current.size < 2) pinchRef.current = null
            dragRef.current.active = false
            dragRef.current.moved = false
          }}
        />
      )}
      {ready && (
        <div className="godot-map-zoom" role="group" aria-label="Zoom do mapa"
          onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
          <button type="button" onClick={() => zoomCmd('in')} aria-label="Aproximar mapa" title="Aproximar">+</button>
          <button type="button" onClick={() => zoomCmd('out')} aria-label="Afastar mapa" title="Afastar">−</button>
          <button type="button" onClick={() => zoomCmd('reset')} aria-label="Ver aldeia inteira" title="Ver aldeia inteira">⌂</button>
        </div>
      )}
      {!ready && (
        <span className="godot-map-loading" role="status">
          <span className="godot-map-spinner" aria-hidden="true" />
          {slow && <span>{recovering ? 'A recuperar o mapa…' : 'A carregar o mapa… na primeira vez pode demorar um pouco.'}</span>}
        </span>
      )}
    </div>
  )
}
