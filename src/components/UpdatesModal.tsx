import { Sparkles, X } from 'lucide-react'
import { localizeUpdate, type GameUpdate } from '../data/updates'
import { useI18n } from '../i18n'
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
  const { lang, t } = useI18n()
  const subtitle = isShowingAll
    ? t('updates.subtitleAll')
    : updates.length === 1
      ? t('updates.subtitleOne')
      : t('updates.subtitleMany', { count: updates.length })

  return (
    <Modal label={t('updates.title')} onClose={onClose}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={18} aria-hidden="true" />
            <span>{t('updates.title')}</span>
          </h2>
          <div className="panel-subtitle">{subtitle}</div>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t('updates.closeAria')}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div style={{ display: 'grid', gap: 10, maxHeight: '60dvh', overflowY: 'auto', paddingRight: 2 }}>
        {updates.map((u) => {
          const content = localizeUpdate(u, lang)
          return (
            <div key={u.id} className="card" style={{ display: 'grid', gap: 6, padding: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="badge">{u.version}</span>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{u.date}</span>
              </div>
              <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>{content.title}</div>
              <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4, fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                {content.highlights.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>

      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap', marginTop: 14 }}>
        {!isShowingAll && hasOlder && onShowAll && (
          <button type="button" className="btn" onClick={onShowAll}>
            {t('updates.showAll')}
          </button>
        )}
        <button type="button" className="btn primary" onClick={onClose}>
          {t('updates.understood')}
        </button>
      </div>
    </Modal>
  )
}
