import { Sparkles, X } from 'lucide-react'
import type { GameUpdate } from '../data/updates'
import { Modal } from './Modal'

interface UpdatesModalProps {
  updates: GameUpdate[]
  isShowingAll?: boolean
  hasOlder?: boolean
  onShowAll?: () => void
  onClose: () => void
}

export function UpdatesModal({
  updates,
  isShowingAll = false,
  hasOlder = false,
  onShowAll,
  onClose,
}: UpdatesModalProps) {
  const subtitle = isShowingAll
    ? 'Histórico das últimas actualizações'
    : updates.length === 1
      ? '1 novidade desde a tua última visita'
      : `${updates.length} novidades desde a tua última visita`

  return (
    <Modal label="Novidades da aldeia" onClose={onClose}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={18} aria-hidden="true" />
            <span>Novidades da aldeia</span>
          </h2>
          <div className="panel-subtitle">{subtitle}</div>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar novidades">
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div style={{ display: 'grid', gap: 10, maxHeight: '60dvh', overflowY: 'auto', paddingRight: 2 }}>
        {updates.map((u) => (
          <div key={u.id} className="card" style={{ display: 'grid', gap: 6, padding: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className="badge">{u.version}</span>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{u.date}</span>
            </div>
            <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>{u.title}</div>
            <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4, fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
              {u.highlights.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap', marginTop: 14 }}>
        {!isShowingAll && hasOlder && onShowAll && (
          <button type="button" className="btn" onClick={onShowAll}>
            Ver histórico completo
          </button>
        )}
        <button type="button" className="btn primary" onClick={onClose}>
          Entendido
        </button>
      </div>
    </Modal>
  )
}
