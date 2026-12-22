import { describe, expect, it } from 'vitest'
import app from '../App.tsx?raw'
import install from '../components/InstallButton.tsx?raw'
import topBar from '../components/TopBar.tsx?raw'
import css from '../index.css?raw'

describe('Refinamento barra/navegação mobile', () => {
  it('linha principal única, título completo e Menu alinhado', () => {
    expect(css).toContain('grid-template-columns:minmax(0,auto) minmax(0,1fr) auto')
    expect(css).toContain('.brand-title{font-size:1.02rem;line-height:1;white-space:nowrap;overflow:visible;text-overflow:clip}')
    expect(css).toContain('.status-strip{margin-left:0;flex-wrap:nowrap')
    expect(css).toContain('.clock-date{display:none}')
    expect(topBar).toContain('className="clock-date"')
    expect(topBar).toContain('className="clock-time"')
  })

  it('Governo rotulado com alvo largo; sem controlos de tempo', () => {
    expect(css).toContain('.destiny-btn{min-height:44px;padding:6px 12px;white-space:nowrap}')
    expect(css).toContain('.destiny-label{display:inline}')
    expect(css).not.toContain('.speed-btn')
    expect(css).not.toContain('.step-btn')
    expect(topBar).toContain('<span className="destiny-label">Governo</span>')
  })

  it('secções em grelha 3×3, Famílias antes de Ajuda com ícone', () => {
    expect(css).toContain('.nav-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))')
    expect(css).toContain('.nav-tab{flex:none;width:100%;min-width:0;min-height:48px')
    expect(app.indexOf('id="tab-familias"')).toBeLessThan(app.indexOf('aria-label="Reabrir ajuda"'))
    expect(app).toContain('<CircleHelp size={15} /> Ajuda')
  })

  it('Instalar app com a mesma letra dos outros itens do menu', () => {
    expect(install).not.toContain('btn-label')
    expect(install).toContain('<Download size={16} aria-hidden="true" />')
    expect(css).toContain('.topbar-menu .install-btn{font-size:.88rem;font-weight:600;gap:10px}')
  })
})
