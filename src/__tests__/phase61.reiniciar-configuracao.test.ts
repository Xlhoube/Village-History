import { describe, expect, it } from 'vitest'
import app from '../App.tsx?raw'
import landing from '../components/LandingPage.tsx?raw'
import setup from '../components/SetupMenu.tsx?raw'
import config from '../components/ConfigModal.tsx?raw'

describe('Fase 61 — reiniciar vai direto à configuração', () => {
  it('confirmar reinício não cria aldeia vazia nem volta à antiga', () => {
    const reset = app.slice(app.indexOf('const handleResetWorld'), app.indexOf('const handleCapturePhoto'))
    expect(reset).toContain("localStorage.setItem(RESTART_SETUP_KEY, '1')")
    expect(reset).toContain('setRestartSetup(true)')
    expect(reset).toContain('setShowLanding(true)')
    expect(reset).not.toContain('bridgeRef.current?.reset')
    expect(reset).not.toContain('clearSavedWorld')
  })
  it('recarregar a meio do reinício volta à configuração', () => {
    expect(app).toContain("localStorage.getItem(RESTART_SETUP_KEY) === '1') return true")
    expect(app).toContain('restarting={restartSetup}')
    // fundar/ligar/entrar limpa a intenção de reinício
    expect(app.match(/clearRestartSetup\(\)/g)?.length).toBeGreaterThanOrEqual(4)
  })
  it('página de configuração sem «Continuar» a aldeia antiga', () => {
    expect(landing).toContain('hasSave={hasSave && !restarting}')
    expect(landing).toContain('initialOpen={restarting}')
    expect(landing).toContain("'Fundar uma nova aldeia'")
    expect(landing).toContain('world && hasSave && !restarting')
  })
  it('formulário de fundação abre expandido, com scroll e foco', () => {
    expect(setup).toContain('useState(initialOpen || !hasSave)')
    expect(setup).toContain("getElementById('configuracao-fundacao')")
    expect(setup).toContain("getElementById('setup-village-name')?.focus")
    expect(setup).toContain('id="configuracao-fundacao"')
  })
  it('confirmação explica o destino', () => {
    expect(config).toContain('Confirmar e ir para a configuração')
    expect(config).toContain('só é substituída quando fundares a nova')
  })
})
