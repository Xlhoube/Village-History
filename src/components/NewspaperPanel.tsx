import { Newspaper } from 'lucide-react'
import type { WorldState } from '../types/simulation'
import { generationLabelForDate } from '../engine/generations'

interface NewspaperPanelProps {
  world: WorldState
}

export function NewspaperPanel({ world }: NewspaperPanelProps) {
  const mural = (<>      <section className="card" aria-label="Mural da aldeia">
        <h2 className="panel-title">📌 Mural de {world.villageName}</h2>
        {(world.wallPosts?.length ?? 0)===0 ? <p style={{color:'var(--text-secondary)',fontSize:'0.86rem'}}>Ainda ninguém escreveu no mural. Os habitantes publicam pensamentos, queixas e celebrações ao longo dos dias.</p> :
        world.wallPosts!.slice(0,20).map(post=>(
          <article key={post.id} className="memory-item" style={{marginBottom:8}}>
            <div><strong>{post.residentName}</strong> <span style={{color:'var(--text-muted)',fontSize:'0.75rem'}}>{post.mood>=20?'😊':post.mood<=-20?'😔':'😐'} · ❤️ {post.likes}</span></div>
            <div>{post.text}</div>
            {post.comments.map((c,i)=><div key={i} style={{fontSize:'0.8rem',color:'var(--text-secondary)',marginLeft:12}}>↳ <strong>{c.residentName}:</strong> {c.text}</div>)}
          </article>))}
      </section>
</>)
  if (world.newspapers.length === 0) {
    return (
      <div style={{display:'flex',flexDirection:'column',gap:14}}>{mural}<div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: 32 }}>
        <Newspaper size={28} style={{ opacity: 0.5, marginBottom: 8 }} />
        <h2 className="panel-title" style={{ marginBottom: 6 }}>Gazeta de {world.villageName}</h2>
        <p style={{ margin: 0, fontSize: '0.86rem' }}>
          A primeira edição semanal sai automaticamente na transição de domingo para segunda-feira — ao ritmo real da aldeia, é uma questão de horas.
        </p>
      </div></div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {mural}
      <p style={{fontSize:'0.8rem',color:'var(--text-secondary)',margin:0}}>A Gazeta sai às segundas-feiras da aldeia; o Mural acima atualiza todos os dias.</p>
      {world.newspapers.map((ed) => (
        <article key={ed.id} className="newspaper-sheet">
          <header className="newspaper-header">
            <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.1em', color: 'var(--text-muted)' }}>
              Edição n.º {ed.editionNumber} · Semana até {generationLabelForDate(world, ed.year, ed.month, ed.day)} · {String(ed.day).padStart(2, '0')}/{String(ed.month).padStart(2, '0')}/{ed.year}
            </div>
            <h2 className="newspaper-masthead">Gazeta de {ed.villageName}</h2>
          </header>

          <h3 className="newspaper-headline">{ed.leadHeadline}</h3>
          <p className="newspaper-body">{ed.leadBody}</p>

          <div className="info-grid" style={{ marginTop: 12 }}>
            <div className="info-box">
              <div className="info-label">Destaques da semana</div>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                {ed.highlights.map((h, i) => (
                  <li key={i} style={{ marginBottom: 3 }}>{h}</li>
                ))}
              </ul>
            </div>
            <div className="info-box">
              <div className="info-label">Meteorologia & Economia</div>
              <p style={{ margin: '6px 0 4px', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>{ed.weatherNote}</p>
              <p style={{ margin: 0, fontSize: '0.82rem', fontWeight: 600 }}>{ed.economyNote}</p>
            </div>
          </div>
        </article>
      ))}
    </div>
  )
}
