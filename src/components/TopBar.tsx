import { eur } from '../format'
import {
  Brain,
  Cloud,
  Compass,
  CloudFog,
  CloudLightning,
  CloudRain,
  Download,
  Home,
  Menu,
  Monitor,
  Moon,
  Settings,
  Sparkles,
  Store,
  Landmark,
  Sun,
  Thermometer,
  Upload,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { simulatedClockProgress } from '../engine/config'
import { villageTimeLabelOf } from '../engine/generations'
import type { WorldState } from '../types/simulation'
import type { AmbientPrefs, AmbientSceneId } from '../engine/ambientSound'
import { ambientSceneFor } from '../engine/ambientSound'
import { isPracaFestivalActive } from '../engine/festival'
import { THEME_OPTIONS, type ThemePreference } from '../theme'
import { InstallButton } from './InstallButton'
import { APP_VERSION } from '../version'
import { LANGS, useI18n, tSeason, tDayPhase, tWeather, tTheme } from '../i18n'
import type { TKey } from '../i18n'

interface TopBarProps {
  world: WorldState
  onExport: () => void
  onOpenImport: () => void
  onOpenConfig: () => void
  onOpenApis: () => void
  onOpenAccount?: () => void
  accountEmail?: string | null
  onOpenMarket?: () => void
  onOpenUpdates?: () => void
  onOpenGovernment: () => void
  onOpenVisitNeighbors: () => void
  theme: ThemePreference
  onThemeChange: (theme: ThemePreference) => void
  sound: AmbientPrefs
  onSoundChange: (prefs: AmbientPrefs) => void
  onOpenLanding: () => void
}

function WeatherIcon({ condition }: { condition: WorldState['weather']['condition'] }) {
  switch (condition) {
    case 'sol':
      return <Sun size={14} color="#c78b1e" />
    case 'onda_calor':
      return <Thermometer size={14} color="#b8542f" />
    case 'chuva':
      return <CloudRain size={14} color="#1f5c99" />
    case 'temporal':
      return <CloudLightning size={14} color="#b42318" />
    case 'nevoeiro':
      return <CloudFog size={14} color="#52606d" />
    case 'onda_frio':
      return <Thermometer size={14} color="#1f5c99" />
    default:
      return <Cloud size={14} color="#52606d" />
  }
}

/**
 * Barra superior com papéis claros:
 *  1. identidade da aldeia + estado (data/hora, tempo) + Menu
 *  2. Governo Local
 * Não há controlos de tempo: a aldeia vive sempre ao ritmo real de
 * 1 hora real = 1 dia. Tudo o resto (Entrada, Som, Tema, Instalar,
 * Exportar/Importar, Definições) vive no Menu, agrupado por secções.
 */
const SCENE_KEYS: Record<AmbientSceneId, TKey> = {
  dia: 'topbar.sceneDia',
  noite: 'topbar.sceneNoite',
  festa: 'topbar.sceneFesta',
  casamento: 'topbar.sceneCasamento',
  circo: 'topbar.sceneCirco',
}

export function TopBar({
  world,
  onExport,
  onOpenImport,
  onOpenConfig,
  onOpenApis,
  onOpenAccount,
  accountEmail,
  onOpenMarket,
  onOpenUpdates,
  onOpenGovernment,
  onOpenVisitNeighbors,
  theme,
  onThemeChange,
  sound,
  onSoundChange,
  onOpenLanding,
}: TopBarProps) {
  const { t, lang, setLang } = useI18n()
  const { clock, weather } = world
  // Relógio vivo: minutos simulados a avançar entre ticks horários.
  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 250)
    return () => clearInterval(id)
  }, [clock.totalTicks, world.lastRealTimestampMs])
  const simClock = simulatedClockProgress(world, nowMs)
  const soundScene = ambientSceneFor({
    hour: clock.hour,
    festival: isPracaFestivalActive(world),
    wedding: world.diary.some((d) => d.category === 'casamento'
      && d.day === clock.day && d.month === clock.month && d.year === clock.year),
    circus: world.visitors.some((v) => v.kind === 'circo'),
  })

  const [menuOpen, setMenuOpen] = useState(false)
  const menuWrapRef = useRef<HTMLDivElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)

  // Fechar o Menu: clique fora ou Esc (devolvendo o foco ao botão).
  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (!menuWrapRef.current?.contains(e.target as Node)) setMenuOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false)
        menuButtonRef.current?.focus({ preventScroll: true })
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  /** Ações que saem da barra fecham o Menu primeiro. */
  const runAndClose = (action: () => void) => () => {
    setMenuOpen(false)
    action()
  }

  const hasPendingGov = Boolean(
    world.pendingDecision || (world.government?.requests ?? []).some((r) => r.status === 'aguardar' || r.status === 'por_aprovar'),
  )
  const weatherLabel = tWeather(t, weather.condition)

  return (
    <header className="topbar">
      <div className="topbar-main">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <img
              src="/app-icon.jpg"
              alt=""
              style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 'inherit', display: 'block' }}
            />
          </div>
          <div className="brand-text">
            <h1 className="brand-title">{world.villageName}</h1>
            <div className="brand-subtitle">
              {t('topbar.subtitle')}
              {weather.source === 'open-meteo' ? t('topbar.weatherSourceReal') : t('topbar.weatherSourceSim')}
            </div>
          </div>
        </div>

        <div className="status-strip">
          <span className="metric-chip mono clock-chip" title={t('topbar.clockTitle')}>
            <span>🌱 {villageTimeLabelOf(world)} · </span><span className="clock-time">{simClock.label}</span>
            <span className="clock-progress" aria-hidden="true">
              <span style={{ width: `${Math.round(simClock.progress * 100)}%` }} />
            </span>
          </span>
          <span className="metric-chip hide-md" title={t('topbar.seasonPhaseTitle')}>
            {tSeason(t, clock.season)} · {tDayPhase(t, clock.dayPhase)}
          </span>
          <span
            className="metric-chip weather-chip"
            title={t('topbar.weatherTitle', {
              weather: weatherLabel,
              wind: Math.round(weather.windKmh),
              source: weather.source === 'open-meteo' ? t('topbar.sourceOpenMeteo') : t('topbar.sourceSimulated'),
            })}
          >
            <WeatherIcon condition={weather.condition} />
            <span className="weather-label">{weatherLabel} · </span>
            {Math.round(weather.temperature)}°C
          </span>
          {clock.activeHoliday && (
            <span className="metric-chip holiday">
              {clock.activeHoliday}
              {clock.holidayPostponed ? t('topbar.holidayPostponed') : ''}
            </span>
          )}
        </div>

        <div className="topbar-menu-wrap" ref={menuWrapRef}>
          <button
            ref={menuButtonRef}
            type="button"
            className="btn menu-toggle"
            aria-expanded={menuOpen}
            aria-controls="topbar-menu"
            aria-label={menuOpen ? t('topbar.closeMenuAria') : t('topbar.openMenuAria')}
            title={t('topbar.menu')}
            onClick={() => setMenuOpen((v) => !v)}
          >
            {menuOpen ? <X size={16} aria-hidden="true" /> : <Menu size={16} aria-hidden="true" />}
            <span className="menu-toggle-label">{t('topbar.menu')}</span>
          </button>

          {menuOpen && (
            <div id="topbar-menu" className="topbar-menu" aria-label={t('topbar.menuAria')}>
              <div className="menu-section" role="group" aria-label={t('topbar.sectionVillage')}>
                <span className="menu-section-title" aria-hidden="true">{t('topbar.sectionVillage')}</span>
                <button type="button" className="menu-item" onClick={runAndClose(onOpenLanding)}>
                  <Home size={16} aria-hidden="true" />
                  <span>{t('topbar.home')}</span>
                  <span className="menu-item-meta">{t('topbar.homeMeta')}</span>
                </button>
                <button id="config-btn" type="button" className="menu-item" onClick={runAndClose(onOpenConfig)}>
                  <Settings size={16} aria-hidden="true" />
                  <span>{t('topbar.settings')}</span>
                  <span className="menu-item-meta">{t('topbar.settingsMeta')}</span>
                </button>
                <button id="apis-btn" type="button" className="menu-item" onClick={runAndClose(onOpenApis)}>
                  <Brain size={16} aria-hidden="true" />
                  <span>{t('topbar.brainApis')}</span>
                  <span className="menu-item-meta">{t('topbar.brainApisMeta')}</span>
                </button>
                {onOpenMarket && (
                  <button id="market-btn" type="button" className="menu-item" onClick={runAndClose(onOpenMarket)}>
                    <Store size={16} aria-hidden="true" />
                    <span>{t('topbar.market')}</span>
                    <span className="menu-item-meta">{t('topbar.marketMeta')}</span>
                  </button>
                )}
                {onOpenAccount && (
                  <button id="account-btn" type="button" className="menu-item" onClick={runAndClose(onOpenAccount)}>
                    <User size={16} aria-hidden="true" />
                    <span>{t('topbar.account')}</span>
                    <span className="menu-item-meta">{accountEmail ?? t('topbar.accountMetaDefault')}</span>
                  </button>
                )}
              </div>

              <div className="menu-section" role="group" aria-label={t('topbar.sectionSoundAppearance')}>
                <span className="menu-section-title" aria-hidden="true">{t('topbar.sectionSoundAppearance')}</span>
                <button
                  type="button"
                  className="menu-item"
                  aria-pressed={sound.enabled}
                  onClick={() => onSoundChange({ ...sound, enabled: !sound.enabled })}
                >
                  {sound.enabled ? <Volume2 size={16} aria-hidden="true" /> : <VolumeX size={16} aria-hidden="true" />}
                  <span>{t('topbar.ambientSound')}</span>
                  <span className="menu-item-meta">{sound.enabled ? t('topbar.soundOn') : t('topbar.soundOff')}</span>
                </button>
                <div className="menu-theme">
                  <span className="menu-theme-label">{t('topbar.theme')}</span>
                  <div className="theme-bar" role="group" aria-label={t('topbar.themeGroupAria')}>
                    {THEME_OPTIONS.map((opt) => {
                      const label = tTheme(t, opt.value)
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          className={`theme-btn ${theme === opt.value ? 'active' : ''}`}
                          aria-pressed={theme === opt.value}
                          aria-label={t('topbar.themeAria', { label: label.toLowerCase() })}
                          title={t('topbar.themeAria', { label: label.toLowerCase() })}
                          onClick={() => onThemeChange(opt.value)}
                        >
                          {opt.value === 'sistema' ? <Monitor size={13} /> : opt.value === 'claro' ? <Sun size={13} /> : <Moon size={13} />}
                          <span>{label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
                <div className="menu-theme menu-lang">
                  <span className="menu-theme-label">{t('common.language')}</span>
                  <div className="theme-bar lang-bar" role="group" aria-label={t('common.languageAria')}>
                    {LANGS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={`theme-btn ${lang === opt.value ? 'active' : ''}`}
                        aria-pressed={lang === opt.value}
                        aria-label={opt.label}
                        title={opt.label}
                        onClick={() => setLang(opt.value)}
                      >
                        <span aria-hidden="true">{opt.flag}</span>
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="menu-section" role="group" aria-label={t('topbar.sectionAppData')}>
                <span className="menu-section-title" aria-hidden="true">{t('topbar.sectionAppData')}</span>
                <InstallButton />
                <button id="export-btn" type="button" className="menu-item" onClick={runAndClose(onExport)}>
                  <Download size={16} aria-hidden="true" />
                  <span>{t('topbar.export')}</span>
                  <span className="menu-item-meta">{t('topbar.exportMeta')}</span>
                </button>
                <button id="import-btn" type="button" className="menu-item" onClick={runAndClose(onOpenImport)}>
                  <Upload size={16} aria-hidden="true" />
                  <span>{t('topbar.import')}</span>
                  <span className="menu-item-meta">{t('topbar.importMeta')}</span>
                </button>
                {onOpenUpdates && (
                  <button id="updates-btn" type="button" className="menu-item" onClick={runAndClose(onOpenUpdates)}>
                    <Sparkles size={15} aria-hidden="true" />
                    <span>{t('topbar.updates')}</span>
                    <span className="menu-item-meta">{t('topbar.updatesMeta')}</span>
                  </button>
                )}
                <span className="menu-item-meta" style={{ padding: '2px 10px' }}>{t('topbar.version', { version: APP_VERSION })}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="government-bar">
        <div className="sound-bar" role="group" aria-label={t('topbar.ambientBarAria')}>
          <button
            type="button"
            className="sound-btn"
            aria-label={sound.enabled ? t('topbar.muteAmbientAria') : t('topbar.unmuteAmbientAria')}
            aria-pressed={sound.enabled}
            title={sound.enabled ? t('topbar.muteSoundTitle') : t('topbar.unmuteSoundTitle')}
            onClick={() => onSoundChange({ ...sound, enabled: !sound.enabled })}
          >
            {sound.enabled ? <Volume2 size={15} aria-hidden="true" /> : <VolumeX size={15} aria-hidden="true" />}
          </button>
          <span className="sound-scene" title={t('topbar.ambientSceneTitle')}>{t(SCENE_KEYS[soundScene])}</span>
          <input
            className="sound-volume"
            type="range"
            min={0}
            max={100}
            value={Math.round(sound.volume * 100)}
            aria-label={t('topbar.ambientVolumeAria')}
            title={t('topbar.volumeTitle')}
            onChange={(e) => onSoundChange({ ...sound, volume: Number(e.target.value) / 100 })}
          />
        </div>
        <button
          id="visit-neighbors-btn"
          type="button"
          className="btn destiny-btn visit-neighbors-btn"
          onClick={onOpenVisitNeighbors}
          title={t('topbar.visitNeighborsTitle')}
          aria-label={t('topbar.visitNeighborsAria')}
        >
          <Compass size={14} aria-hidden="true" />
          <span className="destiny-label">{t('topbar.visitNeighbors')}</span>
        </button>
        <button
          id="destiny-btn"
          type="button"
          className="btn destiny-btn"
          onClick={onOpenGovernment}
          title={t('topbar.governmentTitle')}
          aria-label={
            hasPendingGov
              ? t('topbar.governmentAriaPending', { budget: eur(world.government?.budget ?? 0) })
              : t('topbar.governmentAria', { budget: eur(world.government?.budget ?? 0) })
          }
        >
          <Landmark size={14} aria-hidden="true" />
          <span className="destiny-label">{t('topbar.government')}</span>
          <span className="destiny-points" aria-hidden="true">{hasPendingGov ? '!' : eur(world.government?.budget ?? 0)}</span>
        </button>
      </div>
    </header>
  )
}
