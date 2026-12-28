import { ExternalLink, RefreshCw, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  fetchBrainStatus, isAiEnabled, setAiEnabled, testBrainConnection,
  type BrainStatus,
} from '../engine/aiBrain'
import { Modal } from './Modal'
import { useI18n } from '../i18n'

// Menu próprio das APIs de IA: estado, criação de chaves com links
// diretos e instruções Vercel. As chaves NUNCA passam pela app nem
// pelo chat — vão diretas do fornecedor para as env vars da Vercel.

const PROVIDERS = [
  {
    id: 'gemini' as const,
    nameKey: 'apis.geminiName' as const,
    env: 'GEMINI_API_KEY',
    createUrl: 'https://aistudio.google.com/app/apikey',
    createKey: 'apis.geminiCreate' as const,
    stepsKey: 'apis.geminiSteps' as const,
  },
  {
    id: 'openrouter' as const,
    nameKey: 'apis.openrouterName' as const,
    env: 'OPENROUTER_API_KEY',
    createUrl: 'https://openrouter.ai/settings/keys',
    createKey: 'apis.openrouterCreate' as const,
    stepsKey: 'apis.openrouterSteps' as const,
  },
]

export function ApisModal({ onClose }: { onClose: () => void }) {
  const { t } = useI18n()
  const [brain, setBrain] = useState<BrainStatus | null | undefined>(undefined)
  const [aiOn, setAiOn] = useState(isAiEnabled())
  const [testing, setTesting] = useState(false)
  const [testMsg, setTestMsg] = useState<string | null>(null)

  const refresh = async () => {
    setBrain(undefined)
    setBrain(await fetchBrainStatus().catch(() => null))
  }
  useEffect(() => { void refresh() }, [])

  const toggleAi = (enabled: boolean) => {
    setAiOn(enabled)
    setAiEnabled(enabled)
  }

  const runTest = async () => {
    setTesting(true)
    setTestMsg(null)
    try {
      const result = await testBrainConnection()
      setTestMsg(result.ok
        ? t('apis.testOk', {
            provider: result.source === 'gemini' ? t('apis.providerGemini') : t('apis.providerOpenrouter'),
            text: result.text ?? '',
          })
        : t('apis.testFail') + (result.error ? t('apis.testFailDetail', { error: result.error }) : ''))
      void refresh()
    } finally {
      setTesting(false)
    }
  }

  return (
    <Modal label={t('apis.modalLabel')} onClose={onClose}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title">{t('apis.title')}</h2>
          <div className="panel-subtitle">{t('apis.subtitle')}</div>
        </div>
        <button type="button" className="zoom-btn" aria-label={t('common.close')} onClick={onClose}>
          <X size={15} />
        </button>
      </div>

      <div className="form-row">
        <label style={{ display: 'flex', gap: 8, cursor: 'pointer' }}>
          <input type="checkbox" checked={aiOn} onChange={(e) => toggleAi(e.target.checked)} />
          {t('apis.enableAi')}
        </label>
      </div>

      {PROVIDERS.map((p) => {
        const status = brain?.providers[p.id]
        return (
          <div key={p.id} className="info-box" style={{ marginBottom: 12 }}>
            <div className="info-label" style={{ marginBottom: 6 }}>
              {status?.configured ? '🟢' : '⚪'} {t(p.nameKey)}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'grid', gap: 6 }}>
              <span>
                {brain === undefined
                  ? t('apis.checkingStatus')
                  : brain === null
                    ? t('apis.statusUnavailable')
                    : status?.configured
                      ? t('apis.configuredStatus', {
                          model: status.model,
                          used: status.usedToday,
                          budget: status.budget,
                        }) + (status.circuitOpen ? t('apis.circuitBreaker') : '')
                      : t('apis.notConfigured')}
              </span>
              <span>{t(p.stepsKey)}</span>
              <span>
                {t('apis.vercelStepsPrefix')}<strong>{'village-history'}</strong>{t('apis.vercelStepsMid')}<code>{p.env}</code>{t('apis.vercelStepsSuffix')}
              </span>
              <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <a className="btn primary" href={p.createUrl} target="_blank" rel="noopener noreferrer">
                  {t(p.createKey)} <ExternalLink size={13} />
                </a>
                <a className="btn" href="https://vercel.com/dashboard" target="_blank" rel="noopener noreferrer">
                  {t('apis.openVercel')} <ExternalLink size={13} />
                </a>
              </span>
            </div>
          </div>
        )
      })}

      <div className="info-box" style={{ marginBottom: 12 }}>
        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'grid', gap: 8 }}>
          <span>
            🔒 <strong>{t('apis.securityNoteStrong')}</strong>{t('apis.securityNoteBody')}
          </span>
          <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="btn primary" onClick={() => void runTest()} disabled={testing}>
              <RefreshCw size={13} /> {testing ? t('apis.testing') : t('apis.testConnection')}
            </button>
            <button type="button" className="btn" onClick={() => void refresh()}>
              {t('apis.refreshStatus')}
            </button>
          </span>
          {testMsg && <span>{testMsg}</span>}
        </div>
      </div>
    </Modal>
  )
}
