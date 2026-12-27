import { Newspaper } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { WorldState } from '../types/simulation'
import { buildVillageAiContext, isAiEnabled, requestAiText } from '../engine/aiBrain'
import { generationLabelForDate } from '../engine/generations'

interface NewspaperPanelProps {
  world: WorldState
}

const aiEditionCache = new Map<string, { headline: string; body: string }>()
const aiWallCache = new Map<string, string>()

function splitAiEdition(text: string): { headline: string; body: string } | null {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  if (lines.length < 2) return null
  const headline = lines[0].replace(/^#+\s*/, '').replace(/^\*+|\*+$/g, '').trim()
  const body = lines.slice(1).join('\n\n').trim()
  if (!headline || !body) return null
  return { headline, body }
}

export function NewspaperPanel({ world }: NewspaperPanelProps) {
  const latest = world.newspapers[0]
  const cacheKey = latest ? `${world.villageName}:${latest.id}` : null
  const [aiLatest, setAiLatest] = useState<{ headline: string; body: string } | null>(
    () => (cacheKey ? aiEditionCache.get(cacheKey) ?? null : null),
  )

  useEffect(() => {
    if (!latest || !cacheKey) {
      setAiLatest(null)
      return
    }
    const cached = aiEditionCache.get(cacheKey)
    if (cached) {
      setAiLatest(cached)
      return
    }
    setAiLatest(null)
    if (!isAiEnabled()) return
    let cancelled = false
    const facts = [
      latest.leadHeadline,
      latest.leadBody,
      ...latest.highlights,
      latest.weatherNote,
      latest.economyNote,
    ].filter(Boolean)
    void requestAiText('jornal', {
      facts,
      context: `Edição n.º ${latest.editionNumber} da Gazeta de ${latest.villageName}`,
      village: buildVillageAiContext(world),
    }).then((res) => {
      if (cancelled || !res?.text) return
      const parsed = splitAiEdition(res.text)
      if (!parsed) return
      aiEditionCache.set(cacheKey, parsed)
      setAiLatest(parsed)
    }).catch(() => {})
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey])

  const latestWall = world.wallPosts?.[0]
  const wallCacheKey = latestWall ? `${world.villageName}:wall:${latestWall.id}` : null
  const [aiLatestWall, setAiLatestWall] = useState<string | null>(
    () => (wallCacheKey ? aiWallCache.get(wallCacheKey) ?? null : null),
  )

  useEffect(() => {
    if (!latestWall || !wallCacheKey) {
      setAiLatestWall(null)
      return
    }
    const cached = aiWallCache.get(wallCacheKey)
    if (cached) {
      setAiLatestWall(cached)
      return
    }
    setAiLatestWall(null)
    if (!isAiEnabled()) return
    let cancelled = false
    void requestAiText('jornal', {
      facts: [latestWall.text],
      context: `Publicação curta (1 a 2 frases, sem título) no mural da aldeia escrita por ${latestWall.residentName}, mantendo o tom e o humor dele e refletindo a identidade de ${world.villageName}.`,
      village: buildVillageAiContext(world),
    }).then((res) => {
      if (cancelled || !res?.text) return
      const cleaned = res.text.replace(/^#+\s*/, '').trim()
      if (!cleaned) return
      aiWallCache.set(wallCacheKey, cleaned)
      setAiLatestWall(cleaned)
    }).catch(() => {})
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallCacheKey])

  const mural = (<>      <section className="card" aria-label="Mural da aldeia">
        <h2 className="panel-title">📌 Mural de {world.villageName}</h2>
        {(world.wallPosts?.length ?? 0)===0 ? <p style={{color:'var(--text-secondary)',fontSize:'0.86rem'}}>Ainda ninguém escreveu no mural. Os habitantes publicam pensamentos, queixas e celebrações ao longo dos dias.</p> :
        world.wallPosts!.slice(0,20).map((post, idx)=>(
          <article key={post.id} className="memory-item" style={{marginBottom:8}}>
            <div><strong>{post.residentName}</strong> <span style={{color:'var(--text-muted)',fontSize:'0.75rem'}}>{post.mood>=20?'😊':post.mood<=-20?'😔':'😐'} · ❤️ {post.likes}</span></div>
            <div>{idx === 0 && aiLatestWall ? aiLatestWall : post.text}</div>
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
      {world.newspapers.map((ed, idx) => {
        const ai = idx === 0 ? aiLatest : null
        return (
        <article key={ed.id} className="newspaper-sheet">
          <header className="newspaper-header">
            <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.1em', color: 'var(--text-muted)' }}>
              Edição n.º {ed.editionNumber} · Semana até {generationLabelForDate(world, ed.year, ed.month, ed.day)} · {String(ed.day).padStart(2, '0')}/{String(ed.month).padStart(2, '0')}/{ed.year}
            </div>
            <h2 className="newspaper-masthead">Gazeta de {ed.villageName}</h2>
          </header>

          <h3 className="newspaper-headline">{ai?.headline ?? ed.leadHeadline}</h3>
          <p className="newspaper-body">{ai?.body ?? ed.leadBody}</p>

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
        )
      })}
    </div>
  )
}
