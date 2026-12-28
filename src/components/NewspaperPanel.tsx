import { ChevronLeft, ChevronRight, Heart, MessageSquare, Newspaper, Pin, Sparkles } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { WorldState } from '../types/simulation'
import { buildVillageAiContext, isAiEnabled, requestAiText } from '../engine/aiBrain'
import { generationLabelForDate } from '../engine/generations'
import { useI18n } from '../i18n'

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

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

export function NewspaperPanel({ world }: NewspaperPanelProps) {
  const { t } = useI18n()
  const [subTab, setSubTab] = useState<'mural' | 'gazeta'>(
    () => (world.newspapers.length > 0 ? 'gazeta' : 'mural'),
  )
  const [moodFilter, setMoodFilter] = useState<'todos' | 'alegres' | 'queixas'>('todos')
  const [editionIdx, setEditionIdx] = useState(0)

  const allPosts = world.wallPosts ?? []
  const filteredPosts = useMemo(() => {
    const base = allPosts.slice(0, 30)
    if (moodFilter === 'alegres') return base.filter((p) => p.mood >= 20)
    if (moodFilter === 'queixas') return base.filter((p) => p.mood <= -20)
    return base
  }, [allPosts, moodFilter])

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
      context: `Edição n.º ${latest.editionNumber} da Gazeta de ${latest.villageName}`, // i18n-ignore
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
      context: `Publicação curta (1 a 2 frases, sem título) no mural da aldeia escrita por ${latestWall.residentName}, mantendo o tom e o humor dele e refletindo a identidade de ${world.villageName}.`, // i18n-ignore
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

  const safeEditionIdx = Math.min(editionIdx, Math.max(0, world.newspapers.length - 1))
  const currentEdition = world.newspapers[safeEditionIdx]
  const currentAi = safeEditionIdx === 0 ? aiLatest : null

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Navegação Mural / Gazeta */}
      <div className="filter-bar" role="tablist" aria-label={t('newspaper.tabsAria')} style={{ marginBottom: 0 }}>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'mural'}
          className={`btn${subTab === 'mural' ? ' primary' : ''}`}
          onClick={() => setSubTab('mural')}
        >
          <Pin size={14} /> {t('newspaper.tabWall', { count: allPosts.length })}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'gazeta'}
          className={`btn${subTab === 'gazeta' ? ' primary' : ''}`}
          onClick={() => setSubTab('gazeta')}
        >
          <Newspaper size={14} /> {t('newspaper.tabGazette', { count: world.newspapers.length })}
        </button>
      </div>

      {/* Separador: Mural */}
      {subTab === 'mural' && (
        <section className="card" aria-label={t('newspaper.wallAria')}>
          <div className="panel-header" style={{ flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h2 className="panel-title">{t('newspaper.wallTitle', { village: world.villageName })}</h2>
              <div className="panel-subtitle">{t('newspaper.wallSubtitle')}</div>
            </div>
            {allPosts.length > 0 && (
              <div role="group" aria-label={t('newspaper.moodFilterAria')} style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {([
                  ['todos', t('newspaper.filterAll')],
                  ['alegres', t('newspaper.filterHappy')],
                  ['queixas', t('newspaper.filterComplaints')],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`btn${moodFilter === key ? ' primary' : ''}`}
                    style={{ padding: '4px 10px', fontSize: '0.76rem' }}
                    aria-pressed={moodFilter === key}
                    onClick={() => setMoodFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {allPosts.length === 0 ? (
            <div style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '24px 12px', fontSize: '0.86rem' }}>
              {t('newspaper.emptyWall')}
            </div>
          ) : filteredPosts.length === 0 ? (
            <div style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '20px 12px', fontSize: '0.84rem' }}>
              {t('newspaper.emptyFilter')}
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {filteredPosts.map((post) => {
                const isLatestAi = latestWall?.id === post.id && Boolean(aiLatestWall)
                const moodClass = post.mood >= 20 ? 'pos' : post.mood <= -20 ? 'neg' : ''
                const moodEmoji = post.mood >= 20 ? '😊' : post.mood <= -20 ? '😔' : '😐'
                return (
                  <article
                    key={post.id}
                    className={`memory-item ${moodClass}`}
                    style={{ padding: '12px 14px', marginBottom: 0, display: 'grid', gap: 8 }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span
                          aria-hidden="true"
                          style={{
                            width: 30,
                            height: 30,
                            borderRadius: '999px',
                            background: 'var(--azulejo-soft)',
                            color: 'var(--azulejo)',
                            display: 'grid',
                            placeItems: 'center',
                            fontWeight: 700,
                            fontSize: '0.72rem',
                            flexShrink: 0,
                          }}
                        >
                          {initialsOf(post.residentName)}
                        </span>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: '0.86rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                            {post.residentName}
                            <span title={t('newspaper.moodTitle')}>{moodEmoji}</span>
                            {isLatestAi && (
                              <span className="badge blue" style={{ fontSize: '0.68rem', padding: '1px 6px' }}>
                                <Sparkles size={10} /> IA
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                          <Heart size={12} /> {post.likes}
                        </span>
                        {post.comments.length > 0 && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                            <MessageSquare size={12} /> {post.comments.length}
                          </span>
                        )}
                      </div>
                    </div>

                    <div style={{ fontSize: '0.86rem', lineHeight: 1.5, color: 'var(--text-primary)' }}>
                      {isLatestAi ? aiLatestWall : post.text}
                    </div>

                    {post.comments.length > 0 && (
                      <div style={{ display: 'grid', gap: 5, paddingTop: 4, borderTop: '1px solid var(--border)' }}>
                        {post.comments.map((c, i) => (
                          <div
                            key={i}
                            style={{
                              fontSize: '0.79rem',
                              color: 'var(--text-secondary)',
                              background: 'var(--bg-muted)',
                              padding: '5px 9px',
                              borderRadius: 8,
                              marginLeft: 10,
                            }}
                          >
                            <strong>{c.residentName}:</strong> {c.text}
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* Separador: Gazeta */}
      {subTab === 'gazeta' && (
        !currentEdition ? (
          <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: 32 }}>
            <Newspaper size={28} style={{ opacity: 0.5, marginBottom: 8 }} />
            <h2 className="panel-title" style={{ marginBottom: 6 }}>{t('newspaper.gazetteTitle', { village: world.villageName })}</h2>
            <p style={{ margin: 0, fontSize: '0.86rem' }}>
              {t('newspaper.emptyGazette')}
            </p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {world.newspapers.length > 1 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <button
                  type="button"
                  className="btn"
                  disabled={safeEditionIdx === 0}
                  onClick={() => setEditionIdx((i) => Math.max(0, i - 1))}
                >
                  <ChevronLeft size={15} /> {t('newspaper.newer')}
                </button>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                  {t('newspaper.editionCounter', { current: safeEditionIdx + 1, total: world.newspapers.length })}
                </span>
                <button
                  type="button"
                  className="btn"
                  disabled={safeEditionIdx >= world.newspapers.length - 1}
                  onClick={() => setEditionIdx((i) => Math.min(world.newspapers.length - 1, i + 1))}
                >
                  {t('newspaper.older')} <ChevronRight size={15} />
                </button>
              </div>
            )}

            <article key={currentEdition.id} className="newspaper-sheet">
              <header className="newspaper-header">
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: 8, fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.1em', color: 'var(--text-muted)' }}>
                  <span>
                    {t('newspaper.editionHeader', {
                      num: currentEdition.editionNumber,
                      gen: generationLabelForDate(world, currentEdition.year, currentEdition.month, currentEdition.day),
                      date: `${String(currentEdition.day).padStart(2, '0')}/${String(currentEdition.month).padStart(2, '0')}/${currentEdition.year}`,
                    })}
                  </span>
                  {currentAi && (
                    <span className="badge blue" style={{ textTransform: 'none', letterSpacing: 0 }}>
                      <Sparkles size={10} /> {t('newspaper.aiDesk')}
                    </span>
                  )}
                </div>
                <h2 className="newspaper-masthead">{t('newspaper.gazetteTitle', { village: currentEdition.villageName })}</h2>
              </header>

              <h3 className="newspaper-headline">{currentAi?.headline ?? currentEdition.leadHeadline}</h3>
              <div className="newspaper-body" style={{ display: 'grid', gap: 10 }}>
                {(currentAi?.body ?? currentEdition.leadBody).split(/\n\n+/).map((para, idx) => (
                  <p key={idx} style={{ margin: 0, lineHeight: 1.6 }}>{para}</p>
                ))}
              </div>

              <div className="info-grid" style={{ marginTop: 14 }}>
                <div className="info-box">
                  <div className="info-label">{t('newspaper.highlightsTitle')}</div>
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                    {currentEdition.highlights.map((h, i) => (
                      <li key={i} style={{ marginBottom: 4 }}>{h}</li>
                    ))}
                  </ul>
                </div>
                <div className="info-box">
                  <div className="info-label">{t('newspaper.weatherEconomyTitle')}</div>
                  <p style={{ margin: '6px 0 6px', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>{currentEdition.weatherNote}</p>
                  <p style={{ margin: 0, fontSize: '0.82rem', fontWeight: 600 }}>{currentEdition.economyNote}</p>
                </div>
              </div>
            </article>
          </div>
        )
      )}
    </div>
  )
}
