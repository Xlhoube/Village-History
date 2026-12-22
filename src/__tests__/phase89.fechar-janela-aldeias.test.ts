// Janela das aldeias fecha sempre: X visível na lista, Esc e toque
// fora (Modal), e na visita Esc/toque fora voltam à lista sem fechar
// a janela por baixo. Alvos de toque ≥44px (telemóvel).
import { describe, expect, it } from 'vitest'
import modal from '../components/Modal.tsx?raw'
import list from '../components/VisitNeighborsModal.tsx?raw'
import visit from '../components/VisitVillage.tsx?raw'
import css from '../index.css?raw'

describe('phase89 fechar janela das aldeias', () => {
  it('lista tem botão X visível que fecha', () => {
    expect(list).toContain('modal-close-btn')
    expect(list).toContain('aria-label="Fechar"')
    expect(list).toContain('onClick={onClose}')
    expect(list).toContain('<X size={18} />')
  })

  it('Modal fecha com Esc e toque fora', () => {
    expect(modal).toContain("e.key === 'Escape'")
    expect(modal).toContain('className="modal-backdrop" onClick={onClose}')
    expect(modal).toContain('e.stopPropagation()')
  })

  it('visita fecha com Esc (só a visita) e toque fora do cartão', () => {
    expect(visit).toContain("document.addEventListener('keydown', onKey, true)")
    expect(visit).toContain('e.stopPropagation()')
    expect(visit).toContain('onClick={onClose}>')
    expect(visit).toContain('className="visit-card" onClick={(e) => e.stopPropagation()}')
    expect(visit).toContain('visit-close-btn')
  })

  it('alvos de toque grandes e cabeçalho preso ao topo ao fazer scroll', () => {
    expect(css).toContain('.modal-close-btn{width:44px;height:44px;min-width:44px')
    expect(css).toContain('.visit-close-btn{min-height:44px')
    expect(css).toContain('.modal .panel-header{position:sticky')
  })
})
