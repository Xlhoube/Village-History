import { eur } from '../format'
import {
  Brain,
  Clock,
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
  Landmark,
  Sun,
  Thermometer,
  Upload,
  Pause,
  Play,
  Repeat,
  SkipForward,
  Volume2,
  VolumeX,
  Waves,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { DAY_PHASE_LABELS, formatDateShort, SEASON_LABELS, WEEKDAY_SHORT } from '../engine/clock'
import { simulatedClockProgress } from '../engine/config'
import { generationOf } from '../engine/generations'
import { WEATHER_LABELS } from '../engine/weather'
import type { WorldState } from '../types/simulation'
import type { MusicPrefs } from '../engine/musicPlayer'
import { effectiveTrackId, nextTrackId, trackById } from '../engine/musicPlayer'
import { THEME_OPTIONS, type ThemePreference } from '../theme'
import { InstallButton } from './InstallButton'

interface TopBarProps {
  world: WorldState
  onExport: () => void
  onOpenImport: () => void
  onOpenConfig: () => void
  onOpenApis: () => void
  onOpenGovernment: () => void
  onOpenVisitNeighbors: () => void
  theme: ThemePreference
  onThemeChange: (theme: ThemePreference) => void
  music: MusicPrefs
  onMusicChange: (prefs: MusicPrefs) => void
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
 * 1 hora real = 1 dia. Tudo o resto (Entrada, Música, Tema, Instalar,
 * Exportar/Importar, Definições) vive no Menu, agrupado por secções.
 */
export function TopBar({
  world,
  onExport,
  onOpenImport,
  onOpenConfig,
  onOpenApis,
  onOpenGovernment,
  onOpenVisitNeighbors,
  theme,
  onThemeChange,
  music,
  onMusicChange,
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
  const musicAuto = music.auto !== false
  const currentTrack = trackById(effectiveTrackId(music, {
    hour: clock.hour,
    festival: Boolean(clock.activeHoliday && !clock.holidayPostponed),
  }))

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
              Aldeia Viva · 1h real = 1 dia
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
          <span className="metric-chip" title={generationOf(world).longLabel}>
            🌱 {generationOf(world).label}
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
              </div>

              <div className="menu-section" role="group" aria-label="Som e aspeto">
                <span className="menu-section-title" aria-hidden="true">Som e aspeto</span>
                <button
                  type="button"
                  className="menu-item"
                  aria-pressed={music.enabled}
                  onClick={() => onMusicChange({ ...music, enabled: !music.enabled })}
                >
                  {music.enabled ? <Volume2 size={16} aria-hidden="true" /> : <VolumeX size={16} aria-hidden="true" />}
                  <span>Música ambiente</span>
                  <span className="menu-item-meta">{music.enabled ? 'Ligada' : 'Desligada'}</span>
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

      <div className="government-bar">
        <div className="music-player" role="group" aria-label="Player de música">
          <button type="button" className="music-btn" aria-label={music.enabled ? 'Parar música' : 'Tocar música'} aria-pressed={music.enabled} title={music.enabled ? 'Parar' : 'Tocar'} onClick={() => onMusicChange({ ...music, enabled: !music.enabled })}>
            {music.enabled ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
          </button>
          <span className="music-track" title={musicAuto ? `${currentTrack.title} — automática conforme a hora da aldeia` : currentTrack.title}>{currentTrack.title}{musicAuto ? ' · auto' : ''}</span>
          <button type="button" className="music-btn" aria-label="Próxima faixa" title="Próxima faixa (manual)" onClick={() => onMusicChange({ ...music, enabled: true, auto: false, trackId: nextTrackId(currentTrack.id) })}>
            <SkipForward size={15} aria-hidden="true" />
          </button>
          <button type="button" className={`music-btn ${musicAuto ? 'active' : ''}`} aria-label="Música automática conforme a hora da aldeia" aria-pressed={musicAuto} title={musicAuto ? 'Automática: dia, noite e festa conforme a hora' : 'Ligar música automática'} onClick={() => onMusicChange({ ...music, enabled: musicAuto ? music.enabled : true, auto: !musicAuto })}>
            <Clock size={14} aria-hidden="true" />
          </button>
          <button type="button" className={`music-btn ${music.loop !== false ? 'active' : ''}`} aria-label="Repetir faixa em loop" aria-pressed={music.loop !== false} title="Loop" onClick={() => onMusicChange({ ...music, loop: music.loop === false })}>
            <Repeat size={14} aria-hidden="true" />
          </button>
          <input className="music-volume" type="range" min={0} max={100} value={Math.round(music.volume * 100)} aria-label="Volume da música" title="Volume" onChange={(e) => onMusicChange({ ...music, volume: Number(e.target.value) / 100 })} />
        </div>
        <button id="visit-neighbors-btn" type="button" className="btn destiny-btn visit-neighbors-btn" onClick={onOpenVisitNeighbors} title="Visitar aldeias vizinhas (só leitura)" aria-label="Visitar aldeias vizinhas, só leitura">
          <Compass size={14} aria-hidden="true" />
          <span className="destiny-label">Visitar aldeias</span>
        </button>
        <button id="destiny-btn" type="button" className="btn destiny-btn" onClick={onOpenGovernment} title="Governo Local — Junta de Freguesia" aria-label={`Governo Local, orçamento ${eur(world.government?.budget ?? 0)}${world.pendingDecision ? ', pedido pendente' : ''}`}>
          <Landmark size={14} aria-hidden="true" />
          <span className="destiny-label">Governo</span>
          <span className="destiny-points" aria-hidden="true">{world.pendingDecision ? '!' : eur(world.government?.budget ?? 0)}</span>
        </button>
      </div>
    </header>
  )
}
