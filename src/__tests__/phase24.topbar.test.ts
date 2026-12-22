import { describe, expect, it } from 'vitest'
import topBar from '../components/TopBar.tsx?raw'
import css from '../index.css?raw'

describe('Barra superior redesenhada: papéis claros, sem controlos de tempo', () => {
  it('linha 1 identidade/estado/Menu, linha 2 Governo; sem pausa/velocidades/saltos', () => {
    expect(topBar).toContain('className="topbar-main"')
    expect(topBar).toContain('className="government-bar"')
    expect(topBar).not.toContain('controls-group')
    expect(topBar).not.toContain('brand-row')
    for (const obsolete of ['time-controls', 'speed-bar', 'step-bar', 'Pausa', '+1h', '+1 dia', '+1 sem']) {
      expect(topBar).not.toContain(obsolete)
    }
  })

  it('ações secundárias agrupadas no Menu por secções', () => {
    expect(topBar).toContain('aria-expanded={menuOpen}')
    expect(topBar).toContain('aria-controls="topbar-menu"')
    for (const section of ['Aldeia', 'Som e aspeto', 'App e dados']) {
      expect(topBar).toContain(`aria-label="${section}"`)
    }
    // Nenhuma função se perdeu na arrumação
    for (const id of ['config-btn', 'export-btn', 'import-btn', 'destiny-btn']) {
      expect(topBar).toContain(`id="${id}"`)
    }
    expect(topBar).toContain('<InstallButton />')
    expect(topBar).toContain('aria-label="Tema da página"')
  })

  it('Menu fecha com Esc/clique fora e devolve o foco', () => {
    expect(topBar).toContain("e.key === 'Escape'")
    expect(topBar).toContain('menuButtonRef.current?.focus({ preventScroll: true })')
    expect(topBar).toContain("document.addEventListener('pointerdown'")
  })

  it('mobile estreito: Governo acessível, menu dentro do ecrã, sem CSS de tempo', () => {
    expect(css).toContain('.topbar-menu{position:absolute')
    expect(css).toContain('width:min(320px,calc(100vw - 20px))')
    expect(css).toContain('.government-bar{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap}')
    expect(css).not.toContain('.speed-bar')
    expect(css).not.toContain('.step-bar')
    expect(css).toContain('.weather-label{display:none}')
  })
})
