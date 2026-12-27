import { Crosshair, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { temperamentLabel } from '../agents/personality'
import { skillOf, skillTitle } from '../agents/skills'
import type { Resident, WorldState } from '../types/simulation'
import { buildVillageAiContext, isAiEnabled, requestAiText } from '../engine/aiBrain'
import { PRESIDENT_INTERIM_LABEL, PRESIDENT_LABEL, isInterimPresident, isJuntaPresident } from '../engine/government'
import { eur } from '../format'
import { ARRIVAL_KIND_LABEL, arrivalWhenLabel } from '../engine/arrivals'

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

const FAMILY_ROLE_LABELS: Record<string, string> = {
  conjuge: 'cônjuge',
  pai: 'pai',
  mae: 'mãe',
  filho: 'filho',
  filha: 'filha',
  irmao: 'irmão',
  irma: 'irmã',
  avo: 'avô/avó',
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
      workplace ? `Trabalho/Escola: ${workplace.name}.` : 'Sem emprego ativo.',
      ...resident.memories.slice(0, 3).map((m) => m.summary),
    ].filter(Boolean)
    void requestAiText('reflexao', {
      facts,
      context: `Reflexão curta (2 frases na 1.ª pessoa) de ${resident.name} sobre o seu dia em ${world.villageName}.`,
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
    ['Fome', resident.needs.fome],
    ['Sono', resident.needs.sono],
    ['Energia', resident.needs.energia],
    ['Saúde', resident.needs.saude],
    ['Dinheiro', resident.needs.dinheiro],
    ['Socialização', resident.needs.socializacao],
    ['Diversão', resident.needs.diversao],
    ['Propósito', resident.needs.proposito],
  ]

  const bigFiveList: [string, number][] = [
    ['Abertura', resident.personality.abertura],
    ['Consciencios.', resident.personality.conscienciosidade],
    ['Extroversão', resident.personality.extroversao],
    ['Amabilidade', resident.personality.amabilidade],
    ['Neuroticismo', resident.personality.neuroticismo],
  ]

  return (
    <aside className="side-panel" id="resident-inspector">
      <div className="panel-header">
        <div style={{ flex: 1 }}>
          <h2 className="panel-title">{resident.name}</h2>
          <div className="panel-subtitle">
            {resident.age} anos · {resident.profession} · competência {Math.round(skillOf(resident))}/100 ({skillTitle(resident)})
            {resident.education && (
              <>
                <br />
                🎓 {resident.education.stage === 'basico'
                  ? `Ensino básico (${Math.round(resident.education.progress)}%)`
                  : resident.education.stage === 'secundario' || resident.education.stage === 'profissional'
                    ? `${resident.education.courseName} (${Math.round(resident.education.progress)}%)`
                    : resident.education.stage === 'concluido' && resident.education.qualification
                      ? `Formação concluída: ${resident.education.qualification}`
                      : resident.age < 6 ? 'Ainda sem idade escolar' : resident.age <= 18 ? 'Em idade escolar' : 'Sem formação registada'}
              </>
            )}
            {!resident.alive && ` · ${resident.gender === 'F' ? 'Falecida' : 'Falecido'} (${resident.birthYear}–${resident.deathYear})${resident.deathCause ? ` · causa: ${resident.deathCause}` : ''} · 🪦 Cemitério`}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
            <span className="badge blue">{temperamentLabel(resident)}</span>
            <span className="badge">Humor: {Math.round(resident.mood)}</span>
            {resident.isClergy && <span className="badge">Clero</span>}
            {resident.isSick && <span className="badge closed">Doente</span>}
            {resident.griefTicksLeft > 0 && <span className="badge warm">Em luto</span>}
            {resident.pregnancy && <span className="badge warm">Grávida ({resident.pregnancy.monthsRemaining}m)</span>}
            {isPresident && <span className="badge open">🏛️ {isInterimPresident(world, resident.id) ? PRESIDENT_INTERIM_LABEL : PRESIDENT_LABEL}</span>}
          </div>
        </div>
        <button type="button" className="zoom-btn" onClick={onClose} title="Fechar ficha" aria-label="Fechar ficha">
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
            <Crosshair size={13} /> {isFollowing ? 'A seguir' : 'Seguir'}
          </button>
        )}
      </div>

      {aiReflection && (
        <div className="info-box" style={{ marginBottom: 12 }}>
          <div className="info-label">💭 Reflexão de hoje</div>
          <p style={{ margin: '4px 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
            “{aiReflection}”
          </p>
        </div>
      )}

      <div className="info-grid">
        <div className="info-box">
          <div className="info-label">Saldo</div>
          <div className="info-value">{eur(resident.money)}</div>
        </div>
        <div className="info-box">
          <div className="info-label">Localização</div>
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
          <div className="info-label">Casa</div>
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
          <div className="info-label">Trabalho / Escola</div>
          <div className="info-value" style={{ fontSize: '0.8rem' }}>
            {workplace ? workplace.name : 'Sem emprego ativo'}
          </div>
        </div>
      </div>

      <div className="section-heading">🧭 Chegada à aldeia</div>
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
            <span><strong style={{ color: 'var(--text-secondary)' }}>Quando:</strong> {arrivalWhenLabel(resident.arrival)}</span>
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
            <span aria-hidden="true">📍</span>
            <span><strong style={{ color: 'var(--text-secondary)' }}>De onde:</strong> {resident.arrival.origin}</span>
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
            <span aria-hidden="true">🧳</span>
            <span><strong style={{ color: 'var(--text-secondary)' }}>Como:</strong> {resident.arrival.transport}</span>
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
            <span aria-hidden="true">💬</span>
            <span><strong style={{ color: 'var(--text-secondary)' }}>Porquê:</strong> {resident.arrival.reason}</span>
          </div>
          {resident.arrival.companionNames && resident.arrival.companionNames.length > 0 && (
            <div style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
              <span aria-hidden="true">👥</span>
              <span><strong style={{ color: 'var(--text-secondary)' }}>Com quem:</strong> {resident.arrival.companionNames.join(', ')}</span>
            </div>
          )}
          {resident.arrival.homeName && (
            <div style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
              <span aria-hidden="true">🏠</span>
              <span><strong style={{ color: 'var(--text-secondary)' }}>Instalou-se em:</strong> {resident.arrival.homeName}</span>
            </div>
          )}
        </div>
      ) : (
        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
          Sem registo de chegada — habitante de um save antigo ou de uma aldeia visitada.
        </div>
      )}

      <div className="section-heading">Atividade atual</div>
      <div className="list-item">{resident.currentAction}</div>

      <div className="section-heading">Necessidades</div>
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

      <div className="section-heading">Personalidade (Big Five)</div>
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

      <div className="section-heading">Valores, Gostos & Objetivo</div>
      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: 6 }}>
        <strong>Objetivo:</strong> {resident.lifeGoal}
      </div>
      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
        <strong>Valores:</strong> {resident.values.join(', ')}
      </div>
      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
        <strong>Gostos:</strong> {resident.likes.join(', ')}
      </div>

      <div className="section-heading">Relações & Família</div>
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
                {FAMILY_ROLE_LABELS[rel.familyRole] ?? rel.familyRole}
              </span>
            )}
            {!other?.alive && <span className="badge" style={{ marginLeft: 6 }}>†</span>}
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>
            Am:{rel.friendship} {rel.romance > 0 ? `♥${rel.romance}` : ''} {rel.rivalry > 0 ? `⚔${rel.rivalry}` : ''}
          </div>
        </button>
      ))}

      <div className="section-heading">Reflexões</div>
      {(resident.reflections?.length ?? 0) === 0 ? (
        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Ainda sem reflexão registada — surge na próxima reflexão semanal.</div>
      ) : resident.reflections!.slice(0,3).map((r,i)=>(
        <div key={`${r.tick}-${i}`} className={`memory-item ${r.sentiment>=2?'pos':r.sentiment<=-2?'neg':''}`}>
          <div>“{r.text}”</div>
          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>Sentimento {r.sentiment>0?`+${r.sentiment}`:r.sentiment}</div>
        </div>
      ))}
      <div className="section-heading">Memórias Episódicas ({resident.memories.length})</div>
      {resident.memories.length === 0 ? (
        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Ainda sem memórias registadas.</div>
      ) : (
        resident.memories.slice(0, 10).map((m) => (
          <div key={m.id} className={`memory-item ${m.valence >= 2 ? 'pos' : m.valence <= -2 ? 'neg' : ''}`}>
            <div>{m.summary}</div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>
              {String(m.day).padStart(2, '0')}/{String(m.month).padStart(2, '0')}/{m.year} · Importância {m.importance}/10
            </div>
          </div>
        ))
      )}
    </aside>
  )
}
