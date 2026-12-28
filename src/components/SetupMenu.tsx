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
import { tBiome, tTemperament, tTheme, useT } from '../i18n'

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

const TEMPERAMENTS: Temperament[] = ['calmo', 'alegre', 'sociavel', 'reservado', 'impulsivo', 'melancolico']

export function SetupMenu({ hasSave, initialOpen = false, currentVillageName, sound, onSoundChange, theme, onThemeChange, onContinue, onCreate, cloudPairingCode, onLinkCode, currentVillageId, accountEmail, onAccount, onLogout, children }: Props) {
  const t = useT()
  const [open, setOpen] = useState(initialOpen || !hasSave)
  // Menu principal em três páginas separadas, uma de cada vez:
  // a minha aldeia (continuar/fundar), conta (login) e vizinhas.
  const [section, setSection] = useState<'aldeia' | 'conta' | 'vizinhas'>('aldeia')
  const [name, setName] = useState('Vila Serena')
  // Gentílico: sugerido do nome até o utilizador o editar à mão.
  const [demonym, setDemonym] = useState(() => suggestDemonym('Vila Serena'))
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
        setCloudError(t('setup.errNetworkVillages'))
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
      setCloudError(t('setup.errNetworkVillages'))
    }
  }
  useEffect(() => {
    let alive = true
    void listCloudVillages().then((result) => {
      if (!alive) return
      setCloudConfigured(result.configured)
      if (result.error) {
        setCloudVillages([])
        setCloudError(t('setup.errNetworkVillages'))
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
      setCloudError(t('setup.errNetworkVillages'))
    })
    return () => { alive = false }
  }, [currentVillageId, t])
  const visitCloud = async (summary: CloudVillageSummary) => {
    setVisitError(null)
    try {
      const village = await fetchCloudVillageVisit(summary.id)
      if (village) setVisiting(village)
      else setVisitError(t('setup.errOpenVillage'))
    } catch {
      setVisitError(t('setup.errOpenVillage'))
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
      setAuthError(t('setup.errInvalidEmail'))
      document.getElementById('setup-account-email')?.focus()
      return
    }
    if (authMode === 'recuperar' && !authRecovery.trim()) {
      setAuthError(t('setup.errRecoveryRequired'))
      document.getElementById('setup-account-recovery')?.focus()
      return
    }
    if (authPassword.length < 8) {
      setAuthError(t('setup.errPasswordShort'))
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
        ? t('setup.authAlreadyRegistered')
        : authMode === 'registar'
          ? t('setup.authRegistered')
          : t('setup.authLoggedIn'))
      await onAccount?.(outcome.result.identity)
      scrollToId('setup-account-feedback')
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : t('setup.errAuthFallback'))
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
      setCreateError(t('setup.errNameRequired'))
      document.getElementById('setup-village-name')?.focus()
      return
    }
    if (residents.some((r) => !r.firstName.trim())) {
      setCreateError(t('setup.errResidentNames'))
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
      setCreateError(err instanceof Error ? err.message : t('setup.errCreateFailed'))
      scrollToId('setup-create-feedback')
    } finally {
      setCreateBusy(false)
    }
  }

  return (
    <div className="setup-menu">
      <nav className="setup-main-nav" role="tablist" aria-label={t('setup.mainNavAria')}>
        {([
          ['aldeia', t('setup.tabVillage'), House],
          ['conta', t('setup.tabAccount'), UserRound],
          ['vizinhas', t('setup.tabNeighbors'), Compass],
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
          <Play size={16} /> {t('setup.continueVillage', { name: currentVillageName ?? t('setup.theVillage') })}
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
        <Sprout size={16} /> {hasSave ? t('setup.foundNewToggle') : t('setup.configureToggle')}
      </button>

      {open && (
        <form id="configuracao-fundacao" className="setup-form" noValidate onSubmit={(e) => { e.preventDefault(); void create() }}>
          <fieldset>
            <legend>{t('setup.legendVillage')}</legend>
            <label className="setup-field">{t('setup.nameLabel')}
              <input id="setup-village-name" value={name} maxLength={40} onChange={(e) => changeName(e.target.value)}
                aria-label={t('setup.nameAria')} required />
            </label>
            <label className="setup-field">{t('setup.demonymLabel')}
              <input value={demonym} maxLength={40}
                onChange={(e) => { setDemonym(e.target.value); setDemonymTouched(true) }}
                aria-label={t('setup.demonymLabel')}
                placeholder={suggestDemonym(name)} />
            </label>
            <p className="setup-note">
              {t('setup.demonymNote', { demonym: normalizeDemonym(demonym, name), name: name.trim() || t('setup.newVillageFallback') })}
            </p>
            <div className="setup-suggestions" aria-label={t('setup.nameSuggestionsAria')}>
              {def.nameSuggestions.map((n) => (
                <button key={n} type="button" className="chip" onClick={() => changeName(n)}>{n}</button>
              ))}
            </div>
            <div className="setup-grid" role="radiogroup" aria-label={t('setup.biomeAria')}>
              {BIOMES.map((b) => (
                <button key={b.id} type="button" role="radio" aria-checked={biome === b.id}
                  className={`setup-card ${biome === b.id ? 'active' : ''}`}
                  onClick={() => setBiome(b.id)}>
                  <img
                    src={`/biomes/${b.id}.jpg`}
                    alt={tBiome(t, b.id)}
                    style={{ width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', borderRadius: 10, marginBottom: 6, display: 'block' }}
                  />
                  <strong>{b.icon} {tBiome(t, b.id)}</strong>
                  <span>{b.description}</span>
                  <small>{t('setup.producesAndLacks', { produces: b.specialties.join(', '), lacks: b.lacks.join(', ') })}</small>
                </button>
              ))}
            </div>
            <p className="setup-note">{t('setup.biomeNote')}</p>
          </fieldset>

          <fieldset>
            <legend>{t('setup.legendColonists')}</legend>
            <p className="setup-note">{t('setup.colonistsNote')}</p>
            <div className="setup-grid" role="radiogroup" aria-label={t('setup.residentModeAria')}>
              <button type="button" role="radio" aria-checked={residentMode === 'aleatorio'}
                className={`setup-card ${residentMode === 'aleatorio' ? 'active' : ''}`}
                onClick={() => chooseResidentMode('aleatorio')}>
                <strong><Dices size={15} /> {t('setup.modeRandomTitle')}</strong>
                <span>{t('setup.modeRandomDesc')}</span>
              </button>
              <button type="button" role="radio" aria-checked={residentMode === 'manual'}
                className={`setup-card ${residentMode === 'manual' ? 'active' : ''}`}
                onClick={() => chooseResidentMode('manual')}>
                <strong><PenLine size={15} /> {t('setup.modeManualTitle')}</strong>
                <span>{t('setup.modeManualDesc')}</span>
              </button>
            </div>
            {residentMode === 'aleatorio' ? (
              <>
                <button type="button" className="btn" onClick={generateNewResidents}>
                  <Dices size={15} /> {t('setup.generateNewRandom')}
                </button>
                <p className="setup-note">{t('setup.randomNote')}</p>
              </>
            ) : (
              <p className="setup-note">{t('setup.manualNote')}</p>
            )}
            <div className="setup-residents">
              {COLONIST_PREVIEW.map((r, i) => (
                <div key={i} className="setup-resident">
                  <input value={residents[i].firstName} maxLength={24}
                    aria-label={t('setup.residentNameAria', { index: i + 1, profession: professionForBiome(r.profession, biome) })}
                    onChange={(e) => setResidents((prev) => prev.map((x, j) => j === i ? { ...x, firstName: e.target.value } : x))} />
                  <span>{professionForBiome(r.profession, biome)}, {r.age}</span>
                  <button type="button" className="btn setup-reroll"
                    aria-label={t('setup.rerollAria', { index: i + 1 })}
                    title={t('setup.rerollTitle')}
                    onClick={() => setResidents((prev) => prev.map((x, j) => j === i
                      ? rerollResident(r, prev.filter((_, k) => k !== i).map((y) => y.firstName))
                      : x))}>
                    <Dices size={15} />
                  </button>
                  <select value={residents[i].temperament}
                    aria-label={t('setup.personalityAria', { name: residents[i].firstName || t('setup.residentFallback', { index: i + 1 }) })}
                    onChange={(e) => {
                      const temperament = e.target.value as Temperament
                      setResidents((prev) => prev.map((x, j) => j === i
                        ? { ...x, temperament, personality: personalityForTemperament(temperament) }
                        : x))
                    }}>
                    {TEMPERAMENTS.map((temp) => <option key={temp} value={temp}>{tTemperament(t, temp)}</option>)}
                  </select>
                </div>
              ))}
            </div>
          </fieldset>

          <p className="setup-note">{t('setup.fairnessNote')}</p>

          <fieldset>
            <legend>{t('setup.legendOptions')}</legend>
            <div className="setup-options">
              <div className="theme-bar" role="group" aria-label={t('setup.themeAria')}>
                {THEME_OPTIONS.map((opt) => (
                  <button key={opt.value} type="button"
                    className={`theme-btn ${theme === opt.value ? 'active' : ''}`}
                    aria-pressed={theme === opt.value}
                    onClick={() => onThemeChange(opt.value)}>{tTheme(t, opt.value)}</button>
                ))}
              </div>
              <button type="button" className="btn" aria-pressed={sound.enabled}
                onClick={() => onSoundChange({ ...sound, enabled: !sound.enabled })}>
                {sound.enabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
                {t('setup.ambientSoundStatus', { status: sound.enabled ? t('common.on') : t('common.off') })}
              </button>
              <label className="landing-volume">
                <Volume2 size={14} aria-hidden="true" />
                <span className="sr-only">{t('setup.ambientVolumeAria')}</span>
                <input type="range" min={0} max={100} value={Math.round(sound.volume * 100)}
                  disabled={!sound.enabled} aria-label={t('setup.ambientVolumeAria')}
                  onChange={(e) => onSoundChange({ ...sound, volume: Number(e.target.value) / 100 })} />
              </label>
              <button type="button" className="btn" aria-pressed={notifications}
                onClick={() => setNotifications((v) => !v)}>
                <Bell size={15} /> {t('setup.notificationsStatus', { status: notifications ? t('common.onPlural') : t('common.offPlural') })}
              </button>
            </div>
            <p className="setup-note">{t('setup.notificationsNote')}</p>
          </fieldset>

          {confirmCreate && hasSave && (
            <div id="setup-create-confirm" className="setup-field" role="alertdialog"
              aria-label={t('setup.confirmCreateAria')}>
              <p className="setup-note">
                {t('setup.confirmCreatePre')} <strong>«{name.trim()}»</strong>{' '}
                {t('setup.confirmCreatePost', { current: currentVillageName ?? t('setup.savedFallback') })}
              </p>
              <button type="button" className="btn" disabled={createBusy}
                onClick={() => setConfirmCreate(false)}>{t('common.cancel')}</button>
              <button type="button" className="btn primary" disabled={createBusy}
                onClick={() => { void create(true) }}>
                {createBusy ? t('setup.founding') : t('setup.confirmFoundBtn', { name: name.trim() })}
              </button>
            </div>
          )}
          <div id="setup-create-feedback" aria-live="polite">
            {createError && <p className="setup-note" role="alert">⚠️ {createError}</p>}
          </div>
          <button type="submit" className="btn primary landing-enter" disabled={createBusy}>
            <Sprout size={16} /> {createBusy ? t('setup.founding') : t('setup.foundBtn', { name: name.trim() || t('setup.theVillage'), icon: def.icon })}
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
        <legend>{t('setup.legendAccount')}</legend>
        {accountEmail ? (
          <>
            <p className="setup-note">
              {t('setup.signedInPre')} <strong>{accountEmail}</strong>{t('setup.signedInPost')}
            </p>
            {onLogout && (
              <button type="button" className="btn" onClick={() => { void onLogout() }}>
                {t('setup.signOutDevice')}
              </button>
            )}
          </>
        ) : (
          <>
            <p className="setup-note">{t('setup.accountIntro')}</p>
            <div className="theme-bar" role="group" aria-label={t('setup.accountAria')}>
              {([['entrar', t('setup.modeLogin')], ['registar', t('setup.modeRegister')], ['recuperar', t('setup.modeRecover')]] as const).map(([mode, label]) => (
                <button key={mode} type="button"
                  className={`theme-btn ${authMode === mode ? 'active' : ''}`}
                  aria-pressed={authMode === mode}
                  onClick={() => { setAuthMode(mode); setAuthError(null) }}>{label}</button>
              ))}
            </div>
            <form noValidate onSubmit={(e) => { e.preventDefault(); void submitAuth() }}>
              <label className="setup-field">{t('setup.emailLabel')}
                <input id="setup-account-email" type="email" autoComplete="email" required value={authEmail}
                  onChange={(e) => { setAuthEmail(e.target.value); setAuthError(null) }}
                  placeholder={t('setup.emailPlaceholder')} aria-label={t('setup.emailAria')} />
              </label>
              {authMode === 'recuperar' && (
                <label className="setup-field">{t('setup.recoveryCodeLabel')}
                  <input id="setup-account-recovery" required value={authRecovery}
                    onChange={(e) => { setAuthRecovery(e.target.value); setAuthError(null) }}
                    placeholder={t('setup.recoveryCodePlaceholder')} aria-label={t('setup.recoveryCodeLabel')} />
                </label>
              )}
              <label className="setup-field">
                {authMode === 'recuperar' ? t('setup.newPasswordLabel') : t('setup.passwordLabel')}
                <input id="setup-account-password" type="password" required minLength={8} value={authPassword}
                  autoComplete={authMode === 'entrar' ? 'current-password' : 'new-password'}
                  onChange={(e) => { setAuthPassword(e.target.value); setAuthError(null) }}
                  placeholder={t('setup.passwordPlaceholder')} aria-label={t('setup.passwordLabel')} />
              </label>
              <button type="submit" className="btn primary" disabled={authBusy}>
                {authBusy ? t('setup.oneMoment')
                  : authMode === 'registar' ? t('setup.registerSubmit')
                  : authMode === 'recuperar' ? t('setup.recoverSubmit')
                  : t('setup.modeLogin')}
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
            <p className="setup-note" role="status">{t('setup.recoverySaveNote')}</p>
            <input readOnly value={recoveryCode} aria-label={t('setup.recoveryCodeAria')}
              onFocus={(e) => e.target.select()} />
            <button type="button" className="btn" onClick={() => {
              void navigator.clipboard.writeText(recoveryCode)
                .then(() => setRecoveryCopied(true)).catch(() => setRecoveryCopied(false))
            }}>{recoveryCopied ? t('setup.copiedCheck') : t('setup.copyCode')}</button>
            <button type="button" className="btn" onClick={() => setRecoveryCode(null)}>
              {t('setup.alreadySaved')}
            </button>
          </div>
        )}
        <details>
          <summary className="setup-note">{t('setup.legacyCodeSummary')}</summary>
          {cloudPairingCode ? (
            <>
              <p className="setup-note">{t('setup.legacyCodeDesc')}</p>
              <div className="setup-field">
                <input readOnly value={cloudPairingCode} aria-label={t('setup.pairingCodeAria')}
                  onFocus={(e) => e.target.select()} />
                <button type="button" className="btn" onClick={() => { void copyPairingCode() }}>
                  {copied ? t('setup.copiedCheck') : t('setup.copyCode')}
                </button>
              </div>
            </>
          ) : (
            <p className="setup-note">
              {cloudConfigured === false
                ? t('setup.cloudNotConfigured')
                : t('setup.connectingCloud')}
            </p>
          )}
          {onLinkCode && (
            <div className="setup-field">
              <label>
                {t('setup.haveCodeLabel')}
                <input value={linkCode} onChange={(e) => { setLinkCode(e.target.value); setLinkError(null) }}
                  placeholder={t('setup.pasteCodePlaceholder')} aria-label={t('setup.otherCodeAria')} />
              </label>
              <button type="button" className="btn" disabled={linking || !linkCode.trim()}
                onClick={() => { void submitLinkCode() }}>
                {linking ? t('setup.linking') : t('setup.linkVillageBtn')}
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
        <legend>{t('setup.legendNeighbors')}</legend>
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
                  aria-label={t('setup.visitRealAria', { name: n.name, biome: tBiome(t, n.biome) })}>
                  <strong>{biomeById(n.biome).icon} {n.name}</strong>
                  <span>{t('setup.realVillageMeta', { biome: tBiome(t, n.biome), pop: n.population, demonym: n.demonym ?? suggestDemonym(n.name) })}</span>
                  <small>{t('setup.producesAndLacksLower', { produces: n.specialties.join(', ') || '—', lacks: n.lacks.join(', ') || '—' })}</small>
                </button>
              ))}
            </div>
            <p className="setup-note">{t('setup.realVillagesNote')}</p>
          </>
        ) : (
          <>
            {cloudError && (
              <div role="alert" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <span className="setup-note" style={{ color: 'var(--perigo)', margin: 0 }}>{cloudError}</span>
                <button type="button" className="btn" onClick={() => { void loadCloudList() }}>
                  {t('common.retry')}
                </button>
              </div>
            )}
            <div className="setup-grid">
              {neighbors.map((n) => (
                <button key={n.id} type="button" className="setup-card"
                  onClick={() => setVisiting(n)}
                  aria-label={t('setup.visitNeighborAria', { name: n.name, biome: tBiome(t, n.biome) })}>
                  <strong>{biomeById(n.biome).icon} {n.name}</strong>
                  <span>{tBiome(t, n.biome)} · {n.population} {n.demonym}</span>
                  <small>{t('setup.producesAndLacksLower', { produces: n.specialties.join(', '), lacks: n.lacks.join(', ') })}</small>
                </button>
              ))}
            </div>
            <p className="setup-note">
              {cloudError
                ? t('setup.neighborsErrorFallback')
                : cloudConfigured
                  ? t('setup.neighborsEmptyCloud')
                  : t('setup.neighborsProceduralNote')}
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
