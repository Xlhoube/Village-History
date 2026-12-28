import { Download, Share, SquarePlus } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'
import { useT } from '../i18n'
import { canPromptInstall, isIos, isStandalone, promptInstall, pwaBrowser, subscribeInstall } from '../pwa'

/** Botão «Instalar app»: usa o prompt nativo quando existe; sem prompt
 *  (iOS/Safari, Android sem critério), mostra instruções claras.
 *  Desaparece quando a app já está instalada (standalone). */
export function InstallButton() {
  const t = useT()
  const canPrompt = useSyncExternalStore(subscribeInstall, canPromptInstall, () => false)
  const standalone = useSyncExternalStore(subscribeInstall, isStandalone, () => false)
  const [showHelp, setShowHelp] = useState(false)
  const [done, setDone] = useState(false)

  if (standalone || done) return null

  const onClick = async () => {
    if (canPrompt) {
      const outcome = await promptInstall()
      if (outcome === 'accepted') setDone(true)
      else setShowHelp(true)
    } else {
      setShowHelp((v) => !v)
    }
  }

  return (
    <span className="install-wrap">
      <button
        type="button"
        className="btn install-btn"
        onClick={onClick}
        aria-expanded={showHelp}
        title={t('misc.installAria')}
        aria-label={t('misc.installAria')}
      >
        <Download size={16} aria-hidden="true" />
        <span>{t('misc.installBtn')}</span>
      </button>
      {showHelp && (
        <span className="install-help" role="note">
          {isIos() ? (
            <>
              {t('misc.installIosPrefix')} <Share size={13} aria-hidden="true" /> <strong>{t('misc.installIosShare')}</strong> {t('misc.installIosMid')}{' '}
              <SquarePlus size={13} aria-hidden="true" /> <strong>{t('misc.installIosAdd')}</strong>.
            </>
          ) : (
            pwaBrowser() === 'chrome' ? (
              <>
                {t('misc.installChromeHelpPre')}<strong>⋮</strong>{t('misc.installChromeHelpMid')} <strong>{t('misc.installBtn')}</strong> {t('misc.installChromeBannerOr')}{' '}
                <strong>{t('misc.installIosAdd')}</strong>. {t('misc.installChromeHelpPost')}
              </>
            ) : (
              <>
                {t('misc.installOtherHelpPre')}{' '}
                <strong>village-history.vercel.app</strong> {t('misc.installOtherIn')} <strong>Chrome</strong> {t('misc.installOtherHelpTap')}{' '} {/* i18n-ignore */}
                <strong>{t('misc.installBtn')}</strong> {t('misc.installOtherHelpOr')} <strong>⋮</strong> → {t('misc.installBtn')}).
              </>
            )
          )}
        </span>
      )}
    </span>
  )
}
