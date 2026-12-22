import { useEffect, useRef, useState } from 'react'
import type { WorldState } from '../types/simulation'
import { buildGodotState, parseGodotMessage } from '../engine/godotMap'

interface Props {
  world: WorldState
  onSelectResident: (id: string) => void
  onSelectLocation: (id: string) => void
  /** Godot não arrancou (rede/WebGL/placeholder): voltar ao clássico. */
  onFallback: (reason: string) => void
}

declare global {
  interface Window { aldeiaStateJson?: string }
}

/**
 * Mapa Godot embutido (iframe mesma origem, /godot/). Publica o estado
 * real em window.aldeiaStateJson — o Godot lê window.parent.aldeiaStateJson
 * — e recebe cliques/ready por postMessage validado. Se o ready não
 * chegar a tempo, chama onFallback e o mapa clássico assume.
 */
export function GodotMap({ world, onSelectResident, onSelectLocation, onFallback }: Props) {
  const [ready, setReady] = useState(false)
  const readyRef = useRef(false)
  const callbacksRef = useRef({ onSelectResident, onSelectLocation, onFallback })
  callbacksRef.current = { onSelectResident, onSelectLocation, onFallback }

  useEffect(() => {
    window.aldeiaStateJson = JSON.stringify(buildGodotState(world))
  }, [world])

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return
      const msg = parseGodotMessage(e.data)
      if (!msg) return
      if (msg.type === 'ready') { readyRef.current = true; setReady(true) }
      else if (msg.kind === 'resident') callbacksRef.current.onSelectResident(msg.id)
      else callbacksRef.current.onSelectLocation(msg.id)
    }
    window.addEventListener('message', onMessage)
    const timer = setTimeout(() => {
      if (!readyRef.current) {
        callbacksRef.current.onFallback('O mapa Godot não arrancou neste aparelho — voltei ao mapa clássico.')
      }
    }, 25000)
    return () => { window.removeEventListener('message', onMessage); clearTimeout(timer) }
  }, [])

  return (
    <div className="godot-map-wrap">
      <iframe
        className="godot-map-frame"
        src="/godot/index.html?embed=1"
        title="Mapa da aldeia em Godot"
        allow="fullscreen"
      />
      {!ready && (
        <div className="godot-map-loading" role="status">
          A carregar o mapa Godot… (primeira vez demora uns segundos)
        </div>
      )}
    </div>
  )
}
