import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  Download,
  FastForward,
  Monitor,
  Moon,
  Pause,
  Play,
  Settings,
  Sparkles,
  Sun,
  Thermometer,
  Upload,
  Volume2,
  VolumeX,
  Home,
  Waves,
} from 'lucide-react'
import { useEffect, useState } from 'react'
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
  onOpenDestiny: () => void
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

export function TopBar({
  world,
  speed,
  onSpeedChange,
  onStepHours,
  onExport,
  onOpenImport,
  onOpenConfig,
  onOpenDestiny,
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

  return (
    <header className="topbar">
      <div className="brand-row">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <Waves size={18} />
          </div>
          <div>
            <h1 className="brand-title">{world.villageName}</h1>
            <div className="brand-subtitle">
              Aldeia Viva · {timeModeLabel}
              {weather.source === 'open-meteo' ? ' · Tempo real' : ' · Simulado'}
            </div>
          </div>
        </div>

        <div className="status-strip">
          <span className="metric-chip mono clock-chip" title="Relógio simulado (minutos a avançar; 1h real = 1 dia na aldeia)">
            {WEEKDAY_SHORT[clock.weekday]} {formatDateShort(clock)} · {simClock.label}
            <span className="clock-progress" aria-hidden="true">
              <span style={{ width: `${Math.round(simClock.progress * 100)}%` }} />
            </span>
          </span>
          <span className="metric-chip hide-xs" title="Estação e fase do dia">
            {SEASON_LABELS[clock.season]} · {DAY_PHASE_LABELS[clock.dayPhase]}
          </span>
          <span
            className="metric-chip"
            title={`Vento: ${Math.round(weather.windKmh)} km/h · Fonte: ${weather.source === 'open-meteo' ? 'Open-Meteo' : 'Simulado'}`}
          >
            <WeatherIcon condition={weather.condition} />
            {WEATHER_LABELS[weather.condition]} · {Math.round(weather.temperature)}°C
          </span>
          {clock.activeHoliday && (
            <span className="metric-chip holiday">
              {clock.activeHoliday}
              {clock.holidayPostponed ? ' (adiada)' : ''}
            </span>
          )}
        </div>
      </div>

      <div className="controls-group">
        <div className="speed-bar" role="group" aria-label="Velocidade da simulação">
          {([0, 1, 4, 16] as SimSpeed[]).map((s) => (
            <button
              key={s}
              id={`speed-btn-${s}`}
              type="button"
              className={`speed-btn ${speed === s ? 'active' : ''}`}
              aria-pressed={speed === s}
              onClick={() => onSpeedChange(s)}
              title={s === 0 ? 'Pausa' : `Velocidade ${s}x`}
            >
              {s === 0 ? <Pause size={12} /> : s === 1 ? <Play size={12} /> : <FastForward size={12} />}
              {s === 0 ? 'Pausa' : `${s}x`}
            </button>
          ))}
        </div>

        <button id="step-1h-btn" type="button" className="btn" onClick={() => onStepHours(1)} title="Avançar uma hora" aria-label="Avançar uma hora">
          +1h
        </button>
        <button id="step-1d-btn" type="button" className="btn" onClick={() => onStepHours(24)} title="Avançar um dia" aria-label="Avançar um dia">
          +1 dia
        </button>
        <button id="step-1w-btn" type="button" className="btn" onClick={() => onStepHours(24 * 7)} title="Avançar uma semana" aria-label="Avançar uma semana">
          +1 sem
        </button>

        <button id="destiny-btn" type="button" className="btn destiny-btn" onClick={onOpenDestiny} title="Mão do Destino" aria-label="Mão do Destino">
          <Sparkles size={13} />
          <span>Destino ({world.destiny.points})</span>
        </button>
        <button id="export-btn" type="button" className="btn" onClick={onExport} title="Exportar JSON" aria-label="Exportar JSON">
          <Download size={13} />
          <span className="btn-label">Exportar</span>
        </button>
        <button id="import-btn" type="button" className="btn" onClick={onOpenImport} title="Importar JSON" aria-label="Importar JSON">
          <Upload size={13} />
          <span className="btn-label">Importar</span>
        </button>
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
              <span className="btn-label">{opt.label}</span>
            </button>
          ))}
        </div>
        <button type="button" className="btn" onClick={onToggleMusic} aria-pressed={musicEnabled}
          title={musicEnabled ? 'Desligar música ambiente' : 'Ligar música ambiente'}
          aria-label={musicEnabled ? 'Desligar música ambiente' : 'Ligar música ambiente'}>
          {musicEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
          <span className="btn-label">Música</span>
        </button>
        <InstallButton compact />
        <button type="button" className="btn" onClick={onOpenLanding} title="Voltar à página de entrada" aria-label="Voltar à página de entrada">
          <Home size={13} />
          <span className="btn-label">Entrada</span>
        </button>
        <button id="config-btn" type="button" className="btn" onClick={onOpenConfig} title="Definições e reiniciar" aria-label="Definições e reiniciar">
          <Settings size={13} />
          <span className="btn-label">Definições</span>
        </button>
      </div>
    </header>
  )
}
