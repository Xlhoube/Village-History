import { Download, Share, SquarePlus, X } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  canPromptInstall, isInstallSnoozed, isIos, isStandalone,
  promptInstall, pwaBrowser, snoozeInstall, subscribeInstall,
} from '../pwa'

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
  const canPrompt = useSyncExternalStore(subscribeInstall, canPromptInstall, () => false)
  const standalone = useSyncExternalStore(subscribeInstall, isStandalone, () => false)
  const [visible, setVisible] = useState(false)
  const [showHelp, setShowHelp] = useState(false)
  const [done, setDone] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (standalone || done || isInstallSnoozed()) return
    const t = window.setTimeout(() => setVisible(true), 900)
    return () => window.clearTimeout(t)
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
    <section className="install-banner" aria-label="Instalar a Aldeia Viva neste aparelho">
      <img className="install-banner-icon" src="/icon-192.png" alt="" width={44} height={44} />
      <div className="install-banner-text">
        <strong>Instalar a Aldeia Viva</strong>
        {canPrompt && !showHelp ? (
          <p>Põe a aldeia no ecrã principal e abre-a como uma app, sem passar pelo browser.</p>
        ) : isIos() ? (
          <p>
            Toca em <Share size={13} aria-hidden="true" /> <strong>Partilhar</strong> e depois em{' '}
            <SquarePlus size={13} aria-hidden="true" /> <strong>Adicionar ao ecrã principal</strong>.
          </p>
        ) : browser === 'chrome' ? (
          <p>
            O Chrome nem sempre mostra o pop-up de instalação, sobretudo depois de desinstalar.
            Toca no menu <strong>⋮</strong> e escolhe <strong>Instalar app</strong> ou{' '}
            <strong>Adicionar ao ecrã principal</strong>.
          </p>
        ) : (
          <p>
            Este browser não instala apps. Abre <strong>village-history.vercel.app</strong> no{' '}
            <strong>Chrome</strong> e usa o menu <strong>⋮</strong> → <strong>Instalar app</strong>.
          </p>
        )}
        <div className="install-banner-actions">
          {canPrompt && (
            <button type="button" className="btn install-banner-main" onClick={onInstall}>
              <Download size={16} aria-hidden="true" /> Instalar app
            </button>
          )}
          {!canPrompt && !isIos() && browser !== 'chrome' && (
            <button type="button" className="btn install-banner-main" onClick={onCopyLink}>
              {copied ? 'Link copiado' : 'Copiar link'}
            </button>
          )}
          <button type="button" className="btn install-banner-later" onClick={dismiss}>
            Agora não
          </button>
        </div>
      </div>
      <button
        type="button"
        className="install-banner-close"
        onClick={dismiss}
        aria-label="Fechar aviso de instalação"
      >
        <X size={16} aria-hidden="true" />
      </button>
    </section>
  )
}
