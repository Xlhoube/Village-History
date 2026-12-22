import { describe, expect, it } from 'vitest'
import css from '../index.css?raw'

describe('Larguras alinhadas e Menu dentro do viewport', () => {
  it('barra, Governo e navegação ocupam a largura total', () => {
    expect(css).toContain('.topbar{width:100%;max-width:100%;align-self:stretch}')
    expect(css).toContain('.topbar-main,.government-bar{width:100%;max-width:100%;min-width:0}')
    expect(css).toContain('.nav-tabs{width:100%;max-width:100%}')
  })

  it('em móvel o Menu ancora à barra, entre margens do ecrã', () => {
    expect(css).toContain('.topbar-menu-wrap{position:static}')
    expect(css).toContain('.topbar-menu{left:10px;right:10px;width:auto;max-width:calc(100vw - 20px)}')
  })

  it('título e estado encolhem sem empurrar o Menu para fora', () => {
    expect(css).toContain('grid-template-columns:minmax(0,1fr) auto auto')
    expect(css).toContain('.brand-title{overflow:hidden;text-overflow:ellipsis}')
  })
})
