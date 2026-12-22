// Menu principal separado: Minha aldeia / Conta / Vizinhas, uma
// página de cada vez — login já não se mistura com fundar nem visitar.
import { describe, expect, it } from 'vitest'
import setup from '../components/SetupMenu.tsx?raw'
import landing from '../components/LandingPage.tsx?raw'
import css from '../index.css?raw'

describe('phase67 menu principal separado', () => {
  it('três separadores claros, acessíveis e grandes para tocar', () => {
    expect(setup).toContain('aria-label="Menu principal"')
    expect(setup).toContain("'Minha aldeia'")
    expect(setup).toContain("'Conta'")
    expect(setup).toContain("'Vizinhas'")
    expect(setup).toContain('role="tab"')
    expect(setup).toContain('aria-selected={section === id}')
    expect(css).toContain('.setup-main-nav')
    expect(css).toContain('grid-template-columns:repeat(3,minmax(0,1fr))')
    expect(css).toContain('min-height:56px')
  })

  it('cada secção só aparece no seu separador', () => {
    const aldeia = setup.indexOf("section === 'aldeia'")
    const conta = setup.indexOf("section === 'conta'")
    const vizinhas = setup.indexOf("section === 'vizinhas'")
    expect(aldeia).toBeGreaterThan(-1)
    expect(conta).toBeGreaterThan(aldeia)
    expect(vizinhas).toBeGreaterThan(conta)
    // Continuar/fundar na aldeia; login na conta; visitar nas vizinhas.
    expect(setup.indexOf('Continuar {currentVillageName')).toBeLessThan(conta)
    expect(setup.indexOf('id="configuracao-fundacao"')).toBeLessThan(conta)
    expect(setup.indexOf('👤 A tua conta')).toBeGreaterThan(conta)
    expect(setup.indexOf('👤 A tua conta')).toBeLessThan(vizinhas)
    expect(setup.indexOf('🧭 Aldeias vizinhas')).toBeGreaterThan(vizinhas)
  })

  it('apagar/instalar vivem no separador da aldeia, não espalhados', () => {
    expect(setup).toContain('{children}')
    expect(setup.indexOf('{children}')).toBeLessThan(setup.indexOf("section === 'conta'"))
    expect(landing).toContain('</SetupMenu>')
    expect(landing.indexOf('Apagar aldeia')).toBeLessThan(landing.indexOf('</SetupMenu>'))
    expect(landing.indexOf('<InstallButton />')).toBeLessThan(landing.indexOf('</SetupMenu>'))
  })
})
