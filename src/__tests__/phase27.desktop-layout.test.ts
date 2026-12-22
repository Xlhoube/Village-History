import { describe, expect, it } from 'vitest'
import css from '../index.css?raw'

describe('Layout desktop (>=1024px)', () => {
  it('barra superior numa linha com ordem identidade/estado/tempo/destino/menu', () => {
    expect(css).toContain('@media (min-width:1024px)')
    expect(css).toContain('.topbar-main,.time-controls{display:contents}')
    expect(css).toContain('.brand-group{order:1')
    expect(css).toContain('.status-strip{order:2')
    expect(css).toContain('.speed-bar{order:3')
    expect(css).toContain('.destiny-btn{order:5')
    expect(css).toContain('.topbar-menu-wrap{order:6')
  })
  it('navegação horizontal e menu nunca cortado', () => {
    expect(css).toContain('.nav-tabs{display:flex;flex-direction:row;flex-wrap:nowrap')
    expect(css).toContain('.topbar-menu{left:auto;right:0;width:340px;max-width:calc(100vw - 24px)}')
  })
  it('landing e cartões multi-coluna, mapa maior', () => {
    expect(css).toContain('.landing-features{grid-template-columns:repeat(3,minmax(0,1fr))}')
    expect(css).toContain('.cards-grid{grid-template-columns:repeat(auto-fill,minmax(300px,1fr))')
    expect(css).toContain('.map-viewport{width:min(100%,calc(min(78vh,760px) * 64 / 42))}')
  })
  it('mobile mantém grelha 3x3', () => {
    expect(css).toContain('grid-template-columns:repeat(3,minmax(0,1fr))')
  })
})
