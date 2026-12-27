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
import { DAY_PHASE_LABELS, SEASON_LABELS } from '../engine/clock'
import { simulatedClockProgress } from '../engine/config'
import { villageTimeLabelOf } from '../engine/generations'
import { WEATHER_LABELS } from '../engine/weather'
import type { WorldState } from '../types/simulation'
import type { AmbientPrefs } from '../engine/ambientSound'
import { AMBIENT_SCENE_LABELS, ambientSceneFor } from '../engine/ambientSound'
import { isPracaFestivalActive } from '../engine/festival'
import { THEME_OPTIONS, type ThemePreference } from '../theme'
import { InstallButton } from './InstallButton'
import { APP_VERSION } from '../version'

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
              Aldeia Viva · 1h real = 1 dia
              {weather.source === 'open-meteo' ? ' · Tempo real' : ' · Simulado'}
            </div>
          </div>
        </div>

        <div className="status-strip">
          <span className="metric-chip mono clock-chip" title="Tempo da aldeia desde a fundação · 1h real = 1 dia na aldeia">
            <span>🌱 {villageTimeLabelOf(world)} · </span><span className="clock-time">{simClock.label}</span>
            <span className="clock-progress" aria-hidden="true">
              <span style={{ width: `${Math.round(simClock.progress * 100)}%` }} />
            </span>
          </span>
          <span className="metric-chip hide-md" title="Estação e fase do dia">
            {SEASON_LABELS[clock.season]} · {DAY_PHASE_LABELS[clock.dayPhase]}
          </span>
          <span
            className="metric-chip weather-chip"
            title={`${WEATHER_LABELS[weather.condition]} · Vento: ${Math.round(weather.windKmh)} km/h · Fonte: ${weather.source === 'open-meteo' ? 'Open-Meteo' : 'Simulado'}`}
          >
            <WeatherIcon condition={weather.condition} />
            <span className="weather-label">{WEATHER_LABELS[weather.condition]} · </span>
            {Math.round(weather.temperature)}°C
          </span>
          {clock.activeHoliday && (
            <span className="metric-chip holiday">
              {clock.activeHoliday}
              {clock.holidayPostponed ? ' (adiada)' : ''}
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
            aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'}
            title="Menu"
            onClick={() => setMenuOpen((v) => !v)}
          >
            {menuOpen ? <X size={16} aria-hidden="true" /> : <Menu size={16} aria-hidden="true" />}
            <span className="menu-toggle-label">Menu</span>
          </button>

          {menuOpen && (
            <div id="topbar-menu" className="topbar-menu" aria-label="Menu da aldeia">
              <div className="menu-section" role="group" aria-label="Aldeia">
                <span className="menu-section-title" aria-hidden="true">Aldeia</span>
                <button type="button" className="menu-item" onClick={runAndClose(onOpenLanding)}>
                  <Home size={16} aria-hidden="true" />
                  <span>Entrada</span>
                  <span className="menu-item-meta">Página inicial</span>
                </button>
                <button id="config-btn" type="button" className="menu-item" onClick={runAndClose(onOpenConfig)}>
                  <Settings size={16} aria-hidden="true" />
                  <span>Definições</span>
                  <span className="menu-item-meta">E reiniciar</span>
                </button>
                <button id="apis-btn" type="button" className="menu-item" onClick={runAndClose(onOpenApis)}>
                  <Brain size={16} aria-hidden="true" />
                  <span>Cérebro / APIs</span>
                  <span className="menu-item-meta">Gemini e OpenRouter</span>
                </button>
                {onOpenMarket && (
                  <button id="market-btn" type="button" className="menu-item" onClick={runAndClose(onOpenMarket)}>
                    <Store size={16} aria-hidden="true" />
                    <span>Entreposto / Mercado</span>
                    <span className="menu-item-meta">Comércio inter-aldeias</span>
                  </button>
                )}
                {onOpenAccount && (
                  <button id="account-btn" type="button" className="menu-item" onClick={runAndClose(onOpenAccount)}>
                    <User size={16} aria-hidden="true" />
                    <span>Conta & Sincronizar</span>
                    <span className="menu-item-meta">{accountEmail ?? 'Telemóvel e PC'}</span>
                  </button>
                )}
              </div>

              <div className="menu-section" role="group" aria-label="Som e aspeto">
                <span className="menu-section-title" aria-hidden="true">Som e aspeto</span>
                <button
                  type="button"
                  className="menu-item"
                  aria-pressed={sound.enabled}
                  onClick={() => onSoundChange({ ...sound, enabled: !sound.enabled })}
                >
                  {sound.enabled ? <Volume2 size={16} aria-hidden="true" /> : <VolumeX size={16} aria-hidden="true" />}
                  <span>Som ambiente</span>
                  <span className="menu-item-meta">{sound.enabled ? 'Ligado' : 'Desligado'}</span>
                </button>
                <div className="menu-theme">
                  <span className="menu-theme-label">Tema</span>
                  <div className="theme-bar" role="group" aria-label="Tema da página">
                    {THEME_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={`theme-btn ${theme === opt.value ? 'active' : ''}`}
                        aria-pressed={theme === opt.value}
                        aria-label={`Tema ${opt.label.toLowerCase()}`}
                        title={`Tema ${opt.label.toLowerCase()}`}
                        onClick={() => onThemeChange(opt.value)}
                      >
                        {opt.value === 'sistema' ? <Monitor size={13} /> : opt.value === 'claro' ? <Sun size={13} /> : <Moon size={13} />}
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="menu-section" role="group" aria-label="App e dados">
                <span className="menu-section-title" aria-hidden="true">App e dados</span>
                <InstallButton />
                <button id="export-btn" type="button" className="menu-item" onClick={runAndClose(onExport)}>
                  <Download size={16} aria-hidden="true" />
                  <span>Exportar</span>
                  <span className="menu-item-meta">Guardar JSON</span>
                </button>
                <button id="import-btn" type="button" className="menu-item" onClick={runAndClose(onOpenImport)}>
                  <Upload size={16} aria-hidden="true" />
                  <span>Importar</span>
                  <span className="menu-item-meta">Abrir JSON</span>
                </button>
                {onOpenUpdates && (
                  <button id="updates-btn" type="button" className="menu-item" onClick={runAndClose(onOpenUpdates)}>
                    <Sparkles size={15} aria-hidden="true" />
                    <span>Novidades</span>
                    <span className="menu-item-meta">Últimas actualizações</span>
                  </button>
                )}
                <span className="menu-item-meta" style={{ padding: '2px 10px' }}>Aldeia Viva v{APP_VERSION}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="government-bar">
        <div className="sound-bar" role="group" aria-label="Som ambiente da aldeia">
          <button type="button" className="sound-btn" aria-label={sound.enabled ? 'Desligar som ambiente' : 'Ligar som ambiente'} aria-pressed={sound.enabled} title={sound.enabled ? 'Desligar som' : 'Ligar som'} onClick={() => onSoundChange({ ...sound, enabled: !sound.enabled })}>
            {sound.enabled ? <Volume2 size={15} aria-hidden="true" /> : <VolumeX size={15} aria-hidden="true" />}
          </button>
          <span className="sound-scene" title="Som ambiente conforme a vida da aldeia">{AMBIENT_SCENE_LABELS[soundScene]}</span>
          <input className="sound-volume" type="range" min={0} max={100} value={Math.round(sound.volume * 100)} aria-label="Volume do som ambiente" title="Volume" onChange={(e) => onSoundChange({ ...sound, volume: Number(e.target.value) / 100 })} />
        </div>
        <button id="visit-neighbors-btn" type="button" className="btn destiny-btn visit-neighbors-btn" onClick={onOpenVisitNeighbors} title="Visitar aldeias vizinhas (só leitura)" aria-label="Visitar aldeias vizinhas, só leitura">
          <Compass size={14} aria-hidden="true" />
          <span className="destiny-label">Visitar aldeias</span>
        </button>
        <button id="destiny-btn" type="button" className="btn destiny-btn" onClick={onOpenGovernment} title="Governo Local — Junta de Freguesia" aria-label={`Governo Local, orçamento ${eur(world.government?.budget ?? 0)}${world.pendingDecision || (world.government?.requests ?? []).some((r) => r.status === 'aguardar' || r.status === 'por_aprovar') ? ', pedido pendente' : ''}`}>
          <Landmark size={14} aria-hidden="true" />
          <span className="destiny-label">Governo</span>
          <span className="destiny-points" aria-hidden="true">{world.pendingDecision || (world.government?.requests ?? []).some((r) => r.status === 'aguardar' || r.status === 'por_aprovar') ? '!' : eur(world.government?.budget ?? 0)}</span>
        </button>
      </div>
    </header>
  )
}
