import { Download, Share, SquarePlus } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'
import { canPromptInstall, isIos, isStandalone, promptInstall, pwaBrowser, subscribeInstall } from '../pwa'

/** Botão «Instalar app»: usa o prompt nativo quando existe; sem prompt
 *  (iOS/Safari, Android sem critério), mostra instruções claras.
 *  Desaparece quando a app já está instalada (standalone). */
export function InstallButton() {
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
        title="Instalar a Aldeia Viva neste aparelho"
        aria-label="Instalar a Aldeia Viva neste aparelho"
      >
        <Download size={16} aria-hidden="true" />
        <span>Instalar app</span>
      </button>
      {showHelp && (
        <span className="install-help" role="note">
          {isIos() ? (
            <>
              No iPhone/iPad: toca em <Share size={13} aria-hidden="true" /> <strong>Partilhar</strong> e
              depois em <SquarePlus size={13} aria-hidden="true" /> <strong>Adicionar ao ecrã principal</strong>.
            </>
          ) : (
            pwaBrowser() === 'chrome' ? (
              <>
                No menu do Chrome (<strong>⋮</strong>) escolhe <strong>Instalar app</strong> ou{' '}
                <strong>Adicionar ao ecrã principal</strong>. O Chrome nem sempre mostra o
                pop-up de instalação, sobretudo logo depois de desinstalar a app — o menu
                funciona na mesma.
              </>
            ) : (
              <>
                Este browser não oferece instalação direta. Abre{' '}
                <strong>village-history.vercel.app</strong> no <strong>Chrome</strong> e toca em{' '}
                <strong>Instalar app</strong> (ou menu <strong>⋮</strong> → Instalar app).
              </>
            )
          )}
        </span>
      )}
    </span>
  )
}
