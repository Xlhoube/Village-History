// Visita só-leitura a uma aldeia vizinha: o mesmo mapa Godot da
// nossa aldeia (edifícios e habitantes reais dela, navegável),
// mural e jornal. Nada aqui altera a aldeia visitada nem a nossa.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Eye, Heart, Map as MapIcon, Newspaper, X } from 'lucide-react'
import type { NeighborVillage } from '../engine/neighbors'
import { biomeById } from '../engine/biomes'
import { buildGodotStateFromNeighbor } from '../engine/godotMap'
import { GodotMap } from './GodotMap'

export function VisitVillage({ village, onClose }: { village: NeighborVillage; onClose: () => void }) {
  const [tab, setTab] = useState<'mapa' | 'mural' | 'jornal'>('mapa')
  const [picked, setPicked] = useState<string | null>(null)
  const [mapError, setMapError] = useState<string | null>(null)
  const def = biomeById(village.biome)
  const godotState = useMemo(() => buildGodotStateFromNeighbor(village), [village])
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  // Esc fecha só a visita (volta à lista), sem fechar a janela por
  // baixo: captura antes do listener do Modal e trava a propagação.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      onCloseRef.current()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [])

  const pickResident = (id: string) => {
    const r = godotState.residents.find((x) => x.id === id)
    if (r) setPicked(`${r.president ? '🏛️ ' : ''}${r.name}, ${r.age} anos — ${r.action || 'a viver a vida da aldeia'}`)
  }
  const pickLocation = (id: string) => {
    const l = godotState.locations.find((x) => x.id === id)
    if (l) setPicked(`${l.name}${l.open === null ? '' : l.open ? ' · aberto agora' : ' · fechado agora'}`)
  }

  return (
    <div className="visit-overlay" role="dialog" aria-modal="true"
      aria-label={`Visita a ${village.name} (só leitura)`}
      onClick={onClose}>
      <div className="visit-card" onClick={(e) => e.stopPropagation()}>
        <header className="visit-head">
          <div>
            <strong>{def.icon} {village.name}</strong>
            <span> {def.label} · 🌱 {village.generation ?? '1ª Gen, dia 1 ano 1'} · {village.population} {village.demonym} · produz {village.specialties.join(', ')}</span>
          </div>
          <span className="visit-badge"><Eye size={13} /> Só leitura</span>
          <button type="button" className="btn visit-close-btn" onClick={onClose} aria-label="Terminar visita e voltar à lista de aldeias" title="Fechar visita">
            <X size={16} /> Voltar
          </button>
        </header>
        <nav className="visit-tabs" aria-label="Secções da aldeia visitada">
          <button type="button" className={tab === 'mapa' ? 'active' : ''} onClick={() => setTab('mapa')}>
            <MapIcon size={14} /> Mapa</button>
          <button type="button" className={tab === 'mural' ? 'active' : ''} onClick={() => setTab('mural')}>
            Mural</button>
          <button type="button" className={tab === 'jornal' ? 'active' : ''} onClick={() => setTab('jornal')}>
            <Newspaper size={14} /> Jornal</button>
        </nav>

        {tab === 'mapa' && (
          <>
            {mapError
              ? <p className="setup-note" role="alert">{mapError} O mural e o jornal continuam disponíveis.</p>
              : (
                <div className="visit-godot">
                  <GodotMap visitState={godotState}
                    onSelectResident={pickResident}
                    onSelectLocation={pickLocation}
                    onFallback={setMapError} />
                </div>
              )}
            <p className="setup-note">
              {picked ?? 'Arrasta para navegar, roda ou pinça para zoom, toca num habitante ou edifício.'}
            </p>
          </>
        )}
        {tab === 'mural' && (
          <ul className="visit-posts">
            {village.wallPosts.map((post, i) => (
              <li key={i}>
                <strong>{post.author}</strong>
                <p>{post.text}</p>
                <span><Heart size={12} /> {post.likes}</span>
              </li>
            ))}
          </ul>
        )}
        {tab === 'jornal' && (
          <article className="visit-news">
            <h3>🗞️ Gazeta de {village.name}</h3>
            <p className="visit-headline">{village.newspaper.headline}</p>
            {village.newspaper.lines.map((line, i) => <p key={i}>{line}</p>)}
            <p className="setup-note">Falta-lhes {village.lacks.join(', ')} — um dia, o comércio entre aldeias trata disso.</p>
          </article>
        )}
      </div>
    </div>
  )
}
