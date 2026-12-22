import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')

describe('Fase 11 — UX/acessibilidade', () => {
  it('modal partilhado tem Esc, aria-modal e contenção de foco', () => {
    const modal = read('src/components/Modal.tsx')
    expect(modal).toContain('aria-modal="true"')
    expect(modal).toContain("e.key === 'Escape'")
    expect(modal).toContain("e.key === 'Tab'")
    for (const f of ['src/App.tsx', 'src/components/ConfigModal.tsx', 'src/components/DestinyModal.tsx', 'src/components/ResidentsList.tsx']) {
      expect(read(f)).toContain('<Modal')
      expect(read(f)).not.toContain('modal-backdrop')
    }
  })

  it('sem divs clicáveis nos cartões/linhas principais', () => {
    for (const f of ['src/App.tsx', 'src/components/ResidentsList.tsx', 'src/components/ServicesPanel.tsx', 'src/components/VisitorsPanel.tsx', 'src/components/ServiceInspector.tsx', 'src/components/ResidentInspector.tsx']) {
      expect(read(f)).not.toMatch(/<div[^>]*className="[^"]*clickable/)
      expect(read(f)).not.toMatch(/<div[^>]*cursor: 'pointer'[^>]*onClick/)
    }
  })

  it('CSS tem foco visível, movimento reduzido e modo escuro do sistema', () => {
    const css = read('src/index.css')
    expect(css).toContain(':focus-visible')
    expect(css).toContain('prefers-reduced-motion')
    expect(css).toContain('prefers-color-scheme: dark')
    expect(css).toContain('.skip-link')
  })
})
