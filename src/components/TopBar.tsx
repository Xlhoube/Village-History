import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  Download,
  FastForward,
  Pause,
  Play,
  Settings,
  Sun,
  Thermometer,
  Upload,
  Waves,
} from 'lucide-react'
import { useRef } from 'react'
import { DAY_PHASE_LABELS, formatDateShort, formatHour, SEASON_LABELS, WEEKDAY_SHORT } from '../engine/clock'
import { WEATHER_LABELS } from '../engine/weather'
import type { SimSpeed, WorldState } from '../types/simulation'

interface TopBarProps {
  world: WorldState
  speed: SimSpeed
  onSpeedChange: (speed: SimSpeed) => void
  onStepHours: (hours: number) => void
  onExport: () => void
  onImport: (file: File) => void
  onOpenConfig: () => void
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
  onImport,
  onOpenConfig,
}: TopBarProps) {
  const fileRef = useRef<HTMLInputElement>(null)
  const { clock, weather } = world

  return (
    <header className="topbar">
      <div className="brand-group">
        <div className="brand-mark" aria-hidden="true">
          <Waves size={20} />
        </div>
        <div>
          <h1 className="brand-title">Aldeia Viva</h1>
          <div className="brand-subtitle">Valadares, Vila Nova de Gaia</div>
        </div>
      </div>

      <div className="status-strip">
        <span className="metric-chip mono" title="Relógio e data simulada">
          {WEEKDAY_SHORT[clock.weekday]} {formatDateShort(clock)} · {formatHour(clock.hour)}
        </span>
        <span className="metric-chip" title="Estação e fase do dia">
          {SEASON_LABELS[clock.season]} · {DAY_PHASE_LABELS[clock.dayPhase]}
        </span>
        <span className="metric-chip" title={`Vento: ${Math.round(weather.windKmh)} km/h`}>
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

      <div className="controls-group">
        <div className="speed-bar" role="group" aria-label="Velocidade da simulação">
          {([0, 1, 4, 16] as SimSpeed[]).map((s) => (
            <button
              key={s}
              id={`speed-btn-${s}`}
              type="button"
              className={`speed-btn ${speed === s ? 'active' : ''}`}
              onClick={() => onSpeedChange(s)}
              title={s === 0 ? 'Pausa' : `Velocidade ${s}x`}
            >
              {s === 0 ? <Pause size={13} /> : s === 1 ? <Play size={13} /> : <FastForward size={13} />}
              {s === 0 ? 'Pausa' : `${s}x`}
            </button>
          ))}
        </div>

        <button id="step-1h-btn" type="button" className="btn" onClick={() => onStepHours(1)}>
          +1h
        </button>
        <button id="step-1d-btn" type="button" className="btn" onClick={() => onStepHours(24)}>
          +1 dia
        </button>
        <button id="step-1w-btn" type="button" className="btn" onClick={() => onStepHours(24 * 7)}>
          +1 sem
        </button>

        <button id="export-btn" type="button" className="btn" onClick={onExport} title="Exportar JSON">
          <Download size={14} />
        </button>
        <button
          id="import-btn"
          type="button"
          className="btn"
          onClick={() => fileRef.current?.click()}
          title="Importar JSON"
        >
          <Upload size={14} />
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) onImport(file)
            e.target.value = ''
          }}
        />
        <button id="config-btn" type="button" className="btn" onClick={onOpenConfig} title="Definições e reiniciar">
          <Settings size={14} />
        </button>
      </div>
    </header>
  )
}
