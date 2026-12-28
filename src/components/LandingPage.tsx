import { useState } from 'react'
import { BookOpen, CloudRain, GitFork, Moon, Sparkles, Sun, TrainFront, Trash2, Users, Waves } from 'lucide-react'
import { formatDateFull } from '../engine/clock'
import { villageTimeLabelOf } from '../engine/generations'
import type { AmbientPrefs } from '../engine/ambientSound'
import type { CloudIdentity } from '../engine/cloud'
import type { WorldState } from '../types/simulation'
import { THEME_OPTIONS, type ThemePreference } from '../theme'
import { LANGS, tDayPhase, tSeason, tTheme, tWeather, useI18n, useT, type TKey } from '../i18n'
import { InstallButton } from './InstallButton'
import { SetupMenu, type SetupChoices } from './SetupMenu'

interface LandingPageProps {
  world: WorldState | null
  hasSave: boolean
  /** Reinício confirmado: mostrar só a configuração/fundação. */
  restarting?: boolean
  sound: AmbientPrefs
  onSoundChange: (prefs: AmbientPrefs) => void
  theme: ThemePreference
  onThemeChange: (theme: ThemePreference) => void
  onEnter: () => void
  onCreateVillage: (choices: SetupChoices) => Promise<void> | void
  cloudPairingCode?: string | null
  onLinkCode?: (code: string) => Promise<string | null>
  accountEmail?: string | null
  onAccount?: (identity: CloudIdentity) => Promise<void>
  onLogout?: () => Promise<void>
  /** Apaga local + nuvem; devolve mensagem de erro ou null. */
  onDeleteVillage?: () => Promise<string | null>
  notice?: string | null
}

const FEATURES: { icon: typeof Users; titleKey: TKey; textKey: TKey }[] = [
  { icon: Users, titleKey: 'landing.featResidentsTitle', textKey: 'landing.featResidentsText' },
  { icon: TrainFront, titleKey: 'landing.featWorldTitle', textKey: 'landing.featWorldText' },
  { icon: BookOpen, titleKey: 'landing.featChronicleTitle', textKey: 'landing.featChronicleText' },
  { icon: GitFork, titleKey: 'landing.featGenealogyTitle', textKey: 'landing.featGenealogyText' },
  { icon: CloudRain, titleKey: 'landing.featWeatherTitle', textKey: 'landing.featWeatherText' },
  { icon: Sparkles, titleKey: 'landing.featGovTitle', textKey: 'landing.featGovText' },
]

function HeroScene({ world }: { world: WorldState | null }) {
  const t = useT()
  const biome = world?.villageProfile?.biome ?? world?.config?.biome ?? 'costa'
  const phase = world?.clock.dayPhase ?? 'dia'
  const night = phase === 'noite' || phase === 'madrugada'
  const sunset = phase === 'por_do_sol' || phase === 'amanhecer'
  const altKeys: Record<string, TKey> = {
    costa: 'landing.sceneCoastAlt',
    montanha: 'landing.sceneMountainAlt',
    planicie: 'landing.scenePlainsAlt',
    floresta: 'landing.sceneForestAlt',
  }
  return (
    <img
      className="landing-scene"
      src={`/biomes/${biome}.jpg`}
      alt={t(altKeys[biome] ?? 'landing.sceneFallbackAlt')}
      style={{
        width: '100%',
        aspectRatio: '16 / 9',
        objectFit: 'cover',
        borderRadius: 16,
        display: 'block',
        filter: night ? 'brightness(0.62) saturate(0.85)' : sunset ? 'saturate(1.1) contrast(1.03)' : undefined,
      }}
    />
  )
}

export function LandingPage({ world, hasSave, restarting = false, sound, onSoundChange, theme, onThemeChange, onEnter, onCreateVillage, cloudPairingCode, onLinkCode, accountEmail, onAccount, onLogout, onDeleteVillage, notice }: LandingPageProps) {
  const { lang, setLang, t } = useI18n()
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteTyped, setDeleteTyped] = useState('')
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const deleteNameOk = Boolean(world) &&
    deleteTyped.trim().toLowerCase() === world!.villageName.trim().toLowerCase()
  const confirmDelete = async () => {
    if (!onDeleteVillage || !deleteNameOk || deleteBusy) return
    setDeleteBusy(true); setDeleteError(null)
    const error = await onDeleteVillage()
    setDeleteBusy(false)
    if (error) setDeleteError(error)
    else { setDeleteOpen(false); setDeleteTyped('') }
  }
  const population = world ? world.residents.filter((r) => r.alive && !r.emigrated).length : 0
  const lastEntry = world?.diary[0]
  const headline = world?.newspapers[0]?.leadHeadline

  return (
    <div className="landing">
      <a className="skip-link" href="#landing-entrar">{t('landing.skipToEnter')}</a>
      <header className="landing-top">
        <span className="landing-brand"><Waves size={17} aria-hidden="true" /> Aldeia Viva</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="theme-bar" role="group" aria-label={t('common.languageAria')}>
            {LANGS.map((opt) => (
              <button key={opt.value} type="button"
                className={`theme-btn ${lang === opt.value ? 'active' : ''}`}
                aria-pressed={lang === opt.value}
                title={opt.label}
                onClick={() => setLang(opt.value)}>
                {opt.flag}
              </button>
            ))}
          </div>
          <div className="theme-bar" role="group" aria-label={t('landing.themeAria')}>
            {THEME_OPTIONS.map((opt) => (
              <button key={opt.value} type="button"
                className={`theme-btn ${theme === opt.value ? 'active' : ''}`}
                aria-pressed={theme === opt.value}
                onClick={() => onThemeChange(opt.value)}>
                {tTheme(t, opt.value)}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="landing-main">
        <section className="landing-hero" aria-labelledby="landing-title">
          <div className="landing-hero-text">
            <p className="landing-eyebrow">{t('landing.eyebrow')}</p>
            <h1 id="landing-title" className="landing-title">{restarting ? t('landing.foundNewTitle') : (world?.villageName ?? 'Valadares')}</h1> {/* i18n-ignore */}
            <p className="landing-lede">
              {t('landing.ledePre')} <strong>{t('landing.ledeBold')}</strong>
              {t('landing.ledePost')}
            </p>

            {world && hasSave && !restarting ? (
              <div className="landing-status" role="status">
                <div className="landing-status-row">
                  <span>🌱 {villageTimeLabelOf(world)} · {String(world.clock.hour).padStart(2, '0')}:00</span>
                  <span>{formatDateFull(world.clock)}</span>
                  <span>{tSeason(t, world.clock.season)} · {tDayPhase(t, world.clock.dayPhase)}</span>
                </div>
                <div className="landing-status-row">
                  <span><strong>{population}</strong> {t('landing.residents')}</span>
                  <span><strong>{world.visitors?.length ?? 0}</strong> {t('landing.visitors')}</span>
                  <span>{tWeather(t, world.weather.condition)} · {Math.round(world.weather.temperature)}°C</span>
                </div>
                {headline ? (
                  <p className="landing-headline">🗞️ {headline}</p>
                ) : lastEntry ? (
                  <p className="landing-headline">{t('landing.lastEvent', { title: lastEntry.title })}</p>
                ) : null}
              </div>
            ) : (
              <p className="landing-status landing-status-new" role="status">
                {t('landing.newVillageReady')}
              </p>
            )}

            <div className="landing-actions">
              <SetupMenu
                hasSave={hasSave && !restarting}
                initialOpen={restarting}
                currentVillageName={restarting ? undefined : world?.villageName}
                sound={sound}
                onSoundChange={onSoundChange}
                theme={theme}
                onThemeChange={onThemeChange}
                onContinue={onEnter}
                onCreate={onCreateVillage}
                cloudPairingCode={cloudPairingCode}
                onLinkCode={onLinkCode}
                accountEmail={accountEmail}
                onAccount={onAccount}
                onLogout={onLogout}
                currentVillageId={world?.villageProfile?.id}
              >
              {notice && <p className="landing-status" role="status">{notice}</p>}
              {world && hasSave && !restarting && onDeleteVillage && (
                <div className="delete-village">
                  {!deleteOpen ? (
                    <button type="button" className="btn danger"
                      onClick={() => { setDeleteOpen(true); setDeleteError(null) }}>
                      <Trash2 size={14} aria-hidden="true" /> {t('landing.deleteVillage')}
                    </button>
                  ) : (
                    <div className="delete-village-confirm" role="alertdialog"
                      aria-label={t('landing.deleteVillageAria', { name: world.villageName })}>
                      <p>
                        {t('landing.deleteConfirmPre')} <strong>«{world.villageName}»</strong>{' '}
                        {t('landing.deleteConfirmPost')}
                      </p>
                      <label>
                        {t('landing.deleteTypePrompt')}
                        <input className="input" value={deleteTyped} autoComplete="off"
                          placeholder={world.villageName}
                          onChange={(e) => setDeleteTyped(e.target.value)} />
                      </label>
                      {deleteError && <p role="alert">{deleteError}</p>}
                      <div className="delete-village-actions">
                        <button type="button" className="btn" disabled={deleteBusy}
                          onClick={() => { setDeleteOpen(false); setDeleteTyped(''); setDeleteError(null) }}>
                          {t('common.cancel')}
                        </button>
                        <button type="button" className="btn danger"
                          disabled={!deleteNameOk || deleteBusy}
                          onClick={() => { void confirmDelete() }}>
                          {deleteBusy ? t('landing.deleting') : t('landing.deleteForever')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
              <InstallButton />
              <p className="landing-sound-note">
                {sound.enabled
                  ? t('landing.soundNoteOn')
                  : t('landing.soundNoteOff')}
              </p>
              </SetupMenu>
            </div>
          </div>
          <HeroScene world={restarting ? null : world} />
        </section>

        <section className="landing-features" aria-label={t('landing.featuresAria')}>
          {FEATURES.map(({ icon: Icon, titleKey, textKey }) => (
            <article key={titleKey} className="landing-feature">
              <span className="landing-feature-icon" aria-hidden="true"><Icon size={18} /></span>
              <h2>{t(titleKey)}</h2>
              <p>{t(textKey)}</p>
            </article>
          ))}
        </section>

        <footer className="landing-footer">
          <span>{world?.clock.dayPhase === 'noite' || world?.clock.dayPhase === 'madrugada'
            ? <><Moon size={14} aria-hidden="true" /> {t('landing.footerNight')}</>
            : <><Sun size={14} aria-hidden="true" /> {t('landing.footerDay')}</>}</span>
          <span>{t('landing.footerFree')}</span>
        </footer>
      </main>
    </div>
  )
}
