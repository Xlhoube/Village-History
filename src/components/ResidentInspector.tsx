import { Crosshair, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { temperamentLabel } from '../agents/personality'
import { skillOf, skillTitle } from '../agents/skills'
import type { Resident, WorldState } from '../types/simulation'
import { buildVillageAiContext, isAiEnabled, requestAiText } from '../engine/aiBrain'
import { PRESIDENT_INTERIM_LABEL, PRESIDENT_LABEL, isInterimPresident, isJuntaPresident } from '../engine/government'
import { eur } from '../format'
import { ARRIVAL_KIND_LABEL, arrivalWhenLabel } from '../engine/arrivals'
import { useI18n, tTemperament, type TKey } from '../i18n'

const aiReflectionCache = new Map<string, string>()

interface ResidentInspectorProps {
  resident: Resident
  world: WorldState
  isFollowing: boolean
  onClose: () => void
  onToggleFollow: () => void
  onSelectResident: (id: string) => void
  onSelectLocation: (id: string) => void
}

const FAMILY_ROLE_KEYS: Record<string, TKey> = {
  conjuge: 'residents.roleSpouse',
  pai: 'residents.roleFather',
  mae: 'residents.roleMother',
  filho: 'residents.roleSon',
  filha: 'residents.roleDaughter',
  irmao: 'residents.roleBrother',
  irma: 'residents.roleSister',
  avo: 'residents.roleGrandparent',
}

function barColor(value: number): string {
  if (value >= 65) return '#2f6f55'
  if (value >= 35) return '#c78b1e'
  return '#b8542f'
}

export function ResidentInspector({
  resident,
  world,
  isFollowing,
  onClose,
  onToggleFollow,
  onSelectResident,
  onSelectLocation,
}: ResidentInspectorProps) {
  const { t } = useI18n()
  const home = world.locations.find((l) => l.id === resident.homeId)
  const workplace = world.services.find((s) => s.id === resident.workplaceServiceId)
  const loc = world.locations.find((l) => l.id === resident.locationId)
  const isPresident = resident.alive && isJuntaPresident(world, resident.id)

  const reflectionKey = resident.alive
    ? `${world.villageName}:${resident.id}:${world.clock.year}-${world.clock.month}-${world.clock.day}`
    : null
  const [aiReflection, setAiReflection] = useState<string | null>(
    () => (reflectionKey ? aiReflectionCache.get(reflectionKey) ?? null : null),
  )

  useEffect(() => {
    if (!reflectionKey || !resident.alive) {
      setAiReflection(null)
      return
    }
    const cached = aiReflectionCache.get(reflectionKey)
    if (cached) {
      setAiReflection(cached)
      return
    }
    setAiReflection(null)
    if (!isAiEnabled()) return
    let cancelled = false
    const facts = [
      `Nome: ${resident.name}, ${resident.age} anos, ${resident.profession}.`,
      `Temperamento: ${temperamentLabel(resident)}. Humor: ${Math.round(resident.mood)}.`,
      loc ? `Local atual: ${loc.name}.` : '',
      workplace ? `Trabalho/Escola: ${workplace.name}.` : 'Sem emprego ativo.', // i18n-ignore
      ...resident.memories.slice(0, 3).map((m) => m.summary),
    ].filter(Boolean)
    void requestAiText('reflexao', {
      facts,
      context: `Reflexão curta (2 frases na 1.ª pessoa) de ${resident.name} sobre o seu dia em ${world.villageName}.`, // i18n-ignore
      village: buildVillageAiContext(world),
    }).then((res) => {
      if (cancelled || !res?.text) return
      aiReflectionCache.set(reflectionKey, res.text)
      setAiReflection(res.text)
    }).catch(() => {})
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reflectionKey])

  const topRelations = Object.values(resident.relationships)
    .map((rel) => ({ rel, other: world.residents.find((r) => r.id === rel.targetId) }))
    .filter((x) => Boolean(x.other))
    .sort((a, b) => {
      const scoreA = Math.abs(a.rel.friendship) + a.rel.romance * 1.5 + a.rel.rivalry + (a.rel.familyRole ? 80 : 0)
      const scoreB = Math.abs(b.rel.friendship) + b.rel.romance * 1.5 + b.rel.rivalry + (b.rel.familyRole ? 80 : 0)
      return scoreB - scoreA
    })
    .slice(0, 8)

  const needsList: [string, number][] = [
    [t('residents.needHunger'), resident.needs.fome],
    [t('residents.needSleep'), resident.needs.sono],
    [t('residents.needEnergy'), resident.needs.energia],
    [t('residents.needHealth'), resident.needs.saude],
    [t('residents.needMoney'), resident.needs.dinheiro],
    [t('residents.needSocial'), resident.needs.socializacao],
    [t('residents.needFun'), resident.needs.diversao],
    [t('residents.needPurpose'), resident.needs.proposito],
  ]

  const bigFiveList: [string, number][] = [
    [t('residents.traitOpenness'), resident.personality.abertura],
    [t('residents.traitConscientiousness'), resident.personality.conscienciosidade],
    [t('residents.traitExtraversion'), resident.personality.extroversao],
    [t('residents.traitAgreeableness'), resident.personality.amabilidade],
    [t('residents.traitNeuroticism'), resident.personality.neuroticismo],
  ]

  return (
    <aside className="side-panel" id="resident-inspector">
      <div className="panel-header">
        <div style={{ flex: 1 }}>
          <h2 className="panel-title">{resident.name}</h2>
          <div className="panel-subtitle">
            {t('residents.skillMeta', { age: resident.age, profession: resident.profession, skill: Math.round(skillOf(resident)), title: skillTitle(resident) })}
            {resident.age < 18 && resident.arrival && resident.arrival.kind !== 'nascimento' && (
              <>
                <br />
                🧭 Chegou de {resident.arrival.origin} com os pais
              </>
            )}
            {resident.education && (
              <>
                <br />
                🎓 {resident.education.stage === 'basico'
                  ? t('residents.eduBasic', { pct: Math.round(resident.education.progress) })
                  : resident.education.stage === 'secundario' || resident.education.stage === 'profissional'
                    ? t('residents.eduCourse', { course: resident.education.courseName ?? '', pct: Math.round(resident.education.progress) })
                    : resident.education.stage === 'concluido' && resident.education.qualification
                      ? t('residents.eduCompleted', { qual: resident.education.qualification })
                      : resident.age < 6 ? t('residents.eduTooYoung') : resident.age <= 18 ? t('residents.eduSchoolAge') : t('residents.eduNone')}
              </>
            )}
            {!resident.alive && t('residents.deceasedSuffix', {
              label: resident.gender === 'F' ? t('residents.deceasedFemale') : t('residents.deceasedMale'),
              birth: resident.birthYear,
              death: resident.deathYear ?? '',
              cause: resident.deathCause ? t('residents.causePrefix', { cause: resident.deathCause }) : '',
            })}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
            <span className="badge blue">{tTemperament(t, resident.temperament)}</span>
            <span className="badge">{t('residents.mood', { value: Math.round(resident.mood) })}</span>
            {resident.isClergy && <span className="badge">{t('residents.clergy')}</span>}
            {resident.isSick && <span className="badge closed">{t('residents.sick')}</span>}
            {resident.griefTicksLeft > 0 && <span className="badge warm">{t('residents.grieving')}</span>}
            {resident.pregnancy && <span className="badge warm">{t('residents.pregnant', { months: resident.pregnancy.monthsRemaining })}</span>}
            {isPresident && <span className="badge open">🏛️ {isInterimPresident(world, resident.id) ? PRESIDENT_INTERIM_LABEL : PRESIDENT_LABEL}</span>}
          </div>
        </div>
        <button type="button" className="zoom-btn" onClick={onClose} title={t('residents.closeProfile')} aria-label={t('residents.closeProfile')}>
          <X size={15} />
        </button>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
        {resident.alive && (
          <button
            type="button"
            className={`btn ${isFollowing ? 'primary' : ''}`}
            onClick={onToggleFollow}
            aria-pressed={isFollowing}
          >
            <Crosshair size={13} /> {isFollowing ? t('residents.following') : t('residents.follow')}
          </button>
        )}
      </div>

      {aiReflection && (
        <div className="info-box" style={{ marginBottom: 12 }}>
          <div className="info-label">{t('residents.todayReflection')}</div>
          <p style={{ margin: '4px 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
            “{aiReflection}”
          </p>
        </div>
      )}

      <div className="info-grid">
        <div className="info-box">
          <div className="info-label">{t('residents.balanceLabel')}</div>
          <div className="info-value">{eur(resident.money)}</div>
        </div>
        <div className="info-box">
          <div className="info-label">{t('residents.locationLabel')}</div>
          <div className="info-value" style={{ fontSize: '0.8rem' }}>
            {loc ? (
              <button type="button" className="link-btn" onClick={() => onSelectLocation(loc.id)}>
                {loc.name}
              </button>
            ) : (
              '—'
            )}
          </div>
        </div>
        <div className="info-box">
          <div className="info-label">{t('residents.homeLabel')}</div>
          <div className="info-value" style={{ fontSize: '0.8rem' }}>
            {home ? (
              <button type="button" className="link-btn" onClick={() => onSelectLocation(home.id)}>
                {home.name}
              </button>
            ) : (
              '—'
            )}
          </div>
        </div>
        <div className="info-box">
          <div className="info-label">{t('residents.workSchoolLabel')}</div>
          <div className="info-value" style={{ fontSize: '0.8rem' }}>
            {workplace ? workplace.name : t('residents.noActiveJob')}
          </div>
        </div>
      </div>

      <div className="section-heading">{t('residents.arrivalHeading')}</div>
      {resident.arrival ? (
        <div
          className="info-box"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            fontSize: '0.8rem',
            lineHeight: 1.5,
          }}
        >
          <div style={{ fontWeight: 700, fontSize: '0.84rem', color: 'var(--text-primary)', paddingBottom: 4, borderBottom: '1px solid var(--border)' }}>
            {ARRIVAL_KIND_LABEL[resident.arrival.kind]}
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
            <span aria-hidden="true">🗓️</span>
            <span><strong style={{ color: 'var(--text-secondary)' }}>{t('residents.arrivalWhen')}</strong> {arrivalWhenLabel(resident.arrival)}</span>
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
            <span aria-hidden="true">📍</span>
            <span><strong style={{ color: 'var(--text-secondary)' }}>{t('residents.arrivalFrom')}</strong> {resident.arrival.origin}</span>
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
            <span aria-hidden="true">🧳</span>
            <span><strong style={{ color: 'var(--text-secondary)' }}>{t('residents.arrivalHow')}</strong> {resident.arrival.transport}</span>
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
            <span aria-hidden="true">💬</span>
            <span><strong style={{ color: 'var(--text-secondary)' }}>{t('residents.arrivalWhy')}</strong> {resident.arrival.reason}</span>
          </div>
          {resident.arrival.companionNames && resident.arrival.companionNames.length > 0 && (
            <div style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
              <span aria-hidden="true">👥</span>
              <span><strong style={{ color: 'var(--text-secondary)' }}>{t('residents.arrivalWith')}</strong> {resident.arrival.companionNames.join(', ')}</span>
            </div>
          )}
          {resident.arrival.homeName && (
            <div style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
              <span aria-hidden="true">🏠</span>
              <span><strong style={{ color: 'var(--text-secondary)' }}>{t('residents.arrivalSettled')}</strong> {resident.arrival.homeName}</span>
            </div>
          )}
        </div>
      ) : (
        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
          {t('residents.noArrivalRecord')}
        </div>
      )}

      <div className="section-heading">{t('residents.currentActivity')}</div>
      <div className="list-item">{resident.currentAction}</div>

      <div className="section-heading">{t('residents.needsHeading')}</div>
      {needsList.map(([label, val]) => (
        <div key={label} className="bar-row">
          <span>{label}</span>
          <div className="bar-track">
            <div className="bar-fill" style={{ width: `${Math.round(val)}%`, background: barColor(val) }} />
          </div>
          <span style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: '0.72rem' }}>
            {Math.round(val)}
          </span>
        </div>
      ))}

      <div className="section-heading">{t('residents.personalityHeading')}</div>
      {bigFiveList.map(([label, val]) => (
        <div key={label} className="bar-row">
          <span>{label}</span>
          <div className="bar-track">
            <div className="bar-fill" style={{ width: `${Math.round(val)}%`, background: '#1f5c99' }} />
          </div>
          <span style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: '0.72rem' }}>
            {Math.round(val)}
          </span>
        </div>
      ))}

      <div className="section-heading">{t('residents.valuesHeading')}</div>
      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: 6 }}>
        <strong>{t('residents.goalLabel')}</strong> {resident.lifeGoal}
      </div>
      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
        <strong>{t('residents.valuesLabel')}</strong> {resident.values.join(', ')}
      </div>
      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
        <strong>{t('residents.likesLabel')}</strong> {resident.likes.join(', ')}
      </div>

      <div className="section-heading">{t('residents.relationsHeading')}</div>
      {topRelations.map(({ rel, other }) => (
        <button
          type="button"
          key={rel.targetId}
          className="list-item clickable"
          onClick={() => other && onSelectResident(other.id)}
        >
          <div>
            <strong>{other?.firstName}</strong>
            {rel.familyRole && (
              <span className="badge blue" style={{ marginLeft: 6 }}>
                {FAMILY_ROLE_KEYS[rel.familyRole] ? t(FAMILY_ROLE_KEYS[rel.familyRole]) : rel.familyRole}
              </span>
            )}
            {!other?.alive && <span className="badge" style={{ marginLeft: 6 }}>†</span>}
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>
            {t('residents.friendshipShort', { val: rel.friendship })} {rel.romance > 0 ? `♥${rel.romance}` : ''} {rel.rivalry > 0 ? `⚔${rel.rivalry}` : ''}
          </div>
        </button>
      ))}

      <div className="section-heading">{t('residents.reflectionsHeading')}</div>
      {(resident.reflections?.length ?? 0) === 0 ? (
        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{t('residents.noReflections')}</div>
      ) : resident.reflections!.slice(0, 3).map((r, i) => (
        <div key={`${r.tick}-${i}`} className={`memory-item ${r.sentiment >= 2 ? 'pos' : r.sentiment <= -2 ? 'neg' : ''}`}>
          <div>“{r.text}”</div>
          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>{t('residents.sentimentLabel', { val: r.sentiment > 0 ? `+${r.sentiment}` : r.sentiment })}</div>
        </div>
      ))}
      <div className="section-heading">{t('residents.memoriesHeading', { count: resident.memories.length })}</div>
      {resident.memories.length === 0 ? (
        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{t('residents.noMemories')}</div>
      ) : (
        resident.memories.slice(0, 10).map((m) => (
          <div key={m.id} className={`memory-item ${m.valence >= 2 ? 'pos' : m.valence <= -2 ? 'neg' : ''}`}>
            <div>{m.summary}</div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>
              {String(m.day).padStart(2, '0')}/{String(m.month).padStart(2, '0')}/{m.year}{t('residents.importanceLabel', { val: m.importance })}
            </div>
          </div>
        ))
      )}
    </aside>
  )
}
