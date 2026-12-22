// Visita só-leitura a uma aldeia vizinha: mapa, mural e jornal.
// Nada aqui altera a aldeia visitada nem a nossa.
import { useState } from 'react'
import { Eye, Heart, Map as MapIcon, Newspaper, X } from 'lucide-react'
import type { NeighborVillage } from '../engine/neighbors'
import { biomeById } from '../engine/biomes'

const TYPE_COLORS: Record<string, string> = {
  praia: '#ead8b1', pesca: '#7fb2cc', praca: '#b7d3a8', cafe: '#c96f3a',
  padaria: '#e0a458', mercado: '#2f6f55', igreja: '#faf7f2', escola: '#d47451',
  casa: '#f6ead2', cemiterio: '#9db89a',
}

export function VisitVillage({ village, onClose }: { village: NeighborVillage; onClose: () => void }) {
  const [tab, setTab] = useState<'mapa' | 'mural' | 'jornal'>('mapa')
  const def = biomeById(village.biome)
  return (
    <div className="visit-overlay" role="dialog" aria-modal="true"
      aria-label={`Visita a ${village.name} (só leitura)`}>
      <div className="visit-card">
        <header className="visit-head">
          <div>
            <strong>{def.icon} {village.name}</strong>
            <span> {def.label} · {village.population} {village.demonym} · produz {village.specialties.join(', ')}</span>
          </div>
          <span className="visit-badge"><Eye size={13} /> Só leitura</span>
          <button type="button" className="btn" onClick={onClose} aria-label="Terminar visita">
            <X size={15} /> Voltar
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
          <svg className="visit-map" viewBox="0 0 64 42" role="img"
            aria-label={`Mapa de ${village.name}, desenho único desta aldeia`}>
            <rect width="64" height="42" fill={village.biome === 'montanha' ? '#cfd8c2' : village.biome === 'floresta' ? '#b9d0ae' : '#cfe3b8'} />
            <rect width="11" height="42" fill={village.biome === 'costa' ? '#45a3ba' : '#a8c69a'} />
            {village.locations.map((l) => (
              <g key={l.id}>
                <rect x={l.x} y={l.y} width={l.w} height={l.h} rx="0.6"
                  fill={l.facadeColor ?? TYPE_COLORS[l.type] ?? '#e8dec8'}
                  stroke="rgba(60,50,35,.35)" strokeWidth="0.18" />
                <path d={`M${l.x} ${l.y} L${l.x + l.w / 2} ${l.y - Math.max(0.9, l.h * 0.35)} L${l.x + l.w} ${l.y} Z`}
                  fill="rgba(140,74,45,.85)" />
                <text x={l.x + l.w / 2} y={l.y + l.h + 1.7} textAnchor="middle"
                  fontSize="1.7" fontWeight="600" fill="#2e281e"
                  stroke="rgba(255,252,240,.85)" strokeWidth="0.32" paintOrder="stroke">{l.name}</text>
              </g>
            ))}
          </svg>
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
