// Menu de configuração antes de jogar: continuar a aldeia existente
// ou fundar uma nova (nome, bioma, habitantes e opções).
import { useEffect, useState, type ReactNode } from 'react'
import { Bell, Compass, Dices, House, PenLine, Play, Sprout, UserRound, Volume2, VolumeX } from 'lucide-react'
import { COLONIST_PREVIEW } from '../agents/initialResidents'
import {
  generateRandomResidents, personalityForTemperament, rerollResident,
} from '../engine/randomResidents'
import { BIOMES, biomeById, normalizeDemonym, professionForBiome, suggestDemonym } from '../engine/biomes'
import { generateNeighborVillages, type NeighborVillage } from '../engine/neighbors'
import {
  fetchCloudVillageVisit, listCloudVillages, loginAccount, readIdentity,
  recoverAccount, registerAccount,
  type CloudIdentity, type CloudVillageSummary,
} from '../engine/cloud'
import { VisitVillage } from './VisitVillage'
import type { AmbientPrefs } from '../engine/ambientSound'
import { readNotificationPrefs } from '../notifications'
import type {
  BiomeId, ResidentSetupOverride, Temperament, VillageSetup,
} from '../types/simulation'
import { THEME_OPTIONS, type ThemePreference } from '../theme'

export interface SetupChoices {
  setup: VillageSetup
  theme: ThemePreference
  sound: AmbientPrefs
  notifications: boolean
}

interface Props {
  hasSave: boolean
  /** Abrir já com o formulário de fundação expandido (reinício). */
  initialOpen?: boolean
  currentVillageName?: string
  sound: AmbientPrefs
  onSoundChange: (p: AmbientPrefs) => void
  theme: ThemePreference
  onThemeChange: (t: ThemePreference) => void
  onContinue: () => void
  onCreate: (choices: SetupChoices) => Promise<void> | void
  cloudPairingCode?: string | null
  onLinkCode?: (code: string) => Promise<string | null>
  currentVillageId?: string
  accountEmail?: string | null
  onAccount?: (identity: CloudIdentity) => Promise<void>
  onLogout?: () => Promise<void>
  /** Ações da aldeia atual (apagar, instalar) — só no separador da aldeia. */
  children?: ReactNode
}

const TEMPERAMENTS: { value: Temperament; label: string }[] = [
  { value: 'calmo', label: 'Calmo' }, { value: 'alegre', label: 'Alegre' },
  { value: 'sociavel', label: 'Sociável' }, { value: 'reservado', label: 'Reservado' },
  { value: 'impulsivo', label: 'Impulsivo' }, { value: 'melancolico', label: 'Melancólico' },
]

export function SetupMenu({ hasSave, initialOpen = false, currentVillageName, sound, onSoundChange, theme, onThemeChange, onContinue, onCreate, cloudPairingCode, onLinkCode, currentVillageId, accountEmail, onAccount, onLogout, children }: Props) {
  const [open, setOpen] = useState(initialOpen || !hasSave)
  // Menu principal em três páginas separadas, uma de cada vez:
  // a minha aldeia (continuar/fundar), conta (login) e vizinhas.
  const [section, setSection] = useState<'aldeia' | 'conta' | 'vizinhas'>('aldeia')
  const [name, setName] = useState('Valadares')
  // Gentílico: sugerido do nome até o utilizador o editar à mão.
  const [demonym, setDemonym] = useState(() => suggestDemonym('Valadares'))
  const [demonymTouched, setDemonymTouched] = useState(false)
  const changeName = (next: string) => {
    setName(next)
    if (!demonymTouched) setDemonym(suggestDemonym(next))
  }
  // Reinício: cair direto no formulário de configuração, sem ter de
  // passar pelas vizinhas/conta nem procurar o botão de fundar.
  useEffect(() => {
    if (!initialOpen) return
    const t = window.setTimeout(() => {
      document.getElementById('configuracao-fundacao')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      document.getElementById('setup-village-name')?.focus({ preventScroll: true })
    }, 60)
    return () => window.clearTimeout(t)
  }, [initialOpen])
  const [biome, setBiome] = useState<BiomeId>('costa')
  const [notifications, setNotifications] = useState(() => readNotificationPrefs().enabled)
  // Primeiros habitantes: gerar aleatório ou escrever nome a nome.
  const [residentMode, setResidentMode] = useState<'aleatorio' | 'manual'>('manual')
  const [residents, setResidents] = useState<Required<ResidentSetupOverride>[]>(() =>
    COLONIST_PREVIEW.map((r) => ({
      firstName: r.firstName, temperament: r.temperament,
      personality: { ...r.personality },
    })))
  const generateNewResidents = () =>
    setResidents(generateRandomResidents(COLONIST_PREVIEW))
  const chooseResidentMode = (mode: 'aleatorio' | 'manual') => {
    setResidentMode(mode)
    // Aleatório gera logo um conjunto novo; manual mantém os nomes atuais
    // para editar nome a nome, sem perder o que já lá está.
    if (mode === 'aleatorio') generateNewResidents()
  }
  const def = biomeById(biome)
  const [visiting, setVisiting] = useState<NeighborVillage | null>(null)
  const neighbors = generateNeighborVillages()
  // Aldeias reais da rede (Neon). Sem nuvem ou ainda sem aldeias,
  // ficam as vizinhas procedurais como antes.
  const [cloudVillages, setCloudVillages] = useState<CloudVillageSummary[]>([])
  const [cloudConfigured, setCloudConfigured] = useState<boolean | null>(null)
  const [cloudError, setCloudError] = useState<string | null>(null)
  const [visitError, setVisitError] = useState<string | null>(null)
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
  const loadCloudList = async () => {
    setCloudError(null)
    try {
      const result = await listCloudVillages()
      setCloudConfigured(result.configured)
      if (result.error) {
        setCloudVillages([])
        setCloudError('Não foi possível contactar a rede de aldeias agora.')
        return
      }
      // Sem duplicadas (ex.: vários «Valadares» de aparelhos de teste):
      // uma por nome+bioma, a de maior população; até 50 cartões.
      const byKey = new Map<string, CloudVillageSummary>()
      for (const v of result.villages) {
        if (v.id === currentVillageId) continue
        const key = `${v.name.trim().toLowerCase()}|${v.biome}`
        const prev = byKey.get(key)
        if (!prev || v.population > prev.population) byKey.set(key, v)
      }
      setCloudVillages(
        [...byKey.values()]
          .sort((a, b) => b.population - a.population || a.name.localeCompare(b.name, 'pt-PT'))
          .slice(0, 50),
      )
    } catch {
      setCloudConfigured(false)
      setCloudVillages([])
      setCloudError('Não foi possível contactar a rede de aldeias agora.')
    }
  }
  useEffect(() => {
    let alive = true
    void listCloudVillages().then((result) => {
      if (!alive) return
      setCloudConfigured(result.configured)
      if (result.error) {
        setCloudVillages([])
        setCloudError('Não foi possível contactar a rede de aldeias agora.')
        return
      }
      setCloudError(null)
      // Sem duplicadas (ex.: vários «Valadares» de aparelhos de teste):
      // uma por nome+bioma, a de maior população; até 50 cartões.
      const byKey = new Map<string, CloudVillageSummary>()
      for (const v of result.villages) {
        if (v.id === currentVillageId) continue
        const key = `${v.name.trim().toLowerCase()}|${v.biome}`
        const prev = byKey.get(key)
        if (!prev || v.population > prev.population) byKey.set(key, v)
      }
      setCloudVillages(
        [...byKey.values()]
          .sort((a, b) => b.population - a.population || a.name.localeCompare(b.name, 'pt-PT'))
          .slice(0, 50),
      )
    }).catch(() => {
      if (!alive) return
      setCloudConfigured(false)
      setCloudVillages([])
      setCloudError('Não foi possível contactar a rede de aldeias agora.')
    })
    return () => { alive = false }
  }, [currentVillageId])
  const visitCloud = async (summary: CloudVillageSummary) => {
    setVisitError(null)
    try {
      const village = await fetchCloudVillageVisit(summary.id)
      if (village) setVisiting(village)
      else setVisitError('Não foi possível abrir esta aldeia agora. Tenta outra vez.')
    } catch {
      setVisitError('Não foi possível abrir esta aldeia agora. Tenta outra vez.')
    }
  }
  const [authMode, setAuthMode] = useState<'entrar' | 'registar' | 'recuperar'>('entrar')
  const [authEmail, setAuthEmail] = useState('')
  const [authPassword, setAuthPassword] = useState('')
  const [authRecovery, setAuthRecovery] = useState('')
  const [authError, setAuthError] = useState<string | null>(null)
  const [authBusy, setAuthBusy] = useState(false)
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null)
  const [recoveryCopied, setRecoveryCopied] = useState(false)
  const [authSuccess, setAuthSuccess] = useState<string | null>(null)
  const scrollToId = (id: string) => {
    window.setTimeout(() => document.getElementById(id)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60)
  }
  const submitAuth = async () => {
    if (authBusy) return
    const email = authEmail.trim()
    // Validação nossa, com mensagem visível: a bolha nativa do browser
    // em móvel/PWA pode ficar fora do ecrã e parecer que nada acontece.
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      setAuthError('Escreve um email válido, por exemplo nome@email.pt.')
      document.getElementById('setup-account-email')?.focus()
      return
    }
    if (authMode === 'recuperar' && !authRecovery.trim()) {
      setAuthError('Escreve o código de recuperação que guardaste ao criar a conta.')
      document.getElementById('setup-account-recovery')?.focus()
      return
    }
    if (authPassword.length < 8) {
      setAuthError('A palavra-passe precisa de pelo menos 8 caracteres.')
      document.getElementById('setup-account-password')?.focus()
      return
    }
    setAuthBusy(true); setAuthError(null); setAuthSuccess(null)
    try {
      const current = readIdentity()
      const outcome = authMode === 'registar'
        ? await registerAccount(email, authPassword, current)
        : authMode === 'recuperar'
          ? await recoverAccount(email, authRecovery.trim(), authPassword)
          : await loginAccount(email, authPassword, current)
      if (outcome.kind === 'error') {
        setAuthError(outcome.message); scrollToId('setup-account-feedback'); return
      }
      setAuthPassword(''); setAuthRecovery('')
      if (outcome.result.recoveryCode) setRecoveryCode(outcome.result.recoveryCode)
      setAuthSuccess(outcome.result.alreadyRegistered
        ? 'Essa conta já existia — sessão iniciada com a palavra-passe que escreveste.'
        : authMode === 'registar'
          ? 'Conta criada e sessão iniciada. Guarda o código de recuperação abaixo.'
          : 'Sessão iniciada.')
      await onAccount?.(outcome.result.identity)
      scrollToId('setup-account-feedback')
    } catch (err) {
      setAuthError(err instanceof Error ? err.message
        : 'A conta foi tratada, mas não consegui ligar a aldeia agora. Tenta entrar outra vez.')
      scrollToId('setup-account-feedback')
    } finally {
      setAuthBusy(false)
    }
  }
  const submitLinkCode = async () => {
    if (!onLinkCode || !linkCode.trim()) return
    setLinking(true); setLinkError(null)
    const error = await onLinkCode(linkCode.trim())
    setLinking(false)
    if (error) setLinkError(error)
    else setLinkCode('')
  }

  const [createBusy, setCreateBusy] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [confirmCreate, setConfirmCreate] = useState(false)
  const create = async (confirmed = false) => {
    if (createBusy) return
    if (!name.trim()) {
      setCreateError('Dá um nome à aldeia antes de fundar.')
      document.getElementById('setup-village-name')?.focus()
      return
    }
    if (residents.some((r) => !r.firstName.trim())) {
      setCreateError('Todos os primeiros habitantes precisam de nome.')
      scrollToId('configuracao-fundacao')
      return
    }
    // Confirmação inline: confirmação nativa em PWA móvel pode não aparecer
    // ou ser dispensado sem rasto, e parecia que o botão não fazia nada.
    if (hasSave && !confirmed) {
      setConfirmCreate(true); setCreateError(null)
      scrollToId('setup-create-confirm')
      return
    }
    setCreateBusy(true); setCreateError(null)
    try {
      await onCreate({
        setup: {
          villageName: name.trim(),
          demonym: normalizeDemonym(demonym, name.trim()), biome,
          residentOverrides: residents,
        },
        theme, sound, notifications,
      })
      setConfirmCreate(false)
    } catch (err) {
      setCreateError(err instanceof Error ? err.message
        : 'Não consegui fundar a aldeia. A aldeia atual continua guardada — tenta outra vez.')
      scrollToId('setup-create-feedback')
    } finally {
      setCreateBusy(false)
    }
  }

  return (
    <div className="setup-menu">
      <nav className="setup-main-nav" role="tablist" aria-label="Menu principal">
        {([
          ['aldeia', 'Minha aldeia', House],
          ['conta', 'Conta', UserRound],
          ['vizinhas', 'Vizinhas', Compass],
        ] as const).map(([id, label, Icon]) => (
          <button key={id} type="button" role="tab" id={`menu-tab-${id}`}
            aria-selected={section === id} aria-controls={`menu-panel-${id}`}
            className={`setup-main-tab ${section === id ? 'active' : ''}`}
            onClick={() => setSection(id)}>
            <Icon size={18} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </nav>
      {section === 'aldeia' && (
      <section id="menu-panel-aldeia" role="tabpanel" aria-labelledby="menu-tab-aldeia"
        className="setup-main-panel">
      {hasSave && (
        <button id="landing-entrar" type="button" className="btn primary landing-enter" onClick={onContinue} autoFocus>
          <Play size={16} /> Continuar {currentVillageName ?? 'a aldeia'}
        </button>
      )}
      <button type="button" className="btn setup-toggle" aria-expanded={open}
        onClick={() => {
          const next = !open
          setOpen(next)
          if (next) {
            window.setTimeout(() => {
              document.getElementById('configuracao-fundacao')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              document.getElementById('setup-village-name')?.focus({ preventScroll: true })
            }, 60)
          }
        }}>
        <Sprout size={16} /> {hasSave ? 'Fundar uma nova aldeia…' : 'Configurar a tua aldeia'}
      </button>

      {open && (
        <form id="configuracao-fundacao" className="setup-form" noValidate onSubmit={(e) => { e.preventDefault(); void create() }}>
          <fieldset>
            <legend>🏘️ A aldeia</legend>
            <label className="setup-field">Nome
              <input id="setup-village-name" value={name} maxLength={40} onChange={(e) => changeName(e.target.value)}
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
                  <img
                    src={`/biomes/${b.id}.jpg`}
                    alt={b.label}
                    style={{ width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', borderRadius: 10, marginBottom: 6, display: 'block' }}
                  />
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
            <legend>👥 Dois casais de colonos</legend>
            <p className="setup-note">A aldeia começa só com estes dois casais, uma praça e duas casas — sem serviços. Novos colonos chegam com as semanas e cada edifício nasce quando fizer falta, com autorização da Junta.</p>
            <div className="setup-grid" role="radiogroup" aria-label="Como escolher os primeiros habitantes">
              <button type="button" role="radio" aria-checked={residentMode === 'aleatorio'}
                className={`setup-card ${residentMode === 'aleatorio' ? 'active' : ''}`}
                onClick={() => chooseResidentMode('aleatorio')}>
                <strong><Dices size={15} /> Gerar aleatório</strong>
                <span>Nomes e personalidades ao acaso, sem repetidos.</span>
              </button>
              <button type="button" role="radio" aria-checked={residentMode === 'manual'}
                className={`setup-card ${residentMode === 'manual' ? 'active' : ''}`}
                onClick={() => chooseResidentMode('manual')}>
                <strong><PenLine size={15} /> Escrever nome a nome</strong>
                <span>Tu escolhes o nome e o feitio de cada um.</span>
              </button>
            </div>
            {residentMode === 'aleatorio' ? (
              <>
                <button type="button" className="btn" onClick={generateNewResidents}>
                  <Dices size={15} /> Gerar novos aleatórios
                </button>
                <p className="setup-note">
                  Não gostas de algum? Toca no dado ao lado dele para trocar só esse —
                  ou escreve por cima do nome e muda a personalidade, fica como quiseres.
                </p>
              </>
            ) : (
              <p className="setup-note">Dá-lhes o nome e o feitio que quiseres; o resto da vida tratam eles.</p>
            )}
            <div className="setup-residents">
              {COLONIST_PREVIEW.map((r, i) => (
                <div key={i} className="setup-resident">
                  <input value={residents[i].firstName} maxLength={24}
                    aria-label={`Nome do habitante ${i + 1} (${professionForBiome(r.profession, biome)})`}
                    onChange={(e) => setResidents((prev) => prev.map((x, j) => j === i ? { ...x, firstName: e.target.value } : x))} />
                  <span>{professionForBiome(r.profession, biome)}, {r.age}</span>
                  <button type="button" className="btn setup-reroll"
                    aria-label={`Gerar outro nome e personalidade para o habitante ${i + 1}`}
                    title="Gerar outro aleatório só para este"
                    onClick={() => setResidents((prev) => prev.map((x, j) => j === i
                      ? rerollResident(r, prev.filter((_, k) => k !== i).map((y) => y.firstName))
                      : x))}>
                    <Dices size={15} />
                  </button>
                  <select value={residents[i].temperament}
                    aria-label={`Personalidade de ${residents[i].firstName || `habitante ${i + 1}`}`}
                    onChange={(e) => {
                      const temperament = e.target.value as Temperament
                      setResidents((prev) => prev.map((x, j) => j === i
                        ? { ...x, temperament, personality: personalityForTemperament(temperament) }
                        : x))
                    }}>
                    {TEMPERAMENTS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </div>
              ))}
            </div>
          </fieldset>

          <p className="setup-note">⚖️ Sem dificuldade à escolha: todas as aldeias começam com os mesmos recursos — justo entre jogadores. O bioma muda só o que cada uma produz e o que lhe falta.</p>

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
              <button type="button" className="btn" aria-pressed={sound.enabled}
                onClick={() => onSoundChange({ ...sound, enabled: !sound.enabled })}>
                {sound.enabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
                Som ambiente {sound.enabled ? 'ligado' : 'desligado'}
              </button>
              <label className="landing-volume">
                <Volume2 size={14} aria-hidden="true" />
                <span className="sr-only">Volume do som ambiente</span>
                <input type="range" min={0} max={100} value={Math.round(sound.volume * 100)}
                  disabled={!sound.enabled} aria-label="Volume do som ambiente"
                  onChange={(e) => onSoundChange({ ...sound, volume: Number(e.target.value) / 100 })} />
              </label>
              <button type="button" className="btn" aria-pressed={notifications}
                onClick={() => setNotifications((v) => !v)}>
                <Bell size={15} /> Notificações {notifications ? 'ligadas' : 'desligadas'}
              </button>
            </div>
            <p className="setup-note">Notificações de casamentos, nascimentos e outros momentos grandes — a permissão é pedida ao fundar.</p>
          </fieldset>

          {confirmCreate && hasSave && (
            <div id="setup-create-confirm" className="setup-field" role="alertdialog"
              aria-label="Confirmar fundação da nova aldeia">
              <p className="setup-note">
                Fundar <strong>«{name.trim()}»</strong> substitui a aldeia atual
                ({currentVillageName ?? 'guardada'}) neste aparelho e passa a ser
                a aldeia da tua conta. O progresso atual perde-se. Continuar?
              </p>
              <button type="button" className="btn" disabled={createBusy}
                onClick={() => setConfirmCreate(false)}>Cancelar</button>
              <button type="button" className="btn primary" disabled={createBusy}
                onClick={() => { void create(true) }}>
                {createBusy ? 'A fundar…' : `Sim, fundar ${name.trim()}`}
              </button>
            </div>
          )}
          <div id="setup-create-feedback" aria-live="polite">
            {createError && <p className="setup-note" role="alert">⚠️ {createError}</p>}
          </div>
          <button type="submit" className="btn primary landing-enter" disabled={createBusy}>
            <Sprout size={16} /> {createBusy ? 'A fundar…' : `Fundar ${name.trim() || 'a aldeia'} ${def.icon}`}
          </button>
        </form>
      )}
      {children}
      </section>
      )}
      {section === 'conta' && (
      <section id="menu-panel-conta" role="tabpanel" aria-labelledby="menu-tab-conta"
        className="setup-main-panel">
      <fieldset className="setup-neighbors">
        <legend>👤 A tua conta</legend>
        {accountEmail ? (
          <>
            <p className="setup-note">
              Com sessão iniciada como <strong>{accountEmail}</strong>. Noutro aparelho,
              entra com o mesmo email e palavra-passe e a aldeia aparece lá — sem códigos.
            </p>
            {onLogout && (
              <button type="button" className="btn" onClick={() => { void onLogout() }}>
                Sair neste aparelho
              </button>
            )}
          </>
        ) : (
          <>
            <p className="setup-note">
              Cria conta com email e palavra-passe e a aldeia acompanha-te em
              qualquer aparelho: telemóvel, PC, o que for. A aldeia atual fica
              ligada à conta, sem perder nada.
            </p>
            <div className="theme-bar" role="group" aria-label="Conta">
              {([['entrar', 'Entrar'], ['registar', 'Criar conta'], ['recuperar', 'Recuperar']] as const).map(([mode, label]) => (
                <button key={mode} type="button"
                  className={`theme-btn ${authMode === mode ? 'active' : ''}`}
                  aria-pressed={authMode === mode}
                  onClick={() => { setAuthMode(mode); setAuthError(null) }}>{label}</button>
              ))}
            </div>
            <form noValidate onSubmit={(e) => { e.preventDefault(); void submitAuth() }}>
              <label className="setup-field">Email
                <input id="setup-account-email" type="email" autoComplete="email" required value={authEmail}
                  onChange={(e) => { setAuthEmail(e.target.value); setAuthError(null) }}
                  placeholder="o-teu@email.pt" aria-label="Email da conta" />
              </label>
              {authMode === 'recuperar' && (
                <label className="setup-field">Código de recuperação
                  <input id="setup-account-recovery" required value={authRecovery}
                    onChange={(e) => { setAuthRecovery(e.target.value); setAuthError(null) }}
                    placeholder="aldeia-xxxx-xxxx-xxxx" aria-label="Código de recuperação" />
                </label>
              )}
              <label className="setup-field">
                {authMode === 'recuperar' ? 'Palavra-passe nova' : 'Palavra-passe'}
                <input id="setup-account-password" type="password" required minLength={8} value={authPassword}
                  autoComplete={authMode === 'entrar' ? 'current-password' : 'new-password'}
                  onChange={(e) => { setAuthPassword(e.target.value); setAuthError(null) }}
                  placeholder="8 ou mais caracteres" aria-label="Palavra-passe" />
              </label>
              <button type="submit" className="btn primary" disabled={authBusy}>
                {authBusy ? 'Um momento…'
                  : authMode === 'registar' ? 'Criar conta e ligar a aldeia'
                  : authMode === 'recuperar' ? 'Definir palavra-passe nova'
                  : 'Entrar'}
              </button>
              <div id="setup-account-feedback" aria-live="polite">
                {authError && <p className="setup-note" role="alert">⚠️ {authError}</p>}
                {authSuccess && <p className="setup-note" role="status">✅ {authSuccess}</p>}
              </div>
            </form>
          </>
        )}
        {authSuccess && accountEmail && (
          <p id="setup-account-feedback" className="setup-note" role="status">✅ {authSuccess}</p>
        )}
        {recoveryCode && (
          <div className="setup-field">
            <p className="setup-note" role="status">
              🔑 Guarda este código de recuperação num sítio seguro — é a única
              forma de recuperar a conta se esqueceres a palavra-passe, e só
              aparece agora:
            </p>
            <input readOnly value={recoveryCode} aria-label="Código de recuperação da conta"
              onFocus={(e) => e.target.select()} />
            <button type="button" className="btn" onClick={() => {
              void navigator.clipboard.writeText(recoveryCode)
                .then(() => setRecoveryCopied(true)).catch(() => setRecoveryCopied(false))
            }}>{recoveryCopied ? '✓ Copiado' : 'Copiar código'}</button>
            <button type="button" className="btn" onClick={() => setRecoveryCode(null)}>
              Já guardei
            </button>
          </div>
        )}
        <details>
          <summary className="setup-note">Sem conta? Código de ligação antigo</summary>
          {cloudPairingCode ? (
            <>
              <p className="setup-note">
                Alternativa antiga: cola este código noutro aparelho para continuar
                a mesma aldeia. É a chave da aldeia, guarda-o só para ti:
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
                : 'A ligar à nuvem…'}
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
        </details>
      </fieldset>
      </section>
      )}
      {section === 'vizinhas' && (
      <section id="menu-panel-vizinhas" role="tabpanel" aria-labelledby="menu-tab-vizinhas"
        className="setup-main-panel">
      <fieldset className="setup-neighbors">
        <legend>🧭 Aldeias vizinhas — visitar (só leitura)</legend>
        {visitError && (
          <p className="setup-note" role="alert" style={{ color: 'var(--perigo)' }}>
            {visitError}
          </p>
        )}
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
            {cloudError && (
              <div role="alert" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <span className="setup-note" style={{ color: 'var(--perigo)', margin: 0 }}>{cloudError}</span>
                <button type="button" className="btn" onClick={() => { void loadCloudList() }}>
                  Tentar novamente
                </button>
              </div>
            )}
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
              {cloudError
                ? 'Entretanto, podes visitar as vizinhas da região.'
                : cloudConfigured
                  ? 'Ainda não há outras aldeias reais na rede — a tua será das primeiras. Entretanto, visita as vizinhas da região.'
                  : 'Cada aldeia tem um desenho único, gerado só para ela — nenhuma é igual a outra. Espreita o mapa, o mural e o jornal delas.'}
            </p>
          </>
        )}
      </fieldset>
      </section>
      )}

      {visiting && <VisitVillage village={visiting} onClose={() => setVisiting(null)} />}

    </div>
  )
}
