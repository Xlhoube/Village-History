import { describe, expect, it } from 'vitest'
import topBar from '../components/TopBar.tsx?raw'
import css from '../index.css?raw'

describe('Barra superior redesenhada: duas linhas com papéis claros', () => {
  it('linha 1 identidade/estado/Menu, linha 2 tempo/Destino', () => {
    expect(topBar).toContain('className="topbar-main"')
    expect(topBar).toContain('className="time-controls"')
    expect(topBar).not.toContain('controls-group')
    expect(topBar).not.toContain('brand-row')
  })

  it('ações secundárias agrupadas no Menu por secções', () => {
    expect(topBar).toContain('aria-expanded={menuOpen}')
    expect(topBar).toContain('aria-controls="topbar-menu"')
    for (const section of ['Aldeia', 'Som e aspeto', 'App e dados']) {
      expect(topBar).toContain(`aria-label="${section}"`)
    }
    // Nenhuma função se perdeu na arrumação
    for (const id of ['config-btn', 'export-btn', 'import-btn', 'destiny-btn', 'step-1h-btn', 'step-1d-btn', 'step-1w-btn']) {
      expect(topBar).toContain(`id="${id}"`)
    }
    expect(topBar).toContain('<InstallButton compact />')
    expect(topBar).toContain('aria-label="Tema da página"')
  })

  it('Menu fecha com Esc/clique fora e devolve o foco', () => {
    expect(topBar).toContain("e.key === 'Escape'")
    expect(topBar).toContain('menuButtonRef.current?.focus({ preventScroll: true })')
    expect(topBar).toContain("document.addEventListener('pointerdown'")
  })

  it('mobile estreito: grupos do tempo flexíveis, menu dentro do ecrã', () => {
    expect(css).toContain('.topbar-menu{position:absolute')
    expect(css).toContain('width:min(320px,calc(100vw - 20px))')
    expect(css).toContain('.speed-bar{flex:1.25 1 0}')
    expect(css).toContain('.weather-label{display:none}')
  })
})
