import { describe, expect, it } from 'vitest'
import sw from '../../public/sw.js?raw'
import pwa from '../pwa.ts?raw'
import installBtn from '../components/InstallButton.tsx?raw'
import landing from '../components/LandingPage.tsx?raw'
import topbar from '../components/TopBar.tsx?raw'
import config from '../components/ConfigModal.tsx?raw'
import main from '../main.tsx?raw'

describe('Fase 21 — instalar PWA + atualização automática', () => {
  it('botão Instalar na landing, barra e definições', () => {
    expect(landing).toContain('<InstallButton />')
    expect(topbar).toContain('<InstallButton compact />')
    expect(config).toContain('<InstallButton />')
    expect(installBtn).toContain('Instalar app')
  })
  it('prompt nativo capturado e instruções iOS/Android sem prompt', () => {
    expect(pwa).toContain('beforeinstallprompt')
    expect(pwa).toContain('appinstalled')
    expect(installBtn).toContain('Adicionar ao ecrã principal')
    expect(installBtn).toContain('Instalar app</strong> ou')
  })
  it('esconde quando já instalada (standalone)', () => {
    expect(pwa).toContain("display-mode: standalone")
    expect(installBtn).toContain('if (standalone || done) return null')
  })
  it('atualização automática: verifica, assume controlo e recarrega uma vez', () => {
    expect(main).toContain('registerPwa()')
    expect(pwa).toContain("register('/sw.js', { updateViaCache: 'none' })")
    expect(pwa).toContain('reg.update()')
    expect(pwa).toContain('visibilitychange')
    expect(pwa).toContain('controllerchange')
    expect(pwa).toContain('Nova versão instalada')
    expect(sw).toContain('skipWaiting')
    expect(sw).toContain('clients.claim')
    expect(sw).toContain("event.data === 'SKIP_WAITING'")
  })
  it('deploy novo não fica preso em cache antiga', () => {
    expect(sw).toContain("aldeia-viva-v2")
    expect(sw).toContain("event.request.mode === 'navigate'")
    expect(sw).toContain("url.pathname.startsWith('/api/')")
  })
})
