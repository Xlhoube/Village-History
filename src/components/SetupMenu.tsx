// Menu de configuração antes de jogar: continuar a aldeia existente
// ou fundar uma nova (nome, bioma, habitantes, dificuldade e opções).
import { useEffect, useState } from 'react'
import { Bell, Music, Play, Sprout, Volume2, VolumeX } from 'lucide-react'
import { INITIAL_RESIDENT_PREVIEW } from '../agents/initialResidents'
import { BIOMES, DIFFICULTIES, biomeById, normalizeDemonym, professionForBiome, suggestDemonym } from '../engine/biomes'
import { generateNeighborVillages, type NeighborVillage } from '../engine/neighbors'
import {
  fetchCloudVillageVisit, listCloudVillages, type CloudVillageSummary,
} from '../engine/cloud'
import { VisitVillage } from './VisitVillage'
import type { MusicPrefs } from '../engine/ambientMusic'
import { readNotificationPrefs } from '../notifications'
import type { BiomeId, DifficultyId, Temperament, VillageSetup } from '../types/simulation'
import { THEME_OPTIONS, type ThemePreference } from '../theme'

export interface SetupChoices {
  setup: VillageSetup
  theme: ThemePreference
  music: MusicPrefs
  notifications: boolean
}

interface Props {
  hasSave: boolean
  currentVillageName?: string
  music: MusicPrefs
  onMusicChange: (p: MusicPrefs) => void
  theme: ThemePreference
  onThemeChange: (t: ThemePreference) => void
  onContinue: () => void
  onCreate: (choices: SetupChoices) => void
  cloudPairingCode?: string | null
  onLinkCode?: (code: string) => Promise<string | null>
  currentVillageId?: string
}

const TEMPERAMENTS: { value: Temperament; label: string }[] = [
  { value: 'calmo', label: 'Calmo' }, { value: 'alegre', label: 'Alegre' },
  { value: 'sociavel', label: 'Sociável' }, { value: 'reservado', label: 'Reservado' },
  { value: 'impulsivo', label: 'Impulsivo' }, { value: 'melancolico', label: 'Melancólico' },
]

export function SetupMenu({ hasSave, currentVillageName, music, onMusicChange, theme, onThemeChange, onContinue, onCreate, cloudPairingCode, onLinkCode, currentVillageId }: Props) {
  const [open, setOpen] = useState(!hasSave)
  const [name, setName] = useState('Valadares')
  // Gentílico: sugerido do nome até o utilizador o editar à mão.
  const [demonym, setDemonym] = useState(() => suggestDemonym('Valadares'))
  const [demonymTouched, setDemonymTouched] = useState(false)
  const changeName = (next: string) => {
    setName(next)
    if (!demonymTouched) setDemonym(suggestDemonym(next))
  }
  const [biome, setBiome] = useState<BiomeId>('costa')
  const [difficulty, setDifficulty] = useState<DifficultyId>('normal')
  const [notifications, setNotifications] = useState(() => readNotificationPrefs().enabled)
  const [residents, setResidents] = useState(() =>
    INITIAL_RESIDENT_PREVIEW.map((r) => ({ firstName: r.firstName, temperament: r.temperament })))
  const def = biomeById(biome)
  const [visiting, setVisiting] = useState<NeighborVillage | null>(null)
  const neighbors = generateNeighborVillages()
  // Aldeias reais da rede (Neon). Sem nuvem ou ainda sem aldeias,
  // ficam as vizinhas procedurais como antes.
  const [cloudVillages, setCloudVillages] = useState<CloudVillageSummary[]>([])
  const [cloudConfigured, setCloudConfigured] = useState<boolean | null>(null)
  const [linkCode, setLinkCode] = useState('')
  const [linkError, setLinkError] = useState<string | null>(null)
  const [linking, setLinking] = useState(false)
  const [copied, setCopied] = useState(false)
  const copyPairingCode = async () => {
    if (!cloudPairingCode) return
    try { await navigator.clipboard.writeText(cloudPairingCode); setCopied(true) }
    catch { setCopied(false) }
    window.setTimeout(() => setCopied(false), 2500)
  }
  useEffect(() => {
    let alive = true
    void listCloudVillages().then((result) => {
      if (!alive) return
      setCloudConfigured(result.configured)
      // Sem duplicadas (ex.: vários «Valadares» de aparelhos de teste):
      // uma por nome+bioma, a de maior população; no máximo 8 cartões.
      const byKey = new Map<string, CloudVillageSummary>()
      for (const v of result.villages) {
        if (v.id === currentVillageId) continue
        const key = `${v.name.trim().toLowerCase()}|${v.biome}`
        const prev = byKey.get(key)
        if (!prev || v.population > prev.population) byKey.set(key, v)
      }
      setCloudVillages([...byKey.values()].slice(0, 8))
    })
    return () => { alive = false }
  }, [currentVillageId])
  const visitCloud = async (summary: CloudVillageSummary) => {
    const village = await fetchCloudVillageVisit(summary.id)
    if (village) setVisiting(village)
  }
  const submitLinkCode = async () => {
    if (!onLinkCode || !linkCode.trim()) return
    setLinking(true); setLinkError(null)
    const error = await onLinkCode(linkCode.trim())
    setLinking(false)
    if (error) setLinkError(error)
    else setLinkCode('')
  }

  const create = () => {
    if (hasSave && !window.confirm(
      `Fundar «${name.trim() || 'Nova Aldeia'}» substitui a aldeia atual (${currentVillageName ?? 'guardada'}). O progresso atual perde-se. Continuar?`,
    )) return
    onCreate({
      setup: {
        villageName: name.trim() || 'Nova Aldeia',
        demonym: normalizeDemonym(demonym, name.trim() || 'Nova Aldeia'), biome, difficulty,
        residentOverrides: residents,
      },
      theme, music, notifications,
    })
  }

  return (
    <div className="setup-menu">
      {hasSave && (
        <button id="landing-entrar" type="button" className="btn primary landing-enter" onClick={onContinue} autoFocus>
          <Play size={16} /> Continuar {currentVillageName ?? 'a aldeia'}
        </button>
      )}
      <button type="button" className="btn setup-toggle" aria-expanded={open}
        onClick={() => setOpen((v) => !v)}>
        <Sprout size={16} /> {hasSave ? 'Fundar uma nova aldeia…' : 'Configurar a tua aldeia'}
      </button>

      <fieldset className="setup-neighbors">
        <legend>🧭 Aldeias vizinhas — visitar (só leitura)</legend>
        {cloudVillages.length > 0 ? (
          <>
            <div className="setup-grid">
              {cloudVillages.map((n) => (
                <button key={n.id} type="button" className="setup-card"
                  onClick={() => { void visitCloud(n) }}
                  aria-label={`Visitar ${n.name}, aldeia real de ${biomeById(n.biome).label}, só leitura`}>
                  <strong>{biomeById(n.biome).icon} {n.name}</strong>
                  <span>{biomeById(n.biome).label} · {n.population} {n.demonym ?? suggestDemonym(n.name)} · aldeia real</span>
                  <small>Produz {n.specialties.join(', ') || '—'} · falta-lhe {n.lacks.join(', ') || '—'}</small>
                </button>
              ))}
            </div>
            <p className="setup-note">Aldeias reais de outros jogadores, guardadas na nuvem. Cada uma com o seu desenho único — espreita o mapa, o mural e o jornal delas.</p>
          </>
        ) : (
          <>
            <div className="setup-grid">
              {neighbors.map((n) => (
                <button key={n.id} type="button" className="setup-card"
                  onClick={() => setVisiting(n)}
                  aria-label={`Visitar ${n.name}, aldeia de ${biomeById(n.biome).label}, só leitura`}>
                  <strong>{biomeById(n.biome).icon} {n.name}</strong>
                  <span>{biomeById(n.biome).label} · {n.population} {n.demonym}</span>
                  <small>Produz {n.specialties.join(', ')} · falta-lhe {n.lacks.join(', ')}</small>
                </button>
              ))}
            </div>
            <p className="setup-note">
              {cloudConfigured
                ? 'Ainda não há outras aldeias reais na rede — a tua será das primeiras. Entretanto, visita as vizinhas da região.'
                : 'Cada aldeia tem um desenho único, gerado só para ela — nenhuma é igual a outra. Espreita o mapa, o mural e o jornal delas.'}
            </p>
          </>
        )}
      </fieldset>

      <fieldset className="setup-neighbors">
        <legend>☁️ A tua aldeia em vários aparelhos</legend>
        {cloudPairingCode ? (
          <>
            <p className="setup-note">
              A aldeia está a guardar-se na nuvem. Para continuares a mesma aldeia
              noutro aparelho, cola lá este código de ligação — é a chave da aldeia,
              guarda-o só para ti:
            </p>
            <div className="setup-field">
              <input readOnly value={cloudPairingCode} aria-label="Código de ligação da aldeia"
                onFocus={(e) => e.target.select()} />
              <button type="button" className="btn" onClick={() => { void copyPairingCode() }}>
                {copied ? '✓ Copiado' : 'Copiar código'}
              </button>
            </div>
          </>
        ) : (
          <p className="setup-note">
            {cloudConfigured === false
              ? 'A nuvem ainda não está ligada neste servidor — a aldeia fica guardada neste aparelho.'
              : 'A ligar à nuvem… assim que a aldeia se guardar lá, aparece aqui o código para outros aparelhos.'}
          </p>
        )}
        {onLinkCode && (
          <div className="setup-field">
            <label>
              Tens um código de outro aparelho?
              <input value={linkCode} onChange={(e) => { setLinkCode(e.target.value); setLinkError(null) }}
                placeholder="Cola o código de ligação" aria-label="Código de ligação de outro aparelho" />
            </label>
            <button type="button" className="btn" disabled={linking || !linkCode.trim()}
              onClick={() => { void submitLinkCode() }}>
              {linking ? 'A ligar…' : 'Ligar esta aldeia'}
            </button>
            {linkError && <p className="setup-note" role="alert">{linkError}</p>}
          </div>
        )}
      </fieldset>
      {visiting && <VisitVillage village={visiting} onClose={() => setVisiting(null)} />}

      {open && (
        <form className="setup-form" onSubmit={(e) => { e.preventDefault(); create() }}>
          <fieldset>
            <legend>🏘️ A aldeia</legend>
            <label className="setup-field">Nome
              <input value={name} maxLength={40} onChange={(e) => changeName(e.target.value)}
                aria-label="Nome da aldeia" required />
            </label>
            <label className="setup-field">Nome dos habitantes (gentílico)
              <input value={demonym} maxLength={40}
                onChange={(e) => { setDemonym(e.target.value); setDemonymTouched(true) }}
                aria-label="Nome dos habitantes (gentílico)"
                placeholder={suggestDemonym(name)} />
            </label>
            <p className="setup-note">
              Como se chamam quem cá vive — ex.: os {normalizeDemonym(demonym, name)} de {name.trim() || 'Nova Aldeia'}.
              Aparece no jornal, no mural, nas conversas e na Junta. Podes mudar quando quiseres antes de fundar.
            </p>
            <div className="setup-suggestions" aria-label="Sugestões de nome">
              {def.nameSuggestions.map((n) => (
                <button key={n} type="button" className="chip" onClick={() => changeName(n)}>{n}</button>
              ))}
            </div>
            <div className="setup-grid" role="radiogroup" aria-label="Bioma">
              {BIOMES.map((b) => (
                <button key={b.id} type="button" role="radio" aria-checked={biome === b.id}
                  className={`setup-card ${biome === b.id ? 'active' : ''}`}
                  onClick={() => setBiome(b.id)}>
                  <strong>{b.icon} {b.label}</strong>
                  <span>{b.description}</span>
                  <small>Produz: {b.specialties.join(', ')} · Falta-lhe: {b.lacks.join(', ')}</small>
                </button>
              ))}
            </div>
            <p className="setup-note">
              Um dia, aldeias vizinhas vão trocar o que produzem pelo que lhes falta —
              peixe da costa por queijo da montanha. O bioma fica guardado para isso.
            </p>
          </fieldset>

          <fieldset>
            <legend>👥 Primeiros habitantes</legend>
            <p className="setup-note">Dá-lhes o nome e o feitio que quiseres; o resto da vida tratam eles.</p>
            <div className="setup-residents">
              {INITIAL_RESIDENT_PREVIEW.map((r, i) => (
                <div key={i} className="setup-resident">
                  <input value={residents[i].firstName} maxLength={24}
                    aria-label={`Nome do habitante ${i + 1} (${professionForBiome(r.profession, biome)})`}
                    onChange={(e) => setResidents((prev) => prev.map((x, j) => j === i ? { ...x, firstName: e.target.value } : x))} />
                  <span>{professionForBiome(r.profession, biome)}, {r.age}</span>
                  <select value={residents[i].temperament}
                    aria-label={`Personalidade de ${residents[i].firstName}`}
                    onChange={(e) => setResidents((prev) => prev.map((x, j) => j === i ? { ...x, temperament: e.target.value as Temperament } : x))}>
                    {TEMPERAMENTS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </div>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend>⚖️ Dificuldade e recursos</legend>
            <div className="setup-grid" role="radiogroup" aria-label="Dificuldade">
              {DIFFICULTIES.map((d) => (
                <button key={d.id} type="button" role="radio" aria-checked={difficulty === d.id}
                  className={`setup-card ${difficulty === d.id ? 'active' : ''}`}
                  onClick={() => setDifficulty(d.id)}>
                  <strong>{d.label}</strong><span>{d.description}</span>
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend>🎛️ Opções</legend>
            <div className="setup-options">
              <div className="theme-bar" role="group" aria-label="Tema">
                {THEME_OPTIONS.map((opt) => (
                  <button key={opt.value} type="button"
                    className={`theme-btn ${theme === opt.value ? 'active' : ''}`}
                    aria-pressed={theme === opt.value}
                    onClick={() => onThemeChange(opt.value)}>{opt.label}</button>
                ))}
              </div>
              <button type="button" className="btn" aria-pressed={music.enabled}
                onClick={() => onMusicChange({ ...music, enabled: !music.enabled })}>
                {music.enabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
                Música {music.enabled ? 'ligada' : 'desligada'}
              </button>
              <label className="landing-volume">
                <Music size={14} aria-hidden="true" />
                <span className="sr-only">Volume da música</span>
                <input type="range" min={0} max={100} value={Math.round(music.volume * 100)}
                  disabled={!music.enabled} aria-label="Volume da música"
                  onChange={(e) => onMusicChange({ ...music, volume: Number(e.target.value) / 100 })} />
              </label>
              <button type="button" className="btn" aria-pressed={notifications}
                onClick={() => setNotifications((v) => !v)}>
                <Bell size={15} /> Notificações {notifications ? 'ligadas' : 'desligadas'}
              </button>
            </div>
            <p className="setup-note">Notificações de casamentos, nascimentos e outros momentos grandes — a permissão é pedida ao fundar.</p>
          </fieldset>

          <button type="submit" className="btn primary landing-enter">
            <Sprout size={16} /> Fundar {name.trim() || 'a aldeia'} {def.icon}
          </button>
        </form>
      )}
    </div>
  )
}
