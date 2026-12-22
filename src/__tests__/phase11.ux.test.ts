import { describe, expect, it } from 'vitest'
import app from '../App.tsx?raw'
import config from '../components/ConfigModal.tsx?raw'
import destiny from '../components/GovernmentModal.tsx?raw'
import modal from '../components/Modal.tsx?raw'
import residentInspector from '../components/ResidentInspector.tsx?raw'
import residents from '../components/ResidentsList.tsx?raw'
import serviceInspector from '../components/ServiceInspector.tsx?raw'
import services from '../components/ServicesPanel.tsx?raw'
import visitors from '../components/VisitorsPanel.tsx?raw'
import css from '../index.css?inline'

describe('Fase 11 — UX/acessibilidade', () => {
  it('modal partilhado tem Esc, aria-modal e contenção de foco', () => {
    expect(modal).toContain('aria-modal="true"')
    expect(modal).toContain("e.key === 'Escape'")
    expect(modal).toContain("e.key === 'Tab'")
    for (const src of [app, config, destiny, residents]) {
      expect(src).toContain('<Modal')
      expect(src).not.toContain('modal-backdrop')
    }
  })

  it('sem divs clicáveis nos cartões/linhas principais', () => {
    for (const src of [app, residents, services, visitors, serviceInspector, residentInspector]) {
      expect(src).not.toMatch(/<div[^>]*className="[^"]*clickable/)
      expect(src).not.toMatch(/<div[^>]*cursor: 'pointer'[^>]*onClick/)
    }
  })

  it('CSS tem foco visível, movimento reduzido e modo escuro do sistema', () => {
    expect(css).toContain(':focus-visible')
    expect(css).toContain('prefers-reduced-motion')
    expect(css).toContain('prefers-color-scheme: dark')
    expect(css).toContain('.skip-link')
  })
})
