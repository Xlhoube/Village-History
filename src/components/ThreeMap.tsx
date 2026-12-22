// Mapa Three.js da aldeia: cena 3D leve (sem downloads pesados),
// colonos/visitantes/animais/água sempre em movimento e a navegação
// clássica que o Silvio conhece — arrastar faz pan já, pinça/roda/
// botões fazem zoom suave, toque curto seleciona. Serve a nossa
// aldeia e as visitas (só leitura) com o mesmo desenho. Se o WebGL
// falhar (contexto perdido, sem suporte), cai para o mapa 2D leve.
import { useEffect, useRef, useState } from 'react'
import type * as THREE from 'three'
import type { PhotoSnapshot, WorldState } from '../types/simulation'
import { findPath } from '../world/locations'
import { anchorForLocation } from '../world/renderer/layout'
import { animalSpots } from '../world/renderer/ambient'
import { WEATHER_LABELS } from '../engine/weather'
import { villageTimeLabelOf } from '../engine/generations'
import { biomeById } from '../engine/biomes'
import { juntaPresidentIdOf } from '../engine/government'
import { CanvasMap } from './CanvasMap'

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
  label: THREE.Sprite
  ring: THREE.Mesh
}

interface AnimalRig {
  group: THREE.Group
  tail: THREE.Mesh | null
  kind: string
}

export function ThreeMap(props: Props) {
  const { world, label, title } = props
  const [failed, setFailed] = useState(false)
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
    const onLost = (e: Event) => { e.preventDefault(); if (!disposed) setFailed(true) }
    canvas.addEventListener('webglcontextlost', onLost)
    import('three').then((T) => {
      if (disposed) return
      try {
        cleanup = buildScene(T, canvas, wrap, {
          getWorld: () => worldRef.current,
          getProps: () => propsRef.current,
          onFail: () => { if (!disposed) setFailed(true) },
          registerApi: (api) => { apiRef.current = api },
        })
      } catch {
        if (!disposed) setFailed(true)
      }
    }).catch(() => { if (!disposed) setFailed(true) })
    return () => {
      disposed = true
      canvas.removeEventListener('webglcontextlost', onLost)
      cleanup?.()
      apiRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failed])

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

  if (failed) return <CanvasMap {...props} />

  const biome = biomeById(world.villageProfile?.biome ?? world.config.biome ?? 'costa')
  const zoomButtons = (factor: number) => {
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
        aria-label={`${label}. Arrasta para navegar, pinça ou botões +/− para zoom, toca num habitante ou edifício. Alternativa operável por teclado: separadores Residentes e Serviços.`}
        tabIndex={0}
        onKeyDown={(e) => {
          const api = apiRef.current
          if (!api) return
          if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomButtons(1.3) }
          else if (e.key === '-') { e.preventDefault(); zoomButtons(1 / 1.3) }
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
        <canvas ref={canvasRef} className="canvas-map" role="img" aria-label={label} />
        <span className="canvas-map-title" aria-hidden="true">
          {title ?? `${biome.icon} ${world.villageName} · ${biome.label} · 🌱 ${villageTimeLabelOf(world)}`}
        </span>
      </div>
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
  const reduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFSoftShadowMap
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(42, 1.4, 0.1, 400)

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
      g.fillStyle = kind === 'relva' ? '#e4edcb' : '#dde8c4'; g.fillRect(0, 0, size, size)
      speckle(g, size, kind === 'folha' ? 130 : 60, 51,
        ['rgba(110,150,80,0.22)', 'rgba(70,115,55,0.20)', 'rgba(190,215,150,0.25)'],
        kind === 'folha' ? 4 : 6, kind === 'folha' ? 10 : 16)
      g.lineWidth = 1.4
      for (let i = 0; i < (kind === 'relva' ? 520 : 160); i++) {
        const x = hash01(53 + i * 3.3) * size
        const y = hash01(59 + i * 7.1) * size
        g.strokeStyle = i % 3 ? 'rgba(85,130,60,0.4)' : 'rgba(175,205,130,0.45)'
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

  // Luzes dia/noite
  const hemi = new T.HemisphereLight(0xcfe8ff, 0x6a8f5a, 0.9)
  scene.add(hemi)
  const sun = new T.DirectionalLight(0xfff2d8, 1.6)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.camera.left = -45; sun.shadow.camera.right = 45
  sun.shadow.camera.top = 35; sun.shadow.camera.bottom = -35
  sun.shadow.camera.far = 160
  scene.add(sun); scene.add(sun.target)

  // ---- terreno por bioma
  const groundColors: Record<string, string> = {
    costa: '#8db379', montanha: '#93a97e', planicie: '#a9bd6d', floresta: '#6f9a5e',
  }
  const ground = new T.Mesh(
    new T.PlaneGeometry(MW + 60, MH + 60),
    texMat('relva', groundColors[biome] ?? '#8db379', 20, 15, 1),
  )
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.06
  ground.receiveShadow = true
  scene.add(ground)

  // manchas de relva/campo para não ser um plano morto
  const patchColors = biome === 'planicie'
    ? ['#c9b458', '#9db85e', '#b7a04e', '#8fae57']
    : biome === 'floresta' ? ['#5d8a4e', '#7ba868', '#4f7a44']
    : biome === 'montanha' ? ['#a8b58a', '#8a9a72', '#b5bd93']
    : ['#7fa86b', '#9cc084', '#86b06f']
  for (let i = 0; i < 90; i++) {
    const px = hash01(i * 3 + 1) * (MW + 24) - 12
    const py = hash01(i * 7 + 2) * (MH + 24) - 12
    if (biome === 'costa' && px < 13) continue
    const p = new T.Mesh(
      new T.CircleGeometry(1.6 + hash01(i * 11) * 3.4, 18),
      texMat('relva', patchColors[i % patchColors.length], 2, 2, 1),
    )
    p.rotation.x = -Math.PI / 2
    p.position.set(gx(px), -0.03 + (i % 5) * 0.004, gz(py))
    p.receiveShadow = true
    scene.add(p)
  }

  // ---- água animada (mar na costa; ribeiro nos outros biomas)
  let water: THREE.Mesh | null = null
  let waterTex: THREE.CanvasTexture | null = null
  if (biome === 'costa') {
    waterTex = tex('agua', 3, 6)
    water = new T.Mesh(
      new T.PlaneGeometry(26, MH + 60, 24, 40),
      new T.MeshStandardMaterial({ map: waterTex, roughness: 0.3, metalness: 0.05, transparent: true, opacity: 0.94 }),
    )
    water.rotation.x = -Math.PI / 2
    water.position.set(gx(10) - 13, 0.02, 0)
    scene.add(water)
    const sand = new T.Mesh(new T.PlaneGeometry(5.4, MH + 60), texMat('areia', '#e8d29a', 2, 26, 1))
    sand.rotation.x = -Math.PI / 2
    sand.position.set(gx(12.4), 0.0, 0)
    sand.receiveShadow = true
    scene.add(sand)
  } else {
    // ribeiro a atravessar a aldeia, água a correr
    waterTex = tex('agua', 1, 10)
    water = new T.Mesh(
      new T.PlaneGeometry(2.2, MH + 30, 4, 40),
      new T.MeshStandardMaterial({ map: waterTex, roughness: 0.3, transparent: true, opacity: 0.9 }),
    )
    water.rotation.x = -Math.PI / 2
    water.rotation.z = 0.12
    water.position.set(gx(MW - 4), 0.02, 0)
    scene.add(water)
  }
  const waterBase = water ? (water.geometry as THREE.PlaneGeometry).attributes.position.array.slice() : null

  // ---- relevo do bioma: montanhas, pinhal, searas
  const scenery = new T.Group(); scene.add(scenery)
  const treeAt = (x: number, y: number, s: number, pine: boolean) => {
    const g = new T.Group()
    const trunk = box(0.22 * s, 0.9 * s, 0.22 * s, '#8a6544', 'madeira')
    trunk.position.y = 0.45 * s; g.add(trunk)
    if (pine) {
      for (let i = 0; i < 3; i++) {
        const cone = new T.Mesh(new T.ConeGeometry((1.05 - i * 0.26) * s, 1.5 * s, 8), texMat('folha', '#3d7d47', 3, 2))
        cone.position.y = (1.25 + i * 0.72) * s
        cone.castShadow = true
        g.add(cone)
      }
    } else {
      const blob = new T.Mesh(new T.IcosahedronGeometry(1.05 * s, 1), texMat('folha', biome === 'planicie' ? '#8aa855' : '#5b9a4f', 3, 2))
      blob.position.y = 1.75 * s
      blob.castShadow = true
      g.add(blob)
      const blob2 = new T.Mesh(new T.IcosahedronGeometry(0.7 * s, 1), texMat('folha', '#6cab5c', 3, 2))
      blob2.position.set(0.55 * s, 1.35 * s, 0.3 * s)
      blob2.castShadow = true
      g.add(blob2)
    }
    g.position.set(gx(x), 0, gz(y))
    g.userData.sway = hash01(x * 31 + y * 17) * Math.PI * 2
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
    if (insideLocation(x, y)) continue
    trees.push(treeAt(x, y, 0.8 + hash01(i * 19) * 0.7, biome !== 'planicie' && hash01(i * 23) > 0.35))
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
        texMat('relva', i % 2 ? '#d8bf66' : '#9fbf5e', 5, 3, 1),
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

  // nuvens à deriva + pássaros
  const clouds: THREE.Group[] = []
  for (let i = 0; i < 6; i++) {
    const g = new T.Group()
    for (let j = 0; j < 4; j++) {
      const puff = new T.Mesh(
        new T.IcosahedronGeometry(1.6 + hash01(i * 7 + j) * 1.6, 1),
        new T.MeshStandardMaterial({ color: '#ffffff', roughness: 1, transparent: true, opacity: 0.82 }),
      )
      puff.scale.y = 0.45
      puff.position.set(j * 2.1 - 3, hash01(j * 3 + i) * 0.5, hash01(j * 5 + i) * 1.4)
      g.add(puff)
    }
    g.position.set(gx(hash01(i * 13) * MW), 17 + hash01(i * 17) * 5, gz(hash01(i * 19) * MH))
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
    const key = world.edges.map((e) => `${e.from}>${e.to}:${e.waypoints.length}`).join('|')
    if (key === pathKey) return
    pathKey = key
    if (pathGroup) { scene.remove(pathGroup); disposeGroup(T, pathGroup) }
    pathGroup = new T.Group()
    for (const edge of world.edges) {
      const pts = edge.waypoints
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1]
        const len = Math.hypot(b.x - a.x, b.y - a.y)
        if (len < 0.05) continue
        const seg = new T.Mesh(new T.PlaneGeometry(len + 0.9, 0.95),
          texMat('terra', '#e2cda2', Math.max(1, Math.min(8, Math.round(len / 1.6))), 1, 1))
        seg.rotation.x = -Math.PI / 2
        seg.rotation.z = -Math.atan2(b.y - a.y, b.x - a.x)
        seg.position.set(gx((a.x + b.x) / 2), 0.015, gz((a.y + b.y) / 2))
        seg.receiveShadow = true
        pathGroup.add(seg)
      }
    }
    scene.add(pathGroup)
  }

  // ---- edifícios
  let buildingGroup: THREE.Group | null = null
  let buildingKey = ''
  const pickables: THREE.Object3D[] = []
  const lampLights: THREE.Mesh[] = []
  const windowMats: THREE.MeshStandardMaterial[] = []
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

  const buildBuildings = (world: WorldState) => {
    const key = world.locations.map((l) =>
      `${l.id}:${l.x},${l.y},${l.w},${l.h},${l.housingKind ?? ''},${l.floors ?? ''}`).join('|')
      + '#' + world.services.map((s) => `${s.id}:${s.isOpen ? 1 : 0}`).join('|')
    if (key === buildingKey) return
    buildingKey = key
    if (buildingGroup) { scene.remove(buildingGroup); disposeGroup(T, buildingGroup) }
    buildingGroup = new T.Group()
    pickables.length = 0
    lampLights.length = 0
    windowMats.length = 0
    fountainJet = null; fountainDrops = null
    const svcByLoc = new Map(world.services.map((s) => [s.locationId, s]))

    for (const loc of world.locations) {
      const g = new T.Group()
      const cx = gx(loc.x + loc.w / 2)
      const cz = gz(loc.y + loc.h / 2)
      g.position.set(cx, 0, cz)
      const svc = svcByLoc.get(loc.id)
      const open = svc ? svc.isOpen && !svc.permanentlyClosed : null

      if (loc.type === 'praca') {
        const floor = new T.Mesh(new T.CircleGeometry(Math.max(loc.w, loc.h) * 0.62, 28), texMat('pedra', '#d8cdb6', 7, 7, 1))
        floor.rotation.x = -Math.PI / 2; floor.position.y = 0.03; floor.receiveShadow = true
        g.add(floor)
        // fonte com água animada
        const basin = new T.Mesh(new T.CylinderGeometry(1.5, 1.7, 0.55, 18), texMat('pedra', '#aab4bc', 6, 1))
        basin.position.y = 0.28; basin.castShadow = true; g.add(basin)
        const fwater = new T.Mesh(new T.CircleGeometry(1.35, 18),
          new T.MeshStandardMaterial({ map: tex('agua', 1, 1), roughness: 0.25, transparent: true, opacity: 0.92 }))
        fwater.rotation.x = -Math.PI / 2; fwater.position.y = 0.52; g.add(fwater)
        const pillar = new T.Mesh(new T.CylinderGeometry(0.16, 0.24, 1.1, 10), texMat('pedra', '#98a3ab', 3, 1))
        pillar.position.y = 0.9; g.add(pillar)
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
        // bancos + candeeiros
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + 0.4
          const bench = box(1.5, 0.18, 0.45, '#a06a3e', 'madeira')
          bench.position.set(Math.cos(a) * 3.1, 0.35, Math.sin(a) * 3.1)
          bench.rotation.y = -a
          g.add(bench)
        }
      } else if (loc.type === 'praia' || loc.type === 'pesca' || loc.type === 'cais') {
        if (loc.type === 'cais') {
          const pier = box(loc.w, 0.35, 1.6, '#9c7a50', 'madeira')
          pier.position.y = 0.35; g.add(pier)
          for (let i = 0; i < 4; i++) {
            const post = box(0.22, 0.9, 0.22, '#7d5f3e', 'madeira')
            post.position.set(-loc.w / 2 + 0.6 + i * (loc.w - 1.2) / 3, 0.1, 0.6)
            g.add(post)
          }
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
          }
        }
      } else if (loc.type === 'cemiterio') {
        const lawn = box(loc.w, 0.12, loc.h, '#8cab74', 'relva'); lawn.position.y = 0.06; g.add(lawn)
        for (let i = 0; i < 8; i++) {
          const stone = box(0.42, 0.75 + hash01(i * 3) * 0.3, 0.12, '#d3d8dc', 'pedra')
          stone.position.set(-loc.w / 2 + 0.8 + (i % 4) * (loc.w - 1.6) / 3, 0.45,
            -loc.h / 2 + 1 + Math.floor(i / 4) * (loc.h - 2))
          g.add(stone)
        }
        const cypress = new T.Mesh(new T.ConeGeometry(0.55, 3.4, 8), texMat('folha', '#356b3e', 3, 3))
        cypress.position.set(loc.w / 2 - 0.7, 1.7, -loc.h / 2 + 0.7)
        cypress.castShadow = true; g.add(cypress)
      } else if (loc.type === 'estacao_comboio' || loc.type === 'paragem_autocarro') {
        const platform = box(loc.w, 0.3, loc.h * 0.7, '#c4bcac', 'pedra')
        platform.position.y = 0.15; g.add(platform)
        const shelter = box(Math.min(4.5, loc.w * 0.6), 2.0, 1.8, loc.facadeColor ?? '#e8ddc8', 'parede')
        shelter.position.y = 1.3; g.add(shelter)
        const roof = roofPrism(Math.min(4.5, loc.w * 0.6), 0.9, 2.0, '#a34a38')
        roof.position.y = 2.3; g.add(roof)
        if (loc.type === 'estacao_comboio') {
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
        const tank = new T.Mesh(new T.CylinderGeometry(1.7, 1.7, 2.6, 16), texMat('parede', '#8dbdd6', 8, 2, 0.5))
        tank.position.y = 2.6; tank.castShadow = true; g.add(tank)
        for (const [dx, dz] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]]) {
          const leg = box(0.22, 1.6, 0.22, '#5d6a72')
          leg.position.set(dx, 0.8, dz); g.add(leg)
        }
        const cap = new T.Mesh(new T.ConeGeometry(1.95, 0.9, 16), texMat('telhas', '#5b8daa', 6, 2))
        cap.position.y = 4.35; g.add(cap)
      } else if (loc.type === 'luz') {
        const base = box(2.6, 2.2, 2.2, '#d8d2c2', 'parede'); base.position.y = 1.1; g.add(base)
        const pole = box(0.18, 4.6, 0.18, '#5d6a72'); pole.position.set(1.8, 2.3, 0); g.add(pole)
        const cross = box(1.7, 0.14, 0.14, '#5d6a72'); cross.position.set(1.8, 4.3, 0); g.add(cross)
      } else {
        // edifício genérico: casas, serviços, igreja, escola…
        const isApartment = loc.housingKind === 'apartamentos'
        const floors = isApartment ? (loc.floors ?? 4) : loc.type === 'igreja' ? 2 : 1
        const bw = Math.max(2.2, loc.w * 0.82)
        const bd = Math.max(2.0, loc.h * 0.82)
        const bh = isApartment ? floors * 1.55 : loc.type === 'igreja' ? 4.4 : 2.5 + hash01(loc.x * 3 + loc.y) * 0.7
        const facade = loc.facadeColor ?? (loc.type === 'igreja' ? '#f6f1e4' : '#f3e9d4')
        const bodyMesh = box(bw, bh, bd, facade, 'parede')
        bodyMesh.position.y = bh / 2
        bodyMesh.userData.locationId = loc.id
        g.add(bodyMesh)
        pickables.push(bodyMesh)
        const roofColor = loc.accentColor ?? (loc.type === 'igreja' ? '#8a4a3a' : '#b0552f')
        if (isApartment) {
          const slab = box(bw + 0.4, 0.28, bd + 0.4, '#a89c88', 'pedra')
          slab.position.y = bh + 0.14; g.add(slab)
        } else {
          const roof = roofPrism(bw, loc.type === 'igreja' ? 1.7 : 1.25, bd, roofColor)
          roof.position.y = bh
          roof.userData.locationId = loc.id
          g.add(roof)
          pickables.push(roof)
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
        }
        // porta + janelas (acendem à noite)
        const door = box(0.75, 1.45, 0.1, '#7d5636', 'madeira')
        door.position.set(clampN(gx(loc.doorX) - cx, -bw / 2 + 0.6, bw / 2 - 0.6), 0.73, bd / 2 + 0.03)
        g.add(door)
        const winMat = new T.MeshStandardMaterial({
          color: '#9fc6d8', roughness: 0.3, emissive: '#ffca6a', emissiveIntensity: 0,
        })
        windowMats.push(winMat)
        const cols = Math.max(2, Math.floor(bw / 1.5))
        const rows = isApartment ? floors : 1
        for (let r = 0; r < rows; r++) {
          for (let cIdx = 0; cIdx < cols; cIdx++) {
            if (r === 0 && Math.abs(-bw / 2 + (cIdx + 0.5) * (bw / cols) - door.position.x) < 0.8) continue
            const win = new T.Mesh(new T.BoxGeometry(0.62, 0.8, 0.08), winMat)
            win.position.set(-bw / 2 + (cIdx + 0.5) * (bw / cols),
              isApartment ? 0.95 + r * 1.55 : bh * 0.58, bd / 2 + 0.03)
            g.add(win)
            if (isApartment) {
              const balcony = box(1.05, 0.1, 0.5, '#d6c8b0', 'pedra')
              balcony.position.set(win.position.x, win.position.y - 0.55, bd / 2 + 0.28)
              g.add(balcony)
            }
          }
        }
        // letreiro do serviço + ponto aberto/fechado
        if (svc) {
          const sign = box(Math.min(bw * 0.8, 3.4), 0.55, 0.12, open ? '#2f7d4f' : '#8a4a42')
          sign.position.set(0, bh - 0.35, bd / 2 + 0.1)
          g.add(sign)
        }
      }

      // etiqueta com o nome (serviços e lugares públicos; casas só algumas)
      const showLabel = loc.type !== 'casa' || loc.housingKind === 'apartamentos'
      if (showLabel) {
        const label = textSprite(T, `${open === null ? '' : open ? '🟢 ' : '🔴 '}${loc.name}`, { size: 26 })
        label.position.set(0, (loc.type === 'igreja' ? 7.6 : loc.housingKind === 'apartamentos' ? (loc.floors ?? 4) * 1.55 + 1.6 : 4.6), 0)
        g.add(label)
      }
      // candeeiro junto à porta
      if (loc.type !== 'praia' && loc.type !== 'pesca') {
        const pole = box(0.09, 2.3, 0.09, '#44515c')
        pole.position.set(loc.w / 2 + 0.4, 1.15, loc.h / 2 + 0.3)
        g.add(pole)
        const bulb = new T.Mesh(new T.SphereGeometry(0.2, 10, 8),
          new T.MeshStandardMaterial({ color: '#fff3cf', emissive: '#ffca6a', emissiveIntensity: 0 }))
        bulb.position.set(loc.w / 2 + 0.4, 2.42, loc.h / 2 + 0.3)
        g.add(bulb)
        lampLights.push(bulb)
      }
      g.traverse((o) => { if (!o.userData.locationId) o.userData.locationId = loc.id })
      buildingGroup.add(g)
    }
    scene.add(buildingGroup)
  }

  // ---- pessoas
  const agents = new Map<string, Agent>()
  const makePerson = (
    name: string, shirt: string, pants: string, skin: string, hair: string, scale: number,
  ): Agent => {
    const group = new T.Group()
    const body = new T.Group()
    group.add(body)
    const legGeo = new T.BoxGeometry(0.2, 0.62, 0.22)
    legGeo.translate(0, -0.31, 0)
    const legL = new T.Mesh(legGeo, mat(pants)); legL.position.set(-0.14, 0.62, 0); legL.castShadow = true
    const legR = new T.Mesh(legGeo.clone(), mat(pants)); legR.position.set(0.14, 0.62, 0); legR.castShadow = true
    const torso = box(0.56, 0.72, 0.34, shirt); torso.position.y = 0.98
    const armGeo = new T.BoxGeometry(0.16, 0.58, 0.18)
    armGeo.translate(0, -0.26, 0)
    const armL = new T.Mesh(armGeo, mat(shirt)); armL.position.set(-0.38, 1.28, 0); armL.castShadow = true
    const armR = new T.Mesh(armGeo.clone(), mat(shirt)); armR.position.set(0.38, 1.28, 0); armR.castShadow = true
    const head = new T.Mesh(new T.SphereGeometry(0.3, 14, 12), mat(skin, 0.7))
    head.position.y = 1.68; head.castShadow = true
    const hairCap = new T.Mesh(new T.SphereGeometry(0.315, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), mat(hair, 0.95))
    hairCap.position.y = 1.72
    body.add(legL, legR, torso, armL, armR, head, hairCap)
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
      anchor: { x: 0, z: 0 }, wander: null, wanderAt: 0,
      phase: Math.random() * Math.PI * 2, speed: 2.6, moving: false, sleeping: false, label, ring,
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
      const pt = anchorForLocation(loc, Math.max(0, group.indexOf(id)), group.length, TILE)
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
      if (agent.locId !== locId) {
        const path = findPath(world.locations, world.edges, agent.locId, locId)
        agent.route = path.map((p) => ({ x: gx(p.x), z: gz(p.y) }))
        agent.route.push(anchor)
        agent.locId = locId
        agent.wander = null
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
        r.age < 13 ? 0.68 : r.age < 18 ? 0.85 : 1,
      ), sleeping)
      const agent = agents.get(r.id)!
      agent.group.traverse((o) => { o.userData.residentId = r.id })
    }
    for (const v of world.visitors ?? []) {
      place(v.id, v.locationId, () => makePerson(
        `🧳 ${v.firstName}`, '#c96a2e', '#5d4a72', '#e8b48c', '#2e2018', 1,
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
    const color = kind === 'cao' ? '#a9743f' : kind === 'gato' ? '#5d5d66' : '#f3ead8'
    const s = kind === 'galinha' ? 0.55 : 0.85
    const bodyMesh = box(0.85 * s, 0.5 * s, 0.42 * s, color)
    bodyMesh.position.y = 0.48 * s
    g.add(bodyMesh)
    const head = new T.Mesh(new T.SphereGeometry(0.26 * s, 12, 10), mat(color))
    head.position.set(0.52 * s, 0.78 * s, 0)
    head.castShadow = true
    g.add(head)
    if (kind === 'galinha') {
      const comb = box(0.16, 0.18, 0.08, '#d64541')
      comb.position.set(0.52 * s, 1.05 * s, 0); g.add(comb)
      const beak = new T.Mesh(new T.ConeGeometry(0.09, 0.24, 8), mat('#e0a938'))
      beak.rotation.z = -Math.PI / 2
      beak.position.set(0.82 * s, 0.74 * s, 0); g.add(beak)
    } else {
      for (const dz of [-0.13, 0.13]) {
        const ear = new T.Mesh(new T.ConeGeometry(0.11 * s, 0.3 * s, 6), mat(color))
        ear.position.set(0.46 * s, 1.05 * s, dz * s); g.add(ear)
      }
    }
    for (const [dx, dz] of [[-0.3, -0.14], [-0.3, 0.14], [0.3, -0.14], [0.3, 0.14]]) {
      const leg = box(0.11 * s, 0.42 * s, 0.11 * s, color)
      leg.position.set(dx * s, 0.21 * s, dz * s)
      g.add(leg)
    }
    const tailGeo = new T.BoxGeometry(0.5 * s, 0.1 * s, 0.1 * s)
    tailGeo.translate(-0.25 * s, 0, 0)
    const tail = new T.Mesh(tailGeo, mat(color))
    tail.position.set(-0.42 * s, 0.62 * s, 0)
    tail.rotation.z = 0.6
    g.add(tail)
    scene.add(g)
    return { group: g, tail, kind }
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
    const aspect = Math.max(0.4, rect.width / Math.max(1, rect.height))
    const cover = hooks.getProps().cover
    const base = aspect < 1 ? 74 / Math.max(0.55, aspect) * 0.72 : 60
    return cover ? base * 0.62 : base
  }
  const home = () => {
    cam.goal.set(gx(MW / 2) + (biome === 'costa' ? 3 : 0), 0, gz(MH / 2))
    cam.targetDist = fitDist()
    cam.userMoved = false
  }
  cam.dist = cam.targetDist = fitDist()

  const raycaster = new T.Raycaster()
  hooks.registerApi({
    zoomAt: (_x, _y, f) => {
      cam.targetDist = clampN(cam.targetDist / f, 13, 95)
      cam.userMoved = true
    },
    panBy: (dx, dy) => {
      const rect = wrap.getBoundingClientRect()
      const worldPerPx = (cam.dist * 1.05) / Math.max(1, rect.height)
      cam.goal.x = clampN(cam.goal.x - dx * worldPerPx, gx(2), gx(MW - 2))
      cam.goal.z = clampN(cam.goal.z - dy * worldPerPx * 1.25, gz(1), gz(MH - 1))
      cam.userMoved = true
    },
    home,
    scale: () => fitDist() / cam.targetDist,
    pickAt: (cx, cy) => {
      const rect = wrap.getBoundingClientRect()
      const ndc = new T.Vector2(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1)
      raycaster.setFromCamera(ndc, camera)
      const agentObjs: THREE.Object3D[] = []
      for (const a of agents.values()) agentObjs.push(a.group)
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
    cam.userMoved = true
  }
  wrap.addEventListener('wheel', onWheel, { passive: false })

  const resize = () => {
    const rect = wrap.getBoundingClientRect()
    if (rect.width < 10 || rect.height < 10) return
    renderer.setSize(rect.width, rect.height, false)
    camera.aspect = rect.width / rect.height
    camera.updateProjectionMatrix()
    if (!cam.userMoved) cam.targetDist = fitDist()
  }
  const ro = new ResizeObserver(resize)
  ro.observe(wrap)
  resize()

  // ---- ciclo de animação: movimento contínuo, sempre
  let raf = 0
  let last = performance.now()
  let lastWorldKey = ''
  const skyDay = new T.Color('#bfe3f2')
  const skyNight = new T.Color('#16233d')
  const skySunset = new T.Color('#f2c48d')
  const tmpColor = new T.Color()

  const tick = (nowMs: number) => {
    raf = requestAnimationFrame(tick)
    const dt = clampN((nowMs - last) / 1000, 0.001, 0.05)
    last = nowMs
    const t = nowMs / 1000
    const world = hooks.getWorld()
    const p = hooks.getProps()

    const worldKey = `${world.clock.totalTicks}:${world.locations.length}:${world.residents.length}:${world.visitors?.length ?? 0}:${world.services.map((s) => s.isOpen ? 1 : 0).join('')}`
    if (worldKey !== lastWorldKey) {
      lastWorldKey = worldKey
      buildPaths(world)
      buildBuildings(world)
      syncAgents(world, nowMs)
    }

    // luz do dia
    const light = clampN(world.clock.ambientLight ?? 0.8, 0, 1)
    const sunset = world.clock.dayPhase === 'por_do_sol' || world.clock.dayPhase === 'amanhecer'
    tmpColor.copy(skyNight).lerp(sunset ? skySunset : skyDay, Math.pow(light, 0.7))
    scene.background = tmpColor
    scene.fog = new T.Fog(tmpColor.getHex(), 90, 220)
    hemi.intensity = 0.25 + light * 0.85
    sun.intensity = 0.12 + light * 1.7
    const sunA = Math.PI * (0.15 + (world.clock.sunProgress ?? 0.5) * 0.7)
    sun.position.set(Math.cos(sunA) * 60, 26 + light * 42, 34)
    const nightGlow = clampN(1 - light * 1.6, 0, 1)
    for (const m of windowMats) m.emissiveIntensity = nightGlow * 1.15
    for (const bulb of lampLights) {
      const m = bulb.material as THREE.MeshStandardMaterial
      m.emissiveIntensity = nightGlow * 2.2
    }

    // água a mexer: textura a correr + ondulação dos vértices
    if (water && waterTex && !reduced) {
      waterTex.offset.y = (t * 0.045) % 1
      waterTex.offset.x = Math.sin(t * 0.3) * 0.02
      if (waterBase) {
        const pos = (water.geometry as THREE.PlaneGeometry).attributes.position
        for (let i = 0; i < pos.count; i++) {
          const bx = waterBase[i * 3], by = waterBase[i * 3 + 1]
          pos.setZ(i, Math.sin(bx * 0.55 + t * 1.7) * 0.09 + Math.cos(by * 0.4 + t * 1.25) * 0.09)
        }
        pos.needsUpdate = true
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

    // árvores ao vento, nuvens, pássaros
    if (!reduced) {
      for (const tree of trees) tree.rotation.z = Math.sin(t * 1.3 + tree.userData.sway) * 0.018
      for (const cloud of clouds) {
        cloud.position.x += dt * 0.55
        if (cloud.position.x > gx(MW) + 18) cloud.position.x = gx(0) - 18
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
    for (const [id, agent] of agents) {
      const pos = agent.group.position
      let target: { x: number; z: number } | null = null
      if (agent.route.length > 0) target = agent.route[0]
      else if (!agent.sleeping && !reduced) {
        if (!agent.wander && nowMs > agent.wanderAt) {
          const a = Math.random() * Math.PI * 2
          const r = 0.8 + Math.random() * 2.1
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
          else { agent.wander = null; agent.wanderAt = nowMs + 900 + Math.random() * 3800 }
        } else {
          const step = Math.min(dist, agent.speed * dt * (agent.route.length > 0 ? 1.25 : 0.62))
          pos.x += (dx / dist) * step
          pos.z += (dz / dist) * step
          const targetRot = Math.atan2(dx, dz)
          let diff = targetRot - agent.group.rotation.y
          while (diff > Math.PI) diff -= Math.PI * 2
          while (diff < -Math.PI) diff += Math.PI * 2
          agent.group.rotation.y += diff * Math.min(1, dt * 9)
          agent.moving = true
        }
      }
      // andar: pernas/braços a balançar + saltinho; parado: respirar
      agent.phase += dt * (agent.moving ? 10.5 : 2.2)
      const swing = agent.moving && !reduced ? Math.sin(agent.phase) * 0.62 : 0
      agent.legL.rotation.x += (swing - agent.legL.rotation.x) * Math.min(1, dt * 14)
      agent.legR.rotation.x += (-swing - agent.legR.rotation.x) * Math.min(1, dt * 14)
      agent.armL.rotation.x += (-swing * 0.8 - agent.armL.rotation.x) * Math.min(1, dt * 14)
      agent.armR.rotation.x += (swing * 0.8 - agent.armR.rotation.x) * Math.min(1, dt * 14)
      agent.body.position.y = agent.moving && !reduced
        ? Math.abs(Math.sin(agent.phase)) * 0.09
        : Math.sin(agent.phase) * 0.018
      agent.body.rotation.z = agent.sleeping ? 0.06 : 0
      agent.label.visible = cam.dist < 58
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
      }
    }

    // câmara suave
    const k = 1 - Math.exp(-dt * 6.5)
    cam.target.lerp(cam.goal, k)
    cam.dist += (cam.targetDist - cam.dist) * k
    camera.position.set(
      cam.target.x,
      cam.dist * 0.78,
      cam.target.z + cam.dist * 0.72,
    )
    camera.lookAt(cam.target.x, 0, cam.target.z - cam.dist * 0.04)

    try {
      renderer.render(scene, camera)
    } catch {
      hooks.onFail()
    }
  }
  raf = requestAnimationFrame(tick)

  return () => {
    cancelAnimationFrame(raf)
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
