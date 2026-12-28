import { X } from 'lucide-react'
import { Modal } from './Modal'
import { useI18n, type TKey } from '../i18n'

interface HelpModalProps {
  villageName: string
  onClose: () => void
}

const SECTIONS: ReadonlyArray<{ titleKey: TKey; bodyKey: TKey }> = [
  { titleKey: 'help.secTimeTitle', bodyKey: 'help.secTimeBody' },
  { titleKey: 'help.secGovTitle', bodyKey: 'help.secGovBody' },
  { titleKey: 'help.secInvTitle', bodyKey: 'help.secInvBody' },
  { titleKey: 'help.secAiTitle', bodyKey: 'help.secAiBody' },
  { titleKey: 'help.secAccountTitle', bodyKey: 'help.secAccountBody' },
  { titleKey: 'help.secTipsTitle', bodyKey: 'help.secTipsBody' },
]

export function HelpModal({ villageName, onClose }: HelpModalProps) {
  const { t } = useI18n()
  return (
    <Modal label={t('help.modalLabel')} onClose={onClose}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title">{t('help.title', { village: villageName })}</h2>
          <div className="panel-subtitle">{t('help.subtitle')}</div>
        </div>
        <button type="button" className="zoom-btn modal-close-btn" aria-label={t('common.close')} onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      <div style={{ display: 'grid', gap: 10 }}>
        {SECTIONS.map((s) => (
          <section key={s.titleKey} className="info-box" style={{ display: 'grid', gap: 4 }}>
            <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--text-primary)' }}>{t(s.titleKey)}</div>
            <p style={{ margin: 0, fontSize: '0.82rem', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
              {t(s.bodyKey)}
            </p>
          </section>
        ))}
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
        <button type="button" className="btn primary" onClick={onClose}>
          {t('help.understood')}
        </button>
      </div>
    </Modal>
  )
}
