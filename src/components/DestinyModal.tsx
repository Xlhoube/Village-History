import { Sparkles, X } from 'lucide-react'
import { Modal } from './Modal'
import { canInvokeDestiny, DESTINY_ACTIONS } from '../engine/destiny'
import type { DestinyAction, WorldState } from '../types/simulation'

interface DestinyModalProps {
  world: WorldState
  onInvoke: (action: DestinyAction) => void
  onClose: () => void
}

export function DestinyModal({ world, onInvoke, onClose }: DestinyModalProps) {
  const nowMs = Date.now()
  const cooldownMs = Math.max(0, world.destiny.cooldownUntilRealMs - nowMs)
  const cooldownHours = Math.ceil(cooldownMs / (60 * 60 * 1000))

  return (
    <Modal label="Mão do Destino" onClose={onClose}>
        <div className="panel-header">
          <div>
            <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Sparkles size={18} color="#c78b1e" /> Mão do Destino
            </h2>
            <div className="panel-subtitle">
              Pontos disponíveis: <strong>{world.destiny.points}/{world.destiny.maxPoints}</strong>
              {!world.config.destinyCooldownDisabled && cooldownHours > 0
                ? ` · Próxima em ${cooldownHours}h reais`
                : ' · Pronta a intervir'}
            </div>
          </div>
          <button type="button" className="zoom-btn" aria-label="Fechar" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: 0 }}>
          Podes provocar <strong>circunstâncias</strong> com dois travões ao mesmo tempo: cada intervenção custa{' '}
          <strong>1 ponto</strong> (regenera 1 por dia real, máximo {world.destiny.maxPoints}) <strong>e</strong> só
          podes intervir <strong>1 vez por semana real</strong> — vale o limite que demorar mais. Os pontos servem
          de reserva para quando a semana passar.
          Nunca mata, ressuscita ou força casamentos — as decisões continuam nas mãos dos residentes.
          Cada ato fica registado no Diário como <em>“mão do destino”</em>.
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {DESTINY_ACTIONS.map((item) => {
            const check = canInvokeDestiny(world, item.action, nowMs)
            return (
              <div key={item.action} className="list-item" style={{ alignItems: 'center' }}>
                <div>
                  <strong>{item.title}</strong>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>{item.description}</div>
                  {!check.allowed && check.reason && (
                    <div style={{ fontSize: '0.72rem', color: 'var(--terracota)' }}>{check.reason}</div>
                  )}
                </div>
                <button
                  type="button"
                  className="btn primary"
                  disabled={!check.allowed}
                  title={check.reason ?? `Custo: ${item.cost} ponto`}
                  onClick={() => {
                    onInvoke(item.action)
                    onClose()
                  }}
                >
                  Provocar
                </button>
              </div>
            )
          })}
        </div>

        {world.config.destinyCooldownDisabled && (
          <div style={{ marginTop: 10, fontSize: '0.75rem', color: 'var(--terracota)' }}>
            Nota: modo de teste ativo nas Definições (cooldown semanal desativado).
          </div>
        )}
    </Modal>
  )
}
