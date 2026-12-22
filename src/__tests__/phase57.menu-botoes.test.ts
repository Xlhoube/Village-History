import { describe, expect, it } from 'vitest'
import setup from '../components/SetupMenu.tsx?raw'
import landing from '../components/LandingPage.tsx?raw'
import visit from '../components/VisitVillage.tsx?raw'
import app from '../App.tsx?raw'
import pwa from '../pwa.ts?raw'
import css from '../index.css?raw'
import indexHtml from '../../index.html?raw'
import { professionForBiome } from '../engine/biomes'
import { createInitialWorld } from '../engine/simulation'

describe('Fase 57 — botões do menu (teste do Silvio)', () => {
  it('sem escolha de dificuldade: recursos iguais para todos', () => {
    expect(setup).not.toContain('Dificuldade e recursos')
    expect(setup).not.toContain('DIFFICULTIES')
    expect(setup).toContain('todas as aldeias começam com os mesmos recursos')
  })
  it('vizinhas sem duplicadas e no máximo 8 cartões', () => {
    expect(setup).toContain('byKey')
    expect(setup).toContain('slice(0, 8)')
  })
  it('campos do menu legíveis no tema escuro (variáveis reais)', () => {
    expect(css).not.toContain('var(--bg,#fffdf7)')
    expect(css).not.toContain('var(--surface,')
    expect(css).toContain('background:var(--bg-elevated);color:var(--text-primary)')
  })
  it('biomas não-costa sem Pescador nem mar na ilustração', () => {
    expect(professionForBiome('Pescador', 'montanha')).toBe('Pastor')
    expect(professionForBiome('Pescador', 'planicie')).toBe('Agricultor')
    expect(professionForBiome('Pescador', 'floresta')).toBe('Lenhador')
    expect(professionForBiome('Pescador', 'costa')).toBe('Pescador')
    const world = createInitialWorld({}, 7, undefined, 'Alto da Serra',
      { villageName: 'Alto da Serra', biome: 'montanha' })
    expect(world.residents.some((r) => r.profession === 'Pescador')).toBe(false)
    expect(landing).toContain("biome === 'costa' && (")
  })
  it('código de ligação com botão Copiar e erro limpa ao escrever', () => {
    expect(setup).toContain('Copiar código')
    expect(setup).toContain('navigator.clipboard.writeText')
    expect(setup).toContain('setLinkError(null)')
  })
  it('Instalar usa pedido nativo capturado antes do bundle', () => {
    expect(indexHtml).toContain('__aldeiaInstallPrompt')
    expect(pwa).toContain('__aldeiaInstallPrompt')
  })
  it('Importar avisa que substitui a aldeia atual', () => {
    expect(app).toContain('substitui a aldeia atual')
  })
  it('mapa de visita é o mesmo 2D da própria aldeia (só leitura)', () => {
    expect(visit).toContain('<CanvasMap')
    expect(visit).toContain('buildVisitWorld')
    expect(visit).not.toContain('<svg')
  })
  it('pop-up de nova versão não cobre o menu inicial', () => {
    expect(pwa).toContain("'.landing, .setup-menu'")
  })
})
