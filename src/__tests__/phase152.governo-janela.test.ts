import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('Fase 152 — janela do Governo Local organizada em separadores', () => {
  it('usa KPIs, barra de modo e 3 separadores acessíveis (Pedidos, Contas, Assembleia)', () => {
    const src = readFileSync('src/components/GovernmentModal.tsx', 'utf8')
    expect(src).toContain('role="tablist"')
    expect(src).toContain('role="tab"')
    expect(src).toContain('role="tabpanel"')
    expect(src).toContain('aria-selected={isActive}')
    expect(src).toContain("label: 'Pedidos'")
    expect(src).toContain("label: 'Contas'")
    expect(src).toContain("label: 'Assembleia'")
    expect(src).toContain('gov-kpi-grid')
    expect(src).toContain('gov-mode-strip')
  })

  it('destaca o pedido pendente antes da lista de Pedidos à Junta', () => {
    const src = readFileSync('src/components/GovernmentModal.tsx', 'utf8')
    const featuredIdx = src.indexOf('gov-section--featured')
    const listIdx = src.indexOf('Pedidos à Junta')
    expect(featuredIdx).toBeGreaterThan(-1)
    expect(listIdx).toBeGreaterThan(featuredIdx)
  })

  it('CSS define classes da janela do Governo Local', () => {
    const css = readFileSync('src/index.css', 'utf8')
    expect(css).toContain('.modal.gov-modal')
    expect(css).toContain('.gov-tabs')
    expect(css).toContain('.gov-kpi-grid')
    expect(css).toContain('.gov-section')
  })
})
