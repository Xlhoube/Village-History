import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  Download,
  FastForward,
  Home,
  Menu,
  Monitor,
  Moon,
  Pause,
  Play,
  Settings,
  Landmark,
  Sun,
  Thermometer,
  Upload,
  Volume2,
  VolumeX,
  Waves,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { DAY_PHASE_LABELS, formatDateShort, SEASON_LABELS, WEEKDAY_SHORT } from '../engine/clock'
import { simulatedClockProgress } from '../engine/config'
import { WEATHER_LABELS } from '../engine/weather'
import type { SimSpeed, WorldState } from '../types/simulation'
import { THEME_OPTIONS, type ThemePreference } from '../theme'
import { InstallButton } from './InstallButton'

interface TopBarProps {
  world: WorldState
  speed: SimSpeed
  onSpeedChange: (speed: SimSpeed) => void
  onStepHours: (hours: number) => void
  onExport: () => void
  onOpenImport: () => void
  onOpenConfig: () => void
  onOpenGovernment: () => void
  theme: ThemePreference
  onThemeChange: (theme: ThemePreference) => void
  musicEnabled: boolean
  onToggleMusic: () => void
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
 * Barra superior em duas linhas com papéis claros:
 *  1. identidade da aldeia + estado (data/hora, tempo) + Menu
 *  2. controlos do tempo (velocidade e saltos) + Governo Local
 * Tudo o resto (Entrada, Música, Tema, Instalar, Exportar/Importar,
 * Definições) vive no Menu, agrupado por secções — em vez de uma
 * fila única de botões espalhados.
 */
export function TopBar({
  world,
  speed,
  onSpeedChange,
  onStepHours,
  onExport,
  onOpenImport,
  onOpenConfig,
  onOpenGovernment,
  theme,
  onThemeChange,
  musicEnabled,
  onToggleMusic,
  onOpenLanding,
}: TopBarProps) {
  const { clock, weather } = world
  // Relógio vivo: minutos simulados a avançar entre ticks horários.
  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    if (speed === 0) return
    const id = setInterval(() => setNowMs(Date.now()), 250)
    return () => clearInterval(id)
  }, [speed, clock.totalTicks, world.lastRealTimestampMs])
  const simClock = simulatedClockProgress(world, nowMs)
  const timeModeLabel =
    world.config.timeMode === 'real_24x'
      ? '1h=1d'
      : world.config.timeMode === 'real_1x'
        ? '1:1'
        : 'Teste'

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
            <Waves size={18} />
          </div>
          <div className="brand-text">
            <h1 className="brand-title">{world.villageName}</h1>
            <div className="brand-subtitle">
              Aldeia Viva · {timeModeLabel}
              {weather.source === 'open-meteo' ? ' · Tempo real' : ' · Simulado'}
            </div>
          </div>
        </div>

        <div className="status-strip">
          <span className="metric-chip mono clock-chip" title="Relógio simulado (minutos a avançar; 1h real = 1 dia na aldeia)">
            <span className="clock-date">{WEEKDAY_SHORT[clock.weekday]} {formatDateShort(clock)} · </span><span className="clock-time">{simClock.label}</span>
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
              </div>

              <div className="menu-section" role="group" aria-label="Som e aspeto">
                <span className="menu-section-title" aria-hidden="true">Som e aspeto</span>
                <button
                  type="button"
                  className="menu-item"
                  aria-pressed={musicEnabled}
                  onClick={onToggleMusic}
                >
                  {musicEnabled ? <Volume2 size={16} aria-hidden="true" /> : <VolumeX size={16} aria-hidden="true" />}
                  <span>Música ambiente</span>
                  <span className="menu-item-meta">{musicEnabled ? 'Ligada' : 'Desligada'}</span>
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
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="time-controls">
        <div className="speed-bar" role="group" aria-label="Velocidade da simulação">
          {([0, 1, 4, 16] as SimSpeed[]).map((s) => (
            <button
              key={s}
              id={`speed-btn-${s}`}
              type="button"
              className={`speed-btn ${speed === s ? 'active' : ''}`}
              aria-pressed={speed === s}
              aria-label={s === 0 ? 'Pausa' : `Velocidade ${s}x`}
              onClick={() => onSpeedChange(s)}
              title={s === 0 ? 'Pausa' : `Velocidade ${s}x`}
            >
              {s === 0 ? <Pause size={12} /> : s === 1 ? <Play size={12} /> : <FastForward size={12} />}
              {s === 0 ? 'Pausa' : `${s}x`}
            </button>
          ))}
        </div>

        <div className="step-bar" role="group" aria-label="Avançar o tempo">
          <button id="step-1h-btn" type="button" className="step-btn" onClick={() => onStepHours(1)} title="Avançar uma hora" aria-label="Avançar uma hora">
            +1h
          </button>
          <button id="step-1d-btn" type="button" className="step-btn" onClick={() => onStepHours(24)} title="Avançar um dia" aria-label="Avançar um dia">
            +1 dia
          </button>
          <button id="step-1w-btn" type="button" className="step-btn" onClick={() => onStepHours(24 * 7)} title="Avançar uma semana" aria-label="Avançar uma semana">
            +1 sem
          </button>
        </div>

        <button id="destiny-btn" type="button" className="btn destiny-btn" onClick={onOpenGovernment} title="Governo Local — Junta de Freguesia" aria-label={`Governo Local, orçamento ${world.government?.budget ?? 0} euros${world.pendingDecision ? ', pedido pendente' : ''}`}>
          <Landmark size={14} aria-hidden="true" />
          <span className="destiny-label">Governo</span>
          <span className="destiny-points" aria-hidden="true">{world.pendingDecision ? '!' : `${world.government?.budget ?? 0}€`}</span>
        </button>
      </div>
    </header>
  )
}
