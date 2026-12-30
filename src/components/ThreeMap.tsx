// Mapa Three.js da aldeia: cena 3D leve (sem downloads pesados),
// colonos/visitantes/animais/água sempre em movimento e a navegação
// clássica que o Silvio conhece — arrastar faz pan já, pinça/roda fazem zoom suave, toque curto seleciona. Serve a nossa
// aldeia e as visitas (só leitura) com o mesmo desenho. Se o WebGL
// falhar (contexto perdido, sem suporte), cai para o mapa 2D leve.
import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n'
import type * as THREE from 'three'
import type { PhotoSnapshot, WorldState } from '../types/simulation'
import { AVENUE_Y, findPath, isPointOnRoad, roadClassOfSegment } from '../world/locations'
import { anchorForLocation, doorPointForLocation, isIndoorBuilding } from '../world/renderer/layout'
import { ambientPlan, animalSpots } from '../world/renderer/ambient'
import { boatPhaseAt, busPhaseAt, trainPhaseAt, type VehiclePhase } from '../world/renderer/vehicles'
import { WEATHER_LABELS } from '../engine/weather'
import { villageTimeLabelOf } from '../engine/generations'
import { biomeById } from '../engine/biomes'
import { juntaPresidentIdOf } from '../engine/government'
import { CanvasMap } from './CanvasMap'
import { bubbleVisibilityForZoom, mapBubbles, type MapBubble } from '../world/renderer/bubbles'
import { mapGrowth } from '../world/renderer/growth'
import { mapReducedMotion, MOTION_PREF_EVENT } from '../engine/motionPref'
import { isPracaFestivalActive } from '../engine/festival'
import { avenueGarlandXs, CHRISTMAS_LIGHT_COLORS, CHRISTMAS_STAR, CHRISTMAS_TREE_GREEN, christmasTreeSpot, isChristmasSeason } from '../engine/christmas'
import { ATMOSPHERE_PRESETS, atmospherePeriodFor, MAP_PALETTE, mapLightIntensities } from '../world/renderer/palette'

interface Props {
  world: WorldState
  label: string
  selectedResidentId?: string | null
  selectedLocationId?: string | null
  followResidentId?: string | null
  resetCameraSignal?: number
  cover?: boolean
  onSelectResident: (id: string) => void
  onSelectLocation: (id: string) => void
  onStopFollow?: () => void
  onHome?: () => boolean
  title?: string
  onCapturePhoto?: (photo: PhotoSnapshot) => void
}

type Three = typeof THREE

const TILE = 16
const hash01 = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }
const clampN = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

interface Agent {
  group: THREE.Group
  legL: THREE.Mesh; legR: THREE.Mesh; armL: THREE.Mesh; armR: THREE.Mesh
  body: THREE.Group
  locId: string
  route: { x: number; z: number }[]
  anchor: { x: number; z: number }
  wander: { x: number; z: number } | null
  wanderAt: number
  phase: number
  speed: number
  moving: boolean
  sleeping: boolean
  /** Destino é edifício fechado: ao chegar à porta entra e desaparece. */
  inside: boolean
  label: THREE.Sprite
  ring: THREE.Mesh
}

interface AnimalRig {
  group: THREE.Group
  tail: THREE.Mesh | null
  kind: string
  legs: THREE.Mesh[]
  head: THREE.Mesh
  headBaseY: number
  headBaseX: number
}

export function ThreeMap(props: Props) {
  const { world, label, title } = props
  const [failed, setFailed] = useState(false)
  const [motionTick, setMotionTick] = useState(0)
  const [retryKey, setRetryKey] = useState(0)
  const retriesRef = useRef(0)
  useEffect(() => {
    const onPref = () => setMotionTick((n) => n + 1)
    window.addEventListener(MOTION_PREF_EVENT, onPref)
    return () => window.removeEventListener(MOTION_PREF_EVENT, onPref)
  }, [])
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const apiRef = useRef<{
    zoomAt: (x: number, y: number, f: number) => void
    panBy: (dx: number, dy: number) => void
    home: () => void
    pickAt: (cx: number, cy: number) => { residentId?: string; locationId?: string }
    capture: () => string | null
    scale: () => number
  } | null>(null)
  const worldRef = useRef(world); worldRef.current = world
  const propsRef = useRef(props); propsRef.current = props
  const pointersRef = useRef(new Map<number, { x: number; y: number }>())
  const pinchRef = useRef<number | null>(null)
  const dragRef = useRef({ active: false, startX: 0, startY: 0, moved: false, startT: 0 })
  const lastTapRef = useRef({ t: 0, x: 0, y: 0 })
  const lastPhotoKeyRef = useRef('')

  useEffect(() => {
    if (failed) return
    let disposed = false
    let cleanup: (() => void) | null = null
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    if (!canvas || !wrap) return
    const recoverOrFail = () => {
      if (disposed) return
      if (retriesRef.current < 3) {
        retriesRef.current += 1
        if (document.visibilityState === 'visible') {
          window.setTimeout(() => { if (!disposed) setRetryKey((k) => k + 1) }, 250)
        } else {
          const onVis = () => {
            if (document.visibilityState === 'visible') {
              document.removeEventListener('visibilitychange', onVis)
              if (!disposed) setRetryKey((k) => k + 1)
            }
          }
          document.addEventListener('visibilitychange', onVis)
        }
      } else {
        setFailed(true)
      }
    }
    const onLost = (e: Event) => { e.preventDefault(); recoverOrFail() }
    const onRestored = () => { if (!disposed) setRetryKey((k) => k + 1) }
    canvas.addEventListener('webglcontextlost', onLost)
    canvas.addEventListener('webglcontextrestored', onRestored)
    import('three').then((T) => {
      if (disposed) return
      try {
        cleanup = buildScene(T, canvas, wrap, {
          getWorld: () => worldRef.current,
          getProps: () => propsRef.current,
          onFail: recoverOrFail,
          registerApi: (api) => { apiRef.current = api; retriesRef.current = 0 },
        })
      } catch {
        if (!disposed) setFailed(true)
      }
    }).catch(() => { if (!disposed) setFailed(true) })
    return () => {
      disposed = true
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
      cleanup?.()
      apiRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failed, motionTick, retryKey])

  // Foto do dia automática (mesma regra do mapa 2D).
  useEffect(() => {
    if (failed || !props.onCapturePhoto) return
    const dateKey = `${world.clock.year}-${String(world.clock.month).padStart(2, '0')}-${String(world.clock.day).padStart(2, '0')}`
    if (lastPhotoKeyRef.current === dateKey || world.clock.hour < 10 || world.clock.hour > 16) return
    if (world.photos.some((p) => p.dateKey === dateKey)) { lastPhotoKeyRef.current = dateKey; return }
    const capture = () => {
      if (lastPhotoKeyRef.current === dateKey) return
      const dataUrl = apiRef.current?.capture()
      if (!dataUrl) return
      lastPhotoKeyRef.current = dateKey
      propsRef.current.onCapturePhoto?.({
        id: `photo_${Date.now()}`, dateKey,
        label: `${villageTimeLabelOf(world)} · ${String(world.clock.day).padStart(2, '0')}/${String(world.clock.month).padStart(2, '0')}/${world.clock.year}`,
        year: world.clock.year, month: world.clock.month, day: world.clock.day, dataUrl,
        caption: `${world.villageName} · ${WEATHER_LABELS[world.weather.condition]}, ${Math.round(world.weather.temperature)}°C${world.clock.activeHoliday ? ` · ${world.clock.activeHoliday}` : ''}`,
      })
    }
    capture()
    if (lastPhotoKeyRef.current !== dateKey) {
      const retry = setTimeout(capture, 900)
      return () => clearTimeout(retry)
    }
  }, [world, failed, props.onCapturePhoto])

  useEffect(() => {
    if (props.resetCameraSignal && props.resetCameraSignal > 0) apiRef.current?.home()
  }, [props.resetCameraSignal])

  const { t } = useI18n()

  if (failed) return <CanvasMap {...props} />

  const biome = biomeById(world.villageProfile?.biome ?? world.config.biome ?? 'costa')
  const zoomCenter = (factor: number) => {
    const wrap = wrapRef.current
    if (!wrap || !apiRef.current) return
    const rect = wrap.getBoundingClientRect()
    apiRef.current.zoomAt(rect.width / 2, rect.height / 2, factor)
  }
  const home = () => {
    if (propsRef.current.onHome?.()) return
    propsRef.current.onStopFollow?.()
    apiRef.current?.home()
  }

  return (
    <div className="canvas-map-shell">
      <div
        ref={wrapRef}
        className="canvas-map-wrap"
        role="application"
        aria-label={t('map.canvasAria', { label })}
        tabIndex={0}
        onKeyDown={(e) => {
          const api = apiRef.current
          if (!api) return
          if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomCenter(1.3) }
          else if (e.key === '-') { e.preventDefault(); zoomCenter(1 / 1.3) }
          else if (e.key === '0') { e.preventDefault(); home() }
          else if (e.key.startsWith('Arrow')) {
            e.preventDefault()
            const step = 60
            api.panBy(e.key === 'ArrowLeft' ? step : e.key === 'ArrowRight' ? -step : 0,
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
          const api = apiRef.current
          if (!api) return
          if (pointersRef.current.has(e.pointerId)) pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
          if (pointersRef.current.size === 2 && pinchRef.current) {
            const [a, b] = [...pointersRef.current.values()]
            const dist = Math.hypot(a.x - b.x, a.y - b.y)
            const rect = e.currentTarget.getBoundingClientRect()
            if (dist > 0) api.zoomAt((a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top, dist / pinchRef.current)
            pinchRef.current = dist
            dragRef.current.startX = e.clientX
            dragRef.current.startY = e.clientY
            return
          }
          if (!dragRef.current.active) return
          const dx = e.clientX - dragRef.current.startX
          const dy = e.clientY - dragRef.current.startY
          if (Math.hypot(dx, dy) > 4) {
            if (!dragRef.current.moved && propsRef.current.followResidentId) propsRef.current.onStopFollow?.()
            dragRef.current.moved = true
          }
          if (dragRef.current.moved) api.panBy(dx, dy)
          dragRef.current.startX = e.clientX
          dragRef.current.startY = e.clientY
        }}
        onPointerUp={(e) => {
          pointersRef.current.delete(e.pointerId)
          if (pointersRef.current.size < 2) pinchRef.current = null
          const { moved, startT } = dragRef.current
          dragRef.current.active = false
          dragRef.current.moved = false
          if (moved || performance.now() - startT > 600 || !apiRef.current) return
          const rect = e.currentTarget.getBoundingClientRect()
          const x = e.clientX - rect.left
          const y = e.clientY - rect.top
          const now = performance.now()
          if (now - lastTapRef.current.t < 350 && Math.hypot(x - lastTapRef.current.x, y - lastTapRef.current.y) < 48) {
            lastTapRef.current = { t: 0, x: 0, y: 0 }
            if ((apiRef.current.scale()) > 1.6) apiRef.current.home()
            else apiRef.current.zoomAt(x, y, 1.9)
            return
          }
          lastTapRef.current = { t: now, x, y }
          const hit = apiRef.current.pickAt(e.clientX, e.clientY)
          if (hit.residentId) propsRef.current.onSelectResident(hit.residentId)
          else if (hit.locationId) propsRef.current.onSelectLocation(hit.locationId)
        }}
        onPointerCancel={(e) => {
          pointersRef.current.delete(e.pointerId)
          if (pointersRef.current.size < 2) pinchRef.current = null
          dragRef.current.active = false
          dragRef.current.moved = false
        }}
      >
        <canvas key={retryKey} ref={canvasRef} className="canvas-map" role="img" aria-label={label} />
        <span className="canvas-map-title" aria-hidden="true">
          {title ?? `${biome.icon} ${world.villageName} · ${biome.label} · 🌱 ${villageTimeLabelOf(world)}`}
        </span>
      </div>
      <div className="canvas-map-toolbar">
        <span className="canvas-map-hint" aria-hidden="true">{t('map.dragHint')}</span>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- cena

function textSprite(T: Three, text: string, opts: { size?: number; bg?: string; fg?: string } = {}): THREE.Sprite {
  const size = opts.size ?? 30
  const c = document.createElement('canvas')
  const ctx = c.getContext('2d')!
  ctx.font = `700 ${size}px system-ui, sans-serif`
  const w = Math.ceil(ctx.measureText(text).width) + 18
  c.width = w; c.height = size + 16
  const g = c.getContext('2d')!
  g.fillStyle = opts.bg ?? 'rgba(252,250,246,0.88)'
  g.beginPath(); g.roundRect(0, 0, c.width, c.height, 12); g.fill()
  g.font = `700 ${size}px system-ui, sans-serif`
  g.fillStyle = opts.fg ?? '#23401f'
  g.textAlign = 'center'; g.textBaseline = 'middle'
  g.fillText(text, c.width / 2, c.height / 2 + 1)
  const tex = new T.CanvasTexture(c)
  tex.colorSpace = T.SRGBColorSpace
  const sp = new T.Sprite(new T.SpriteMaterial({ map: tex, depthTest: false, transparent: true }))
  const h = 0.85
  sp.scale.set(h * (c.width / c.height), h, 1)
  sp.renderOrder = 20
  return sp
}

// Balão de conversa/pensamento: só aparece com zoom aproximado (ver
// renderer/bubbles). Conversa = balão branco com bico; pensamento =
// balão lilás tracejado com bolhinhas, como nas bandas desenhadas.
function bubbleSprite(T: Three, bubble: MapBubble): THREE.Sprite {
  const W = 380, PAD = 22, NAME_H = 34, LINE_H = 38, TAIL = 30
  const measure = document.createElement('canvas').getContext('2d')!
  measure.font = '500 30px system-ui, sans-serif'
  const words = bubble.text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const next = line ? `${line} ${word}` : word
    if (measure.measureText(next).width > W - PAD * 2 && line) { lines.push(line); line = word }
    else line = next
  }
  if (line) lines.push(line)
  const shown = lines.slice(0, 4)
  if (lines.length > 4) shown[3] = `${shown[3].replace(/\s+\S*$/, '')}…`
  const H = PAD + NAME_H + shown.length * LINE_H + PAD + TAIL
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const g = c.getContext('2d')!
  const thought = bubble.kind === 'pensamento'
  g.fillStyle = thought ? 'rgba(244,241,255,0.97)' : 'rgba(255,253,248,0.97)'
  g.strokeStyle = thought ? '#7c6bb3' : '#2563a6'
  g.lineWidth = 3
  if (thought) g.setLineDash([9, 7])
  g.beginPath(); g.roundRect(3, 3, W - 6, H - TAIL - 6, 26); g.fill(); g.stroke()
  g.setLineDash([])
  // bico (conversa) ou bolhinhas (pensamento) a apontar para a cabeça
  if (thought) {
    for (const [cx, cy, r] of [[W / 2 - 14, H - TAIL + 8, 9], [W / 2 - 26, H - 10, 6]] as const) {
      g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill(); g.stroke()
    }
  } else {
    g.beginPath()
    g.moveTo(W / 2 - 16, H - TAIL - 4); g.lineTo(W / 2 + 16, H - TAIL - 4); g.lineTo(W / 2 - 6, H - 4)
    g.closePath(); g.fill()
    g.beginPath(); g.moveTo(W / 2 - 16, H - TAIL - 4); g.lineTo(W / 2 - 6, H - 4); g.lineTo(W / 2 + 16, H - TAIL - 4); g.stroke()
  }
  g.textAlign = 'left'; g.textBaseline = 'middle'
  g.font = '700 25px system-ui, sans-serif'
  g.fillStyle = thought ? '#6d5aa8' : '#2563a6'
  g.fillText(thought ? `💭 ${bubble.name}` : bubble.name, PAD, PAD + NAME_H / 2)
  g.font = '500 30px system-ui, sans-serif'
  g.fillStyle = '#1e293b'
  shown.forEach((l, i) => g.fillText(l, PAD, PAD + NAME_H + LINE_H / 2 + i * LINE_H))
  const tex = new T.CanvasTexture(c)
  tex.colorSpace = T.SRGBColorSpace
  const sp = new T.Sprite(new T.SpriteMaterial({ map: tex, depthTest: false, transparent: true, opacity: 0 }))
  const w = 7.6
  sp.scale.set(w, w * (H / W), 1)
  sp.renderOrder = 30
  sp.userData.baseW = w
  sp.userData.baseH = w * (H / W)
  return sp
}

function buildScene(
  T: Three, canvas: HTMLCanvasElement, wrap: HTMLDivElement,
  hooks: {
    getWorld: () => WorldState
    getProps: () => Props
    onFail: () => void
    registerApi: (api: {
      zoomAt: (x: number, y: number, f: number) => void
      panBy: (dx: number, dy: number) => void
      home: () => void
      pickAt: (cx: number, cy: number) => { residentId?: string; locationId?: string }
      capture: () => string | null
      scale: () => number
    }) => void
  },
): () => void {
  const reduced = mapReducedMotion() // preferência da app; defeito: movimento sempre
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
  renderer.outputColorSpace = T.SRGBColorSpace
  renderer.toneMapping = T.AgXToneMapping ?? T.ACESFilmicToneMapping
  renderer.toneMappingExposure = ATMOSPHERE_PRESETS.alvorada.exposure
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFSoftShadowMap
  const scene = new T.Scene()
  // Luz ambiente indireta subtil via PMREM procedural (sem lavar sombras)
  const pmrem = new T.PMREMGenerator(renderer)
  const envScene = new T.Scene()
  envScene.add(new T.HemisphereLight(0xcfe4ff, 0x9b8970, 0.9))
  const envRT = pmrem.fromScene(envScene, 0.04)
  scene.environment = envRT.texture
  scene.environmentIntensity = 0.22
  pmrem.dispose()
  // Parâmetros fáceis de afinar (Etapa 3/3 — câmara diorama & etiquetas)
  const CAMERA_FOV = 34
  const PORTRAIT_INITIAL_DIST = 54
  const LABEL_ZOOM_THRESHOLD = 46
  const camera = new T.PerspectiveCamera(CAMERA_FOV, 1.4, 0.1, 800)

  const world0 = hooks.getWorld()
  const MW = world0.mapWidth || 64
  const MH = world0.mapHeight || 42
  const gx = (x: number) => x - MW / 2
  const gz = (y: number) => y - MH / 2
  const biome = world0.villageProfile?.biome ?? world0.config?.biome ?? 'costa'

  const mat = (color: string | number, rough = 0.9) =>
    new T.MeshStandardMaterial({ color, roughness: rough, metalness: 0 })

  // ---- texturas procedurais leves (canvas 128px, sem downloads):
  // telhas, parede caiada, pedra, madeira, relva, areia, terra,
  // folha e água. Desenhadas claras para a cor do material as tingir
  // (cada casa mantém a sua cor de fachada/telhado) e partilhadas
  // por cache — no telemóvel são meia dúzia de texturas pequenas.
  type TexKind = 'telhas' | 'parede' | 'pedra' | 'madeira' | 'relva' | 'areia' | 'terra' | 'folha' | 'agua'
  const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy())
  const texBase = new Map<TexKind, THREE.CanvasTexture>()
  const texCache = new Map<string, THREE.CanvasTexture>()
  const speckle = (
    g: CanvasRenderingContext2D, size: number, n: number, seed: number,
    colors: string[], rMin: number, rMax: number,
  ) => {
    for (let i = 0; i < n; i++) {
      const x = hash01(seed + i * 3.1) * size
      const y = hash01(seed + i * 7.7) * size
      const r = rMin + hash01(seed + i * 13.3) * (rMax - rMin)
      g.fillStyle = colors[i % colors.length]
      // cópias nos bordos para a textura repetir sem costura
      for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
        g.beginPath(); g.arc(x + ox, y + oy, r, 0, Math.PI * 2); g.fill()
      }
    }
  }
  const drawTexture = (kind: TexKind): THREE.CanvasTexture => {
    const size = kind === 'agua' ? 256 : 128
    const c = document.createElement('canvas'); c.width = size; c.height = size
    const g = c.getContext('2d')!
    if (kind === 'telhas') {
      g.fillStyle = '#d9c6b4'; g.fillRect(0, 0, size, size)
      const rowH = 16, tileW = 16
      for (let row = 0; row < size / rowH; row++) {
        const y = row * rowH
        const off = row % 2 ? tileW / 2 : 0
        for (let x = -tileW; x < size + tileW; x += tileW) {
          const grad = g.createLinearGradient(x + off, 0, x + off + tileW, 0)
          grad.addColorStop(0, 'rgba(80,40,25,0.42)')
          grad.addColorStop(0.45, 'rgba(255,244,230,0.38)')
          grad.addColorStop(1, 'rgba(80,40,25,0.42)')
          g.fillStyle = grad
          g.fillRect(x + off, y, tileW, rowH)
        }
        g.fillStyle = 'rgba(70,35,20,0.5)'; g.fillRect(0, y + rowH - 3, size, 3)
        g.fillStyle = 'rgba(255,250,240,0.35)'; g.fillRect(0, y, size, 2)
      }
      speckle(g, size, 90, 11, ['rgba(90,50,30,0.16)', 'rgba(255,240,220,0.16)'], 0.6, 1.8)
    } else if (kind === 'parede') {
      g.fillStyle = '#f4ecdc'; g.fillRect(0, 0, size, size)
      speckle(g, size, 46, 21, ['rgba(190,170,140,0.13)', 'rgba(255,255,255,0.20)', 'rgba(160,145,120,0.10)'], 5, 17)
      speckle(g, size, 260, 23, ['rgba(150,130,105,0.14)', 'rgba(255,255,255,0.22)'], 0.5, 1.4)
      g.strokeStyle = 'rgba(150,130,105,0.16)'; g.lineWidth = 1
      for (let i = 0; i < 5; i++) {
        const x = hash01(29 + i * 7) * size
        g.beginPath(); g.moveTo(x, hash01(31 + i) * size)
        g.lineTo(x + 6 - hash01(37 + i) * 12, hash01(31 + i) * size + 26); g.stroke()
      }
    } else if (kind === 'pedra') {
      g.fillStyle = '#b9b4aa'; g.fillRect(0, 0, size, size)
      const rowH = 32, blockW = 42
      for (let row = 0; row < size / rowH; row++) {
        const y = row * rowH
        const off = row % 2 ? -blockW / 2 : 0
        for (let x = off; x < size; x += blockW) {
          const shade = 0.88 + hash01(row * 17 + x) * 0.2
          g.fillStyle = `rgb(${Math.round(205 * shade)},${Math.round(200 * shade)},${Math.round(190 * shade)})`
          g.fillRect(x + 2, y + 2, blockW - 4, rowH - 4)
        }
      }
      speckle(g, size, 320, 41, ['rgba(90,85,75,0.18)', 'rgba(255,255,255,0.20)'], 0.5, 1.6)
    } else if (kind === 'madeira') {
      g.fillStyle = '#cdb59a'; g.fillRect(0, 0, size, size)
      const plankW = 32
      for (let x = 0; x < size; x += plankW) {
        g.fillStyle = `rgba(120,82,50,${0.08 + hash01(x) * 0.1})`
        g.fillRect(x, 0, plankW, size)
        g.fillStyle = 'rgba(70,45,25,0.55)'; g.fillRect(x, 0, 2, size)
        g.strokeStyle = 'rgba(110,75,45,0.35)'; g.lineWidth = 1.2
        for (let i = 0; i < 5; i++) {
          const gx0 = x + 5 + hash01(x + i * 7) * (plankW - 10)
          g.beginPath(); g.moveTo(gx0, 0)
          g.bezierCurveTo(gx0 + 3, size * 0.33, gx0 - 3, size * 0.66, gx0 + 1, size)
          g.stroke()
        }
        const kx = x + plankW / 2, ky = hash01(x * 3 + 5) * size
        g.strokeStyle = 'rgba(90,58,32,0.5)'
        g.beginPath(); g.ellipse(kx, ky, 4, 6, 0, 0, Math.PI * 2); g.stroke()
        g.fillStyle = 'rgba(60,45,35,0.7)'
        g.beginPath(); g.arc(x + plankW / 2, 7, 1.8, 0, Math.PI * 2); g.fill()
        g.beginPath(); g.arc(x + plankW / 2, size - 7, 1.8, 0, Math.PI * 2); g.fill()
      }
    } else if (kind === 'relva' || kind === 'folha') {
      g.fillStyle = kind === 'relva' ? '#eef4d7' : '#e6efcc'; g.fillRect(0, 0, size, size)
      speckle(g, size, kind === 'folha' ? 130 : 60, 51,
        ['rgba(125,165,90,0.18)', 'rgba(90,135,70,0.16)', 'rgba(205,228,165,0.25)'],
        kind === 'folha' ? 4 : 6, kind === 'folha' ? 10 : 16)
      g.lineWidth = 1.4
      for (let i = 0; i < (kind === 'relva' ? 520 : 160); i++) {
        const x = hash01(53 + i * 3.3) * size
        const y = hash01(59 + i * 7.1) * size
        g.strokeStyle = i % 3 ? 'rgba(100,150,72,0.34)' : 'rgba(190,220,145,0.45)'
        g.beginPath(); g.moveTo(x, y)
        g.lineTo(x + 2 - hash01(61 + i) * 4, y - 4 - hash01(67 + i) * 5); g.stroke()
      }
    } else if (kind === 'areia' || kind === 'terra') {
      g.fillStyle = kind === 'areia' ? '#f6ead0' : '#eadfc4'; g.fillRect(0, 0, size, size)
      speckle(g, size, 420, 71,
        kind === 'areia'
          ? ['rgba(205,175,120,0.25)', 'rgba(255,255,255,0.35)', 'rgba(180,150,105,0.18)']
          : ['rgba(170,145,105,0.28)', 'rgba(255,250,235,0.3)', 'rgba(140,118,88,0.22)'],
        0.5, 1.7)
      if (kind === 'areia') {
        g.strokeStyle = 'rgba(205,175,120,0.28)'; g.lineWidth = 2.5
        for (let i = 0; i < 7; i++) {
          const y = (i / 7) * size + 6
          g.beginPath()
          for (let x = 0; x <= size; x += 8) g.lineTo(x, y + Math.sin((x / size) * Math.PI * 4 + i) * 3)
          g.stroke()
        }
      } else {
        speckle(g, size, 36, 73, ['rgba(150,138,120,0.5)', 'rgba(190,178,155,0.55)'], 2, 4.5)
      }
    } else {
      // água: fundo azul com manchas de profundidade, espuma e brilhos
      g.fillStyle = '#2e7fb8'; g.fillRect(0, 0, size, size)
      speckle(g, size, 42, 83, ['rgba(20,90,140,0.30)', 'rgba(70,160,205,0.26)', 'rgba(35,115,170,0.30)'], 18, 52)
      g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = 3; g.lineCap = 'round'
      for (let i = 0; i < 34; i++) {
        const x = hash01(89 + i * 13) * size
        const y = hash01(97 + i * 29) * size
        const r = 12 + hash01(101 + i * 7) * 24
        for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
          g.beginPath(); g.arc(x + ox, y + oy, r, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke()
        }
      }
      speckle(g, size, 130, 103, ['rgba(255,255,255,0.5)', 'rgba(200,235,255,0.45)'], 0.6, 1.8)
    }
    const tex = new T.CanvasTexture(c)
    tex.wrapS = tex.wrapT = T.RepeatWrapping
    tex.colorSpace = T.SRGBColorSpace
    tex.anisotropy = maxAniso
    tex.userData.shared = true
    return tex
  }
  const tex = (kind: TexKind, rx = 1, ry = 1): THREE.CanvasTexture => {
    const key = `${kind}:${rx.toFixed(2)}x${ry.toFixed(2)}`
    const cached = texCache.get(key)
    if (cached) return cached
    let base = texBase.get(kind)
    if (!base) { base = drawTexture(kind); texBase.set(kind, base) }
    const clone = base.clone()
    clone.repeat.set(rx, ry)
    clone.needsUpdate = true
    clone.userData.shared = true
    texCache.set(key, clone)
    return clone
  }
  const texMat = (kind: TexKind, color: string | number, rx = 1, ry = 1, rough = 0.92) =>
    new T.MeshStandardMaterial({
      map: tex(kind, rx, ry), color, roughness: rough, metalness: 0,
      bumpMap: tex(kind, rx, ry), bumpScale: kind === 'agua' || kind === 'relva' ? 0 : 0.35,
    })
  const box = (w: number, h: number, d: number, color: string | number, kind?: TexKind) => {
    const m = new T.Mesh(
      new T.BoxGeometry(w, h, d),
      kind
        ? texMat(kind, color, Math.max(1, Math.round(w / 2.2)), Math.max(1, Math.round(h / 2.2)))
        : mat(color),
    )
    m.castShadow = true; m.receiveShadow = true
    return m
  }

  // Luzes dia/noite + sombras afinadas aos limites da aldeia + FogExp2
  const initPreset = ATMOSPHERE_PRESETS[atmospherePeriodFor(world0.clock.dayPhase, world0.clock.ambientLight ?? 0.8)]
  const hemi = new T.HemisphereLight(initPreset.hemiSky, initPreset.hemiGround, initPreset.hemiIntensity)
  scene.add(hemi)
  const sun = new T.DirectionalLight(initPreset.sunColor, initPreset.sunIntensity)
  sun.castShadow = true
  const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 768
  const shadowRes = isMobileViewport ? 1024 : 2048
  sun.shadow.mapSize.set(shadowRes, shadowRes)
  sun.shadow.camera.left = -36; sun.shadow.camera.right = 36
  sun.shadow.camera.top = 26; sun.shadow.camera.bottom = -26
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 140
  sun.shadow.bias = -0.0005
  sun.shadow.normalBias = 0.035
  scene.add(sun); scene.add(sun.target)
  const sceneFog = new T.FogExp2(initPreset.fog, initPreset.fogDensity)
  scene.fog = sceneFog
  // PointLight hero único na Praça da Aldeia / Árvore de Natal (decay 2, curto alcance)
  const praca0 = world0.locations.find((l) => l.id === 'praca')
  const heroLight = new T.PointLight(0xffcf88, 0, 14, 2)
  heroLight.position.set(
    praca0 ? gx(praca0.x + praca0.w / 2) : 0,
    3.6,
    praca0 ? gz(praca0.y + praca0.h / 2) : 0,
  )
  scene.add(heroLight)

  // ---- terreno orgânico por bioma: centro plano para assentar edifícios,
  // colinas baixas na periferia e variação cromática subtil (vertex colors)
  const groundColors = MAP_PALETTE.ground
  const baseGroundColor = new T.Color(groundColors[biome] ?? MAP_PALETTE.ground.costa)
  const patchPalette = (MAP_PALETTE.patches[biome] ?? MAP_PALETTE.patches.costa).map((c) => new T.Color(c))
  const winterTint = new T.Color('#8ea59b')
  const dirtTint = new T.Color('#b8ab92')
  const groundGeo = new T.PlaneGeometry(MW + 460, MH + 380, 96, 76)
  {
    const pos = groundGeo.attributes.position
    const colors = new Float32Array(pos.count * 3)
    const cTmp = new T.Color()
    const isWinter = world0.clock.season === 'inverno'
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i)
      const ly = pos.getY(i) // após rotation.x = -PI/2, worldZ = -ly
      const wx = lx + MW / 2
      const wy = -ly + MH / 2
      // Distância fora da área plana da aldeia (com margem de segurança para edifícios/estradas)
      const dx = Math.max(0, -2 - wx, wx - (MW + 2))
      const dy = Math.max(0, -2 - wy, wy - (MH + 2))
      const edgeDist = Math.hypot(dx, dy)
      const hillMask = Math.min(1, edgeDist / 26)
      const smoothMask = hillMask * hillMask * (3 - 2 * hillMask)
      // Na costa, manter o lado do mar (wx < 14) plano
      const seaSafe = biome === 'costa' && wx < 14 ? 0 : 1
      const wave =
        Math.sin(wx * 0.055 + 0.7) * Math.cos(wy * 0.048 - 0.4) * 2.6 +
        Math.sin(wx * 0.12 - wy * 0.09) * 1.1
      const elevation = smoothMask * seaSafe * Math.max(0, wave + 1.4)
      pos.setZ(i, elevation)

      // Variação cromática subtil (2-3 tons naturais + toque invernal + terra suave junto à aldeia)
      const n1 = Math.sin(wx * 0.11 + wy * 0.08) * 0.5 + 0.5
      const n2 = Math.cos(wx * 0.07 - wy * 0.13) * 0.5 + 0.5
      cTmp.copy(baseGroundColor).lerp(patchPalette[0], n1 * 0.35).lerp(patchPalette[patchPalette.length - 1], n2 * 0.25)
      if (isWinter) cTmp.lerp(winterTint, 0.22)
      // Leve tom de terra batida perto do centro da aldeia
      const centerDist = Math.hypot(wx - MW * 0.5, wy - MH * 0.5)
      if (centerDist < 18) cTmp.lerp(dirtTint, (1 - centerDist / 18) * 0.16)
      colors[i * 3] = cTmp.r
      colors[i * 3 + 1] = cTmp.g
      colors[i * 3 + 2] = cTmp.b
    }
    groundGeo.setAttribute('color', new T.BufferAttribute(colors, 3))
    groundGeo.computeVertexNormals()
  }
  const groundMat = texMat('relva', '#ffffff', 72, 58, 0.93)
  groundMat.vertexColors = true
  const ground = new T.Mesh(groundGeo, groundMat)
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.06
  ground.receiveShadow = true
  scene.add(ground)

  // Helper para criar faixa curva ao longo de uma spline (rio + margens)
  const buildRibbonGeo = (curve: THREE.CatmullRomCurve3, width: number, segments: number, yOffset: number) => {
    const pts = curve.getSpacedPoints(segments)
    const positions: number[] = []
    const uvs: number[] = []
    const indices: number[] = []
    for (let i = 0; i <= segments; i++) {
      const p = pts[i]
      const t = curve.getTangent(i / segments)
      const nx = -t.z, nz = t.x
      const hw = width / 2
      positions.push(p.x - nx * hw, yOffset, p.z - nz * hw)
      positions.push(p.x + nx * hw, yOffset, p.z + nz * hw)
      const v = (i / segments) * 18
      uvs.push(0, v, 1, v)
      if (i < segments) {
        const a = i * 2, b = a + 1, c = a + 2, d = a + 3
        indices.push(a, c, b, b, c, d)
      }
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    geo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
    geo.setIndex(indices)
    geo.computeVertexNormals()
    return geo
  }

  // ---- água animada (mar na costa; rio curvo com margens nos outros biomas)
  let water: THREE.Mesh | null = null
  let waterTex: THREE.CanvasTexture | null = null
  let foamStrip: THREE.Mesh | null = null
  let foamLace: THREE.Mesh | null = null
  let riverCurve: THREE.CatmullRomCurve3 | null = null
  if (biome === 'costa') {
    waterTex = tex('agua', 20, 64)
    const seabed = new T.Mesh(
      new T.PlaneGeometry(170, MH + 380),
      new T.MeshBasicMaterial({ color: MAP_PALETTE.seabed }),
    )
    seabed.rotation.x = -Math.PI / 2
    seabed.position.set(gx(10) - 85, -0.01, 0)
    scene.add(seabed)
    water = new T.Mesh(
      new T.PlaneGeometry(170, MH + 380, 24, 40),
      new T.MeshStandardMaterial({ map: waterTex, roughness: 0.16, metalness: 0.08 }),
    )
    water.rotation.x = -Math.PI / 2
    water.position.set(gx(10) - 85, 0.02, 0)
    scene.add(water)
    const sand = new T.Mesh(new T.PlaneGeometry(5.4, MH + 380), texMat('areia', MAP_PALETTE.sand, 2, 64, 0.94))
    sand.rotation.x = -Math.PI / 2
    sand.position.set(gx(12.4), 0.0, 0)
    sand.receiveShadow = true
    scene.add(sand)
    foamStrip = new T.Mesh(new T.PlaneGeometry(2.4, MH + 380),
      new T.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false }))
    foamStrip.rotation.x = -Math.PI / 2
    foamStrip.position.set(gx(10.3), 0.08, 0)
    scene.add(foamStrip)
    foamLace = new T.Mesh(new T.PlaneGeometry(0.95, MH + 380),
      new T.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.34, depthWrite: false }))
    foamLace.rotation.x = -Math.PI / 2
    foamLace.position.set(gx(8.7), 0.07, 0)
    scene.add(foamLace)
  } else {
    // Rio curvo orgânico (CatmullRomCurve3) com margens em areia/terra e água de baixo roughness
    waterTex = tex('agua', 1, 36)
    const rx = gx(MW - 4)
    riverCurve = new T.CatmullRomCurve3([
      new T.Vector3(rx - 2.6, 0, gz(-42)),
      new T.Vector3(rx + 1.4, 0, gz(-14)),
      new T.Vector3(rx - 1.2, 0, gz(8)),
      new T.Vector3(rx + 1.8, 0, gz(24)),
      new T.Vector3(rx - 0.8, 0, gz(42)),
      new T.Vector3(rx + 2.2, 0, gz(76)),
    ])
    const bankMesh = new T.Mesh(
      buildRibbonGeo(riverCurve, 4.2, 64, -0.025),
      texMat('areia', '#c9ba9b', 2, 24, 0.94),
    )
    bankMesh.receiveShadow = true
    scene.add(bankMesh)
    const bedMesh = new T.Mesh(
      buildRibbonGeo(riverCurve, 2.8, 64, -0.015),
      new T.MeshStandardMaterial({ color: '#2b5870', roughness: 0.9, metalness: 0 }),
    )
    scene.add(bedMesh)
    water = new T.Mesh(
      buildRibbonGeo(riverCurve, 2.55, 64, 0.015),
      new T.MeshStandardMaterial({ map: waterTex, roughness: 0.14, metalness: 0.08, transparent: true, opacity: 0.92 }),
    )
    scene.add(water)
  }
  const waterBase = biome === 'costa' && water ? (water.geometry as THREE.PlaneGeometry).attributes.position.array.slice() : null
  // cristas de onda discretas (na costa rolam para a areia; no rio seguem a curva)
  const waveCrests: THREE.Mesh[] = []
  if (biome === 'costa') {
    const crestGeo = new T.SphereGeometry(1, 10, 6)
    for (let i = 0; i < 36; i++) {
      const m = new T.Mesh(crestGeo, new T.MeshBasicMaterial({
        color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false,
      }))
      const len = 2.0 + hash01(i * 7) * 3.8
      const thick = 0.24 + hash01(i * 3) * 0.18
      m.scale.set(thick, 0.12, len)
      m.position.set(gx(-6 + hash01(i * 11) * 16.4), 0.28, gz(hash01(i * 13) * MH))
      m.userData = { phase: hash01(i * 17) * Math.PI * 2, speed: 0.75 + hash01(i * 19) * 0.6, thick }
      scene.add(m); waveCrests.push(m)
    }
  }

  // ---- relevo do bioma: montanhas, pinhal, searas
  const scenery = new T.Group(); scene.add(scenery)
  const treeAt = (x: number, y: number, s: number, pine: boolean) => {
    const g = new T.Group()
    const trunk = box(0.22 * s, 0.9 * s, 0.22 * s, '#8a6544', 'madeira')
    trunk.position.y = 0.45 * s; g.add(trunk)
    // copas guardadas à parte: balanceiam mais do que o tronco ao vento
    const crowns: { mesh: THREE.Mesh; bx: number; bz: number; lift: number }[] = []
    if (pine) {
      for (let i = 0; i < 3; i++) {
        const cone = new T.Mesh(new T.ConeGeometry((1.05 - i * 0.26) * s, 1.5 * s, 8), texMat('folha', '#4c9457', 3, 2))
        cone.position.y = (1.25 + i * 0.72) * s
        cone.castShadow = true
        g.add(cone)
        crowns.push({ mesh: cone, bx: 0, bz: 0, lift: 0.4 + i * 0.45 })
      }
    } else {
      const blob = new T.Mesh(new T.IcosahedronGeometry(1.05 * s, 1), texMat('folha', biome === 'planicie' ? '#9fbc68' : '#6fae5f', 3, 2))
      blob.position.y = 1.75 * s
      blob.castShadow = true
      g.add(blob)
      crowns.push({ mesh: blob, bx: 0, bz: 0, lift: 1 })
      const blob2 = new T.Mesh(new T.IcosahedronGeometry(0.7 * s, 1), texMat('folha', '#80bc6d', 3, 2))
      blob2.position.set(0.55 * s, 1.35 * s, 0.3 * s)
      blob2.castShadow = true
      g.add(blob2)
      crowns.push({ mesh: blob2, bx: 0.55 * s, bz: 0.3 * s, lift: 0.75 })
    }
    g.position.set(gx(x), 0, gz(y))
    // fase própria + onda de vento que atravessa a aldeia (x/y no balanço)
    g.userData.sway = hash01(x * 31 + y * 17) * Math.PI * 2
    g.userData.swayX = x
    g.userData.swayY = y
    g.userData.crowns = crowns
    scenery.add(g)
    return g
  }
  const trees: THREE.Group[] = []
  const insideLocation = (x: number, y: number, pad = 1.2) =>
    world0.locations.some((l) => x > l.x - pad && x < l.x + l.w + pad && y > l.y - pad && y < l.y + l.h + pad)
  const treeCount = biome === 'floresta' ? 150 : biome === 'montanha' ? 70 : biome === 'planicie' ? 42 : 55
  for (let i = 0; i < treeCount * 2 && trees.length < treeCount; i++) {
    const edge = hash01(i * 41 + 5)
    let x: number, y: number
    if (biome === 'floresta' && edge < 0.55) { x = hash01(i * 3) * 16 + 1; y = hash01(i * 7) * MH }
    else if (edge < 0.4) { x = hash01(i * 3) * MW; y = hash01(i * 7) * 7 - 2 }
    else if (edge < 0.65) { x = hash01(i * 3) * MW; y = MH - hash01(i * 7) * 6 + 1 }
    else { x = hash01(i * 3) * MW; y = hash01(i * 7) * MH }
    if (biome === 'costa' && x < 15) continue
    if (insideLocation(x, y) || isPointOnRoad(x, y, world0.edges, world0.locations)) continue
    trees.push(treeAt(x, y, 0.8 + hash01(i * 19) * 0.7, biome !== 'planicie' && hash01(i * 23) > 0.35))
  }
  // arvoredo de fundo para lá dos limites: ao arrastar até à borda
  // vê-se campo/pinhal a continuar, nunca um vazio cinzento
  for (let i = 0; i < 72; i++) {
    const side = hash01(i * 43 + 9)
    let x: number, y: number
    if (side < 0.38) { x = hash01(i * 3) * (MW + 36) - 18; y = -4 - hash01(i * 7) * 20 }
    else if (side < 0.72) { x = hash01(i * 3) * (MW + 36) - 18; y = MH + 3 + hash01(i * 7) * 18 }
    else if (side < 0.86) { x = MW + 3 + hash01(i * 3) * 18; y = hash01(i * 7) * MH }
    else { x = -3 - hash01(i * 3) * 16; y = hash01(i * 7) * MH }
    if (biome === 'costa' && x < 15) continue
    trees.push(treeAt(x, y, 1 + hash01(i * 19) * 0.9, biome !== 'planicie' && hash01(i * 23) > 0.3))
  }

  // Micro-props instanciados (apenas 2 draw calls para ~160 arbustos, tufos e pedras facetadas)
  {
    const dummy = new T.Object3D()
    const cTmp = new T.Color()
    const bushGeo = new T.DodecahedronGeometry(0.45, 0)
    const bushMat = new T.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92, metalness: 0 })
    const bushPalette = ['#4f8a52', '#649b5c', '#76a662', '#527c5b']
    const bushSpots: { x: number; y: number; s: number; rot: number; c: string }[] = []
    for (let i = 0; i < 120; i++) {
      const bx = hash01(i * 29 + 3) * (MW - 2) + 1
      const by = hash01(i * 37 + 7) * (MH - 2) + 1
      if (biome === 'costa' && bx < 14) continue
      if (insideLocation(bx, by, 1.0) || isPointOnRoad(bx, by, world0.edges, world0.locations, 1.0)) continue
      bushSpots.push({
        x: bx, y: by,
        s: 0.45 + hash01(i * 13) * 0.75,
        rot: hash01(i * 17) * Math.PI * 2,
        c: bushPalette[i % bushPalette.length],
      })
    }
    if (bushSpots.length > 0) {
      const bushInst = new T.InstancedMesh(bushGeo, bushMat, bushSpots.length)
      bushInst.castShadow = true
      bushInst.receiveShadow = true
      bushSpots.forEach((b, idx) => {
        dummy.position.set(gx(b.x), 0.18 * b.s, gz(b.y))
        dummy.rotation.set((hash01(idx * 5) - 0.5) * 0.2, b.rot, (hash01(idx * 7) - 0.5) * 0.2)
        dummy.scale.set(b.s * 1.15, b.s * 0.72, b.s)
        dummy.updateMatrix()
        bushInst.setMatrixAt(idx, dummy.matrix)
        bushInst.setColorAt(idx, cTmp.set(b.c))
      })
      bushInst.instanceMatrix.needsUpdate = true
      if (bushInst.instanceColor) bushInst.instanceColor.needsUpdate = true
      scenery.add(bushInst)
    }

    const rockGeo = new T.DodecahedronGeometry(0.32, 0)
    const rockMat = new T.MeshStandardMaterial({ color: '#ffffff', roughness: 0.94, metalness: 0 })
    const rockPalette = ['#8f9396', '#a3a5a0', '#7e8388', '#b0aba0']
    const rockSpots: { x: number; z: number; s: number; rot: number; c: string }[] = []
    if (riverCurve) {
      const bankPts = riverCurve.getSpacedPoints(48)
      for (let i = 0; i < bankPts.length; i++) {
        const p = bankPts[i]
        const side = i % 2 === 0 ? -1 : 1
        const offset = 1.45 + hash01(i * 19) * 0.7
        rockSpots.push({
          x: p.x + side * offset,
          z: p.z + (hash01(i * 23) - 0.5) * 0.6,
          s: 0.55 + hash01(i * 31) * 0.95,
          rot: hash01(i * 11) * Math.PI * 2,
          c: rockPalette[i % rockPalette.length],
        })
      }
    }
    for (let i = 0; i < 36; i++) {
      const rx = hash01(i * 53 + 11) * (MW - 4) + 2
      const ry = hash01(i * 59 + 13) * (MH - 4) + 2
      if (biome === 'costa' && rx < 13) continue
      if (insideLocation(rx, ry, 1.3) || isPointOnRoad(rx, ry, world0.edges, world0.locations, 1.1)) continue
      rockSpots.push({
        x: gx(rx), z: gz(ry),
        s: 0.65 + hash01(i * 41) * 1.1,
        rot: hash01(i * 43) * Math.PI * 2,
        c: rockPalette[i % rockPalette.length],
      })
    }
    if (rockSpots.length > 0) {
      const rockInst = new T.InstancedMesh(rockGeo, rockMat, rockSpots.length)
      rockInst.castShadow = true
      rockInst.receiveShadow = true
      rockSpots.forEach((rk, idx) => {
        dummy.position.set(rk.x, 0.1 * rk.s, rk.z)
        dummy.rotation.set(hash01(idx * 3) * 0.5, rk.rot, hash01(idx * 9) * 0.5)
        dummy.scale.set(rk.s * 1.25, rk.s * 0.62, rk.s)
        dummy.updateMatrix()
        rockInst.setMatrixAt(idx, dummy.matrix)
        rockInst.setColorAt(idx, cTmp.set(rk.c))
      })
      rockInst.instanceMatrix.needsUpdate = true
      if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true
      scenery.add(rockInst)
    }
  }
  if (biome === 'montanha') {
    for (let i = 0; i < 9; i++) {
      const x = 4 + i * 7.5 + hash01(i * 3) * 3
      const h = 7 + hash01(i * 7) * 6
      const peak = new T.Mesh(new T.ConeGeometry(5.5 + hash01(i * 11) * 3, h, 7), texMat('pedra', '#8b98a2', 5, 3, 1))
      peak.position.set(gx(x), h / 2 - 0.4, gz(-6 - hash01(i * 13) * 5))
      peak.castShadow = true
      scenery.add(peak)
      const snow = new T.Mesh(new T.ConeGeometry(2.1, h * 0.34, 7), texMat('areia', '#ffffff', 3, 2, 0.7))
      snow.position.set(gx(x), h - h * 0.17 - 0.4, peak.position.z)
      scenery.add(snow)
    }
  }
  if (biome === 'planicie') {
    for (let i = 0; i < 7; i++) {
      const field = new T.Mesh(
        new T.PlaneGeometry(9 + hash01(i * 3) * 7, 5 + hash01(i * 7) * 4),
        texMat('relva', i % 2 ? '#e6d07c' : '#b5cb72', 5, 3, 1),
      )
      field.rotation.x = -Math.PI / 2
      field.rotation.z = hash01(i * 11) * 0.5 - 0.25
      const fx = 6 + hash01(i * 17) * (MW - 12)
      const fy = i % 2 ? MH + 3 : -3.5
      field.position.set(gx(fx), -0.01, gz(fy))
      field.receiveShadow = true
      scenery.add(field)
    }
  }

  // nuvens à deriva + pássaros: nuvens maiores e mais baixas, com a
  // sombra a passear pelo chão — vê-se o movimento mesmo sem olhar ao céu
  const clouds: THREE.Group[] = []
  const cloudShadowGeo = new T.CircleGeometry(1, 20)
  for (let i = 0; i < 9; i++) {
    const g = new T.Group()
    const cloudMat = new T.MeshStandardMaterial({
      color: '#ffffff', roughness: 1, transparent: true, opacity: 0.85,
    })
    for (let j = 0; j < 5; j++) {
      const puff = new T.Mesh(
        new T.IcosahedronGeometry(1.9 + hash01(i * 7 + j) * 1.9, 1),
        cloudMat,
      )
      puff.scale.y = 0.42
      puff.position.set(j * 2.4 - 4.8, hash01(j * 3 + i) * 0.7, hash01(j * 5 + i) * 1.8 - 0.9)
      g.add(puff)
    }
    const shadow = new T.Mesh(cloudShadowGeo, new T.MeshBasicMaterial({
      color: '#294736', transparent: true, opacity: 0.09, depthWrite: false,
    }))
    shadow.rotation.x = -Math.PI / 2
    shadow.scale.set(6.5, 3.2, 1)
    shadow.position.y = 0.04
    scene.add(shadow)
    g.position.set(gx(hash01(i * 13) * (MW + 24) - 12), 14.5 + hash01(i * 17) * 4.5, gz(hash01(i * 19) * MH))
    shadow.position.set(g.position.x + 3.5, 0.04, g.position.z + 2)
    g.userData = {
      mat: cloudMat,
      shadow,
      baseY: g.position.y,
      phase: hash01(i * 23) * Math.PI * 2,
      speed: 0.75 + hash01(i * 29) * 0.6, // cada nuvem ao seu ritmo
    }
    scene.add(g); clouds.push(g)
  }
  const birds: THREE.Group[] = []
  for (let i = 0; i < 5; i++) {
    const g = new T.Group()
    const wingMat = mat('#33424f')
    const wl = box(0.85, 0.05, 0.28, '#33424f'); wl.position.x = -0.42
    const wr = box(0.85, 0.05, 0.28, '#33424f'); wr.position.x = 0.42
    void wingMat
    const pl = new T.Group(); pl.add(wl)
    const pr = new T.Group(); pr.add(wr)
    g.add(pl); g.add(pr)
    g.userData = { pl, pr, seed: i * 1.7 }
    scene.add(g); birds.push(g)
  }

  // chuva
  const rainGeo = new T.BufferGeometry()
  const rainPos = new Float32Array(600 * 3)
  for (let i = 0; i < 600; i++) {
    rainPos[i * 3] = (hash01(i * 3) - 0.5) * MW
    rainPos[i * 3 + 1] = hash01(i * 7) * 22
    rainPos[i * 3 + 2] = (hash01(i * 11) - 0.5) * MH
  }
  rainGeo.setAttribute('position', new T.BufferAttribute(rainPos, 3))
  const rain = new T.Points(rainGeo, new T.PointsMaterial({ color: '#bcd9ea', size: 0.16, transparent: true, opacity: 0.75 }))
  rain.visible = false
  scene.add(rain)

  // ---- caminhos (rede de ruas real) como faixas no chão
  let pathGroup: THREE.Group | null = null
  let pathKey = ''
  const buildPaths = (world: WorldState) => {
    const key = world.edges.map((e) =>
      `${e.from}>${e.to}:${e.waypoints.map((p) => `${p.x},${p.y}`).join(';')}`).join('|')
      + '#natal:' + (isChristmasSeason() ? '1' : '0')
    if (key === pathKey) return
    pathKey = key
    if (pathGroup) { scene.remove(pathGroup); disposeGroup(T, pathGroup) }
    pathGroup = new T.Group()
    // Hierarquia de estradas: avenida central larga, principais
    // médias e direitas, vielas estreitas entre casas.
    const ROAD_STYLE = {
      avenida: { width: 1.95, color: '#dcc7a0', y: 0.02 },
      principal: { width: 1.3, color: '#e2cda2', y: 0.016 },
      viela: { width: 0.82, color: '#eadfc6', y: 0.012 },
    } as const
    const curbMat = new T.MeshStandardMaterial({ color: '#cfc8ba', roughness: 0.93, metalness: 0 })
    const cornerGeo = new T.CircleGeometry(1, 14)
    for (const edge of world.edges) {
      const pts = edge.waypoints
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1]
        const len = Math.hypot(b.x - a.x, b.y - a.y)
        if (len < 0.05) continue
        const rClass = roadClassOfSegment(a, b, world.locations)
        const style = ROAD_STYLE[rClass]
        const angle = -Math.atan2(b.y - a.y, b.x - a.x)
        const mx = gx((a.x + b.x) / 2), mz = gz((a.y + b.y) / 2)
        if (rClass !== 'viela') {
          const curb = new T.Mesh(new T.PlaneGeometry(len + style.width * 0.95, style.width + 0.34), curbMat)
          curb.rotation.x = -Math.PI / 2
          curb.rotation.z = angle
          curb.position.set(mx, style.y - 0.004, mz)
          curb.receiveShadow = true
          pathGroup.add(curb)
        }
        const segMat = texMat('terra', style.color, Math.max(1, Math.min(8, Math.round(len / 1.6))), 1, 0.93)
        const seg = new T.Mesh(new T.PlaneGeometry(len + style.width * 0.72, style.width), segMat)
        seg.rotation.x = -Math.PI / 2
        seg.rotation.z = angle
        seg.position.set(mx, style.y, mz)
        seg.receiveShadow = true
        pathGroup.add(seg)
        // Junta arredondada nos encontros a 90°
        if (i > 0) {
          const cap = new T.Mesh(cornerGeo, segMat)
          cap.rotation.x = -Math.PI / 2
          cap.scale.setScalar(style.width * 0.52)
          cap.position.set(gx(a.x), style.y + 0.001, gz(a.y))
          cap.receiveShadow = true
          pathGroup.add(cap)
        }
      }
    }
    // Avenida central arborizada: árvores e bancos alternados nas
    // bermas, da praça à Junta — nunca dentro de um edifício.
    const praca = world.locations.find((l) => l.id === 'praca')
    const junta = world.locations.find((l) => l.id === 'junta')
    if (praca && junta) {
      const x0 = praca.x + praca.w + 1.5
      const x1 = junta.x + junta.w - 0.5
      let n = 0
      for (let x = x0; x <= x1; x += 3.6, n++) {
        const y = AVENUE_Y + (n % 2 === 0 ? -1.55 : 1.55)
        const insideBuilding = world.locations.some((l) => !l.isOutdoor
          && x > l.x - 0.4 && x < l.x + l.w + 0.4 && y > l.y - 0.4 && y < l.y + l.h + 0.4)
        if (insideBuilding) continue
        const trunk = box(0.2, 1.1, 0.2, '#8a6544', 'madeira')
        trunk.position.set(gx(x), 0.55, gz(y)); pathGroup.add(trunk)
        const canopy = new T.Mesh(new T.SphereGeometry(0.95, 10, 8), mat('#71a35f', 0.95))
        canopy.position.set(gx(x), 1.75, gz(y)); canopy.castShadow = true; pathGroup.add(canopy)
        const bench = box(1.15, 0.12, 0.42, '#7a5a41', 'madeira')
        bench.position.set(gx(x + 1.1), 0.42, gz(y)); pathGroup.add(bench)
      }
      // 🎄 Natal (1 dez–6 jan, data real): grinaldas de luzes quentes
      // a atravessar a avenida, da praça à Junta — postes nas bermas,
      // nada em cima da estrada. Estático e leve: sem trabalho por frame.
      if (isChristmasSeason()) {
        for (const x of avenueGarlandXs(world.locations)) {
          const zN = gz(AVENUE_Y - 1.55), zS = gz(AVENUE_Y + 1.55)
          for (const z of [zN, zS]) {
            const pole = cyl(0.06, 0.08, 3.6, '#8a6844', 'madeira', 8)
            pole.position.set(gx(x), 1.8, z); pathGroup.add(pole)
          }
          pathGroup.add(cable(gx(x), 3.55, zN, gx(x), 3.55, zS))
          for (let i = 1; i < 7; i++) {
            const u = i / 7
            const sag = Math.sin(u * Math.PI) * 0.55
            const color = CHRISTMAS_LIGHT_COLORS[i % CHRISTMAS_LIGHT_COLORS.length]
            const bulb = new T.Mesh(new T.SphereGeometry(0.14, 10, 8),
              new T.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.95 }))
            bulb.position.set(gx(x), 3.55 - sag - 0.18, zN + (zS - zN) * u)
            pathGroup.add(bulb)
          }
        }
      }
    }
    scene.add(pathGroup)
    for (const tree of trees) {
      const tx = tree.userData.swayX as number
      const ty = tree.userData.swayY as number
      const onLoc = world.locations.some((l) => tx > l.x - 1.2 && tx < l.x + l.w + 1.2 && ty > l.y - 1.2 && ty < l.y + l.h + 1.2)
      tree.visible = !onLoc && !isPointOnRoad(tx, ty, world.edges, world.locations)
    }
  }

  // ---- edifícios
  let buildingGroup: THREE.Group | null = null
  let buildingKey = ''
  const pickables: THREE.Object3D[] = []
  const lampLights: THREE.Mesh[] = []
  const lampHalos: THREE.Sprite[] = []
  const lampPools: THREE.Mesh[] = []
  const windowMats: THREE.MeshStandardMaterial[] = []

  const lampGlowTex = (() => {
    const c = document.createElement('canvas')
    c.width = 64
    c.height = 64
    const ctx = c.getContext('2d')
    if (ctx) {
      const grad = ctx.createRadialGradient(32, 32, 1, 32, 32, 32)
      grad.addColorStop(0, 'rgba(255, 232, 170, 0.85)')
      grad.addColorStop(0.45, 'rgba(255, 202, 110, 0.28)')
      grad.addColorStop(1, 'rgba(255, 180, 60, 0)')
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, 64, 64)
    }
    return new T.CanvasTexture(c)
  })()

  const lampPoolGeo = new T.CircleGeometry(1.55, 18)

  const addLampHalo = (parent: THREE.Object3D, bulb: THREE.Mesh, size = 3.8) => {
    // Halo compacto e discreto junto à lâmpada (sem esferas gigantes a flutuar)
    const compactSize = Math.min(size * 0.24, 0.95)
    const halo = new T.Sprite(
      new T.SpriteMaterial({
        map: lampGlowTex,
        transparent: true,
        opacity: 0,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }),
    )
    halo.position.copy(bulb.position)
    halo.scale.set(compactSize, compactSize, 1)
    halo.visible = false
    parent.add(halo)
    lampHalos.push(halo)

    // Círculo de luz suave diretamente no chão por baixo do poste
    const pool = new T.Mesh(
      lampPoolGeo,
      new T.MeshBasicMaterial({
        map: lampGlowTex,
        transparent: true,
        opacity: 0,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }),
    )
    pool.rotation.x = -Math.PI / 2
    pool.position.set(bulb.position.x, 0.03, bulb.position.z)
    pool.visible = false
    parent.add(pool)
    lampPools.push(pool)
  }
  let fountainJet: THREE.Mesh | null = null
  let fountainDrops: THREE.Points | null = null

  const roofPrism = (w: number, h: number, d: number, color: string) => {
    // telhado de duas águas: prisma triangular extrudido
    const shape = new T.Shape()
    shape.moveTo(-d / 2 - 0.25, 0); shape.lineTo(d / 2 + 0.25, 0); shape.lineTo(0, h); shape.closePath()
    const geo = new T.ExtrudeGeometry(shape, { depth: w + 0.5, bevelEnabled: false })
    geo.translate(0, 0, -(w + 0.5) / 2)
    geo.rotateY(Math.PI / 2)
    // UV do extrude vem em unidades do mundo: repeat pequeno = telha à escala
    const m = new T.Mesh(geo, texMat('telhas', color, 0.42, 0.42, 0.85))
    m.castShadow = true
    return m
  }


  // ---- peças partilhadas dos edifícios: detalhe reconhecível com
  // geometria simples (caixas/cilindros), leve para o telemóvel
  const cyl = (rTop: number, rBot: number, h: number, color: string | number,
    kind?: TexKind, seg = 12) => {
    const m = new T.Mesh(new T.CylinderGeometry(rTop, rBot, h, seg),
      kind ? texMat(kind, color, 4, 1) : mat(color))
    m.castShadow = true; m.receiveShadow = true
    return m
  }
  const ball = (r: number, color: string | number, kind?: TexKind) => {
    const m = new T.Mesh(new T.IcosahedronGeometry(r, 1),
      kind ? texMat(kind, color, 2, 2) : mat(color))
    m.castShadow = true
    return m
  }
  // barra/viga entre dois pontos (cabos de apoio, escoras, baloiço…)
  const beam = (ax: number, ay: number, az: number, bx: number, by: number, bz: number,
    r: number, color: string | number) => {
    const a = new T.Vector3(ax, ay, az), b = new T.Vector3(bx, by, bz)
    const len = a.distanceTo(b)
    const m = new T.Mesh(new T.CylinderGeometry(r, r, len, 6), mat(color))
    m.position.copy(a).add(b).multiplyScalar(0.5)
    m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), b.sub(a).normalize())
    m.castShadow = true
    return m
  }
  // cabo elétrico com barriga (catenária simples)
  const cable = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
    const mid = new T.Vector3((ax + bx) / 2, Math.min(ay, by) - 0.55, (az + bz) / 2)
    const curve = new T.CatmullRomCurve3([
      new T.Vector3(ax, ay, az), mid, new T.Vector3(bx, by, bz)])
    return new T.Mesh(new T.TubeGeometry(curve, 14, 0.035, 5), mat('#2e3438'))
  }
  // isolador de porcelana: pilha de discos, como nos postes reais
  const insulator = (h = 0.55) => {
    const g = new T.Group()
    const stem = cyl(0.05, 0.05, h, '#7a4a3a'); stem.position.y = h / 2; g.add(stem)
    for (let i = 0; i < 3; i++) {
      const disc = cyl(0.16, 0.19, 0.09, '#e8e2d4')
      disc.position.y = 0.12 + i * (h / 3)
      g.add(disc)
    }
    return g
  }
  // símbolo do serviço numa placa redonda, legível de longe
  const symbolSign = (emoji: string, bg: string) => {
    const sp = textSprite(T, emoji, { size: 44, bg })
    sp.scale.multiplyScalar(1.15)
    return sp
  }
  // toldo às riscas sobre a montra/porta dos comércios
  const awning = (w: number, color: string) => {
    const g = new T.Group()
    const stripes = Math.max(4, Math.round(w / 0.55))
    for (let i = 0; i < stripes; i++) {
      const s = box(w / stripes, 0.07, 1.15, i % 2 ? '#f6efe0' : color)
      s.position.set(-w / 2 + (i + 0.5) * (w / stripes), 0, 0)
      g.add(s)
    }
    const edge = box(w, 0.34, 0.06, color)
    edge.position.set(0, -0.24, 0.55)
    g.add(edge)
    g.rotation.x = 0.42
    return g
  }
  const chimney = (h = 1.1) => {
    const g = new T.Group()
    const stack = box(0.5, h, 0.5, '#b08a72', 'pedra'); stack.position.y = h / 2; g.add(stack)
    const cap = box(0.72, 0.16, 0.72, '#8a6a55', 'pedra'); cap.position.y = h + 0.08; g.add(cap)
    const pot = cyl(0.16, 0.2, 0.4, '#a34a38', 'telhas', 8); pot.position.y = h + 0.36; g.add(pot)
    return g
  }
  const crate = (s: number, color = '#b58a5a') => box(s, s, s, color, 'madeira')
  const barrel = (color = '#8a6544') => {
    const g = new T.Group()
    const body = cyl(0.34, 0.34, 0.85, color, 'madeira', 12); body.position.y = 0.43; g.add(body)
    for (const y of [0.18, 0.68]) {
      const ring = new T.Mesh(new T.TorusGeometry(0.35, 0.035, 6, 18), mat('#4c565e'))
      ring.rotation.x = Math.PI / 2; ring.position.y = y; g.add(ring)
    }
    return g
  }
  // barco de pesca simples: casco, proa, mastro e vela
  const boat = (hullColor: string, sail = true) => {
    const g = new T.Group()
    const hull = box(2.7, 0.62, 1.05, hullColor, 'madeira'); hull.position.y = 0.42; g.add(hull)
    const bow = new T.Mesh(new T.ConeGeometry(0.52, 1.0, 4), texMat('madeira', hullColor, 2, 1))
    bow.rotation.z = -Math.PI / 2; bow.rotation.y = Math.PI / 4
    bow.scale.set(1, 1, 1.45); bow.position.set(1.8, 0.42, 0); bow.castShadow = true; g.add(bow)
    const rim = box(2.85, 0.14, 1.2, '#f3ead8', 'madeira'); rim.position.y = 0.78; g.add(rim)
    const mast = cyl(0.05, 0.06, 2.5, '#7d5f3e', 'madeira', 6); mast.position.set(0.25, 1.95, 0); g.add(mast)
    if (sail) {
      const shape = new T.Shape()
      shape.moveTo(0, 0); shape.lineTo(0, 2.0); shape.lineTo(1.45, 0.15); shape.closePath()
      const cloth = new T.Mesh(new T.ShapeGeometry(shape),
        new T.MeshStandardMaterial({ color: '#fbf6ea', roughness: 0.9, side: T.DoubleSide }))
      cloth.position.set(0.33, 1.0, 0); cloth.castShadow = true; g.add(cloth)
    }
    return g
  }

  // ---- fumo das chaminés: um só Points (leve), emissores recolhidos
  // ao construir os edifícios (casas, café e padaria com chaminé)
  let smokeEmitters: { x: number; y: number; z: number; strength: number }[] = []
  const flagMeshes: THREE.Group[] = []
  const SMOKE_PER = 12
  const smokeCanvas = document.createElement('canvas')
  smokeCanvas.width = smokeCanvas.height = 64
  const sctx = smokeCanvas.getContext('2d')!
  const sgrad = sctx.createRadialGradient(32, 32, 2, 32, 32, 30)
  sgrad.addColorStop(0, 'rgba(255,255,255,0.85)')
  sgrad.addColorStop(0.55, 'rgba(255,255,255,0.38)')
  sgrad.addColorStop(1, 'rgba(255,255,255,0)')
  sctx.fillStyle = sgrad; sctx.fillRect(0, 0, 64, 64)
  const smokeTex = new T.CanvasTexture(smokeCanvas)
  const smokeMat = new T.PointsMaterial({
    map: smokeTex, color: '#eef2f5', size: 1.35, transparent: true,
    opacity: 0.18, depthWrite: false, sizeAttenuation: true,
  })
  const contactShadowTex = (() => {
    const c = document.createElement('canvas')
    c.width = 64; c.height = 64
    const ctx = c.getContext('2d')
    if (ctx) {
      const grad = ctx.createRadialGradient(32, 32, 8, 32, 32, 32)
      grad.addColorStop(0, 'rgba(20, 26, 32, 0.36)')
      grad.addColorStop(0.65, 'rgba(20, 26, 32, 0.16)')
      grad.addColorStop(1, 'rgba(20, 26, 32, 0)')
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, 64, 64)
    }
    return new T.CanvasTexture(c)
  })()
  const contactShadowMat = new T.MeshBasicMaterial({
    map: contactShadowTex, transparent: true, depthWrite: false,
  })
  const smokeGeo = new T.BufferGeometry()
  smokeGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(0), 3))
  const smokePoints = new T.Points(smokeGeo, smokeMat)
  smokePoints.frustumCulled = false
  smokePoints.visible = false
  scene.add(smokePoints)
  const rebuildSmoke = () => {
    const n = Math.min(smokeEmitters.length, 26) * SMOKE_PER
    smokeGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 3), 3))
    smokePoints.visible = n > 0 && !reduced
  }

  interface PoiAnchor {
    id: string
    name: string
    icon: string
    open: boolean | null
    pos: THREE.Vector3
  }
  const poiAnchors: PoiAnchor[] = []
  const poiEls = new Map<string, { btn: HTMLButtonElement; label: HTMLSpanElement }>()
  let hoveredPoiId: string | null = null
  let activePoiId: string | null = null
  const poiProj = new T.Vector3()
  const poiLayer = document.createElement('div')
  poiLayer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:2;'
  wrap.appendChild(poiLayer)

  const poiIconFor = (type: string, id?: string): string => {
    if (id === 'ervanaria') return '🌿'
    if (id === 'serraria') return '🪵'
    if (id === 'pedreira') return '🪨'
    if (id === 'mina_ferro') return '⛏️'
    if (id === 'serralharia') return '🔧'
    if (id === 'tear') return '🧶'
    if (id === 'construcao') return '🏗️'
    switch (type) {
      case 'praca': return '🌳'
      case 'junta': return '🏛️'
      case 'mercado': return '🛒'
      case 'padaria': return '🥖'
      case 'cafe': return '☕'
      case 'centro_saude': return '🏥'
      case 'escola': return '🏫'
      case 'igreja': return '⛪'
      case 'cemiterio': return '🪦'
      case 'agua': return '💧'
      case 'luz': return '⚡'
      case 'entreposto': return '📦'
      case 'paragem_autocarro': return '🚌'
      case 'estacao_comboio': return '🚂'
      case 'cais': return '⚓'
      case 'pesca': return '🐟'
      case 'horta': return '🥕'
      case 'quinta': return '🌾'
      case 'pecuaria': return '🐄'
      case 'oficina_grafica': return '🖨️'
      case 'praia': return '🏖️'
      default: return '🏠'
    }
  }

  const syncPoiDom = () => {
    poiLayer.innerHTML = ''
    poiEls.clear()
    for (const poi of poiAnchors) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.setAttribute('aria-label', poi.name)
      btn.style.cssText = [
        'position:absolute;left:0;top:0;pointer-events:auto;cursor:pointer;',
        'display:inline-flex;align-items:center;gap:5px;padding:3px 7px;',
        'border-radius:999px;border:1px solid rgba(255,255,255,0.22);',
        'background:rgba(15,23,36,0.82);color:#f8fafc;font:600 11px/1.15 system-ui,-apple-system,sans-serif;',
        'backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);',
        'box-shadow:0 3px 10px rgba(0,0,0,0.28);white-space:nowrap;',
        'will-change:transform,opacity;transition:opacity 140ms ease;',
      ].join('')
      const iconSpan = document.createElement('span')
      iconSpan.textContent = poi.icon
      iconSpan.style.fontSize = '12px'
      btn.appendChild(iconSpan)
      if (poi.open !== null) {
        const dot = document.createElement('span')
        dot.style.cssText = `width:6px;height:6px;border-radius:50%;background:${poi.open ? '#34d399' : '#f87171'};flex-shrink:0;`
        btn.appendChild(dot)
      }
      const labelSpan = document.createElement('span')
      labelSpan.textContent = poi.name
      labelSpan.style.display = 'none'
      btn.appendChild(labelSpan)
      btn.addEventListener('mouseenter', () => { hoveredPoiId = poi.id })
      btn.addEventListener('mouseleave', () => { if (hoveredPoiId === poi.id) hoveredPoiId = null })
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation()
        activePoiId = activePoiId === poi.id ? null : poi.id
        hooks.getProps().onSelectLocation(poi.id)
      })
      poiLayer.appendChild(btn)
      poiEls.set(poi.id, { btn, label: labelSpan })
    }
  }

  const updatePoiOverlay = () => {
    const w = wrap.clientWidth
    const h = wrap.clientHeight
    if (w < 10 || h < 10) return
    const zoomedIn = cam.dist <= LABEL_ZOOM_THRESHOLD
    const selectedId = hooks.getProps().selectedLocationId ?? null
    // Área segura: evita sobrepor a HUD superior (54px) e a borda inferior (32px)
    const safeTop = 54
    const safeBottom = h - 32
    for (const poi of poiAnchors) {
      const entry = poiEls.get(poi.id)
      if (!entry) continue
      poiProj.copy(poi.pos).project(camera)
      if (poiProj.z > 1) {
        entry.btn.style.opacity = '0'
        entry.btn.style.pointerEvents = 'none'
        continue
      }
      const sx = (poiProj.x * 0.5 + 0.5) * w
      const sy = (-poiProj.y * 0.5 + 0.5) * h
      const inSafeBounds = sx > 16 && sx < w - 16 && sy > safeTop && sy < safeBottom
      if (!inSafeBounds) {
        entry.btn.style.opacity = '0'
        entry.btn.style.pointerEvents = 'none'
        continue
      }
      const expanded = zoomedIn || hoveredPoiId === poi.id || activePoiId === poi.id || selectedId === poi.id
      entry.label.style.display = expanded ? 'inline' : 'none'
      entry.btn.style.opacity = expanded ? '1' : '0.88'
      entry.btn.style.pointerEvents = 'auto'
      entry.btn.style.zIndex = expanded ? '4' : '2'
      entry.btn.style.transform = `translate3d(${Math.round(sx)}px, ${Math.round(sy)}px, 0) translate(-50%, -100%)`
    }
  }

  const buildBuildings = (world: WorldState) => {
    const key = world.locations.map((l) =>
      `${l.id}:${l.x},${l.y},${l.w},${l.h},${l.housingKind ?? ''},${l.floors ?? ''}`).join('|')
      + '#' + world.services.map((s) => `${s.id}:${s.isOpen ? 1 : 0}`).join('|')
      + '#horta:' + (mapGrowth(world).communityGarden ? '1' : '0')
      + '#campas:' + Math.min(24, world.residents.filter((r) => !r.alive).length)
      + '#festa:' + (isPracaFestivalActive(world) ? (world.clock.holidayDecoration ?? 'popular') : '-')
      + '#natal:' + (isChristmasSeason() ? '1' : '0')
    if (key === buildingKey) return
    buildingKey = key
    if (buildingGroup) { scene.remove(buildingGroup); disposeGroup(T, buildingGroup) }
    buildingGroup = new T.Group()
    pickables.length = 0
    poiAnchors.length = 0
    lampLights.length = 0
    lampHalos.length = 0
    lampPools.length = 0
    windowMats.length = 0
    fountainJet = null; fountainDrops = null
    smokeEmitters = []
    flagMeshes.length = 0
    const svcByLoc = new Map(world.services.map((s) => [s.locationId, s]))

    for (const loc of world.locations) {
      const g = new T.Group()
      const cx = gx(loc.x + loc.w / 2)
      const cz = gz(loc.y + loc.h / 2)
      g.position.set(cx, 0, cz)
      const svc = svcByLoc.get(loc.id)
      const open = svc ? svc.isOpen && !svc.permanentlyClosed : null
      if (loc.type !== 'praia' && loc.type !== 'praca' && loc.type !== 'horta') {
        const ao = new T.Mesh(new T.PlaneGeometry(loc.w + 0.9, loc.h + 0.9), contactShadowMat)
        ao.rotation.x = -Math.PI / 2
        ao.position.y = 0.012
        g.add(ao)
      }

      if (loc.type === 'praca') {
        const floor = new T.Mesh(new T.CircleGeometry(Math.max(loc.w, loc.h) * 0.62, 28), texMat('pedra', '#d8cdb6', 7, 7, 1))
        floor.rotation.x = -Math.PI / 2; floor.position.y = 0.03; floor.receiveShadow = true
        g.add(floor)
        // fonte: seca até a Junta aprovar a rede de água — depois corre
        // (recompensa visível no mapa pelo objetivo dos 7 dias)
        const basin = new T.Mesh(new T.CylinderGeometry(1.5, 1.7, 0.55, 18), texMat('pedra', '#aab4bc', 6, 1))
        basin.position.y = 0.28; basin.castShadow = true; g.add(basin)
        const pillar = new T.Mesh(new T.CylinderGeometry(0.16, 0.24, 1.1, 10), texMat('pedra', '#98a3ab', 3, 1))
        pillar.position.y = 0.9; g.add(pillar)
        if (mapGrowth(world).fountain) {
          const fwater = new T.Mesh(new T.CircleGeometry(1.35, 18),
            new T.MeshStandardMaterial({ map: tex('agua', 1, 1), roughness: 0.25, transparent: true, opacity: 0.92 }))
          fwater.rotation.x = -Math.PI / 2; fwater.position.y = 0.52; g.add(fwater)
          fountainJet = new T.Mesh(new T.ConeGeometry(0.55, 1.15, 12, 1, true),
            new T.MeshStandardMaterial({ color: '#bfe6f7', transparent: true, opacity: 0.55, roughness: 0.2, side: T.DoubleSide }))
          fountainJet.position.y = 1.85
          g.add(fountainJet)
          const dropGeo = new T.BufferGeometry()
          const dp = new Float32Array(90 * 3)
          dropGeo.setAttribute('position', new T.BufferAttribute(dp, 3))
          fountainDrops = new T.Points(dropGeo,
            new T.PointsMaterial({ color: '#dff3fc', size: 0.13, transparent: true, opacity: 0.9 }))
          fountainDrops.position.copy(g.position)
          scene.add(fountainDrops)
        }
        // bancos + candeeiros
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + 0.4
          const bench = box(1.5, 0.18, 0.45, '#a06a3e', 'madeira')
          bench.position.set(Math.cos(a) * 3.1, 0.35, Math.sin(a) * 3.1)
          bench.rotation.y = -a
          g.add(bench)
          // canteiro florido entre bancos
          const bed = box(1.7, 0.32, 0.7, '#71a35c', 'folha')
          const ba = a + Math.PI / 4
          bed.position.set(Math.cos(ba) * 3.4, 0.18, Math.sin(ba) * 3.4)
          bed.rotation.y = -ba
          g.add(bed)
          for (let f = 0; f < 4; f++) {
            const flower = ball(0.14, ['#e05a47', '#e0a938', '#e87aa0', '#f6efe0'][f])
            flower.position.set(Math.cos(ba) * 3.4 + (f - 1.5) * 0.38 * Math.cos(ba + Math.PI / 2),
              0.42, Math.sin(ba) * 3.4 + (f - 1.5) * 0.38 * Math.sin(ba + Math.PI / 2))
            g.add(flower)
          }
        }
        // mastro com a bandeira da aldeia
        const flagPole = cyl(0.05, 0.07, 5.2, '#d8dde2', undefined, 8)
        flagPole.position.set(-3.6, 2.6, -2.6); g.add(flagPole)
        const flagGroup = new T.Group()
        flagGroup.position.set(-3.6, 4.65, -2.6)
        const flag = box(1.35, 0.85, 0.05, '#2f7d4f')
        flag.position.set(0.7, 0, 0); flagGroup.add(flag)
        const flagStripe = box(0.45, 0.85, 0.06, '#e0a938')
        flagStripe.position.set(0.25, 0, 0); flagGroup.add(flagStripe)
        g.add(flagGroup)
        flagMeshes.push(flagGroup)
        // 🎄 Árvore de Natal da época (1 dez–6 jan, data real): na
        // praça da aldeia que já existe, sem save novo — copa em
        // andares, luzinhas quentes, estrela e prendinhas ao pé.
        if (isChristmasSeason()) {
          const spot = christmasTreeSpot(loc)
          const tx = spot.x - (loc.x + loc.w / 2), tz = spot.y - (loc.y + loc.h / 2)
          const trunk = cyl(0.16, 0.24, 0.9, '#6b4a2f', 'madeira', 8)
          trunk.position.set(tx, 0.45, tz); g.add(trunk)
          for (let i = 0; i < 3; i++) {
            const tier = new T.Mesh(
              new T.ConeGeometry(1.15 - i * 0.3, 1.8, 12), mat(CHRISTMAS_TREE_GREEN, 0.95))
            tier.position.set(tx, 1.6 + i * 1.1, tz)
            tier.castShadow = true; g.add(tier)
          }
          for (let i = 0; i < 14; i++) {
            const a = i * 2.4, hgt = 1.15 + (i % 5) * 0.62
            const rr = Math.max(0.28, 1.02 - (hgt - 1.15) * 0.24)
            const color = CHRISTMAS_LIGHT_COLORS[i % CHRISTMAS_LIGHT_COLORS.length]
            const bulb = new T.Mesh(new T.SphereGeometry(0.11, 10, 8),
              new T.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1 }))
            bulb.position.set(tx + Math.cos(a) * rr, hgt, tz + Math.sin(a) * rr)
            g.add(bulb)
          }
          const star = new T.Mesh(new T.OctahedronGeometry(0.34),
            new T.MeshStandardMaterial({
              color: CHRISTMAS_STAR, emissive: CHRISTMAS_STAR, emissiveIntensity: 1.1,
            }))
          star.position.set(tx, 4.75, tz); g.add(star)
          for (const [dx, dz, c] of [[-0.85, 0.55, '#b91c1c'], [0.8, 0.6, '#2563a6'], [0.1, 0.95, '#e0a938']] as [number, number, string][]) {
            const gift = box(0.5, 0.38, 0.5, c)
            gift.position.set(tx + dx, 0.19, tz + dz); gift.rotation.y = dx
            g.add(gift)
            const ribbon = box(0.54, 0.1, 0.14, '#fff3d6')
            ribbon.position.set(tx + dx, 0.4, tz + dz); ribbon.rotation.y = dx
            g.add(ribbon)
          }
        }
        // 🎉 Festa na praça VISÍVEL: bandeirinhas entre postes, cordões
        // de luzes, palco, bancas e balões — feriado ou festa da Junta/
        // arranque. Sem festa, nada disto existe (nada de fantasma).
        if (isPracaFestivalActive(world)) {
          const deco = world.clock.holidayDecoration
          const festaColors = deco === 'natal' ? ['#b91c1c', '#15803d', '#facc15', '#ffffff']
            : deco === 'carnaval' ? ['#ec4899', '#f59e0b', '#3b82f6', '#10b981']
            : deco === 'pascoa' ? ['#f9a8d4', '#fde047', '#a7f3d0', '#c4b5fd']
            : ['#e11d48', '#f59e0b', '#2563eb', '#10b981', '#9333ea']
          const rx = Math.max(loc.w, loc.h) * 0.58
          const corners: [number, number][] = [[-rx, -rx * 0.78], [rx, -rx * 0.78], [rx, rx * 0.78], [-rx, rx * 0.78]]
          for (const [px, pz] of corners) {
            const pole = cyl(0.06, 0.08, 4.6, '#8a6844', 'madeira', 8)
            pole.position.set(px, 2.3, pz); g.add(pole)
            // cacho de balões no topo de cada poste
            for (let b = 0; b < 3; b++) {
              const balloon = ball(0.34, festaColors[(b + Math.round(px)) % festaColors.length])
              balloon.scale.y = 1.18
              balloon.position.set(px + (b - 1) * 0.42, 4.95 + (b % 2) * 0.3, pz + (b % 2 ? 0.25 : -0.2))
              g.add(balloon)
            }
          }
          // grinaldas de bandeirinhas + cordão de luzes entre postes
          // (e diagonais para o centro, por cima da fonte)
          const spans: [[number, number], [number, number]][] = [
            [corners[0], corners[1]], [corners[1], corners[2]],
            [corners[2], corners[3]], [corners[3], corners[0]],
            [corners[0], [0, 0]], [corners[2], [0, 0]],
          ]
          let bulbIdx = 0
          for (const [[ax, az], [bx, bz]] of spans) {
            const ay = 4.55, by = (bx === 0 && bz === 0) ? 5.6 : 4.55
            g.add(cable(ax, ay, az, bx, by, bz))
            const nFlags = 9
            for (let i = 1; i < nFlags; i++) {
              const u = i / nFlags
              const sag = Math.sin(u * Math.PI) * 0.55
              const fx = ax + (bx - ax) * u, fz = az + (bz - az) * u
              const fy = ay + (by - ay) * u - sag
              const pennant = new T.Mesh(
                new T.ConeGeometry(0.3, 0.62, 4),
                mat(festaColors[(i + bulbIdx) % festaColors.length]),
              )
              pennant.scale.z = 0.18
              pennant.rotation.x = Math.PI
              pennant.rotation.y = Math.atan2(bx - ax, bz - az)
              pennant.position.set(fx, fy - 0.3, fz)
              pennant.castShadow = true
              g.add(pennant)
              if (i % 2 === 0) {
                const bulb = new T.Mesh(new T.SphereGeometry(0.13, 10, 8),
                  new T.MeshStandardMaterial({
                    color: festaColors[bulbIdx % festaColors.length],
                    emissive: festaColors[bulbIdx % festaColors.length],
                    emissiveIntensity: 0.55,
                  }))
                bulb.position.set(fx, fy - 0.72, fz)
                g.add(bulb)
                lampLights.push(bulb) // acendem a sério ao cair da noite
                addLampHalo(g, bulb, 1.8)
                bulbIdx++
              }
            }
          }
          // palco do arraial no lado norte, com colunas de som
          const stage = box(4.6, 0.55, 2.2, '#7a5a38', 'madeira')
          stage.position.set(0, 0.28, -rx * 0.72); g.add(stage)
          const backdrop = box(4.6, 2.6, 0.18, festaColors[0])
          backdrop.position.set(0, 1.85, -rx * 0.72 - 1.05); g.add(backdrop)
          const stageRoof = roofPrism(4.9, 0.8, 2.6, festaColors[2])
          stageRoof.position.set(0, 3.15, -rx * 0.72); g.add(stageRoof)
          for (const sx of [-2.75, 2.75]) {
            const speaker = box(0.65, 1.5, 0.65, '#2e3438')
            speaker.position.set(sx, 0.75, -rx * 0.72 + 0.5); g.add(speaker)
            const cone = cyl(0.24, 0.3, 0.12, '#565f68', undefined, 12)
            cone.rotation.x = Math.PI / 2
            cone.position.set(sx, 1.05, -rx * 0.72 + 0.86); g.add(cone)
          }
          // bancas da festa dos dois lados, toldos às cores
          for (const [sx, sz, ci] of [[-rx * 0.92, 0.4, 1], [rx * 0.92, 0.4, 3], [-rx * 0.92, rx * 0.55, 4]] as [number, number, number][]) {
            const stall = box(1.9, 1.0, 1.1, '#a06a3e', 'madeira')
            stall.position.set(sx, 0.5, sz); g.add(stall)
            const canopy = roofPrism(2.2, 0.55, 1.5, festaColors[ci % festaColors.length])
            canopy.position.set(sx, 1.95, sz); g.add(canopy)
            for (const dx of [-0.85, 0.85]) {
              const post = cyl(0.05, 0.05, 2.0, '#8a6844', 'madeira', 8)
              post.position.set(sx + dx, 1.0, sz + 0.55); g.add(post)
            }
            for (let f = 0; f < 4; f++) {
              const treat = ball(0.16, festaColors[(ci + f) % festaColors.length])
              treat.position.set(sx - 0.6 + f * 0.4, 1.12, sz + 0.25)
              g.add(treat)
            }
          }
          if (deco === 'natal' && !isChristmasSeason()) {
            const trunk = cyl(0.16, 0.22, 0.9, '#6b4a2f', 'madeira', 8)
            trunk.position.set(rx * 0.72, 0.45, -rx * 0.55); g.add(trunk)
            for (let i = 0; i < 3; i++) {
              const tier = new T.Mesh(new T.ConeGeometry(1.5 - i * 0.38, 1.7, 12), mat('#2f6b3a', 0.95))
              tier.position.set(rx * 0.72, 1.5 + i * 1.05, -rx * 0.55)
              tier.castShadow = true; g.add(tier)
            }
            const star = ball(0.26, '#facc15')
            star.position.set(rx * 0.72, 4.35, -rx * 0.55); g.add(star)
          }
        }
      } else if (loc.type === 'horta') {
        // horta comunitária no seu lote próprio afastado da aldeia:
        // leiras com culturas, vedação e placa (nunca em cima da praça)
        const hg = new T.Group()
        const soil = box(5.6, 0.22, 3.8, '#7a5a38', 'terra')
        soil.position.y = 0.11; soil.receiveShadow = true; hg.add(soil)
        const cropColors = ['#74b56e', '#93c47d', '#b7d96b', '#6da368']
        for (let row = 0; row < 4; row++) {
          const ridge = box(5.1, 0.18, 0.55, '#8a6844', 'terra')
          ridge.position.set(0, 0.28, -1.35 + row * 0.9); hg.add(ridge)
          for (let col = 0; col < 7; col++) {
            const crop = ball(0.3, cropColors[(row + col) % cropColors.length], 'folha')
            crop.scale.y = 0.72
            crop.position.set(-2.25 + col * 0.75, 0.52, -1.35 + row * 0.9)
            crop.castShadow = true; hg.add(crop)
            if ((row * 7 + col) % 5 === 0) {
              const tomato = ball(0.11, '#e4572e')
              tomato.position.set(-2.1 + col * 0.75, 0.66, -1.2 + row * 0.9)
              hg.add(tomato)
            }
          }
        }
        // vedação de madeira à volta
        for (let i = 0; i <= 8; i++) {
          for (const zz of [-2.05, 2.05]) {
            const post = box(0.12, 0.75, 0.12, '#8a6844', 'madeira')
            post.position.set(-2.9 + i * 0.72, 0.38, zz); hg.add(post)
          }
        }
        for (const zz of [-2.05, 2.05]) {
          const rail = box(5.9, 0.1, 0.08, '#a07a4e', 'madeira')
          rail.position.set(0, 0.62, zz); hg.add(rail)
        }
        const signPost = cyl(0.05, 0.06, 1.5, '#7d5f3e', 'madeira', 7)
        signPost.position.set(-2.7, 0.75, 1.7); hg.add(signPost)
        const sign = symbolSign('🥕', 'rgba(70,130,60,0.94)')
        sign.position.set(-2.7, 1.85, 1.7); hg.add(sign)
        g.add(hg)
      } else if (loc.id === 'serraria' || loc.id === 'pedreira' || loc.id === 'mina_ferro' || loc.id === 'ervanaria') {
        const rg = new T.Group()
        const baseColor = loc.id === 'ervanaria' ? '#658f53' : loc.id === 'serraria' ? '#8c724c' : '#7b8085'
        const base = box(4.2, 0.18, 3.2, baseColor, loc.id === 'ervanaria' ? 'folha' : 'terra')
        base.position.y = 0.09; base.receiveShadow = true; rg.add(base)
        // Barracão / abrigo de trabalho
        const shed = box(1.7, 1.35, 1.3, loc.id === 'ervanaria' ? '#e8dfc8' : '#7d5f3e', loc.id === 'ervanaria' ? 'parede' : 'madeira')
        shed.position.set(-1.05, 0.85, -0.75); shed.castShadow = true; rg.add(shed)
        const roof = roofPrism(1.95, 0.6, 1.55, loc.accentColor || '#64748b')
        roof.position.set(-1.05, 1.85, -0.75); rg.add(roof)
        if (loc.id === 'serraria') {
          // Pilha de troncos de madeira
          for (let i = 0; i < 4; i++) {
            const log = cyl(0.18, 0.18, 1.65, '#6e4a2b', 'madeira', 8)
            log.rotation.z = Math.PI / 2
            log.position.set(0.95, 0.36 + (i >= 2 ? 0.3 : 0), -0.5 + (i % 2) * 0.42)
            log.castShadow = true; rg.add(log)
          }
        } else if (loc.id === 'pedreira' || loc.id === 'mina_ferro') {
          // Blocos de pedra ou afloramento de minério de ferro
          const rockCol = loc.id === 'mina_ferro' ? '#4a5568' : '#9aa0a6'
          for (let i = 0; i < 4; i++) {
            const blk = box(0.65, 0.55 + (i % 2) * 0.3, 0.65, rockCol, 'pedra')
            blk.position.set(0.55 + (i % 2) * 0.8, 0.45, -0.6 + Math.floor(i / 2) * 0.95)
            blk.castShadow = true; rg.add(blk)
          }
        } else {
          // Canteiros de ervas medicinais
          for (let col = 0; col < 4; col++) {
            const herb = ball(0.28, col % 2 === 0 ? '#2f855a' : '#48bb78', 'folha')
            herb.position.set(0.45 + (col % 2) * 0.85, 0.38, -0.55 + Math.floor(col / 2) * 0.95)
            rg.add(herb)
          }
        }
        g.add(rg)
      } else if (loc.type === 'quinta') {
        // quinta agrícola ampliada: celeiro rústico + campos bem visíveis de cereais, legumes e pomar
        const qg = new T.Group()
        const ground = box(7.0, 0.2, 5.2, '#7b633f', 'terra')
        ground.position.y = 0.1; ground.receiveShadow = true; qg.add(ground)
        // celeiro ao fundo esquerdo
        const barn = box(2.4, 1.85, 1.65, '#e8dfc8', 'parede')
        barn.position.set(-2.0, 1.12, -1.55); barn.castShadow = true; qg.add(barn)
        const barnRoof = roofPrism(2.7, 0.85, 1.95, '#9c4221')
        barnRoof.position.set(-2.0, 2.48, -1.55); qg.add(barnRoof)
        const barnDoor = box(0.85, 1.15, 0.08, '#6e4b2e', 'madeira')
        barnDoor.position.set(-2.0, 0.78, -0.7); qg.add(barnDoor)
        // campo amplo de cereais dourados (5 faixas bem visíveis)
        for (let r = 0; r < 5; r++) {
          const grain = box(3.4, 0.56, 0.44, r % 2 === 0 ? '#dfb84b' : '#cfa63c', 'folha')
          grain.position.set(1.45, 0.48, -1.95 + r * 0.56); grain.castShadow = true; qg.add(grain)
        }
        // canteiros de legumes/hortaliças na metade frontal
        for (let row = 0; row < 2; row++) {
          const bed = box(3.6, 0.16, 0.72, '#5c462c', 'terra')
          bed.position.set(-1.35, 0.24, 0.75 + row * 1.05); qg.add(bed)
          for (let col = 0; col < 6; col++) {
            const veg = ball(0.3, (col + row) % 2 === 0 ? '#4a9a42' : '#73bd5e', 'folha')
            veg.scale.y = 0.72
            veg.position.set(-2.85 + col * 0.6, 0.46, 0.75 + row * 1.05); veg.castShadow = true; qg.add(veg)
          }
        }
        // pomar com 2 árvores de fruta
        for (const [tx, tz, fruitCol] of [[1.65, 1.25, '#e0533c'], [2.75, 1.75, '#f29f29']] as [number, number, string][]) {
          const trunk = cyl(0.12, 0.15, 1.05, '#6e4e32', 'madeira', 7)
          trunk.position.set(tx, 0.72, tz); qg.add(trunk)
          const crown = ball(0.66, '#4a8c44', 'folha')
          crown.position.set(tx, 1.48, tz); crown.castShadow = true; qg.add(crown)
          const f1 = ball(0.12, fruitCol)
          f1.position.set(tx - 0.28, 1.58, tz + 0.4); qg.add(f1)
          const f2 = ball(0.11, fruitCol)
          f2.position.set(tx + 0.3, 1.38, tz + 0.34); qg.add(f2)
        }
        const signPost = cyl(0.05, 0.06, 1.55, '#7d5f3e', 'madeira', 7)
        signPost.position.set(-3.15, 0.78, 2.2); qg.add(signPost)
        const sign = symbolSign('🌾', 'rgba(63,125,58,0.94)')
        sign.position.set(-3.15, 1.9, 2.2); qg.add(sign)
        g.add(qg)
      } else if (loc.type === 'pecuaria') {
        // quinta pecuária ampliada: estábulo + cercado grande com vacas, ovelhas e galinhas bem visíveis
        const pg = new T.Group()
        const pasture = box(7.0, 0.18, 5.2, '#78a85a', 'folha')
        pasture.position.y = 0.09; pasture.receiveShadow = true; pg.add(pasture)
        // estábulo de madeira ao fundo esquerdo
        const stable = box(2.5, 1.75, 1.65, '#8c5a32', 'madeira')
        stable.position.set(-2.0, 1.05, -1.55); stable.castShadow = true; pg.add(stable)
        const stableRoof = roofPrism(2.8, 0.78, 1.95, '#6d3b27')
        stableRoof.position.set(-2.0, 2.32, -1.55); pg.add(stableRoof)
        const stableDoor = box(0.9, 1.08, 0.08, '#54351d', 'madeira')
        stableDoor.position.set(-2.0, 0.72, -0.7); pg.add(stableDoor)
        // cerca de madeira à frente e nos lados
        for (let i = 0; i <= 9; i++) {
          const post = box(0.11, 0.65, 0.11, '#8a6844', 'madeira')
          post.position.set(-3.3 + i * 0.73, 0.38, 2.42); pg.add(post)
        }
        const frontRail = box(6.7, 0.09, 0.08, '#a07a4e', 'madeira')
        frontRail.position.set(0, 0.56, 2.42); pg.add(frontRail)
        for (const sideX of [-3.3, 3.3]) {
          const sideRail = box(0.08, 0.09, 4.8, '#a07a4e', 'madeira')
          sideRail.position.set(sideX, 0.56, 0); pg.add(sideRail)
        }
        // 2 vacas bem visíveis (branco com malhas pretas + patas + cabeça)
        for (const [cx, cz] of [[1.05, -1.15], [2.25, -0.15]] as [number, number][]) {
          const cowBody = box(0.92, 0.5, 0.44, '#f7f4ec')
          cowBody.position.set(cx, 0.56, cz); cowBody.castShadow = true; pg.add(cowBody)
          const spot = box(0.36, 0.32, 0.46, '#322c27')
          spot.position.set(cx - 0.12, 0.62, cz); pg.add(spot)
          const cowHead = box(0.32, 0.32, 0.3, '#f7f4ec')
          cowHead.position.set(cx + 0.56, 0.68, cz); cowHead.castShadow = true; pg.add(cowHead)
          for (const [lx, lz] of [[-0.3, -0.14], [0.3, -0.14], [-0.3, 0.14], [0.3, 0.14]]) {
            const leg = box(0.1, 0.32, 0.1, '#e8e2d5')
            leg.position.set(cx + lx, 0.24, cz + lz); pg.add(leg)
          }
        }
        // 3 ovelhas (lã fofa clara + cabeça escura)
        for (const [sx, sz] of [[-1.35, 1.1], [-0.25, 1.45], [0.65, 0.85]] as [number, number][]) {
          const fleece = ball(0.36, '#f6f3e8')
          fleece.scale.set(1.28, 0.92, 0.96)
          fleece.position.set(sx, 0.48, sz); fleece.castShadow = true; pg.add(fleece)
          const sHead = ball(0.16, '#3a342e')
          sHead.position.set(sx + 0.36, 0.54, sz); pg.add(sHead)
        }
        // 4 galinhas (brancas e douradas com crista vermelha e bico)
        for (const [gx, gz, col] of [[1.45, 1.65, '#ffffff'], [2.05, 1.35, '#e8a848'], [2.55, 1.75, '#ffffff'], [1.85, 1.95, '#d98a36']] as [number, number, string][]) {
          const chick = ball(0.19, col)
          chick.scale.set(1.15, 0.95, 0.9)
          chick.position.set(gx, 0.34, gz); chick.castShadow = true; pg.add(chick)
          const comb = ball(0.06, '#dc2626')
          comb.position.set(gx + 0.06, 0.52, gz); pg.add(comb)
          const beak = ball(0.05, '#ea580c')
          beak.position.set(gx + 0.2, 0.38, gz); pg.add(beak)
        }
        const signPost = cyl(0.05, 0.06, 1.55, '#7d5f3e', 'madeira', 7)
        signPost.position.set(-3.1, 0.78, 2.15); pg.add(signPost)
        const sign = symbolSign('🐄', 'rgba(140,90,50,0.94)')
        sign.position.set(-3.1, 1.9, 2.15); pg.add(sign)
        g.add(pg)
      } else if (loc.type === 'praia' || loc.type === 'pesca' || loc.type === 'cais') {
        if (loc.type === 'cais') {
          const pier = box(loc.w, 0.35, 1.6, '#9c7a50', 'madeira')
          pier.position.y = 0.35; g.add(pier)
          for (let i = 0; i < 4; i++) {
            const post = box(0.22, 0.9, 0.22, '#7d5f3e', 'madeira')
            post.position.set(-loc.w / 2 + 0.6 + i * (loc.w - 1.2) / 3, 0.1, 0.6)
            g.add(post)
            const bollard = cyl(0.14, 0.17, 0.45, '#44515c', undefined, 8)
            bollard.position.set(-loc.w / 2 + 0.6 + i * (loc.w - 1.2) / 3, 0.72, -0.55)
            g.add(bollard)
          }
          const moored = biome === 'costa' ? boat('#2563a6') : new T.Group()
          moored.position.set(0.4, -0.12, -2.1); moored.rotation.y = 0.12
          g.add(moored)
          const c1 = crate(0.8); c1.position.set(-loc.w / 2 + 0.8, 0.92, 0.25); g.add(c1)
          const c2 = crate(0.62, '#c09a68'); c2.position.set(-loc.w / 2 + 0.85, 1.62, 0.25); c2.rotation.y = 0.4; g.add(c2)
          const b1 = barrel(); b1.position.set(loc.w / 2 - 0.8, 0.52, 0.3); g.add(b1)
          const sign = symbolSign('⚓', 'rgba(37,99,166,0.92)')
          sign.position.set(loc.w / 2 - 0.4, 2.6, 0); g.add(sign)
        } else if (loc.type === 'pesca' && biome !== 'costa') {
          // Fora da costa o local «pesca» é Serraria/Queijaria/Celeiro:
          // oficina com troncos/queijos/fardos — nunca um barco na praça.
          const hut = box(3.2, 2.1, 2.4, '#e8ddc8', 'parede'); hut.position.set(-1.4, 1.05, 0); g.add(hut)
          const hutRoof = roofPrism(3.2, 0.95, 2.4, '#7a5a40'); hutRoof.position.set(-1.4, 2.1, 0); g.add(hutRoof)
          const hutDoor = box(0.9, 1.5, 0.09, '#6b4a2f', 'madeira'); hutDoor.position.set(-1.4, 0.76, 1.23); g.add(hutDoor)
          if (biome === 'floresta') {
            for (let i = 0; i < 4; i++) {
              const log = cyl(0.3, 0.3, 2.2, '#8a6544', 'madeira', 9)
              log.rotation.z = Math.PI / 2
              log.position.set(1.9, 0.3 + Math.floor(i / 2) * 0.55, 0.4 + (i % 2) * 0.62); g.add(log)
            }
          } else if (biome === 'montanha') {
            for (let i = 0; i < 3; i++) {
              const cheese = cyl(0.55, 0.55, 0.34, '#e8c33c', undefined, 14)
              cheese.position.set(1.7 + (i % 2) * 0.9, 0.2 + Math.floor(i / 2) * 0.38, 0.6); g.add(cheese)
            }
          } else {
            for (let i = 0; i < 3; i++) {
              const hay = cyl(0.55, 0.55, 0.9, '#d9b45c', 'folha', 12)
              hay.rotation.x = Math.PI / 2
              hay.position.set(1.5 + i * 0.95, 0.55, 0.6); g.add(hay)
            }
          }
          const c1 = crate(0.75); c1.position.set(0.6, 0.38, 1.6); g.add(c1)
          const b1 = barrel('#8a6544'); b1.position.set(-3.4, 0, 1.3); g.add(b1)
          const sign = symbolSign(biome === 'floresta' ? '🪵' : biome === 'montanha' ? '🧀' : '🌾', 'rgba(122,90,64,0.92)')
          sign.position.set(-1.4, 3.9, 0); g.add(sign)
        } else if (loc.type === 'pesca') {
          // cabana de pescadores + barco varado + caixas de peixe (só costa)
          const hut = box(2.6, 1.9, 2.1, '#e8ddc8', 'parede'); hut.position.set(-1.6, 0.95, 0); g.add(hut)
          const hutRoof = roofPrism(2.6, 0.85, 2.1, '#7a5a40'); hutRoof.position.set(-1.6, 1.9, 0); g.add(hutRoof)
          const hutDoor = box(0.7, 1.3, 0.09, '#2563a6', 'madeira'); hutDoor.position.set(-1.6, 0.66, 1.08); g.add(hutDoor)
          const beached = boat('#b84a38', false)
          beached.position.set(1.9, 0.05, 0.7); beached.rotation.y = -0.5; beached.rotation.z = 0.06
          g.add(beached)
          const c1 = crate(0.75); c1.position.set(0.4, 0.38, 1.5); g.add(c1)
          const c2 = crate(0.6, '#c09a68'); c2.position.set(1.25, 0.3, 1.6); c2.rotation.y = 0.5; g.add(c2)
          const b1 = barrel('#2563a6'); b1.position.set(-3.2, 0, 1.3); g.add(b1)
          const sign = symbolSign('🐟', 'rgba(37,99,166,0.92)')
          sign.position.set(-1.6, 3.6, 0); g.add(sign)
        } else {
          for (let i = 0; i < 3; i++) {
            const umb = new T.Mesh(new T.ConeGeometry(1.15, 0.55, 9),
              mat(['#e05a47', '#2563a6', '#e0a938'][i % 3]))
            umb.position.set((hash01(i * 7 + loc.x) - 0.5) * loc.w * 0.7, 1.35, (hash01(i * 11) - 0.5) * loc.h * 0.7)
            umb.castShadow = true
            g.add(umb)
            const pole = box(0.07, 1.3, 0.07, '#f3ead8', 'madeira')
            pole.position.set(umb.position.x, 0.65, umb.position.z)
            g.add(pole)
            const towel = box(1.5, 0.05, 0.8, ['#e87aa0', '#4fa8a0', '#e8c85a'][i % 3])
            towel.position.set(umb.position.x + 0.9, 0.05, umb.position.z + 0.5)
            towel.rotation.y = hash01(i * 13) * 0.9
            g.add(towel)
          }
          // posto de nadador-salvador
          const hut = box(1.5, 1.5, 1.4, '#f6f1e4', 'parede'); hut.position.set(loc.w / 2 - 1.1, 1.55, -loc.h / 2 + 1.1); g.add(hut)
          const hutRoof = roofPrism(1.5, 0.6, 1.4, '#c0392b'); hutRoof.position.set(loc.w / 2 - 1.1, 2.3, -loc.h / 2 + 1.1); g.add(hutRoof)
          for (const [dx, dz] of [[-0.6, -0.55], [0.6, -0.55], [-0.6, 0.55], [0.6, 0.55]]) {
            const leg = box(0.14, 0.85, 0.14, '#8a6544', 'madeira')
            leg.position.set(loc.w / 2 - 1.1 + dx, 0.42, -loc.h / 2 + 1.1 + dz); g.add(leg)
          }
          const crossV = box(0.18, 0.62, 0.07, '#c0392b'); crossV.position.set(loc.w / 2 - 1.1, 1.65, -loc.h / 2 + 1.84); g.add(crossV)
          const crossH = box(0.62, 0.18, 0.07, '#c0392b'); crossH.position.set(loc.w / 2 - 1.1, 1.65, -loc.h / 2 + 1.84); g.add(crossH)
        }
      } else if (loc.type === 'cemiterio') {
        const lawn = box(loc.w, 0.12, loc.h, MAP_PALETTE.cemeteryLawn, 'relva'); lawn.position.y = 0.06; g.add(lawn)
        const graves = Math.min(24, world.residents.filter((r) => !r.alive).length)
        for (let i = 0; i < graves; i++) {
          const stone = box(0.42, 0.75 + hash01(i * 3) * 0.3, 0.12, '#d3d8dc', 'pedra')
          stone.position.set(-loc.w / 2 + 0.8 + (i % 4) * (loc.w - 1.6) / 3, 0.45,
            -loc.h / 2 + 0.9 + Math.floor(i / 4) * ((loc.h - 1.8) / Math.max(1, Math.ceil(graves / 4) - 1 || 1)))
          g.add(stone)
        }
        const cypress = new T.Mesh(new T.ConeGeometry(0.55, 3.4, 8), texMat('folha', '#478354', 3, 3))
        cypress.position.set(loc.w / 2 - 0.7, 1.7, -loc.h / 2 + 0.7)
        cypress.castShadow = true; g.add(cypress)
        const cypress2 = cypress.clone()
        cypress2.position.set(-loc.w / 2 + 0.7, 1.7, -loc.h / 2 + 0.7); g.add(cypress2)
        // caminho central + cruzes em algumas campas
        const path = box(1.1, 0.06, loc.h - 0.6, '#d8cdb6', 'pedra')
        path.position.set(0, 0.14, 0); g.add(path)
        for (let i = 0; i < Math.min(4, graves); i++) {
          const cxp = (i % 2 ? 1 : -1) * (loc.w / 4 + 0.5)
          const czp = -loc.h / 2 + 1.4 + Math.floor(i / 2) * (loc.h - 2.8)
          const cv = box(0.11, 0.95, 0.11, '#e8e4da', 'pedra'); cv.position.set(cxp, 0.6, czp); g.add(cv)
          const ch = box(0.55, 0.11, 0.11, '#e8e4da', 'pedra'); ch.position.set(cxp, 0.78, czp); g.add(ch)
          const flowers = ball(0.2, ['#e87aa0', '#f6efe0'][i % 2])
          flowers.position.set(cxp + 0.45, 0.22, czp + 0.35); g.add(flowers)
        }
        // vedação baixa com portão de ferro e cruz no topo
        for (let i = 0; i <= 8; i++) {
          if (i >= 3 && i <= 5) continue
          const post = box(0.09, 0.95, 0.09, '#44515c')
          post.position.set(-loc.w / 2 + i * loc.w / 8, 0.48, loc.h / 2 - 0.15); g.add(post)
        }
        for (const side of [-1, 1]) {
          const rail = box(loc.w / 2 - 1.1, 0.07, 0.07, '#44515c')
          rail.position.set(side * (loc.w / 4 + 0.55), 0.85, loc.h / 2 - 0.15); g.add(rail)
          const gatePost = box(0.32, 2.1, 0.32, '#c9c2b2', 'pedra')
          gatePost.position.set(side * 1.0, 1.05, loc.h / 2 - 0.15); g.add(gatePost)
          const gateBall = ball(0.24, '#b8b0a0', 'pedra')
          gateBall.position.set(side * 1.0, 2.3, loc.h / 2 - 0.15); g.add(gateBall)
        }
        const arch = box(2.5, 0.22, 0.24, '#44515c')
        arch.position.set(0, 2.25, loc.h / 2 - 0.15); g.add(arch)
        const archCrossV = box(0.1, 0.8, 0.1, '#e8e4da', 'pedra')
        archCrossV.position.set(0, 2.75, loc.h / 2 - 0.15); g.add(archCrossV)
        const archCrossH = box(0.48, 0.1, 0.1, '#e8e4da', 'pedra')
        archCrossH.position.set(0, 2.85, loc.h / 2 - 0.15); g.add(archCrossH)
      } else if (loc.type === 'estacao_comboio' || loc.type === 'paragem_autocarro') {
        const platform = box(loc.w, 0.3, loc.h * 0.7, '#c4bcac', 'pedra')
        platform.position.y = 0.15; g.add(platform)
        if (loc.type === 'paragem_autocarro') {
          // abrigo de vidro com banco e sinal de paragem
          const glass = new T.MeshStandardMaterial({
            color: '#bfe0ee', roughness: 0.15, transparent: true, opacity: 0.45 })
          const back = new T.Mesh(new T.BoxGeometry(3.4, 1.9, 0.07), glass)
          back.position.set(0, 1.25, -0.75); g.add(back)
          for (const side of [-1, 1]) {
            const panel = new T.Mesh(new T.BoxGeometry(0.07, 1.9, 1.5), glass)
            panel.position.set(side * 1.7, 1.25, 0); g.add(panel)
            const post = box(0.12, 2.3, 0.12, '#2f6f8f')
            post.position.set(side * 1.7, 1.15, 0.72); g.add(post)
          }
          const shelterRoof = box(3.9, 0.14, 2.0, '#2f6f8f')
          shelterRoof.position.set(0, 2.42, 0); shelterRoof.rotation.x = 0.08; g.add(shelterRoof)
          const bench = box(2.9, 0.13, 0.45, '#a06a3e', 'madeira')
          bench.position.set(0, 0.78, -0.35); g.add(bench)
          const signPole = cyl(0.05, 0.05, 3.1, '#44515c', undefined, 6)
          signPole.position.set(loc.w / 2 - 0.5, 1.55, loc.h / 2 - 0.4); g.add(signPole)
          const sign = symbolSign('🚌', 'rgba(47,111,143,0.94)')
          sign.position.set(loc.w / 2 - 0.5, 3.5, loc.h / 2 - 0.4); g.add(sign)
        } else {
          const shelter = box(Math.min(4.5, loc.w * 0.6), 2.0, 1.8, loc.facadeColor ?? '#e8ddc8', 'parede')
          shelter.position.y = 1.3; g.add(shelter)
          const roof = roofPrism(Math.min(4.5, loc.w * 0.6), 0.9, 2.0, '#a34a38')
          roof.position.y = 2.3; g.add(roof)
          const winMat = new T.MeshStandardMaterial({
            color: '#9fc6d8', roughness: 0.3, emissive: '#ffca6a', emissiveIntensity: 0 })
          windowMats.push(winMat)
          for (const dx of [-1.35, 1.35]) {
            const win = new T.Mesh(new T.BoxGeometry(0.95, 1.05, 0.08), winMat)
            win.position.set(dx, 1.45, 0.93); g.add(win)
            const frame = box(1.1, 1.2, 0.05, '#f6f1e4')
            frame.position.set(dx, 1.45, 0.9); g.add(frame)
          }
          const door = box(0.8, 1.6, 0.09, '#7a4a21', 'madeira')
          door.position.set(0, 1.1, 0.93); g.add(door)
          // pala da plataforma sobre postes + relógio da estação
          const canopy = box(loc.w * 0.92, 0.13, 2.3, '#8a4a3a', 'telhas')
          canopy.position.set(0, 2.75, 1.55); canopy.rotation.x = 0.14; g.add(canopy)
          for (const dx of [-loc.w / 2 + 0.7, 0, loc.w / 2 - 0.7]) {
            const post = box(0.13, 2.6, 0.13, '#5d4a38', 'madeira')
            post.position.set(dx, 1.3, 2.45); g.add(post)
          }
          const clockFace = cyl(0.52, 0.52, 0.14, '#fbf6ea', undefined, 20)
          clockFace.rotation.x = Math.PI / 2
          clockFace.position.set(0, 2.15, 2.5); g.add(clockFace)
          const clockRim = new T.Mesh(new T.TorusGeometry(0.52, 0.07, 8, 24), mat('#33424f'))
          clockRim.position.set(0, 2.15, 2.58); g.add(clockRim)
          const hourHand = box(0.07, 0.34, 0.04, '#23401f')
          hourHand.position.set(0, 2.28, 2.6); g.add(hourHand)
          const minHand = box(0.05, 0.46, 0.04, '#23401f')
          minHand.position.set(0.14, 2.15, 2.6); minHand.rotation.z = Math.PI / 2.4; g.add(minHand)
          const bench = box(2.2, 0.16, 0.5, '#a06a3e', 'madeira')
          bench.position.set(-loc.w / 2 + 1.6, 0.62, 1.7); g.add(bench)
          const sign = symbolSign('🚂', 'rgba(122,74,33,0.94)')
          sign.position.set(loc.w / 2 - 0.6, 3.7, 0.6); g.add(sign)
          for (const dz of [-0.55, 0.55]) {
            const rail = box(loc.w + 14, 0.09, 0.12, '#6b7280')
            rail.position.set(0, 0.1, loc.h * 0.55 + dz)
            g.add(rail)
          }
          for (let i = 0; i < 16; i++) {
            const tie = box(0.32, 0.06, 1.7, '#8a6a48', 'madeira')
            tie.position.set(-loc.w / 2 - 6 + i * (loc.w + 12) / 15, 0.05, loc.h * 0.55)
            g.add(tie)
          }
        }
      } else if (loc.type === 'agua') {
        // depósito elevado: tanque com faixas, guarda-corpos, escada,
        // tubo de descida com válvula e casa das bombas
        const tank = new T.Mesh(new T.CylinderGeometry(1.7, 1.7, 2.6, 18), texMat('parede', '#8dbdd6', 8, 2, 0.5))
        tank.position.y = 2.6; tank.castShadow = true; g.add(tank)
        for (const y of [1.55, 2.6, 3.65]) {
          const band = new T.Mesh(new T.CylinderGeometry(1.74, 1.74, 0.16, 18), mat('#2471a3', 0.5))
          band.position.y = y; g.add(band)
        }
        const cap = new T.Mesh(new T.ConeGeometry(1.95, 0.9, 18), texMat('telhas', '#5b8daa', 6, 2))
        cap.position.y = 4.35; cap.castShadow = true; g.add(cap)
        const finial = ball(0.17, '#2471a3'); finial.position.y = 4.95; g.add(finial)
        // guarda-corpos no topo do tanque
        const railRing = new T.Mesh(new T.TorusGeometry(1.82, 0.04, 6, 28), mat('#5d6a72', 0.5))
        railRing.rotation.x = Math.PI / 2; railRing.position.y = 4.35; g.add(railRing)
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2
          const post = box(0.06, 0.55, 0.06, '#5d6a72')
          post.position.set(Math.cos(a) * 1.82, 4.1, Math.sin(a) * 1.82); g.add(post)
        }
        for (const [dx, dz] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]]) {
          const leg = box(0.22, 1.6, 0.22, '#5d6a72')
          leg.position.set(dx, 0.8, dz); g.add(leg)
          const foot = box(0.55, 0.22, 0.55, '#a8a094', 'pedra')
          foot.position.set(dx, 0.11, dz); g.add(foot)
        }
        // escoras cruzadas entre as pernas
        g.add(beam(-1.2, 0.25, 1.2, 1.2, 1.45, 1.2, 0.05, '#7d8a92'))
        g.add(beam(1.2, 0.25, 1.2, -1.2, 1.45, 1.2, 0.05, '#7d8a92'))
        g.add(beam(1.2, 0.25, -1.2, 1.2, 1.45, 1.2, 0.05, '#7d8a92'))
        // escada de acesso ao tanque
        for (const dx of [1.78, 2.18]) {
          const rail = box(0.07, 4.1, 0.07, '#44515c')
          rail.position.set(dx, 2.05, 0.9); g.add(rail)
        }
        for (let i = 0; i < 9; i++) {
          const rung = box(0.47, 0.06, 0.09, '#6b7a84')
          rung.position.set(1.98, 0.45 + i * 0.44, 0.9); g.add(rung)
        }
        // tubo de descida + válvula de volante vermelha
        const pipe = cyl(0.17, 0.17, 2.5, '#3f7ea6', undefined, 10)
        pipe.position.set(0, 1.05, 1.55); g.add(pipe)
        const elbow = ball(0.22, '#3f7ea6'); elbow.position.set(0, 2.3, 1.55); g.add(elbow)
        const pipeIn = cyl(0.15, 0.15, 1.1, '#3f7ea6', undefined, 10)
        pipeIn.rotation.x = Math.PI / 2; pipeIn.position.set(0, 2.3, 1.05); g.add(pipeIn)
        const valve = new T.Mesh(new T.TorusGeometry(0.3, 0.06, 8, 18), mat('#c0392b', 0.5))
        valve.position.set(0, 1.15, 1.86); g.add(valve)
        const valveStem = cyl(0.05, 0.05, 0.3, '#7d8a92', undefined, 6)
        valveStem.rotation.x = Math.PI / 2; valveStem.position.set(0, 1.15, 1.72); g.add(valveStem)
        // casa das bombas ao lado, com porta azul e respiradouro
        const pump = box(1.7, 1.5, 1.5, '#eaf2f8', 'parede'); pump.position.set(-2.15, 0.75, 1.15); g.add(pump)
        const pumpRoof = roofPrism(1.7, 0.6, 1.5, '#2471a3'); pumpRoof.position.set(-2.15, 1.5, 1.15); g.add(pumpRoof)
        const pumpDoor = box(0.65, 1.15, 0.09, '#2471a3', 'madeira'); pumpDoor.position.set(-2.15, 0.58, 1.93); g.add(pumpDoor)
        const sign = symbolSign('💧', 'rgba(36,113,163,0.94)')
        sign.position.set(0, 5.75, 0); g.add(sign)
      } else if (loc.type === 'luz') {
        // posto de transformação: transformador com alhetas de
        // arrefecimento, isoladores de porcelana, cabos, vedação de
        // rede, casinha de comando e sinal de perigo elétrico.
        // Nada de cubo: lê-se como subestação à primeira vista.
        const pad = box(loc.w * 0.98, 0.18, loc.h * 0.98, '#b9b2a2', 'pedra')
        pad.position.y = 0.09; g.add(pad)
        // transformador (tanque com alhetas + tampa + conservador)
        const tx = 0.3, tz = -0.5
        const tankBody = box(2.15, 1.75, 1.55, '#5f7263')
        tankBody.position.set(tx, 1.12, tz); g.add(tankBody)
        for (let i = 0; i < 7; i++) {
          const finF = box(0.13, 1.5, 0.34, '#4e6153')
          finF.position.set(tx - 0.9 + i * 0.3, 1.08, tz + 0.92); g.add(finF)
          const finB = box(0.13, 1.5, 0.34, '#4e6153')
          finB.position.set(tx - 0.9 + i * 0.3, 1.08, tz - 0.92); g.add(finB)
        }
        const lid = box(2.35, 0.16, 1.75, '#46584c'); lid.position.set(tx, 2.07, tz); g.add(lid)
        const conservator = cyl(0.34, 0.34, 1.5, '#5f7263', undefined, 12)
        conservator.rotation.z = Math.PI / 2
        conservator.position.set(tx - 0.2, 2.85, tz - 0.55); g.add(conservator)
        for (const dx of [-0.75, 0.35]) {
          const support = box(0.12, 0.75, 0.12, '#46584c')
          support.position.set(tx + dx, 2.45, tz - 0.55); g.add(support)
        }
        for (const dx of [-0.85, 0.85]) {
          const skid = box(0.3, 0.24, 1.9, '#8a8f96', 'pedra')
          skid.position.set(tx + dx, 0.3, tz); g.add(skid)
        }
        // três isoladores de alta tensão na tampa
        const bushings: [number, number, number][] = []
        for (let i = 0; i < 3; i++) {
          const bx = tx - 0.75 + i * 0.75
          const ins = insulator(0.85)
          ins.position.set(bx, 2.15, tz + 0.35); g.add(ins)
          const tip = ball(0.09, '#c9a227'); tip.position.set(bx, 3.08, tz + 0.35); g.add(tip)
          bushings.push([bx, 3.1, tz + 0.35])
        }
        // poste de saída com travessa, isoladores e cabos para o transformador
        const poleX = loc.w / 2 - 0.75, poleZ = -1.05
        const pole = cyl(0.11, 0.15, 5.6, '#8a8f96', undefined, 8)
        pole.position.set(poleX, 2.8, poleZ); g.add(pole)
        const crossarm = box(2.1, 0.16, 0.16, '#6b7280')
        crossarm.position.set(poleX, 5.25, poleZ); g.add(crossarm)
        const crossarm2 = box(1.5, 0.14, 0.14, '#6b7280')
        crossarm2.position.set(poleX, 4.55, poleZ); g.add(crossarm2)
        for (let i = 0; i < 3; i++) {
          const px = poleX - 0.85 + i * 0.85
          const ins = insulator(0.5)
          ins.position.set(px, 5.33, poleZ); g.add(ins)
          g.add(cable(px, 5.9, poleZ, bushings[i][0], bushings[i][1], bushings[i][2]))
          // cabos a sair da aldeia, a perderem-se ao longe
          g.add(cable(px, 5.9, poleZ, px + 7.5, 5.35, poleZ - 2.6))
        }
        // casinha de comando com telhado, porta, janela acesa e grelhas
        const hutX = -loc.w / 2 + 0.95, hutZ = loc.h / 2 - 0.95
        const hut = box(1.7, 1.9, 1.5, loc.facadeColor ?? '#fdf6e3', 'parede')
        hut.position.set(hutX, 1.13, hutZ); g.add(hut)
        const hutRoof = roofPrism(1.7, 0.7, 1.5, '#b7950b')
        hutRoof.position.set(hutX, 2.08, hutZ); g.add(hutRoof)
        const hutDoor = box(0.68, 1.35, 0.09, '#7d6608', 'madeira')
        hutDoor.position.set(hutX - 0.38, 0.86, hutZ + 0.78); g.add(hutDoor)
        const hutWinMat = new T.MeshStandardMaterial({
          color: '#ffe9a8', roughness: 0.3, emissive: '#ffca6a', emissiveIntensity: 0 })
        windowMats.push(hutWinMat)
        const hutWin = new T.Mesh(new T.BoxGeometry(0.62, 0.62, 0.08), hutWinMat)
        hutWin.position.set(hutX + 0.45, 1.45, hutZ + 0.78); g.add(hutWin)
        for (let i = 0; i < 3; i++) {
          const louvre = box(0.7, 0.09, 0.06, '#8a8f96')
          louvre.position.set(hutX + 0.88, 0.75 + i * 0.24, hutZ + 0.2)
          louvre.rotation.y = Math.PI / 2; g.add(louvre)
        }
        // quadro elétrico exterior com luzinha de estado
        const cabinet = box(0.85, 1.25, 0.45, '#7d8a92')
        cabinet.position.set(0.95, 0.8, loc.h / 2 - 0.75); g.add(cabinet)
        const statusLight = new T.Mesh(new T.SphereGeometry(0.11, 10, 8),
          new T.MeshStandardMaterial({ color: '#b6f2c0', emissive: '#37d95f', emissiveIntensity: 1.4 }))
        statusLight.position.set(0.95, 1.28, loc.h / 2 - 0.5); g.add(statusLight)
        lampLights.push(statusLight)
        addLampHalo(g, statusLight, 2.2)
        // vedação de rede à volta do recinto, com portão
        const fenceMat = new T.MeshStandardMaterial({
          color: '#9aa4ac', roughness: 0.5, transparent: true, opacity: 0.38, side: T.DoubleSide })
        const fx = loc.w / 2 - 0.12, fz = loc.h / 2 - 0.12
        const fenceSide = (w: number, x: number, z: number, rotY: number) => {
          const mesh = new T.Mesh(new T.PlaneGeometry(w, 1.15), fenceMat)
          mesh.position.set(x, 0.75, z); mesh.rotation.y = rotY; g.add(mesh)
          const railTop = box(rotY ? 0.06 : w, 0.06, rotY ? w : 0.06, '#7d8a92')
          railTop.position.set(x, 1.34, z); g.add(railTop)
        }
        fenceSide(loc.w - 0.24, 0, -fz, 0)
        fenceSide(loc.h - 0.24, -fx, 0, Math.PI / 2)
        fenceSide(loc.h - 0.24, fx, 0, Math.PI / 2)
        // frente com abertura para o portão
        fenceSide(loc.w / 2 - 0.75, -(loc.w / 4 + 0.38), fz, 0)
        fenceSide(loc.w / 2 - 0.75, loc.w / 4 + 0.38, fz, 0)
        for (const [px, pz] of [[-fx, -fz], [fx, -fz], [-fx, fz], [fx, fz], [-0.72, fz], [0.72, fz]] as [number, number][]) {
          const post = box(0.1, 1.45, 0.1, '#6b7a84')
          post.position.set(px, 0.72, pz); g.add(post)
        }
        const gate = new T.Mesh(new T.PlaneGeometry(1.35, 1.1), fenceMat)
        gate.position.set(0, 0.72, fz); g.add(gate)
        // sinal de perigo elétrico no portão + símbolo ⚡ bem visível
        const warn = symbolSign('⚡', 'rgba(243,197,23,0.96)')
        warn.position.set(0, 1.95, fz + 0.15); g.add(warn)
        const sign = symbolSign('⚡', 'rgba(183,149,11,0.94)')
        sign.position.set(tx, 4.35, tz); g.add(sign)
      } else {
        // edifício genérico: casas, serviços, igreja, escola…
        const isApartment = loc.housingKind === 'apartamentos'
        const floors = isApartment ? (loc.floors ?? 4) : loc.type === 'igreja' ? 2 : 1
        const bw = Math.max(2.2, loc.w * 0.82)
        const bd = Math.max(2.0, loc.h * 0.82)
        const bh = isApartment ? floors * 1.55 : loc.type === 'igreja' ? 4.4 : loc.type === 'junta' ? 3.7 : 2.5 + hash01(loc.x * 3 + loc.y) * 0.7
        const facade = loc.facadeColor ?? (loc.type === 'igreja' ? '#f6f1e4' : '#f3e9d4')
        const bodyMesh = box(bw, bh, bd, facade, 'parede')
        bodyMesh.position.y = bh / 2
        bodyMesh.userData.locationId = loc.id
        g.add(bodyMesh)
        pickables.push(bodyMesh)
        // plinto de pedra, cunhais e cornija: o corpo deixa de ser um cubo liso
        const plinth = box(bw + 0.22, 0.5, bd + 0.22, '#a89c88', 'pedra')
        plinth.position.y = 0.25; g.add(plinth)
        const cornice = box(bw + 0.3, 0.2, bd + 0.3, '#f6f1e4', 'pedra')
        cornice.position.y = bh - 0.1; g.add(cornice)
        for (const sx of [-1, 1]) {
          const quoin = box(0.34, bh - 0.4, 0.34, '#efe6d2', 'pedra')
          quoin.position.set(sx * (bw / 2 - 0.05), bh / 2, bd / 2 - 0.05); g.add(quoin)
        }
        if (isApartment) {
          for (let r = 1; r < floors; r++) {
            const band = box(bw + 0.14, 0.14, bd + 0.14, '#e2d6bc', 'pedra')
            band.position.y = r * 1.55; g.add(band)
          }
        }
        const roofColor = loc.accentColor ?? (loc.type === 'igreja' ? '#8a4a3a' : '#b0552f')
        if (isApartment) {
          const slab = box(bw + 0.4, 0.28, bd + 0.4, '#a89c88', 'pedra')
          slab.position.y = bh + 0.14; g.add(slab)
          const parapet = box(bw + 0.44, 0.34, 0.18, '#c9bda2', 'pedra')
          parapet.position.set(0, bh + 0.42, bd / 2 + 0.13); g.add(parapet)
          const roofTank = cyl(0.55, 0.55, 0.95, '#8dbdd6', 'parede', 12)
          roofTank.position.set(-bw / 2 + 1.0, bh + 0.75, -bd / 2 + 1.0); g.add(roofTank)
          const antenna = cyl(0.03, 0.03, 1.9, '#44515c', undefined, 6)
          antenna.position.set(bw / 2 - 0.9, bh + 1.2, -bd / 2 + 0.9); g.add(antenna)
          for (let i = 0; i < 3; i++) {
            const bar = box(0.85 - i * 0.18, 0.045, 0.045, '#44515c')
            bar.position.set(bw / 2 - 0.9, bh + 1.65 + i * 0.3, -bd / 2 + 0.9); g.add(bar)
          }
        } else {
          const roofH = loc.type === 'igreja' ? 1.7 : 1.25
          const roof = roofPrism(bw, roofH, bd, roofColor)
          roof.position.y = bh
          roof.userData.locationId = loc.id
          g.add(roof)
          pickables.push(roof)
          const ridge = cyl(0.13, 0.13, bw + 0.55, roofColor, 'telhas', 8)
          ridge.rotation.z = Math.PI / 2
          ridge.position.y = bh + roofH + 0.02; g.add(ridge)
          if (['casa', 'cafe', 'padaria'].includes(loc.type)) {
            const chimH = loc.type === 'padaria' ? 1.5 : 1.05
            const chim = chimney(chimH)
            chim.position.set(bw / 2 - 0.85, bh + roofH * 0.42, 0)
            g.add(chim)
            smokeEmitters.push({
              x: cx + bw / 2 - 0.85,
              y: bh + roofH * 0.42 + chimH + 0.62,
              z: cz,
              strength: loc.type === 'padaria' ? 1.5 : loc.type === 'cafe' ? 1.1 : 0.8,
            })
          }
        }
        if (loc.type === 'igreja') {
          const tower = box(1.5, 7.2, 1.5, '#f6f1e4', 'parede')
          tower.position.set(bw / 2 - 0.4, 3.6, 0)
          tower.userData.locationId = loc.id
          g.add(tower); pickables.push(tower)
          const spire = new T.Mesh(new T.ConeGeometry(1.25, 2.4, 4), texMat('telhas', '#9a5542', 5, 3))
          spire.position.set(bw / 2 - 0.4, 8.4, 0)
          spire.rotation.y = Math.PI / 4
          spire.castShadow = true
          g.add(spire)
          const crossV = box(0.09, 0.95, 0.09, '#e8c85a')
          crossV.position.set(bw / 2 - 0.4, 10.0, 0); g.add(crossV)
          const crossH = box(0.6, 0.09, 0.09, '#e8c85a')
          crossH.position.set(bw / 2 - 0.4, 10.1, 0); g.add(crossH)
          // abertura do sino na torre, com o sino lá dentro
          const bellOpening = box(0.85, 1.5, 0.1, '#3a3230')
          bellOpening.position.set(bw / 2 - 0.4, 6.1, 0.78); g.add(bellOpening)
          const bell = new T.Mesh(new T.ConeGeometry(0.34, 0.62, 12), mat('#c9a227', 0.35))
          bell.position.set(bw / 2 - 0.4, 6.05, 0.86); bell.castShadow = true; g.add(bell)
          const towerClock = cyl(0.42, 0.42, 0.1, '#fbf6ea', undefined, 18)
          towerClock.rotation.x = Math.PI / 2
          towerClock.position.set(bw / 2 - 0.4, 4.7, 0.8); g.add(towerClock)
          // rosácea na fachada + contrafortes laterais
          const rose = cyl(0.62, 0.62, 0.1, '#7fb2d9', undefined, 20)
          rose.rotation.x = Math.PI / 2
          rose.position.set(-bw / 4, bh - 1.15, bd / 2 + 0.04); g.add(rose)
          const roseRing = new T.Mesh(new T.TorusGeometry(0.62, 0.09, 8, 24), mat('#e8e0cc', 0.8))
          roseRing.position.set(-bw / 4, bh - 1.15, bd / 2 + 0.1); g.add(roseRing)
          for (const sx of [-1, 1]) {
            const buttress = box(0.55, 2.6, 0.8, '#e8e0cc', 'pedra')
            buttress.position.set(sx * (bw / 2 + 0.12), 1.3, bd / 2 - 0.7); g.add(buttress)
          }
        }
        // porta com moldura, degrau e puxador; janelas com caixilho,
        // peitoril, portadas (casas) e floreiras — acendem à noite
        const accent = loc.accentColor ?? '#2b6cb0'
        const doorX = clampN(gx(loc.doorX) - cx, -bw / 2 + 0.6, bw / 2 - 0.6)
        const doorFrame = box(1.0, 1.68, 0.09, '#f6f1e4', 'pedra')
        doorFrame.position.set(doorX, 0.84, bd / 2 + 0.02); g.add(doorFrame)
        const door = box(0.78, 1.5, 0.11, loc.type === 'casa' ? accent : '#7d5636', 'madeira')
        door.position.set(doorX, 0.76, bd / 2 + 0.05); g.add(door)
        const knob = ball(0.07, '#e8c85a')
        knob.position.set(doorX + 0.26, 0.78, bd / 2 + 0.15); g.add(knob)
        const step = box(1.25, 0.16, 0.55, '#c9bda2', 'pedra')
        step.position.set(doorX, 0.08, bd / 2 + 0.3); g.add(step)
        if (loc.type === 'igreja') {
          const archTop = cyl(0.5, 0.5, 0.12, '#7d5636', 'madeira', 14)
          archTop.rotation.x = Math.PI / 2
          archTop.position.set(doorX, 1.52, bd / 2 + 0.05); g.add(archTop)
        }
        const winMat = new T.MeshStandardMaterial({
          color: '#9fc6d8', roughness: 0.3, emissive: '#ffca6a', emissiveIntensity: 0,
        })
        windowMats.push(winMat)
        const cols = Math.max(2, Math.floor(bw / 1.5))
        const rows = isApartment ? floors : loc.type === 'escola' || loc.type === 'junta' ? 2 : 1
        for (let r = 0; r < rows; r++) {
          for (let cIdx = 0; cIdx < cols; cIdx++) {
            const wx = -bw / 2 + (cIdx + 0.5) * (bw / cols)
            if (r === 0 && Math.abs(wx - doorX) < 0.85) continue
            const wy = isApartment ? 0.95 + r * 1.55
              : rows === 2 ? 1.25 + r * 1.35 : bh * 0.58
            const frame = box(0.78, 0.96, 0.07, '#f6f1e4')
            frame.position.set(wx, wy, bd / 2 + 0.02); g.add(frame)
            const win = new T.Mesh(new T.BoxGeometry(0.62, 0.8, 0.09), winMat)
            win.position.set(wx, wy, bd / 2 + 0.04); g.add(win)
            const mullionV = box(0.06, 0.8, 0.03, '#f6f1e4')
            mullionV.position.set(wx, wy, bd / 2 + 0.1); g.add(mullionV)
            const mullionH = box(0.62, 0.06, 0.03, '#f6f1e4')
            mullionH.position.set(wx, wy, bd / 2 + 0.1); g.add(mullionH)
            const sill = box(0.92, 0.1, 0.2, '#e8e0cc', 'pedra')
            sill.position.set(wx, wy - 0.53, bd / 2 + 0.08); g.add(sill)
            if (loc.type === 'casa' && !isApartment) {
              for (const sx of [-1, 1]) {
                const shutter = box(0.34, 0.92, 0.06, accent, 'madeira')
                shutter.position.set(wx + sx * 0.58, wy, bd / 2 + 0.05); g.add(shutter)
              }
              const flowerBox = box(0.85, 0.22, 0.26, '#8a6544', 'madeira')
              flowerBox.position.set(wx, wy - 0.68, bd / 2 + 0.16); g.add(flowerBox)
              for (let f = 0; f < 3; f++) {
                const flower = ball(0.13, ['#e05a47', '#e87aa0', '#e0a938'][(f + cIdx) % 3], 'folha')
                flower.position.set(wx - 0.26 + f * 0.26, wy - 0.5, bd / 2 + 0.16); g.add(flower)
              }
            }
            if (isApartment && r > 0) {
              const balcony = box(1.1, 0.1, 0.55, '#d6c8b0', 'pedra')
              balcony.position.set(wx, wy - 0.58, bd / 2 + 0.3); g.add(balcony)
              const rail = box(1.1, 0.42, 0.05, '#7d8a92')
              rail.position.set(wx, wy - 0.32, bd / 2 + 0.56); g.add(rail)
              if ((cIdx + r) % 2 === 0) {
                const ac = box(0.55, 0.45, 0.3, '#d8dde2')
                ac.position.set(wx + 0.75, wy - 0.15, bd / 2 + 0.18); g.add(ac)
              }
            }
          }
        }
        // janelas laterais, para o edifício ter profundidade ao rodar
        if (!isApartment) {
          for (const wz of [-bd / 4, bd / 4]) {
            const sideWin = new T.Mesh(new T.BoxGeometry(0.08, 0.75, 0.6), winMat)
            sideWin.position.set(bw / 2 + 0.03, bh * 0.58, wz); g.add(sideWin)
            const sideFrame = box(0.06, 0.9, 0.75, '#f6f1e4')
            sideFrame.position.set(bw / 2 + 0.01, bh * 0.58, wz); g.add(sideFrame)
          }
        }
        // letreiro do serviço + símbolo reconhecível de longe
        const SERVICE_SYMBOL: Record<string, [string, string]> = {
          cafe: ['☕', 'rgba(138,90,43,0.94)'],
          padaria: ['🥐', 'rgba(201,138,46,0.94)'],
          mercado: ['🧺', 'rgba(47,125,79,0.94)'],
          escola: ['🎒', 'rgba(43,108,176,0.94)'],
          centro_saude: ['✚', 'rgba(192,57,43,0.96)'],
          oficina_grafica: ['🖨️', 'rgba(90,74,138,0.94)'],
          quinta: ['🌾', 'rgba(63,125,58,0.94)'],
          pecuaria: ['🐄', 'rgba(140,90,50,0.94)'],
          igreja: ['⛪', 'rgba(138,74,58,0.94)'],
          junta: ['🏛️', 'rgba(46,94,78,0.96)'],
        }
        if (svc || loc.type === 'junta') {
          const sign = box(Math.min(bw * 0.8, 3.4), 0.55, 0.12, loc.type === 'junta' ? '#2e5e4e' : open ? '#2f7d4f' : '#8a4a42')
          sign.position.set(0, bh - 0.38, bd / 2 + 0.12)
          g.add(sign)
          const sym = SERVICE_SYMBOL[loc.type]
          if (sym) {
            const badge = symbolSign(sym[0], sym[1])
            badge.position.set(-Math.min(bw * 0.8, 3.4) / 2 - 0.55, bh - 0.38, bd / 2 + 0.35)
            g.add(badge)
          }
        }
        // 🎄 Junta de Natal: grinalda de luzes quentes na fachada
        // (as janelas já acendem à noite via windowMats).
        if (loc.type === 'junta' && isChristmasSeason()) {
          g.add(cable(-bw / 2 + 0.3, bh - 0.78, bd / 2 + 0.24, bw / 2 - 0.3, bh - 0.78, bd / 2 + 0.24))
          for (let i = 0; i < 9; i++) {
            const u = i / 8
            const color = CHRISTMAS_LIGHT_COLORS[i % CHRISTMAS_LIGHT_COLORS.length]
            const bulb = new T.Mesh(new T.SphereGeometry(0.12, 10, 8),
              new T.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1 }))
            bulb.position.set(
              -bw / 2 + 0.3 + (bw - 0.6) * u,
              bh - 0.78 - Math.sin(u * Math.PI) * 0.5 - 0.16,
              bd / 2 + 0.24)
            g.add(bulb)
          }
        }
        // ---- identidade de cada serviço / casa, à porta
        const front = bd / 2
        if (loc.type === 'cafe' || loc.type === 'padaria' || loc.type === 'mercado'
          || loc.type === 'oficina_grafica') {
          const awn = awning(Math.min(bw * 0.85, 4.2),
            loc.type === 'cafe' ? '#2f7d4f' : loc.type === 'padaria' ? '#c98a2e'
              : loc.type === 'mercado' ? '#b84a38' : '#5a4a8a')
          awn.position.set(0, 2.15, front + 0.55); g.add(awn)
        }
        if (loc.type === 'cafe') {
          for (const dx of [-bw / 2 + 0.9, bw / 2 - 0.9]) {
            const table = cyl(0.52, 0.52, 0.08, '#f6f1e4', undefined, 14)
            table.position.set(dx, 0.78, front + 1.05); g.add(table)
            const leg = cyl(0.05, 0.05, 0.75, '#44515c', undefined, 6)
            leg.position.set(dx, 0.38, front + 1.05); g.add(leg)
            const umb = new T.Mesh(new T.ConeGeometry(1.0, 0.5, 9), mat('#2f7d4f'))
            umb.position.set(dx, 2.05, front + 1.05); umb.castShadow = true; g.add(umb)
            const pole = cyl(0.04, 0.04, 1.9, '#8a6544', 'madeira', 6)
            pole.position.set(dx, 1.15, front + 1.05); g.add(pole)
            for (const sx of [-0.85, 0.85]) {
              const chair = box(0.42, 0.5, 0.42, '#a06a3e', 'madeira')
              chair.position.set(dx + sx, 0.32, front + 1.05); g.add(chair)
            }
          }
        } else if (loc.type === 'padaria') {
          // montra larga com pães + sacos de farinha
          const display = new T.Mesh(new T.BoxGeometry(Math.min(bw * 0.55, 2.6), 1.0, 0.1), winMat)
          display.position.set(bw / 5, 1.15, front + 0.06); g.add(display)
          for (let i = 0; i < 4; i++) {
            const loaf = ball(0.17, '#d9a45b')
            loaf.scale.set(1.5, 0.75, 0.9)
            loaf.position.set(bw / 5 - 0.85 + i * 0.57, 0.95, front + 0.18); g.add(loaf)
          }
          for (let i = 0; i < 3; i++) {
            const sack = ball(0.36, '#e8ddc8', 'parede')
            sack.scale.set(1, 0.82, 0.85)
            sack.position.set(-bw / 2 + 0.55 + (i % 2) * 0.65, 0.3 + Math.floor(i / 2) * 0.5, front + 0.55)
            g.add(sack)
          }
        } else if (loc.type === 'mercado') {
          const goods: [number, number, string][] = [
            [-bw / 2 + 0.6, 0.4, '#e05a47'], [-bw / 2 + 1.45, 0.4, '#7fb069'],
            [bw / 2 - 0.6, 0.4, '#e0a938'], [bw / 2 - 1.45, 0.4, '#e87aa0']]
          for (const [gx2, gy, color] of goods) {
            const c = crate(0.78); c.position.set(gx2, gy, front + 0.65); g.add(c)
            const produce = ball(0.34, color, 'folha')
            produce.scale.y = 0.55; produce.position.set(gx2, gy + 0.45, front + 0.65); g.add(produce)
          }
          const b = barrel(); b.position.set(bw / 2 - 0.45, 0, front + 1.45); g.add(b)
        } else if (loc.type === 'escola') {
          const flagPole = cyl(0.045, 0.06, 4.4, '#d8dde2', undefined, 8)
          flagPole.position.set(-bw / 2 + 0.4, 2.2, front + 1.3); g.add(flagPole)
          const flag = box(1.15, 0.72, 0.05, '#2b6cb0')
          flag.position.set(-bw / 2 + 1.0, 3.95, front + 1.3); g.add(flag)
          // vedação baixa + baloiço no recreio
          for (let i = 0; i <= 6; i++) {
            const post = box(0.09, 0.8, 0.09, '#e8c85a', 'madeira')
            post.position.set(-bw / 2 + i * bw / 6, 0.4, front + 1.75); g.add(post)
          }
          const fenceRail = box(bw, 0.08, 0.08, '#e8c85a', 'madeira')
          fenceRail.position.set(0, 0.72, front + 1.75); g.add(fenceRail)
          const swingX = bw / 2 - 1.15, swingZ = front + 1.15
          g.add(beam(swingX - 0.85, 0, swingZ, swingX - 0.55, 1.9, swingZ, 0.05, '#b84a38'))
          g.add(beam(swingX - 0.25, 0, swingZ, swingX - 0.55, 1.9, swingZ, 0.05, '#b84a38'))
          g.add(beam(swingX + 0.25, 0, swingZ, swingX + 0.55, 1.9, swingZ, 0.05, '#b84a38'))
          g.add(beam(swingX + 0.85, 0, swingZ, swingX + 0.55, 1.9, swingZ, 0.05, '#b84a38'))
          const swingBar = cyl(0.045, 0.045, 1.25, '#44515c', undefined, 6)
          swingBar.rotation.z = Math.PI / 2
          swingBar.position.set(swingX, 1.9, swingZ); g.add(swingBar)
          for (const dx of [-0.3, 0.3]) {
            const chain = cyl(0.02, 0.02, 1.05, '#44515c', undefined, 5)
            chain.position.set(swingX + dx, 1.35, swingZ); g.add(chain)
          }
          const seat = box(0.75, 0.08, 0.34, '#a06a3e', 'madeira')
          seat.position.set(swingX, 0.8, swingZ); g.add(seat)
        } else if (loc.type === 'centro_saude') {
          // cruz vermelha grande + rampa + ambulância estacionada
          const crossV = box(0.34, 1.15, 0.1, '#c0392b')
          crossV.position.set(bw / 2 - 0.85, bh - 1.05, front + 0.1); g.add(crossV)
          const crossH = box(1.15, 0.34, 0.1, '#c0392b')
          crossH.position.set(bw / 2 - 0.85, bh - 1.05, front + 0.1); g.add(crossH)
          const ramp = box(1.5, 0.12, 1.7, '#c9bda2', 'pedra')
          ramp.position.set(doorX, 0.14, front + 1.05); ramp.rotation.x = 0.1; g.add(ramp)
          const ambX = bw / 2 + 0.4, ambZ = front + 0.9
          const ambBody = box(2.5, 1.25, 1.15, '#fbfbf8', 'parede')
          ambBody.position.set(ambX, 0.95, ambZ); g.add(ambBody)
          const ambCab = box(0.85, 0.85, 1.1, '#e8f0f4', 'parede')
          ambCab.position.set(ambX + 1.65, 0.75, ambZ); g.add(ambCab)
          const ambStripe = box(2.55, 0.3, 1.2, '#c0392b')
          ambStripe.position.set(ambX, 0.82, ambZ); g.add(ambStripe)
          const ambCrossV = box(0.16, 0.55, 0.06, '#c0392b')
          ambCrossV.position.set(ambX - 0.5, 1.25, ambZ + 0.6); g.add(ambCrossV)
          const ambCrossH = box(0.55, 0.16, 0.06, '#c0392b')
          ambCrossH.position.set(ambX - 0.5, 1.25, ambZ + 0.6); g.add(ambCrossH)
          const beacon = ball(0.13, '#3a7bd5')
          beacon.position.set(ambX + 0.7, 1.72, ambZ); g.add(beacon)
          for (const [dx, dz] of [[-0.85, 0.58], [0.85, 0.58], [1.65, 0.58], [-0.85, -0.58], [0.85, -0.58], [1.65, -0.58]] as [number, number][]) {
            const wheel = cyl(0.3, 0.3, 0.16, '#2e3438', undefined, 12)
            wheel.rotation.x = Math.PI / 2
            wheel.position.set(ambX + dx, 0.3, ambZ + dz); g.add(wheel)
          }
        } else if (loc.type === 'oficina_grafica') {
          // montra com cartazes coloridos + rolos de papel
          const display = new T.Mesh(new T.BoxGeometry(Math.min(bw * 0.6, 2.9), 1.25, 0.1), winMat)
          display.position.set(bw / 6, 1.25, front + 0.06); g.add(display)
          const posterColors = ['#e05a47', '#2563a6', '#e0a938', '#2f7d4f']
          for (let i = 0; i < 4; i++) {
            const poster = box(0.58, 0.85, 0.04, posterColors[i])
            poster.position.set(bw / 6 - 1.05 + i * 0.7, 1.25, front + 0.14)
            poster.rotation.z = (hash01(i * 7 + loc.x) - 0.5) * 0.08
            g.add(poster)
          }
          for (let i = 0; i < 3; i++) {
            const roll = cyl(0.22, 0.22, 1.5, '#fbf6ea', 'parede', 12)
            roll.position.set(-bw / 2 + 0.5 + i * 0.5, 0.75, front + 0.55)
            roll.rotation.z = 0.1 - i * 0.08; g.add(roll)
          }
          const billboard = box(1.7, 1.1, 0.09, '#e87aa0')
          billboard.position.set(bw / 2 + 0.5, 1.75, front + 0.8)
          billboard.rotation.y = -0.35; g.add(billboard)
          for (const dx of [-0.6, 0.6]) {
            const post = box(0.11, 1.3, 0.11, '#5d4a38', 'madeira')
            post.position.set(bw / 2 + 0.5 + dx * Math.cos(0.35), 0.65, front + 0.8 - dx * Math.sin(0.35))
            g.add(post)
          }
        } else if (loc.type === 'casa' && !isApartment) {
          // jardim da frente: sebe, flores e caminho de pedras até à porta
          for (const sx of [-1, 1]) {
            const hedge = box(bw / 2 - 0.75, 0.55, 0.5, '#639550', 'folha')
            hedge.position.set(sx * (bw / 4 + 0.38), 0.3, front + 0.85); g.add(hedge)
            for (let f = 0; f < 3; f++) {
              const flower = ball(0.13, ['#e05a47', '#e0a938', '#e87aa0'][(f + (sx > 0 ? 1 : 0)) % 3])
              flower.position.set(sx * (bw / 4 + 0.38) - bw / 6 + f * bw / 6, 0.62, front + 0.85)
              g.add(flower)
            }
          }
          for (let i = 0; i < 3; i++) {
            const stone = cyl(0.34, 0.38, 0.09, '#d8cdb6', 'pedra', 9)
            stone.position.set(doorX, 0.05, front + 0.75 + i * 0.62); g.add(stone)
          }
          // alpendre sobre a porta em metade das casas
          if (hash01(loc.x * 5 + loc.y * 3) > 0.45) {
            const porchRoof = roofPrism(1.7, 0.55, 1.1, roofColor)
            porchRoof.position.set(doorX, 1.95, front + 0.5); g.add(porchRoof)
            for (const sx of [-0.72, 0.72]) {
              const post = box(0.13, 1.95, 0.13, '#f6f1e4', 'madeira')
              post.position.set(doorX + sx, 0.98, front + 0.95); g.add(post)
            }
          }
        } else if (isApartment) {
          // entrada comum com pala, caixas de correio e varandas com plantas
          const canopy = box(2.0, 0.14, 1.0, '#a89c88', 'pedra')
          canopy.position.set(doorX, 2.05, front + 0.5); canopy.rotation.x = 0.12; g.add(canopy)
          for (let i = 0; i < 4; i++) {
            const mailbox = box(0.34, 0.42, 0.14, ['#b84a38', '#2563a6', '#2f7d4f', '#c98a2e'][i])
            mailbox.position.set(doorX + 1.0 + (i % 2) * 0.42, 0.95 + Math.floor(i / 2) * 0.5, front + 0.1)
            g.add(mailbox)
          }
          const hedge = box(bw * 0.7, 0.5, 0.45, '#639550', 'folha')
          hedge.position.set(-bw / 8, 0.28, front + 0.95); g.add(hedge)
        }
      }

      // etiqueta HTML/DOM nítida projetada 3D -> 2D (sem sprites brancos desfocados)
      const showLabel = loc.type !== 'casa' || loc.housingKind === 'apartamentos'
      if (showLabel) {
        const labelY = loc.type === 'igreja' ? 7.6
          : loc.type === 'agua' || loc.type === 'luz' ? 6.2
            : loc.type === 'praca' ? 4.8
              : loc.type === 'junta' ? 5.4
                : loc.type === 'estacao_comboio' ? 4.6
                  : loc.housingKind === 'apartamentos' ? (loc.floors ?? 4) * 1.55 + 1.5
                    : loc.type === 'horta' ? 2.6
                      : loc.type === 'quinta' || loc.type === 'pecuaria' ? 3.3
                        : ['cais', 'pesca', 'praia', 'cemiterio', 'paragem_autocarro'].includes(loc.type) ? 3.6
                          : 4.3
        poiAnchors.push({
          id: loc.id,
          name: loc.name,
          icon: poiIconFor(loc.type, loc.id),
          open,
          pos: new T.Vector3(cx, labelY, cz),
        })
      }
      // candeeiro junto à porta
      if (loc.type !== 'praia' && loc.type !== 'pesca' && loc.type !== 'horta' && loc.type !== 'quinta' && loc.type !== 'pecuaria') {
        const pole = box(0.09, 2.3, 0.09, '#44515c')
        pole.position.set(loc.w / 2 + 0.4, 1.15, loc.h / 2 + 0.3)
        g.add(pole)
        const bulb = new T.Mesh(new T.SphereGeometry(0.2, 10, 8),
          new T.MeshStandardMaterial({ color: '#fff3cf', emissive: '#ffca6a', emissiveIntensity: 0 }))
        bulb.position.set(loc.w / 2 + 0.4, 2.42, loc.h / 2 + 0.3)
        g.add(bulb)
        lampLights.push(bulb)
        addLampHalo(g, bulb, 4.2)
      }
      g.traverse((o) => { if (!o.userData.locationId) o.userData.locationId = loc.id })
      buildingGroup.add(g)
    }
    syncPoiDom()
    rebuildSmoke()
    scene.add(buildingGroup)
  }

  // ---- pessoas
  const agents = new Map<string, Agent>()
  const makePerson = (
    name: string, shirt: string, pants: string, skin: string, hair: string, scale: number,
    gender: 'F' | 'M' = 'M',
  ): Agent => {
    const group = new T.Group()
    const body = new T.Group()
    group.add(body)
    const isFemale = gender === 'F'
    const legGeo = new T.BoxGeometry(isFemale ? 0.17 : 0.2, 0.62, isFemale ? 0.19 : 0.22)
    legGeo.translate(0, -0.31, 0)
    const legL = new T.Mesh(legGeo, mat(isFemale ? skin : pants)); legL.position.set(isFemale ? -0.12 : -0.14, 0.62, 0); legL.castShadow = true
    const legR = new T.Mesh(legGeo.clone(), mat(isFemale ? skin : pants)); legR.position.set(isFemale ? 0.12 : 0.14, 0.62, 0); legR.castShadow = true
    const torso = box(isFemale ? 0.48 : 0.6, 0.72, isFemale ? 0.3 : 0.34, shirt); torso.position.y = 0.98
    const armGeo = new T.BoxGeometry(isFemale ? 0.14 : 0.16, 0.56, isFemale ? 0.15 : 0.18)
    armGeo.translate(0, -0.25, 0)
    const armOffsetX = isFemale ? 0.33 : 0.39
    const armL = new T.Mesh(armGeo, mat(shirt)); armL.position.set(-armOffsetX, 1.28, 0); armL.rotation.z = 0.08; armL.castShadow = true
    const armR = new T.Mesh(armGeo.clone(), mat(shirt)); armR.position.set(armOffsetX, 1.28, 0); armR.rotation.z = -0.08; armR.castShadow = true
    const head = new T.Mesh(new T.SphereGeometry(0.29, 14, 12), mat(skin, 0.7))
    head.position.y = 1.68; head.castShadow = true
    const hairCap = new T.Mesh(new T.SphereGeometry(0.31, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), mat(hair, 0.92))
    hairCap.position.y = 1.71
    body.add(legL, legR, torso, armL, armR, head, hairCap)
    if (isFemale) {
      // Saia/vestido trapezoidal + cabelo comprido com carrapito atrás (distinção clara em 3/4)
      const skirt = new T.Mesh(new T.CylinderGeometry(0.23, 0.37, 0.46, 10), mat(pants, 0.9))
      skirt.position.y = 0.58
      skirt.castShadow = true
      const backHair = new T.Mesh(new T.BoxGeometry(0.46, 0.36, 0.16), mat(hair, 0.92))
      backHair.position.set(0, 1.54, -0.2)
      const bun = new T.Mesh(new T.SphereGeometry(0.14, 10, 8), mat(hair, 0.92))
      bun.position.set(0, 1.74, -0.3)
      body.add(skirt, backHair, bun)
    }
    body.scale.setScalar(scale)
    const label = textSprite(T, name, { size: 30 })
    label.position.y = 2.45 * scale
    label.scale.multiplyScalar(0.8)
    group.add(label)
    const ring = new T.Mesh(new T.RingGeometry(0.5, 0.68, 24),
      new T.MeshBasicMaterial({ color: '#f2b705', side: T.DoubleSide, transparent: true, opacity: 0.95 }))
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 0.05
    ring.visible = false
    group.add(ring)
    scene.add(group)
    return {
      group, legL, legR, armL, armR, body, locId: '', route: [],
      anchor: { x: 0, z: 0 }, wander: null, wanderAt: 0, // passeia já no 1.º frame
      phase: Math.random() * Math.PI * 2, speed: 2.25 + Math.random() * 0.75, moving: false, sleeping: false, inside: false, label, ring,
    }
  }

  const syncAgents = (world: WorldState, now: number) => {
    const groups = new Map<string, string[]>()
    const add = (locId: string, id: string) => {
      const g = groups.get(locId) ?? []; g.push(id); groups.set(locId, g)
    }
    for (const r of world.residents) if (r.alive && !r.emigrated) add(r.locationId, r.id)
    for (const v of world.visitors ?? []) add(v.locationId, v.id)
    for (const g of groups.values()) g.sort()
    const anchorOf = (locId: string, id: string) => {
      const loc = world.locations.find((l) => l.id === locId)
      if (!loc) return { x: gx(MW / 2), z: gz(MH / 2) }
      const group = groups.get(locId) ?? [id]
      const slot = Math.max(0, group.indexOf(id))
      // Edifício fechado: o destino é a porta, onde a pessoa entra e some;
      // ao ar livre, a âncora de aglomerado do costume.
      const pt = isIndoorBuilding(loc)
        ? doorPointForLocation(loc, slot, group.length, TILE)
        : anchorForLocation(loc, slot, group.length, TILE)
      return { x: gx(pt.x / TILE), z: gz(pt.y / TILE) }
    }
    const presidentId = juntaPresidentIdOf(world)
    const seen = new Set<string>()
    const place = (
      id: string, locId: string, create: () => Agent, sleeping: boolean,
    ) => {
      seen.add(id)
      let agent = agents.get(id)
      const anchor = anchorOf(locId, id)
      if (!agent) {
        agent = create()
        agent.group.position.set(anchor.x, 0, anchor.z)
        agent.locId = locId
        agent.anchor = anchor
        agents.set(id, agent)
      }
      agent.anchor = anchor
      agent.sleeping = sleeping
      agent.inside = isIndoorBuilding(world.locations.find((l) => l.id === locId))
      if (agent.locId !== locId) {
        const path = findPath(world.locations, world.edges, agent.locId, locId)
        agent.route = path.map((p) => ({ x: gx(p.x), z: gz(p.y) }))
        agent.route.push(anchor)
        agent.locId = locId
        agent.wander = null
      } else if (agent.inside && agent.route.length > 0) {
        // slot da porta mudou a meio do caminho: fechar na porta atual
        agent.route[agent.route.length - 1] = anchor
      } else if (agent.inside) {
        // Já dentro: fica na porta, escondido — sem passear cá fora nem
        // sair só porque o slot mudou com gente a entrar/sair.
        agent.wander = null
        agent.group.position.set(anchor.x, 0, anchor.z)
      } else if (agent.route.length === 0 && !agent.wander
        && Math.hypot(anchor.x - agent.group.position.x, anchor.z - agent.group.position.z) > 2.2) {
        agent.route = [anchor]
      }
      void now
      void presidentId
    }
    const night = world.clock.hour >= 23 || world.clock.hour < 6
    for (const r of world.residents) {
      if (!r.alive || r.emigrated) continue
      const sleeping = night && r.locationId === r.homeId
      place(r.id, r.locationId, () => makePerson(
        `${r.id === presidentId ? '🏛️ ' : ''}${r.firstName}`,
        r.appearance?.shirtColor ?? '#3a7ca5', r.appearance?.pantsColor ?? '#44515c',
        r.appearance?.skinTone ?? '#e8b48c', r.appearance?.hairColor ?? '#4a3220',
        r.age < 13 ? 0.82 : r.age < 18 ? 1.02 : 1.22,
        r.gender,
      ), sleeping)
      const agent = agents.get(r.id)!
      agent.group.traverse((o) => { o.userData.residentId = r.id })
    }
    for (const v of world.visitors ?? []) {
      place(v.id, v.locationId, () => makePerson(
        `🧳 ${v.firstName}`, '#c96a2e', '#5d4a72', '#e8b48c', '#2e2018', 1.22,
        v.gender === 'F' ? 'F' : 'M',
      ), false)
      const agent = agents.get(v.id)!
      agent.group.traverse((o) => { o.userData.residentId = v.id })
    }
    for (const [id, agent] of agents) {
      if (!seen.has(id)) {
        scene.remove(agent.group)
        disposeGroup(T, agent.group)
        agents.delete(id)
      }
    }
  }

  // ---- animais
  const animals = new Map<string, AnimalRig>()
  const makeAnimal = (kind: string): AnimalRig => {
    const g = new T.Group()
    if (kind === 'galinha') {
      const featherMat = mat('#f7f1e3')
      const wingMat = mat('#e6dcc4')
      const yellowMat = mat('#e0a938')
      const redMat = mat('#d64541')
      const body = new T.Mesh(new T.SphereGeometry(0.3, 12, 10), featherMat)
      body.scale.set(1.22, 0.92, 0.88)
      body.position.set(0, 0.34, 0)
      body.castShadow = true
      g.add(body)
      for (const dz of [-0.23, 0.23]) {
        const wing = new T.Mesh(new T.SphereGeometry(0.16, 10, 8), wingMat)
        wing.scale.set(1.25, 0.72, 0.3)
        wing.position.set(-0.02, 0.34, dz)
        wing.castShadow = true
        g.add(wing)
      }
      const head = new T.Mesh(new T.SphereGeometry(0.15, 12, 10), featherMat)
      head.position.set(0.28, 0.56, 0)
      head.castShadow = true
      g.add(head)
      // Crista, barbilhão, bico e olhos ligados à cabeça para mexerem ao debicar.
      const comb = new T.Mesh(new T.SphereGeometry(0.065, 8, 6), redMat)
      comb.scale.set(1.5, 0.9, 0.45)
      comb.position.set(-0.01, 0.15, 0)
      head.add(comb)
      const wattle = new T.Mesh(new T.SphereGeometry(0.036, 8, 6), mat('#c93834'))
      wattle.position.set(0.12, -0.07, 0)
      head.add(wattle)
      const beak = new T.Mesh(new T.ConeGeometry(0.048, 0.14, 8), yellowMat)
      beak.rotation.z = -Math.PI / 2
      beak.position.set(0.19, -0.01, 0)
      head.add(beak)
      const eyeMat = mat('#1f2933')
      for (const dz of [-0.075, 0.075]) {
        const eye = new T.Mesh(new T.SphereGeometry(0.022, 6, 6), eyeMat)
        eye.position.set(0.11, 0.04, dz)
        head.add(eye)
      }
      const legs: THREE.Mesh[] = []
      for (const dz of [-0.09, 0.09]) {
        const legGeo = new T.CylinderGeometry(0.022, 0.02, 0.24, 6)
        legGeo.translate(0, -0.12, 0)
        const leg = new T.Mesh(legGeo, yellowMat)
        leg.position.set(0.02, 0.22, dz)
        leg.castShadow = true
        g.add(leg)
        legs.push(leg)
      }
      const tailGeo = new T.ConeGeometry(0.11, 0.24, 6)
      tailGeo.translate(0, 0.12, 0)
      const tail = new T.Mesh(tailGeo, mat('#ebe1cc'))
      tail.position.set(-0.28, 0.36, 0)
      tail.rotation.z = 0.72
      tail.castShadow = true
      g.add(tail)
      scene.add(g)
      return { group: g, tail, kind, legs, head, headBaseY: 0.56, headBaseX: 0.28 }
    }
    const color = kind === 'cao' ? '#a9743f' : '#5d5d66'
    const s = 0.85
    const bodyMesh = box(0.85 * s, 0.5 * s, 0.42 * s, color)
    bodyMesh.position.y = 0.48 * s
    g.add(bodyMesh)
    const head = new T.Mesh(new T.SphereGeometry(0.26 * s, 12, 10), mat(color))
    head.position.set(0.52 * s, 0.78 * s, 0)
    head.castShadow = true
    g.add(head)
    for (const dz of [-0.13, 0.13]) {
      const ear = new T.Mesh(new T.ConeGeometry(0.11 * s, 0.3 * s, 6), mat(color))
      ear.position.set(0.46 * s, 1.05 * s, dz * s); g.add(ear)
    }
    const legs: THREE.Mesh[] = []
    for (const [dx, dz] of [[-0.3, -0.14], [-0.3, 0.14], [0.3, -0.14], [0.3, 0.14]]) {
      const legGeo = new T.BoxGeometry(0.11 * s, 0.42 * s, 0.11 * s)
      legGeo.translate(0, -0.21 * s, 0)
      const leg = new T.Mesh(legGeo, mat(color))
      leg.position.set(dx * s, 0.42 * s, dz * s)
      leg.castShadow = true
      g.add(leg)
      legs.push(leg)
    }
    const tailGeo = new T.BoxGeometry(0.5 * s, 0.1 * s, 0.1 * s)
    tailGeo.translate(-0.25 * s, 0, 0)
    const tail = new T.Mesh(tailGeo, mat(color))
    tail.position.set(-0.42 * s, 0.62 * s, 0)
    tail.rotation.z = 0.6
    g.add(tail)
    scene.add(g)
    return { group: g, tail, kind, legs, head, headBaseY: 0.78 * s, headBaseX: 0.52 * s }
  }

  // ---- veículos: autocarro para Gaia, comboio, barco de passageiros
  // e um veleiro sempre ao largo. Mesmos horários do mapa clássico
  // (autocarro de hora em hora 08h-19h, comboio 09h/15h, barco
  // 11h/17h na costa) + chegadas/partidas de visitantes. As linhas do
  // tempo puras vêm de renderer/vehicles; aqui só o desenho 3D leve:
  // rodas a girar, portas a abrir na paragem, faróis à noite.
  interface VehicleRig {
    group: THREE.Group
    wheels: THREE.Group[]
    doors: { mesh: THREE.Mesh; baseX: number; dir: number }[]
    door01: number
    prevOffset: number
    wake: THREE.Mesh | null
  }
  const vehicleWinMat = new T.MeshStandardMaterial({
    color: '#8fc3d9', roughness: 0.3, emissive: '#ffca6a', emissiveIntensity: 0 })
  const vehicleLightMat = new T.MeshStandardMaterial({
    color: '#fff3b0', emissive: '#ffe484', emissiveIntensity: 0.3 })
  const makeWheel = (r: number) => {
    const g = new T.Group()
    const tyre = new T.Mesh(new T.CylinderGeometry(r, r, r * 0.62, 14), mat('#232a31', 0.95))
    tyre.rotation.x = Math.PI / 2
    tyre.castShadow = true
    g.add(tyre)
    const hub = new T.Mesh(new T.CylinderGeometry(r * 0.45, r * 0.45, r * 0.68, 10), mat('#aeb9c2', 0.5))
    hub.rotation.x = Math.PI / 2
    g.add(hub)
    const spoke = box(r * 1.5, r * 0.22, r * 0.7, '#5b6b7a')
    g.add(spoke)
    return g
  }
  const addWheels = (rig: VehicleRig, xs: number[], z: number, r: number) => {
    for (const x of xs) for (const zz of [-z, z]) {
      const w = makeWheel(r)
      w.position.set(x, r, zz)
      rig.group.add(w)
      rig.wheels.push(w)
    }
  }
  const sideWindows = (g: THREE.Group, xs: number[], y: number, z: number, w = 0.74, h = 0.72) => {
    for (const x of xs) {
      const win = new T.Mesh(new T.BoxGeometry(w, h, 0.06), vehicleWinMat)
      win.position.set(x, y, z)
      g.add(win)
      const winB = win.clone()
      winB.position.z = -z
      g.add(winB)
    }
  }
  const slidingDoors = (rig: VehicleRig, cx: number, y: number, z: number, h: number) => {
    for (const dir of [-1, 1]) {
      const panel = new T.Mesh(new T.BoxGeometry(0.44, h, 0.07), vehicleWinMat)
      panel.position.set(cx + dir * 0.23, y, z)
      rig.group.add(panel)
      rig.doors.push({ mesh: panel, baseX: cx + dir * 0.23, dir })
    }
    const glow = new T.Mesh(new T.BoxGeometry(0.92, h, 0.04),
      new T.MeshStandardMaterial({ color: '#ffe9a8', emissive: '#ffca6a', emissiveIntensity: 0.55 }))
    glow.position.set(cx, y, z - 0.05)
    rig.group.add(glow)
  }

  const makeBus = (): VehicleRig => {
    const rig: VehicleRig = { group: new T.Group(), wheels: [], doors: [], door01: 0, prevOffset: 0, wake: null }
    const g = rig.group
    const bodyMesh = box(5.4, 1.85, 1.9, '#eef4ef', 'parede'); bodyMesh.position.y = 1.48; g.add(bodyMesh)
    const stripe = box(5.44, 0.42, 1.94, '#1d6f4e'); stripe.position.y = 0.92; g.add(stripe)
    const stripeY = box(5.44, 0.14, 1.94, '#e8c33c'); stripeY.position.y = 1.2; g.add(stripeY)
    const roof = box(5.0, 0.2, 1.68, '#dbe7df'); roof.position.y = 2.5; g.add(roof)
    sideWindows(g, [-2.05, -1.15, -0.25, 0.65], 1.86, 0.96)
    const windshield = new T.Mesh(new T.BoxGeometry(0.07, 0.9, 1.52), vehicleWinMat)
    windshield.position.set(2.72, 1.82, 0); g.add(windshield)
    const sign = textSprite(T, 'CIDADE', { size: 34, bg: 'rgba(34,48,60,0.94)', fg: '#ffd97a' })
    sign.scale.multiplyScalar(0.62)
    sign.position.set(2.45, 2.42, 0.9); g.add(sign)
    slidingDoors(rig, 1.72, 1.32, 0.97, 1.6)
    for (const dz of [-0.62, 0.62]) {
      const light = new T.Mesh(new T.SphereGeometry(0.15, 10, 8), vehicleLightMat)
      light.position.set(2.74, 0.92, dz); g.add(light)
    }
    addWheels(rig, [-1.85, 1.85], 0.88, 0.44)
    g.visible = false
    scene.add(g)
    return rig
  }

  const makeTrain = (): VehicleRig => {
    const rig: VehicleRig = { group: new T.Group(), wheels: [], doors: [], door01: 0, prevOffset: 0, wake: null }
    const g = rig.group
    for (let car = 0; car < 3; car++) {
      const cx = -5.1 + car * 5.1
      const bodyMesh = box(4.8, 1.95, 1.9, '#f2f4f2', 'parede'); bodyMesh.position.set(cx, 1.62, 0); g.add(bodyMesh)
      const stripe = box(4.84, 0.5, 1.94, '#1d6f4e'); stripe.position.set(cx, 1.02, 0); g.add(stripe)
      const roof = box(4.5, 0.24, 1.66, '#9aa4ac'); roof.position.set(cx, 2.72, 0); g.add(roof)
      sideWindows(g, [cx - 1.7, cx - 0.75, cx + 0.75, cx + 1.7], 2.0, 0.96, 0.68, 0.66)
      slidingDoors(rig, cx, 1.5, 0.97, 1.7)
      const bogie = box(3.6, 0.42, 1.5, '#33424f'); bogie.position.set(cx, 0.42, 0); g.add(bogie)
    }
    // cabine da frente (oeste) com para-brisas e farol
    const cab = new T.Mesh(new T.BoxGeometry(0.08, 0.95, 1.55), vehicleWinMat)
    cab.position.set(-7.53, 1.95, 0); g.add(cab)
    const nose = box(0.5, 0.8, 1.8, '#1d6f4e'); nose.position.set(-7.65, 1.0, 0); g.add(nose)
    for (const dz of [-0.58, 0.58]) {
      const light = new T.Mesh(new T.SphereGeometry(0.16, 10, 8), vehicleLightMat)
      light.position.set(-7.92, 1.05, dz); g.add(light)
    }
    // pantógrafo no vagão do meio
    g.add(beam(-0.8, 2.84, 0, 0, 3.75, 0, 0.045, '#44515c'))
    g.add(beam(0.8, 2.84, 0, 0, 3.75, 0, 0.045, '#44515c'))
    const contact = box(0.1, 0.07, 1.5, '#33424f'); contact.position.set(0, 3.8, 0); g.add(contact)
    addWheels(rig, [-6.6, -3.6, -1.5, 1.5, 3.6, 6.6], 0.62, 0.36)
    g.visible = false
    scene.add(g)
    return rig
  }

  const makeFerry = (): VehicleRig => {
    const rig: VehicleRig = { group: new T.Group(), wheels: [], doors: [], door01: 0, prevOffset: 0, wake: null }
    const g = rig.group
    const hull = box(6.6, 1.05, 2.25, '#1d5f8a', 'madeira'); hull.position.y = 0.55; g.add(hull)
    const stripe = box(6.64, 0.24, 2.29, '#e11d48'); stripe.position.y = 0.42; g.add(stripe)
    const deck = box(6.8, 0.16, 2.4, '#f8fafc', 'madeira'); deck.position.y = 1.14; g.add(deck)
    const bow = new T.Mesh(new T.ConeGeometry(1.12, 1.7, 4), texMat('madeira', '#1d5f8a', 2, 1))
    bow.rotation.z = -Math.PI / 2; bow.rotation.y = Math.PI / 4
    bow.scale.set(1, 1, 1.35); bow.position.set(4.05, 0.55, 0); bow.castShadow = true; g.add(bow)
    const cabin = box(4.3, 1.55, 1.85, '#f3ede0', 'parede'); cabin.position.set(-0.5, 1.98, 0); g.add(cabin)
    const cabinRoof = box(4.7, 0.2, 2.1, '#7a4a21', 'madeira'); cabinRoof.position.set(-0.5, 2.85, 0); g.add(cabinRoof)
    sideWindows(g, [-2.15, -1.25, -0.35, 0.55], 2.15, 0.94, 0.66, 0.66)
    slidingDoors(rig, 1.85, 1.85, 0.94, 1.5)
    const mast = cyl(0.05, 0.07, 2.6, '#5f4630', 'madeira', 6); mast.position.set(-2.9, 2.5, 0); g.add(mast)
    const flagGroup = new T.Group()
    flagGroup.position.set(-2.9, 3.62, 0)
    const flag = box(0.95, 0.55, 0.04, '#1d6f4e'); flag.position.set(0.48, 0, 0); flagGroup.add(flag)
    g.add(flagGroup)
    flagMeshes.push(flagGroup)
    const navLight = new T.Mesh(new T.SphereGeometry(0.14, 10, 8), vehicleLightMat)
    navLight.position.set(-2.9, 3.9, 0); g.add(navLight)
    // esteira na água atrás do barco
    const wake = new T.Mesh(new T.PlaneGeometry(7.5, 2.6),
      new T.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.28, depthWrite: false }))
    wake.rotation.x = -Math.PI / 2
    wake.position.set(-6.2, 0.08, 0)
    g.add(wake)
    rig.wake = wake
    g.visible = false
    scene.add(g)
    return rig
  }

  const busRig = makeBus()
  const trainRig = makeTrain()
  const ferryRig = makeFerry()
  // veleiro sempre ao largo (só costa): vida contínua no mar
  const sailboat = biome === 'costa' ? boat('#b84a38') : null
  if (sailboat) {
    sailboat.scale.setScalar(1.35)
    sailboat.position.set(gx(4.6), 0.12, 0) // nasce no mar, nunca na praça
    scene.add(sailboat)
  }

  // estrada do autocarro, desenhada quando a paragem existe/muda
  let roadGroup: THREE.Group | null = null
  let roadKey = ''
  const syncRoad = (world: WorldState) => {
    const stop = world.locations.find((l) => l.type === 'paragem_autocarro')
    const key = stop ? `${stop.x},${stop.y},${stop.w},${stop.h}` : ''
    if (key === roadKey) return
    roadKey = key
    if (roadGroup) { scene.remove(roadGroup); disposeGroup(T, roadGroup) }
    roadGroup = null
    if (!stop) return
    const c = document.createElement('canvas'); c.width = 128; c.height = 64
    const g2 = c.getContext('2d')!
    g2.fillStyle = '#5a6068'; g2.fillRect(0, 0, 128, 64)
    g2.fillStyle = 'rgba(255,255,255,0.75)'; g2.fillRect(8, 29, 52, 6)
    g2.fillStyle = 'rgba(0,0,0,0.18)'; g2.fillRect(0, 0, 128, 4); g2.fillRect(0, 60, 128, 4)
    const roadTex = new T.CanvasTexture(c)
    roadTex.wrapS = roadTex.wrapT = T.RepeatWrapping
    roadTex.repeat.set(22, 1)
    roadTex.colorSpace = T.SRGBColorSpace
    roadGroup = new T.Group()
    const road = new T.Mesh(new T.PlaneGeometry(MW + 46, 2.7),
      new T.MeshStandardMaterial({ map: roadTex, roughness: 1 }))
    road.rotation.x = -Math.PI / 2
    road.position.set(0, 0.025, gz(stop.y + stop.h) + 1.55)
    road.receiveShadow = true
    roadGroup.add(road)
    scene.add(roadGroup)
  }

  // horários + chegadas/partidas: dispara as animações
  const vehicleStart = { bus: -1e12, train: -1e12, ferry: -1e12 }
  // Passagens regulares visíveis: quem abre o mapa vê movimento em
  // segundos, não espera pelo próximo tick/horário da simulação.
  const nextVehicleAt = { bus: 0, train: 0, ferry: 0 }
  let prevTickSeen: number | null = null
  let prevVisitorTransport: Map<string, string> | null = null
  const noteWorldForVehicles = (world: WorldState, nowMs: number) => {
    const tickDelta = prevTickSeen === null ? 0 : world.clock.totalTicks - prevTickSeen
    const firstWorld = prevTickSeen === null
    prevTickSeen = world.clock.totalTicks
    const hour = world.clock.hour
    const daytime = hour >= 7 && hour <= 20
    if ((hour === 9 || hour === 15) && (firstWorld || tickDelta >= 1)) vehicleStart.train = nowMs
    if (tickDelta >= 1 && hour >= 8 && hour <= 19) {
      const bus = world.services.find((sv) => sv.id === 'srv_autocarro')
      if (!bus || bus.isOpen) vehicleStart.bus = nowMs
    }
    if (biome === 'costa' && tickDelta >= 1 && (hour === 11 || hour === 17)
      && !world.weather.isSevereStorm) vehicleStart.ferry = nowMs
    // Ao abrir o mapa (e depois, com cadência curta) os veículos
    // passam de forma visível durante o dia, se a paragem/estação/
    // cais já existirem. Horários da simulação continuam a disparar.
    if (daytime && !reduced) {
      const has = (type: string) => world.locations.some((l) => l.type === type)
      if (has('paragem_autocarro') && nowMs >= nextVehicleAt.bus) {
        vehicleStart.bus = nowMs; nextVehicleAt.bus = nowMs + 42000
      }
      if (has('estacao_comboio') && nowMs >= nextVehicleAt.train) {
        vehicleStart.train = nowMs + 6000; nextVehicleAt.train = nowMs + 78000
      }
      if (biome === 'costa' && has('cais') && !world.weather.isSevereStorm
        && nowMs >= nextVehicleAt.ferry) {
        vehicleStart.ferry = nowMs + 12000; nextVehicleAt.ferry = nowMs + 66000
      }
    }
    const current = new Map((world.visitors ?? []).map((v) => [v.id, v.transport]))
    if (prevVisitorTransport && tickDelta >= 1) {
      for (const [id, transport] of current) {
        if (!prevVisitorTransport.has(id)) {
          if (transport === 'comboio') vehicleStart.train = nowMs
          else if (!world.weather.isSevereStorm) vehicleStart.ferry = nowMs
        }
      }
      for (const [id, transport] of prevVisitorTransport) {
        if (!current.has(id)) {
          if (transport === 'comboio') vehicleStart.train = nowMs
          else if (!world.weather.isSevereStorm) vehicleStart.ferry = nowMs
        }
      }
    }
    prevVisitorTransport = current
  }

  const poseVehicle = (
    rig: VehicleRig, phase: VehiclePhase | null,
    anchor: { x: number; z: number } | null, dt: number, t: number, kind: string,
  ) => {
    if (!phase || !anchor) { rig.group.visible = false; return }
    rig.group.visible = true
    const offset = phase.offset / TILE
    const delta = offset - rig.prevOffset
    rig.prevOffset = offset
    rig.group.position.x = anchor.x + offset
    rig.group.position.z = anchor.z
    const moving = phase.phase !== 'parado'
    rig.group.position.y = kind === 'ferry'
      ? Math.sin(t * 1.7) * 0.09
      : moving && !reduced ? Math.abs(Math.sin(t * 17)) * 0.035 : 0
    rig.group.rotation.z = kind === 'ferry' && !reduced ? Math.sin(t * 1.3) * 0.028 : 0
    for (const w of rig.wheels) w.rotation.z -= delta / 0.42
    rig.door01 += ((phase.doorsOpen ? 1 : 0) - rig.door01) * Math.min(1, dt * 5)
    for (const d of rig.doors) d.mesh.position.x = d.baseX + d.dir * rig.door01 * 0.4
    if (rig.wake) {
      const wakeMat = rig.wake.material as THREE.MeshBasicMaterial
      wakeMat.opacity = moving ? 0.34 : 0.16
      rig.wake.scale.x = moving ? 1.25 : 0.85
    }
  }

  const updateVehicles = (world: WorldState, nowMs: number, dt: number, t: number, nightGlow: number) => {
    syncRoad(world)
    vehicleWinMat.emissiveIntensity = nightGlow * 1.1
    vehicleLightMat.emissiveIntensity = 0.3 + nightGlow * 2.1
    const stop = world.locations.find((l) => l.type === 'paragem_autocarro')
    const station = world.locations.find((l) => l.type === 'estacao_comboio')
    const pier = world.locations.find((l) => l.type === 'cais')
    poseVehicle(busRig, reduced ? null : busPhaseAt((nowMs - vehicleStart.bus) / 1000),
      stop ? { x: gx(stop.x + stop.w / 2), z: gz(stop.y + stop.h) + 1.55 } : null, dt, t, 'bus')
    poseVehicle(trainRig, reduced ? null : trainPhaseAt((nowMs - vehicleStart.train) / 1000),
      station ? { x: gx(station.x + station.w / 2), z: gz(station.y + station.h / 2) + station.h * 0.55 } : null,
      dt, t, 'train')
    poseVehicle(ferryRig, reduced ? null : boatPhaseAt((nowMs - vehicleStart.ferry) / 1000),
      biome === 'costa' && pier ? { x: gx(pier.x + pier.w / 2) - 1.2, z: gz(pier.y + pier.h / 2) + pier.h / 2 + 2.3 } : null,
      dt, t, 'ferry')
    if (sailboat && !reduced) { // reduced: fica parado no mar onde nasceu
      const a = t * 0.045
      const sx = gx(4.6 + Math.sin(a * 0.7) * 1.6)
      const sz = Math.sin(a) * MH * 0.34
      const dx = Math.cos(a * 0.7) * 1.12
      const dz = Math.cos(a) * MH * 0.34
      sailboat.position.set(sx, 0.12 + Math.sin(t * 1.6) * 0.1, sz)
      sailboat.rotation.y = Math.atan2(-dz, dx)
      sailboat.rotation.z = Math.sin(t * 1.4) * 0.05
    }
  }

  // ---- partículas leves de vida: folhas/pétalas, borboletas, pirilampos
  const makeAmbientPoints = (n: number, size: number, color: string, opacity: number) => {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 3), 3))
    const pts = new T.Points(geo, new T.PointsMaterial({
      color, size, transparent: true, opacity, depthWrite: false, sizeAttenuation: true }))
    pts.frustumCulled = false
    pts.visible = false
    scene.add(pts)
    return pts
  }
  const LEAF_N = 26, FLY_N = 18, BUTTER_N = 6
  const leaves = makeAmbientPoints(LEAF_N, 0.34, '#74b57c', 0.9)
  const fireflies = makeAmbientPoints(FLY_N, 0.3, '#fef08a', 0.9)
  const butterflies = makeAmbientPoints(BUTTER_N, 0.42, '#f59e0b', 0.95)
  const leafBase = Array.from({ length: LEAF_N }, (_, i) => ({
    x: gx((biome === 'costa' ? 15 : 2) + hash01(i * 41) * (MW - 17)),
    y: 0.7 + hash01(i * 43) * 2.8,
    z: gz(2 + hash01(i * 47) * (MH - 4)),
    speed: 0.7 + hash01(i * 53) * 0.7,
  }))
  const flyBase = Array.from({ length: FLY_N }, (_, i) => ({
    x: gx(6 + hash01(i * 61) * (MW - 12)),
    y: 0.9 + hash01(i * 67) * 1.7,
    z: gz(4 + hash01(i * 71) * (MH - 8)),
  }))
  const updateAmbientParticles = (world: WorldState, plan: ReturnType<typeof ambientPlan>, t: number, dt: number) => {
    const season = world.clock.season
    const leafMat = leaves.material as THREE.PointsMaterial
    leafMat.color.set(season === 'outono' ? '#d97706' : season === 'primavera' ? '#f9a8d4' : '#74b57c')
    leaves.visible = plan.leaves > 0
    if (leaves.visible) {
      const pos = leaves.geometry.attributes.position
      const n = Math.min(plan.leaves, LEAF_N)
      leaves.geometry.setDrawRange(0, n)
      for (let i = 0; i < n; i++) {
        const b = leafBase[i]
        b.x += dt * (1.1 + plan.gust * 2.4) * b.speed
        if (b.x > gx(MW + 3)) b.x = gx(biome === 'costa' ? 14 : -3)
        pos.setXYZ(i, b.x, b.y + Math.sin(t * 1.8 + i * 2.1) * 0.4,
          b.z + Math.sin(t * 0.9 + i * 1.3) * 0.8)
      }
      pos.needsUpdate = true
    }
    fireflies.visible = plan.fireflies > 0
    if (fireflies.visible) {
      const pos = fireflies.geometry.attributes.position
      const n = Math.min(plan.fireflies, FLY_N)
      fireflies.geometry.setDrawRange(0, n)
      ;(fireflies.material as THREE.PointsMaterial).opacity = 0.45 + Math.abs(Math.sin(t * 1.6)) * 0.55
      for (let i = 0; i < n; i++) {
        const b = flyBase[i]
        pos.setXYZ(i, b.x + Math.sin(t * 0.7 + i * 2.3) * 1.7,
          b.y + Math.sin(t * 1.1 + i * 1.7) * 0.45,
          b.z + Math.cos(t * 0.55 + i * 1.9) * 1.7)
      }
      pos.needsUpdate = true
    }
    butterflies.visible = plan.butterflies > 0
    if (butterflies.visible) {
      const pos = butterflies.geometry.attributes.position
      const n = Math.min(plan.butterflies, BUTTER_N)
      butterflies.geometry.setDrawRange(0, n)
      for (let i = 0; i < n; i++) {
        const cx = gx(MW * (0.3 + hash01(i * 53) * 0.5))
        const cz = gz(MH * (0.3 + hash01(i * 59) * 0.45))
        pos.setXYZ(i,
          cx + Math.sin(t * 0.55 + i * 2.4) * 3.2 + Math.sin(t * 2.6 + i) * 0.4,
          1.1 + Math.sin(t * 3.1 + i * 1.8) * 0.35,
          cz + Math.cos(t * 0.42 + i * 1.9) * 2.4)
      }
      pos.needsUpdate = true
    }
  }

  // ---- câmara clássica: pan no chão + zoom suave
  const cam = {
    target: new T.Vector3(gx(MW / 2) + (biome === 'costa' ? 3 : 0), 0, gz(MH / 2)),
    dist: 62, targetDist: 62,
    goal: new T.Vector3(gx(MW / 2) + (biome === 'costa' ? 3 : 0), 0, gz(MH / 2)),
    userMoved: false,
  }
  const fitDist = () => {
    const rect = wrap.getBoundingClientRect()
    const aspect = Math.max(0.42, rect.width / Math.max(1, rect.height))
    const cover = hooks.getProps().cover
    // Portrait (telemóvel vertical): distância mais próxima e centrada na aldeia
    const base = aspect < 1 ? PORTRAIT_INITIAL_DIST / Math.max(0.62, aspect) * 0.78 : 56
    return cover ? base * 0.68 : base
  }
  const home = () => {
    cam.goal.set(gx(MW / 2) + (biome === 'costa' ? 3 : 0), 0, gz(MH / 2))
    cam.targetDist = fitDist()
    cam.userMoved = false
  }
  cam.dist = cam.targetDist = fitDist()
  let homeDist = cam.targetDist // distância do zoom out total (aldeia inteira)

  // Limites do pan: o alvo da câmara fica preso de forma a que a vista
  // nunca fuja da aldeia para o vazio. Quanto mais afastado (zoom out),
  // menos se pode arrastar; aproximado, pode-se percorrer a aldeia
  // toda. O horizonte de terreno/água cobre o resto do enquadramento,
  // por isso não aparece zona cinzenta em nenhum limite.
  const clampCamGoal = (useDist = cam.targetDist) => {
    const rect = wrap.getBoundingClientRect()
    const aspect = clampN(rect.width / Math.max(1, rect.height), 0.4, 2.4)
    const halfW = 0.54 * useDist * aspect
    const north = 0.62 * useDist // a vista inclinada vê mais para norte
    const south = 0.42 * useDist
    const minX = gx(biome === 'costa' ? -6 : -8), maxX = gx(MW + 8)
    const minZ = gz(-18), maxZ = gz(MH + 10)
    const loX = Math.min(minX + halfW, maxX - halfW)
    const hiX = Math.max(minX + halfW, maxX - halfW)
    const loZ = Math.min(minZ + north, maxZ - south)
    const hiZ = Math.max(minZ + north, maxZ - south)
    cam.goal.x = clampN(cam.goal.x, Math.max(loX, gx(0)), Math.min(hiX, gx(MW)))
    cam.goal.z = clampN(cam.goal.z, Math.max(loZ, gz(-2)), Math.min(hiZ, gz(MH + 2)))
  }

  const raycaster = new T.Raycaster()
  hooks.registerApi({
    zoomAt: (_x, _y, f) => {
      cam.targetDist = clampN(cam.targetDist / f, 13, 95)
      clampCamGoal()
      cam.userMoved = true
    },
    panBy: (dx, dy) => {
      const rect = wrap.getBoundingClientRect()
      const worldPerPx = (cam.dist * 1.05) / Math.max(1, rect.height)
      cam.goal.x -= dx * worldPerPx
      cam.goal.z -= dy * worldPerPx * 1.25
      clampCamGoal(Math.max(cam.dist, cam.targetDist))
      cam.userMoved = true
    },
    home,
    scale: () => fitDist() / cam.targetDist,
    pickAt: (cx, cy) => {
      const rect = wrap.getBoundingClientRect()
      const ndc = new T.Vector2(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1)
      raycaster.setFromCamera(ndc, camera)
      const agentObjs: THREE.Object3D[] = []
      // Quem está dentro de um edifício não se toca: toca-se o edifício.
      for (const a of agents.values()) if (a.body.visible) agentObjs.push(a.group)
      const hits = raycaster.intersectObjects([...agentObjs, ...pickables], true)
      for (const hit of hits) {
        let o: THREE.Object3D | null = hit.object
        while (o) {
          if (o.userData.residentId) return { residentId: o.userData.residentId as string }
          if (o.userData.locationId) return { locationId: o.userData.locationId as string }
          o = o.parent
        }
      }
      return {}
    },
    capture: () => {
      try {
        renderer.render(scene, camera)
        const src = renderer.domElement
        const c = document.createElement('canvas')
        c.width = 480; c.height = Math.max(1, Math.round(480 * src.height / src.width))
        c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height)
        return c.toDataURL('image/jpeg', 0.82)
      } catch { return null }
    },
  })

  const onWheel = (e: WheelEvent) => {
    e.preventDefault()
    cam.targetDist = clampN(cam.targetDist * (e.deltaY < 0 ? 0.9 : 1.11), 13, 95)
    clampCamGoal()
    cam.userMoved = true
  }
  wrap.addEventListener('wheel', onWheel, { passive: false })

  const resize = () => {
    const rect = wrap.getBoundingClientRect()
    if (rect.width < 10 || rect.height < 10) return
    renderer.setSize(rect.width, rect.height, false)
    camera.aspect = rect.width / rect.height
    camera.updateProjectionMatrix()
    homeDist = fitDist()
    if (!cam.userMoved) cam.targetDist = homeDist
  }
  const ro = new ResizeObserver(resize)
  ro.observe(wrap)
  resize()


  // Balões de conversa/pensamento: zoom out (aldeia inteira) não mostra
  // nenhum; ao aproximar de uma personagem aparecem suavemente sobre
  // quem está cá fora, perto do centro da vista. Ver renderer/bubbles.
  const bubblePool = new Map<string, { sprite: THREE.Sprite; key: string }>()
  const dropBubble = (personId: string, dispose: boolean) => {
    const entry = bubblePool.get(personId)
    if (!entry) return
    entry.sprite.parent?.remove(entry.sprite)
    if (dispose) {
      const m = entry.sprite.material as THREE.SpriteMaterial
      m.map?.dispose(); m.dispose()
    }
    bubblePool.delete(personId)
  }
  const updateBubbles = (world: WorldState, p: Props, nowMs: number, t: number) => {
    const visibility = bubbleVisibilityForZoom(homeDist / Math.max(1, cam.dist))
    if (visibility <= 0) {
      for (const entry of bubblePool.values()) entry.sprite.visible = false
      return
    }
    const focusId = p.followResidentId ?? p.selectedResidentId ?? null
    const near = [...agents.entries()]
      .filter(([, a]) => a.body.visible && !a.sleeping)
      .map(([id, a]) => ({ id, d: Math.hypot(a.group.position.x - cam.target.x, a.group.position.z - cam.target.z) }))
      .filter((x) => x.d <= Math.max(16, cam.dist * 0.9) || x.id === focusId)
      .sort((a, b) => (a.id === focusId ? -1 : b.id === focusId ? 1 : a.d - b.d))
      .map((x) => x.id)
    const bubbles = mapBubbles(world, { visibleIds: near, focusId, max: 3, nowMs })
    const wanted = new Set(bubbles.map((b) => b.personId))
    for (const personId of [...bubblePool.keys()]) {
      if (!wanted.has(personId)) dropBubble(personId, agents.has(personId))
    }
    for (const bubble of bubbles) {
      const agent = agents.get(bubble.personId)
      if (!agent) continue
      const key = `${bubble.id}|${bubble.text}`
      let entry = bubblePool.get(bubble.personId)
      if (entry && (entry.key !== key || entry.sprite.parent !== agent.group)) {
        dropBubble(bubble.personId, entry.sprite.parent === agent.group)
        entry = undefined
      }
      if (!entry) {
        const sprite = bubbleSprite(T, bubble)
        sprite.userData.residentId = bubble.personId
        agent.group.add(sprite)
        entry = { sprite, key }
        bubblePool.set(bubble.personId, entry)
      }
      const pop = 0.82 + 0.18 * visibility
      entry.sprite.visible = true
      entry.sprite.scale.set(entry.sprite.userData.baseW * pop, entry.sprite.userData.baseH * pop, 1)
      entry.sprite.position.set(0, 5.05 + (reduced ? 0 : Math.sin(t * 2 + bubble.personId.length) * 0.07), 0)
      ;(entry.sprite.material as THREE.SpriteMaterial).opacity = visibility
    }
  }

  // ---- ciclo de animação: movimento contínuo, sempre
  let raf = 0
  let last = performance.now()
  let lastFrameAt = performance.now()
  // Qualidade adaptativa: se o telemóvel (poupança de bateria, calor)
  // não aguenta, baixa resolução/sombras em vez de virar slideshow —
  // movimento fluido vale mais do que píxeis.
  const pixelSteps = [Math.min(2, window.devicePixelRatio || 1), 1.5, 1.15, 1]
  let pixelStep = 0
  let fpsWindowStart = performance.now()
  let fpsFrames = 0
  let lastWorldKey = ''
  const skyAutumnTint = new T.Color('#dba979')
  const skyWinterTint = new T.Color('#b8ccd9')
  const tmpColor = new T.Color()

  const tick = (nowMs: number) => {
    raf = requestAnimationFrame(tick)
    const dt = clampN((nowMs - last) / 1000, 0.001, 0.12) // velocidade real mesmo a FPS baixo
    last = nowMs
    lastFrameAt = nowMs
    fpsFrames++
    if (nowMs - fpsWindowStart >= 2000) {
      const fps = fpsFrames * 1000 / (nowMs - fpsWindowStart)
      fpsWindowStart = nowMs
      fpsFrames = 0
      if (fps < 24 && pixelStep < pixelSteps.length - 1) {
        pixelStep++
        renderer.setPixelRatio(pixelSteps[pixelStep])
        resize()
        if (pixelStep >= 2) sun.castShadow = false // sombras fora: movimento primeiro
      }
    }
    const t = nowMs / 1000
    const world = hooks.getWorld()
    const p = hooks.getProps()

    const worldKey = `${world.clock.totalTicks}:${world.locations.length}:${world.residents.length}:${world.visitors?.length ?? 0}:${world.services.map((s) => s.isOpen ? 1 : 0).join('')}:${isPracaFestivalActive(world) ? 'festa' : '-'}`
    if (worldKey !== lastWorldKey) {
      lastWorldKey = worldKey
      buildPaths(world)
      buildBuildings(world)
      syncAgents(world, nowMs)
      noteWorldForVehicles(world, nowMs)
    }

    // luz do dia e atmosfera centralizada em ATMOSPHERE_PRESETS (alvorada, dia, entardecer, noite)
    const light = clampN(world.clock.ambientLight ?? 0.8, 0, 1)
    const period = atmospherePeriodFor(world.clock.dayPhase, light)
    const sunset = period === 'alvorada' || period === 'entardecer'
    const preset = ATMOSPHERE_PRESETS[period]
    const season = world.clock.season
    tmpColor.set(preset.sky)
    sceneFog.color.set(preset.fog)
    sceneFog.density = preset.fogDensity
    hemi.color.setHex(preset.hemiSky)
    hemi.groundColor.setHex(preset.hemiGround)
    sun.color.setHex(preset.sunColor)
    if (season === 'outono') {
      tmpColor.lerp(skyAutumnTint, 0.14)
      sceneFog.color.lerp(skyAutumnTint, 0.14)
    } else if (season === 'inverno') {
      tmpColor.lerp(skyWinterTint, 0.18)
      sceneFog.color.lerp(skyWinterTint, 0.18)
      sceneFog.density = preset.fogDensity * 1.15
    }
    scene.background = tmpColor
    renderer.toneMappingExposure = preset.exposure
    const intensities = mapLightIntensities(light)
    hemi.intensity = period === 'dia' ? intensities.hemisphere * 0.72 : preset.hemiIntensity
    sun.intensity = period === 'dia' ? intensities.sun : preset.sunIntensity
    const sunA = Math.PI * (0.12 + (world.clock.sunProgress ?? 0.5) * 0.76)
    const sunRadius = period === 'alvorada' || period === 'entardecer' ? 68 : 60
    sun.position.set(Math.cos(sunA) * sunRadius, preset.sunElevation, 34)
    // Sem rede elétrica, noites às escuras: candeeiros e janelas só
    // acendem depois de a Junta aprovar a luz (recompensa no mapa).
    const hasPower = mapGrowth(world).power ? 1 : 0
    const nightGlow = clampN(Math.max(preset.lampIntensity, 1 - light * 1.55), 0, 1) * hasPower
    heroLight.intensity = nightGlow * 2.4
    for (const m of windowMats) m.emissiveIntensity = nightGlow * 1.15
    for (const bulb of lampLights) {
      const m = bulb.material as THREE.MeshStandardMaterial
      m.emissiveIntensity = nightGlow * 1.65
    }
    for (let i = 0; i < lampHalos.length; i++) {
      const halo = lampHalos[i]
      halo.visible = nightGlow > 0.02
      if (halo.visible) {
        const flicker = reduced ? 1 : (0.96 + Math.sin(t * 2.2 + i) * 0.04)
        ;(halo.material as THREE.SpriteMaterial).opacity = nightGlow * 0.34 * flicker
      }
    }
    for (let i = 0; i < lampPools.length; i++) {
      const pool = lampPools[i]
      pool.visible = nightGlow > 0.02
      if (pool.visible) {
        ;(pool.material as THREE.MeshBasicMaterial).opacity = nightGlow * 0.28
      }
    }

    // água a mexer: textura a correr, ondulação dos vértices e cristas
    // de espuma a viajar — amplitude e ritmo crescem com o vento real
    const windKmh = world.weather.windKmh
    if (water && waterTex && !reduced) {
      const seaState = biome === 'costa' ? 0.75 + Math.min(1.4, windKmh / 30) : 0.55
      waterTex.offset.y = (t * 0.13 * seaState) % 1
      waterTex.offset.x = Math.sin(t * 0.35) * 0.03
      if (waterBase) {
        const pos = (water.geometry as THREE.PlaneGeometry).attributes.position
        const amp = 0.1 * seaState
        for (let i = 0; i < pos.count; i++) {
          const bx = waterBase[i * 3], by = waterBase[i * 3 + 1]
          // onda principal a caminhar para a costa + marulho cruzado;
          // deslocada para cima: a cava nunca desce abaixo do fundo
          // (antes furava o terreno verde e o mar ficava verde/azul)
          const wave = Math.sin(bx * 0.85 - t * 2.7 * seaState + by * 0.22) * amp +
            Math.cos(by * 0.55 + t * 1.8 * seaState) * amp * 0.6
          pos.setZ(i, wave * 0.55 + amp * 0.9)
        }
        pos.needsUpdate = true
      }
      for (const crest of waveCrests) {
        const sp = crest.userData.speed * (0.8 + windKmh * 0.022)
        if (biome === 'costa') {
          crest.position.x += dt * sp * 2.3 // a rolar rumo à praia, bem visível
          if (crest.position.x > gx(10.6)) {
            crest.position.x = gx(-6 - Math.random() * 4)
            crest.position.z = gz(Math.random() * MH)
          }
          // nasce ao largo já visível, ganha espuma, alarga e rebenta na areia
          const shore = clampN((crest.position.x - gx(-6)) / 16.6, 0, 1)
          crest.scale.x = crest.userData.thick * (0.8 + shore * 1.1)
          crest.scale.y = 0.16 * (0.8 + shore * 0.7)
          ;(crest.material as THREE.MeshBasicMaterial).opacity =
            Math.min(0.95, (0.38 + shore * 0.58) * (0.82 + 0.18 * Math.sin(t * 2.2 + crest.userData.phase)))
        } else {
          crest.position.z += dt * sp * 2.1 // ribeiro a correr
          if (crest.position.z > gz(MH + 4)) crest.position.z = gz(-4 - Math.random() * 4)
          ;(crest.material as THREE.MeshBasicMaterial).opacity =
            0.34 + 0.2 * Math.sin(t * 2.6 + crest.userData.phase)
        }
        // acima da ondulação dos vértices da água, senão a crista submerge
        crest.position.y = (biome === 'costa' ? 0.36 : 0.13) + Math.sin(t * 2.4 + crest.userData.phase) * 0.07
      }
    }
    if (foamStrip && !reduced) {
      // rebentação: avança pela areia, recua e volta, ao ritmo das ondas
      const surge = Math.sin(t * 1.05) + Math.sin(t * 0.53 + 1.2) * 0.5
      foamStrip.position.x = gx(10.3) + surge * 1.05
      ;(foamStrip.material as THREE.MeshBasicMaterial).opacity =
        0.45 + Math.abs(Math.sin(t * 1.05)) * 0.45
      if (foamLace) {
        // renda de espuma atrás da rebentação, a desfazer-se em contra-fase
        foamLace.position.x = gx(8.6) + Math.sin(t * 1.05 - 0.9) * 0.8
        ;(foamLace.material as THREE.MeshBasicMaterial).opacity =
          0.18 + Math.abs(Math.cos(t * 1.05)) * 0.34
      }
    }
    // fonte
    if (fountainJet && !reduced) {
      const s = 1 + Math.sin(t * 6) * 0.08
      fountainJet.scale.set(s, 1 + Math.sin(t * 7.3) * 0.12, s)
    }
    if (fountainDrops && !reduced) {
      const pos = (fountainDrops.geometry as THREE.BufferGeometry).attributes.position
      for (let i = 0; i < pos.count; i++) {
        const ph = (t * 0.9 + hash01(i * 7)) % 1
        const a = hash01(i * 13) * Math.PI * 2
        const r = ph * 1.25
        pos.setXYZ(i, Math.cos(a) * r, 2.35 - ph * ph * 1.8, Math.sin(a) * r)
      }
      pos.needsUpdate = true
    }

    // árvores a balancear, nuvens à deriva, pássaros — tudo ao vento
    const plan = ambientPlan(world, nowMs, reduced)
    if (!reduced) {
      // balanço suave e natural: brisa leve mexe só um bocadinho,
      // amplitude cresce de forma não-linear com a rajada real —
      // só vento forte/tempestade abana a sério. Ritmo lento,
      // tronco quase quieto e copa a deslocar-se um pouco mais;
      // a rajada atravessa a aldeia como uma onda (fase por posição).
      // O gust do ambientPlan não depende da hora — à noite balança igual.
      const swayAmp = 0.02 + Math.pow(Math.min(plan.gust, 1.3), 1.6) * 0.055
      for (const tree of trees) {
        const wavePhase = t * 1.15 - tree.userData.swayX * 0.14 - tree.userData.swayY * 0.05
        const bend = Math.sin(wavePhase + tree.userData.sway) * swayAmp
        tree.rotation.z = bend
        tree.rotation.x = Math.cos(wavePhase * 0.82 + tree.userData.sway * 1.7) * swayAmp * 0.45
        const crowns = tree.userData.crowns as { mesh: THREE.Mesh; bx: number; bz: number; lift: number }[]
        for (const crown of crowns) {
          crown.mesh.position.x = crown.bx - bend * 2.0 * crown.lift
          crown.mesh.position.z = crown.bz + Math.cos(wavePhase + tree.userData.sway) * swayAmp * 1.2 * crown.lift
          crown.mesh.rotation.z = bend * 0.8 * crown.lift
          crown.mesh.rotation.x = Math.sin(wavePhase * 0.82 + tree.userData.sway) * swayAmp * 0.5 * crown.lift
        }
      }
      for (const flag of flagMeshes) {
        flag.rotation.y = Math.sin(t * 2.3 + flag.position.x) * (0.14 + plan.gust * 0.3)
        flag.rotation.z = Math.sin(t * 3.1 + flag.position.z) * 0.05 * (0.4 + plan.gust)
      }
      // nuvens empurradas pelo vento real, a respirar e com a sombra
      // a passear pelo chão; cinzentas com chuva, quentes ao pôr-do-sol
      const rainingNow = world.weather.condition === 'chuva' || world.weather.condition === 'temporal'
      for (const cloud of clouds) {
        cloud.position.x += dt * (1.15 + windKmh * 0.06) * cloud.userData.speed
        cloud.position.y = cloud.userData.baseY + Math.sin(t * 0.32 + cloud.userData.phase) * 0.55
        const breathe = 1 + Math.sin(t * 0.45 + cloud.userData.phase * 2) * 0.045
        cloud.scale.set(breathe, 1, breathe)
        if (cloud.position.x > gx(MW) + 20) {
          cloud.position.x = gx(0) - 20
          cloud.position.z = gz(Math.random() * MH)
        }
        const shadow = cloud.userData.shadow as THREE.Mesh
        shadow.position.set(cloud.position.x + 3.5, 0.04, cloud.position.z + 2)
        ;(shadow.material as THREE.MeshBasicMaterial).opacity = 0.035 + light * 0.07
        const cm = cloud.userData.mat as THREE.MeshStandardMaterial
        cm.color.set(rainingNow ? '#9aa7b4' : sunset ? '#ffd9b8' : '#ffffff')
          .multiplyScalar(0.4 + light * 0.6)
        cm.opacity = rainingNow ? 0.94 : 0.85
      }
      birds.forEach((bird, i) => {
        const a = t * 0.14 + i * 1.35
        bird.position.set(Math.cos(a) * 24, 15 + Math.sin(t * 0.9 + i) * 1.6, Math.sin(a) * 15)
        bird.rotation.y = -a
        const flap = Math.sin(t * 9 + i * 2) * 0.65
        ;(bird.userData.pl as THREE.Group).rotation.z = flap
        ;(bird.userData.pr as THREE.Group).rotation.z = -flap
        bird.visible = light > 0.25
      })
    }

    // fumo das chaminés: sobe, alarga com o vento, mais no frio
    if (smokePoints.visible && !reduced) {
      const cold = clampN((16 - world.weather.temperature) / 14, 0, 1)
      smokeMat.opacity = 0.13 + cold * 0.17
      const pos = smokeGeo.attributes.position
      const emitters = Math.min(smokeEmitters.length, 26)
      for (let e = 0; e < emitters; e++) {
        const em = smokeEmitters[e]
        for (let i = 0; i < SMOKE_PER; i++) {
          const ph = (t * 0.13 * em.strength + hash01(e * 31 + i * 7)) % 1
          pos.setXYZ(e * SMOKE_PER + i,
            em.x + ph * (0.7 + world.weather.windKmh * 0.055) + Math.sin(t * 1.4 + i * 2.2 + e) * 0.16 * ph,
            em.y + ph * 3.1,
            em.z + Math.cos(t * 1.1 + i * 1.7 + e * 2) * 0.22 * ph)
        }
      }
      pos.needsUpdate = true
    }
    updateAmbientParticles(world, plan, t, dt)
    noteWorldForVehicles(world, nowMs) // cadência visível, não só por tick
    updateVehicles(world, nowMs, dt, t, nightGlow)

    // chuva
    const raining = world.weather.condition === 'chuva' || world.weather.condition === 'temporal'
    rain.visible = raining && !reduced
    if (rain.visible) {
      const pos = rainGeo.attributes.position
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) - dt * 17
        if (y < 0) y = 22
        pos.setY(i, y)
      }
      pos.needsUpdate = true
    }

    // pessoas: andar pelas ruas, passear no local, dormir de noite
    const festaAtiva = isPracaFestivalActive(world)
    for (const [id, agent] of agents) {
      const pos = agent.group.position
      let target: { x: number; z: number } | null = null
      if (agent.route.length > 0) target = agent.route[0]
      else if (!agent.sleeping && !agent.inside && !reduced) {
        if (!agent.wander && nowMs > agent.wanderAt) {
          const a = Math.random() * Math.PI * 2
          const r = 1.4 + Math.random() * 2.6
          agent.wander = {
            x: clampN(agent.anchor.x + Math.cos(a) * r, gx(1), gx(MW - 1)),
            z: clampN(agent.anchor.z + Math.sin(a) * r * 0.8, gz(1), gz(MH - 1)),
          }
        }
        target = agent.wander
      }
      agent.moving = false
      if (target) {
        const dx = target.x - pos.x
        const dz = target.z - pos.z
        const dist = Math.hypot(dx, dz)
        if (dist < 0.22) {
          if (agent.route.length > 0) agent.route.shift()
          else { agent.wander = null; agent.wanderAt = nowMs + 250 + Math.random() * 1300 }
        } else {
          const step = Math.min(dist, agent.speed * dt * (agent.route.length > 0 ? 1.45 : 1.0))
          pos.x += (dx / dist) * step
          pos.z += (dz / dist) * step
          const targetRot = Math.atan2(dx, dz)
          let diff = targetRot - agent.group.rotation.y
          while (diff > Math.PI) diff -= Math.PI * 2
          while (diff < -Math.PI) diff += Math.PI * 2
          agent.group.rotation.y += diff * (1 - Math.exp(-dt * 7.5))
          agent.moving = true
        }
      }
      // Caminhar fluido e natural: cadência orgânica, amortecimento exponencial,
      // leve balanço de anca e contra-rotação do tronco (sem aspeto de robô).
      const dancing = festaAtiva && agent.locId === 'praca' && !agent.sleeping && !agent.inside && !reduced
      const cadence = agent.moving ? 6.6 + (agent.speed - 2.25) * 1.4 : dancing ? 6.8 : 1.8
      agent.phase += dt * cadence
      const smoothK = 1 - Math.exp(-dt * 11)
      const swing = agent.moving && !reduced ? Math.sin(agent.phase) * 0.46
        : dancing ? Math.sin(agent.phase) * 0.38 : 0
      agent.legL.rotation.x += (swing - agent.legL.rotation.x) * smoothK
      agent.legR.rotation.x += (-swing - agent.legR.rotation.x) * smoothK
      const armTargetL = dancing && !agent.moving
        ? Math.PI + Math.sin(agent.phase) * 0.48
        : -swing * 0.72
      const armTargetR = dancing && !agent.moving
        ? Math.PI - Math.sin(agent.phase) * 0.48
        : swing * 0.72
      agent.armL.rotation.x += (armTargetL - agent.armL.rotation.x) * smoothK
      agent.armR.rotation.x += (armTargetR - agent.armR.rotation.x) * smoothK
      const targetBob = agent.moving && !reduced
        ? Math.pow(Math.abs(Math.sin(agent.phase)), 1.4) * 0.055
        : dancing ? Math.abs(Math.sin(agent.phase)) * 0.14
        : Math.sin(agent.phase) * 0.015
      agent.body.position.y += (targetBob - agent.body.position.y) * smoothK
      const targetRoll = agent.sleeping ? 0.06
        : dancing && !agent.moving ? Math.sin(agent.phase) * 0.13
        : agent.moving && !reduced ? Math.sin(agent.phase) * 0.045 : 0
      agent.body.rotation.z += (targetRoll - agent.body.rotation.z) * smoothK
      const targetTwist = agent.moving && !reduced ? Math.sin(agent.phase) * 0.07 : 0
      agent.body.rotation.y += (targetTwist - agent.body.rotation.y) * smoothK
      const lean = agent.moving && !reduced ? 0.06 : 0
      agent.body.rotation.x += (lean - agent.body.rotation.x) * smoothK
      // Dentro de um edifício fechado (chegou à porta): desaparece do
      // mapa — corpo e nome escondidos; o anel de seleção fica na porta
      // para se saber onde está. Ao sair, reaparece na porta e anda.
      const hiddenInside = agent.inside && agent.route.length === 0
      agent.body.visible = !hiddenInside
      agent.label.visible = !hiddenInside && cam.dist < 58
      agent.ring.visible = p.selectedResidentId === id
      if (agent.ring.visible) {
        const s = 1 + Math.sin(t * 5) * 0.14
        agent.ring.scale.set(s, s, 1)
      }
    }

    // animais da praça (cão, gato, galinhas) sempre a mexer
    const spots = animalSpots(world, nowMs, reduced)
    const seenAnimals = new Set<string>()
    spots.forEach((spot, i) => {
      const key = `${spot.kind}:${i}`
      seenAnimals.add(key)
      let rig = animals.get(key)
      if (!rig) { rig = makeAnimal(spot.kind); animals.set(key, rig) }
      const tx = gx(spot.x / TILE)
      const tz = gz(spot.y / TILE)
      const pos = rig.group.position
      if (pos.lengthSq() === 0) pos.set(tx, 0, tz)
      const dx = tx - pos.x, dz = tz - pos.z
      pos.x += dx * Math.min(1, dt * 3.2)
      pos.z += dz * Math.min(1, dt * 3.2)
      if (Math.hypot(dx, dz) > 0.05) rig.group.rotation.y = Math.atan2(dx, dz) - Math.PI / 2
      pos.y = spot.moving && !reduced ? Math.abs(Math.sin(t * 11 + i * 2)) * 0.07 : 0
      if (rig.tail) rig.tail.rotation.y = reduced ? 0 : Math.sin(t * (spot.kind === 'cao' ? 13 : 5) + i) * 0.55
      rig.legs.forEach((leg, li) => {
        const target = spot.moving && !reduced
          ? Math.sin(t * 11 + i * 2 + ((li === 0 || li === 3) ? 0 : Math.PI)) * 0.55 : 0
        leg.rotation.x += (target - leg.rotation.x) * Math.min(1, dt * 16)
      })
      if (spot.kind === 'galinha') {
        const peck = !spot.moving && !reduced ? Math.max(0, Math.sin(t * 3.4 + i * 2.2)) : 0
        rig.head.position.y = rig.headBaseY - peck * 0.17
        rig.head.position.x = rig.headBaseX + peck * 0.12
      } else {
        rig.head.position.y = rig.headBaseY + (spot.moving && !reduced
          ? Math.abs(Math.sin(t * 11 + i * 2)) * 0.045
          : Math.sin(t * 1.6 + i) * 0.02)
      }
    })
    for (const [key, rig] of animals) {
      if (!seenAnimals.has(key)) { scene.remove(rig.group); disposeGroup(T, rig.group); animals.delete(key) }
    }

    // seguir residente
    if (p.followResidentId) {
      const agent = agents.get(p.followResidentId)
      if (agent) {
        cam.goal.x = agent.group.position.x
        cam.goal.z = agent.group.position.z
        if (cam.targetDist > 30) cam.targetDist = 30
        clampCamGoal()
      }
    }

    // câmara suave
    const k = 1 - Math.exp(-dt * 6.5)
    cam.target.lerp(cam.goal, k)
    cam.dist += (cam.targetDist - cam.dist) * k
    camera.position.set(
      cam.target.x,
      cam.dist * 0.62,
      cam.target.z + cam.dist * 0.82,
    )
    camera.lookAt(cam.target.x, 0.4, cam.target.z - cam.dist * 0.03)
    updatePoiOverlay()
    updateBubbles(world, p, nowMs, t)

    try {
      renderer.render(scene, camera)
    } catch {
      hooks.onFail()
    }
  }
  raf = requestAnimationFrame(tick)

  // Watchdog: se o rAF parar com a página visível (PWA em segundo
  // plano, poupança de bateria, browser a suspender), retoma já —
  // nunca ficar com a aldeia congelada a olhar para o utilizador.
  const restartLoop = () => {
    cancelAnimationFrame(raf)
    last = performance.now()
    lastFrameAt = last
    raf = requestAnimationFrame(tick)
  }
  const watchdog = window.setInterval(() => {
    if (document.visibilityState === 'visible' && performance.now() - lastFrameAt > 1500) restartLoop()
  }, 1000)
  const onVisibility = () => { if (document.visibilityState === 'visible') restartLoop() }
  document.addEventListener('visibilitychange', onVisibility)

  return () => {
    cancelAnimationFrame(raf)
    window.clearInterval(watchdog)
    document.removeEventListener('visibilitychange', onVisibility)
    ro.disconnect()
    wrap.removeEventListener('wheel', onWheel)
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh
      mesh.geometry?.dispose?.()
      const m = mesh.material as THREE.Material | THREE.Material[] | undefined
      const kill = (x: THREE.Material) => {
        const map = (x as THREE.MeshStandardMaterial).map
        if (map && !map.userData.shared) map.dispose()
        x.dispose()
      }
      if (Array.isArray(m)) m.forEach(kill)
      else if (m) kill(m)
    })
    poiLayer.remove()
    envRT.dispose()
    renderer.dispose()
  }
}

function disposeGroup(T: Three, group: THREE.Object3D) {
  void T
  group.traverse((o) => {
    const mesh = o as THREE.Mesh
    mesh.geometry?.dispose?.()
    const m = mesh.material as THREE.Material | THREE.Material[] | undefined
    // texturas procedurais são partilhadas (cache): não as deitar fora
    // ao reconstruir edifícios/caminhos, senão têm de ser reenviadas à GPU
    const kill = (x: THREE.Material) => {
      const map = (x as THREE.MeshStandardMaterial).map
      if (map && !map.userData.shared) map.dispose()
      x.dispose()
    }
    if (Array.isArray(m)) m.forEach(kill)
    else if (m) kill(m)
  })
}
