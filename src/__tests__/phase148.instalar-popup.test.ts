import { describe, expect, it } from 'vitest'
import app from '../App.tsx?raw'
import banner from '../components/InstallBanner.tsx?raw'
import installBtn from '../components/InstallButton.tsx?raw'
import css from '../index.css?raw'
import pwa from '../pwa.ts?raw'

describe('Fase 148 — pop-up de instalação visível sem beforeinstallprompt', () => {
  it('banner renderizado na entrada e no jogo (quem já entrou não fica sem forma de instalar)', () => {
    expect(app).toContain("import { InstallBanner } from './components/InstallBanner'")
    expect(app.match(/<InstallBanner \/>/g)).toHaveLength(2)
  })

  it('aparece sem pedido nativo, com instruções do menu do Chrome', () => {
    // Não depende de canPrompt para ficar visível: só standalone/adiado escondem.
    expect(banner).toContain('isInstallSnoozed()')
    expect(banner).toContain('if (standalone || done || !visible) return null')
    expect(banner).toContain('O Chrome nem sempre mostra o pop-up de instalação, sobretudo depois de desinstalar.')
    expect(banner).toContain('Adicionar ao ecrã principal')
    expect(banner).toContain('Copiar link')
  })

  it('com pedido nativo, o botão abre-o; recusado, mostra instruções', () => {
    expect(banner).toContain('promptInstall()')
    expect(banner).toContain('setShowHelp(true)')
    expect(banner).toContain('Instalar app')
  })

  it('«Agora não» adia 7 dias e instalar limpa o adiamento', () => {
    expect(pwa).toContain("INSTALL_SNOOZE_KEY = 'aldeia-viva-instalar-adiado-ate'")
    expect(pwa).toContain('INSTALL_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000')
    expect(pwa).toContain('localStorage.removeItem(INSTALL_SNOOZE_KEY)')
    expect(banner).toContain('snoozeInstall()')
    expect(banner).toContain('Agora não')
  })

  it('banner fixo no fundo, abaixo dos modais e tocável no telemóvel', () => {
    expect(css).toContain('.install-banner{position:fixed')
    expect(css).toContain('z-index:45')
    expect(css).toContain('safe-area-inset-bottom')
    expect(css).toContain('.install-banner-main{min-height:44px')
  })

  it('instruções antigas já não mandam fechar e reabrir a página', () => {
    expect(installBtn).not.toContain('fecha e')
    expect(installBtn).toContain('logo depois de desinstalar a app')
  })
})
