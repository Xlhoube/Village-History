import { RotateCcw, X } from 'lucide-react'
import { useState } from 'react'
import type { SimulationConfig } from '../types/simulation'

interface ConfigModalProps {
  config: SimulationConfig
  onApply: (config: SimulationConfig) => void
  onResetWorld: (config: SimulationConfig) => void
  onClose: () => void
}

export function ConfigModal({ config, onApply, onResetWorld, onClose }: ConfigModalProps) {
  const [draft, setDraft] = useState<SimulationConfig>({ ...config })

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Parâmetros da Simulação</h2>
            <div className="panel-subtitle">Afine velocidades, fertilidade, doenças, rumores e população</div>
          </div>
          <button type="button" className="zoom-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="form-row">
          <label htmlFor="cfg-pop">Residentes iniciais (ao reiniciar): {draft.initialResidentCount}</label>
          <input
            id="cfg-pop"
            type="range"
            min={12}
            max={16}
            value={draft.initialResidentCount}
            onChange={(e) => setDraft({ ...draft, initialResidentCount: Number(e.target.value) })}
          />
        </div>

        <div className="form-row">
          <label htmlFor="cfg-tick">Duração de 1 hora simulada (ms a 1x): {draft.tickIntervalMs}ms</label>
          <input
            id="cfg-tick"
            type="range"
            min={350}
            max={3000}
            step={50}
            value={draft.tickIntervalMs}
            onChange={(e) => setDraft({ ...draft, tickIntervalMs: Number(e.target.value) })}
          />
        </div>

        <div className="form-row">
          <label htmlFor="cfg-birth">Multiplicador de natalidade: {draft.birthRateMultiplier.toFixed(1)}x</label>
          <input
            id="cfg-birth"
            type="range"
            min={0.2}
            max={3.0}
            step={0.1}
            value={draft.birthRateMultiplier}
            onChange={(e) => setDraft({ ...draft, birthRateMultiplier: Number(e.target.value) })}
          />
        </div>

        <div className="form-row">
          <label htmlFor="cfg-event">Probabilidade diária de evento emergente: {Math.round(draft.eventProbability * 100)}%</label>
          <input
            id="cfg-event"
            type="range"
            min={0.01}
            max={0.4}
            step={0.01}
            value={draft.eventProbability}
            onChange={(e) => setDraft({ ...draft, eventProbability: Number(e.target.value) })}
          />
        </div>

        <div className="form-row">
          <label htmlFor="cfg-rumor">Probabilidade de distorção de rumor: {Math.round(draft.rumorDistortionChance * 100)}%</label>
          <input
            id="cfg-rumor"
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={draft.rumorDistortionChance}
            onChange={(e) => setDraft({ ...draft, rumorDistortionChance: Number(e.target.value) })}
          />
        </div>

        <div className="form-row">
          <label htmlFor="cfg-drift">Taxa de deriva de personalidade: {draft.traitDriftRate.toFixed(1)}x</label>
          <input
            id="cfg-drift"
            type="range"
            min={0.2}
            max={2.5}
            step={0.1}
            value={draft.traitDriftRate}
            onChange={(e) => setDraft({ ...draft, traitDriftRate: Number(e.target.value) })}
          />
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
          <button type="button" className="btn danger" onClick={() => onResetWorld(draft)}>
            <RotateCcw size={14} /> Reiniciar Aldeia
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>
              Cancelar
            </button>
            <button type="button" className="btn primary" onClick={() => onApply(draft)}>
              Aplicar
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
