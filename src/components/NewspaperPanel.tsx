import { ChevronLeft, ChevronRight, Heart, MessageSquare, Newspaper, Pin, Sparkles } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { WorldState } from '../types/simulation'
import { buildVillageAiContext, fetchBrainStatus, isAiEnabled, requestAiText, type BrainStatus } from '../engine/aiBrain'
import { generationLabelForDate } from '../engine/generations'
import { useI18n } from '../i18n'

interface NewspaperPanelProps {
  world: WorldState
}

const aiEditionCache = new Map<string, { headline: string; body: string }>()
const aiWallCache = new Map<string, string>()
const aiCommentCache = new Map<string, string>()

const AVATAR_PALETTE = [
  ['#dbeafe', '#1d4ed8'],
  ['#dcfce7', '#15803d'],
  ['#fef3c7', '#b45309'],
  ['#fce7f3', '#be185d'],
  ['#ede9fe', '#6d28d9'],
  ['#ffedd5', '#c2410c'],
] as const

function avatarColorsFor(name: string): readonly [string, string] {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0
  return AVATAR_PALETTE[Math.abs(h) % AVATAR_PALETTE.length]
}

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
  const [likedPostIds, setLikedPostIds] = useState<Record<string, boolean>>({})
  const [brainStatus, setBrainStatus] = useState<BrainStatus | null>(null)
  const [aiWallMap, setAiWallMap] = useState<Record<string, string>>({})
  const [aiCommentMap, setAiCommentMap] = useState<Record<string, string>>({})

  const residentById = useMemo(() => {
    const map = new Map<string, { profession: string; age: number }>()
    for (const r of world.residents) {
      map.set(r.id, { profession: r.profession, age: r.age })
    }
    return map
  }, [world.residents])

  useEffect(() => {
    let cancelled = false
    void fetchBrainStatus(4000).then((st) => {
      if (!cancelled) setBrainStatus(st)
    })
    return () => { cancelled = true }
  }, [])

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

  const topWallIdsKey = allPosts.slice(0, 3).map((p) => p.id).join(',')

  useEffect(() => {
    const targets = allPosts.slice(0, 3)
    if (targets.length === 0) return

    const initial: Record<string, string> = {}
    for (const post of targets) {
      const key = `${world.villageName}:wall:${post.id}`
      const cached = aiWallCache.get(key)
      if (cached) initial[post.id] = cached
    }
    if (Object.keys(initial).length > 0) {
      setAiWallMap((prev) => ({ ...prev, ...initial }))
    }
    if (!isAiEnabled()) return

    let cancelled = false
    for (const post of targets) {
      const key = `${world.villageName}:wall:${post.id}`
      if (aiWallCache.has(key)) continue
      const meta = residentById.get(post.residentId)
      const authorInfo = meta ? `${post.residentName} (${meta.profession}, ${meta.age} anos)` : post.residentName
      void requestAiText('jornal', {
        facts: [post.text],
        context: `Publicação espontânea de rede social local (1 a 2 frases curtas, sem título nem hashtags) escrita por ${authorInfo}, mantendo o seu humor e refletindo o dia-a-dia real de ${world.villageName}.`, // i18n-ignore
        village: buildVillageAiContext(world),
      }).then((res) => {
        if (cancelled || !res?.text) return
        const cleaned = res.text.replace(/^#+\s*/, '').trim()
        if (!cleaned) return
        aiWallCache.set(key, cleaned)
        setAiWallMap((prev) => ({ ...prev, [post.id]: cleaned }))
      }).catch(() => {})

      // Enriquecer também os comentários (até 2 por publicação) com contexto da publicação
      post.comments.slice(0, 2).forEach((c, idx) => {
        const cKey = `${world.villageName}:wall:${post.id}:c${idx}`
        const cachedComment = aiCommentCache.get(cKey)
        if (cachedComment) {
          setAiCommentMap((prev) => ({ ...prev, [`${post.id}:${idx}`]: cachedComment }))
          return
        }
        void requestAiText('jornal', {
          facts: [`Publicação de ${post.residentName}: ${post.text}`, `Resposta de ${c.residentName}: ${c.text}`],
          context: `Comentário curto (1 frase natural, sem aspas nem título) de ${c.residentName} em resposta à publicação de ${post.residentName} no mural de ${world.villageName}.`, // i18n-ignore
          village: buildVillageAiContext(world),
        }).then((res) => {
          if (cancelled || !res?.text) return
          const cleaned = res.text.replace(/^["«]|["»]$/g, '').replace(/^#+\s*/, '').trim()
          if (!cleaned) return
          aiCommentCache.set(cKey, cleaned)
          setAiCommentMap((prev) => ({ ...prev, [`${post.id}:${idx}`]: cleaned }))
        }).catch(() => {})
      })
    }
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topWallIdsKey])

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
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h2 className="panel-title">{t('newspaper.wallTitle', { village: world.villageName })}</h2>
                {brainStatus && (
                  <span
                    className={`badge ${brainStatus.providers.gemini.configured || brainStatus.providers.openrouter.configured ? 'blue' : ''}`}
                    style={{ fontSize: '0.68rem', padding: '2px 7px' }}
                    title={`Gemini: ${brainStatus.providers.gemini.configured ? `${brainStatus.providers.gemini.usedToday}/${brainStatus.providers.gemini.budget}` : 'off'} · OpenRouter: ${brainStatus.providers.openrouter.configured ? `${brainStatus.providers.openrouter.usedToday}/${brainStatus.providers.openrouter.budget}` : 'off'}`}
                  >
                    <Sparkles size={10} />{' '}
                    {brainStatus.providers.gemini.configured || brainStatus.providers.openrouter.configured
                      ? 'IA ativa'
                      : 'Modo local'}
                  </span>
                )}
              </div>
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
            <div style={{ display: 'grid', gap: 12 }}>
              {filteredPosts.map((post) => {
                const aiText = aiWallMap[post.id]
                const isAiPost = Boolean(aiText)
                const moodClass = post.mood >= 20 ? 'pos' : post.mood <= -20 ? 'neg' : ''
                const moodEmoji = post.mood >= 20 ? '😊' : post.mood <= -20 ? '😔' : '😐'
                const [bgAvatar, fgAvatar] = avatarColorsFor(post.residentName)
                const authorMeta = residentById.get(post.residentId)
                const isLiked = Boolean(likedPostIds[post.id])
                const likeCount = post.likes + (isLiked ? 1 : 0)
                const hoursAgo = Math.max(0, world.clock.totalTicks - post.tick)
                const timeAgo = hoursAgo === 0 ? 'agora' : hoursAgo < 24 ? `há ${hoursAgo}h` : `há ${Math.floor(hoursAgo / 24)}d`
                return (
                  <article
                    key={post.id}
                    className={`memory-item ${moodClass}`}
                    style={{
                      padding: '13px 15px',
                      marginBottom: 0,
                      display: 'grid',
                      gap: 10,
                      borderRadius: 12,
                      boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        <span
                          aria-hidden="true"
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: '999px',
                            background: bgAvatar,
                            color: fgAvatar,
                            display: 'grid',
                            placeItems: 'center',
                            fontWeight: 700,
                            fontSize: '0.78rem',
                            flexShrink: 0,
                          }}
                        >
                          {initialsOf(post.residentName)}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: '0.88rem', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span>{post.residentName}</span>
                            <span title={t('newspaper.moodTitle')}>{moodEmoji}</span>
                            {isAiPost && (
                              <span className="badge blue" style={{ fontSize: '0.66rem', padding: '1px 6px' }}>
                                <Sparkles size={10} /> IA
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                            {authorMeta ? `${authorMeta.profession} · ${authorMeta.age} anos · ` : ''}
                            {timeAgo}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div style={{ fontSize: '0.9rem', lineHeight: 1.55, color: 'var(--text-primary)' }}>
                      {isAiPost ? aiText : post.text}
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 14,
                        paddingTop: 6,
                        borderTop: '1px solid var(--border)',
                        fontSize: '0.78rem',
                        color: 'var(--text-muted)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setLikedPostIds((prev) => ({ ...prev, [post.id]: !prev[post.id] }))}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          background: 'transparent',
                          border: 'none',
                          padding: '2px 4px',
                          cursor: 'pointer',
                          color: isLiked ? '#e11d48' : 'var(--text-muted)',
                          fontWeight: isLiked ? 700 : 500,
                          fontSize: '0.78rem',
                        }}
                      >
                        <Heart size={14} fill={isLiked ? '#e11d48' : 'none'} /> {likeCount} Gosto{likeCount === 1 ? '' : 's'}
                      </button>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <MessageSquare size={14} /> {post.comments.length} {post.comments.length === 1 ? 'comentário' : 'comentários'}
                      </span>
                    </div>

                    {post.comments.length > 0 && (
                      <div style={{ display: 'grid', gap: 7, paddingLeft: 10, borderLeft: '2px solid var(--border)' }}>
                        {post.comments.map((c, i) => {
                          const [cBg, cFg] = avatarColorsFor(c.residentName)
                          const aiComment = aiCommentMap[`${post.id}:${i}`]
                          return (
                            <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                              <span
                                aria-hidden="true"
                                style={{
                                  width: 24,
                                  height: 24,
                                  borderRadius: '999px',
                                  background: cBg,
                                  color: cFg,
                                  display: 'grid',
                                  placeItems: 'center',
                                  fontWeight: 700,
                                  fontSize: '0.64rem',
                                  flexShrink: 0,
                                  marginTop: 2,
                                }}
                              >
                                {initialsOf(c.residentName)}
                              </span>
                              <div
                                style={{
                                  flex: 1,
                                  minWidth: 0,
                                  fontSize: '0.81rem',
                                  lineHeight: 1.45,
                                  color: 'var(--text-secondary)',
                                  background: 'var(--bg-muted)',
                                  padding: '6px 10px',
                                  borderRadius: 10,
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 1 }}>
                                  <strong style={{ color: 'var(--text-primary)', fontSize: '0.8rem' }}>{c.residentName}</strong>
                                  {aiComment && (
                                    <span className="badge blue" style={{ fontSize: '0.6rem', padding: '0px 5px' }}>
                                      <Sparkles size={9} /> IA
                                    </span>
                                  )}
                                </div>
                                <span>{aiComment ?? c.text}</span>
                              </div>
                            </div>
                          )
                        })}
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
