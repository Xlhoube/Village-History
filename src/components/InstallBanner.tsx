import { Download, Share, SquarePlus, X } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useT } from '../i18n'
import {
  canPromptInstall, isInstallSnoozed, isIos, isStandalone,
  promptInstall, pwaBrowser, snoozeInstall, subscribeInstall,
} from '../pwa'
import { Modal } from './Modal'

/** Pop-up de instalação próprio, visível mesmo quando o Chrome não
 *  dispara o beforeinstallprompt (acontece, por exemplo, logo depois
 *  de desinstalar a app: o Chrome suprime o pedido durante algum
 *  tempo). Sem isto, o pedido capturado ficava escondido num botão
 *  dentro do Menu e quem abria o link não via forma de instalar.
 *  - Com pedido nativo disponível: botão «Instalar app» abre-o.
 *  - Sem pedido: instruções diretas para o browser atual.
 *  - «Agora não» adia o pop-up por 7 dias; instalada (standalone),
 *    nunca aparece. */
export function InstallBanner() {
  const t = useT()
  const canPrompt = useSyncExternalStore(subscribeInstall, canPromptInstall, () => false)
  const standalone = useSyncExternalStore(subscribeInstall, isStandalone, () => false)
  const [visible, setVisible] = useState(() => !isStandalone() && !isInstallSnoozed())
  const [showHelp, setShowHelp] = useState(false)
  const [done, setDone] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (standalone || done) setVisible(false)
  }, [standalone, done])

  if (standalone || done || !visible) return null

  const browser = pwaBrowser()
  const dismiss = () => {
    snoozeInstall()
    setVisible(false)
  }
  const onInstall = async () => {
    const outcome = await promptInstall()
    if (outcome === 'accepted') setDone(true)
    else setShowHelp(true)
  }
  const onCopyLink = async () => {
    try {
      await navigator.clipboard.writeText('https://village-history.vercel.app/')
      setCopied(true)
    } catch { setCopied(false) }
  }

  return (
    <Modal label={t('misc.installAria')} onClose={dismiss}>
      <div className="panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <img
            src="/icon-192.png"
            alt=""
            width={44}
            height={44}
            style={{ borderRadius: 12, flex: 'none' }}
          />
          <h2 className="panel-title">{t('misc.installTitle')}</h2>
        </div>
        <button
          type="button"
          className="zoom-btn modal-close-btn"
          onClick={dismiss}
          aria-label={t('misc.closeInstallBanner')}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="install-banner-text">
        {canPrompt && !showHelp ? (
          <p>{t('misc.installPromptDesc')}</p>
        ) : isIos() ? (
          <p>
            {t('misc.installIosPre')} <Share size={13} aria-hidden="true" /> <strong>{t('misc.installIosShare')}</strong> {t('misc.installIosMid')}{' '}
            <SquarePlus size={13} aria-hidden="true" /> <strong>{t('misc.installIosAdd')}</strong>.
          </p>
        ) : browser === 'chrome' ? (
          <p>
            {t('misc.installChromeBannerPre')} <strong>⋮</strong> {t('misc.installChromeBannerMid')} <strong>{t('misc.installBtn')}</strong> {t('misc.installChromeBannerOr')}{' '}
            <strong>{t('misc.installIosAdd')}</strong>.
          </p>
        ) : (
          <p>
            {t('misc.installOtherPre')} <strong>village-history.vercel.app</strong> {t('misc.installOtherIn')}{' '}
            <strong>Chrome</strong> {t('misc.installOtherUse')} <strong>⋮</strong> → <strong>{t('misc.installBtn')}</strong>. {/* i18n-ignore */}
          </p>
        )}
        <div className="install-banner-actions">
          {canPrompt && (
            <button type="button" className="btn install-banner-main" onClick={onInstall}>
              <Download size={16} aria-hidden="true" /> {t('misc.installBtn')}
            </button>
          )}
          {!canPrompt && !isIos() && browser !== 'chrome' && (
            <button type="button" className="btn install-banner-main" onClick={onCopyLink}>
              {copied ? t('misc.linkCopied') : t('misc.copyLink')}
            </button>
          )}
          <button type="button" className="btn install-banner-later" onClick={dismiss}>
            {t('misc.notNow')}
          </button>
        </div>
      </div>
    </Modal>
  )
}
