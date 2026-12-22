// Menu próprio das APIs: estado Gemini/OpenRouter, links diretos para
// criar chaves, instruções Vercel e teste de ligação — sem pedir
// chaves no chat nem na app.
import { describe, expect, it } from 'vitest'
import apis from '../components/ApisModal.tsx?raw'
import topbar from '../components/TopBar.tsx?raw'
import app from '../App.tsx?raw'
import config from '../components/ConfigModal.tsx?raw'
import brain from '../engine/aiBrain.ts?raw'

describe('phase74 menu próprio das APIs', () => {
  it('entrada própria no Menu, modal ligado na App', () => {
    expect(topbar).toContain('Cérebro / APIs')
    expect(topbar).toContain('onOpenApis')
    expect(app).toContain('ApisModal')
    expect(app).toContain('onOpenApis={() => setApisOpen(true)}')
  })

  it('estado por fornecedor e links diretos de criação', () => {
    expect(apis).toContain('https://aistudio.google.com/app/apikey')
    expect(apis).toContain('https://openrouter.ai/settings/keys')
    expect(apis).toContain('GEMINI_API_KEY')
    expect(apis).toContain('OPENROUTER_API_KEY')
    expect(apis).toContain('Environment Variables')
    expect(apis).toContain('Redeploy')
    expect(apis).toContain('status.usedToday')
    expect(apis).toContain('status.budget')
  })

  it('teste de ligação e aviso de nunca colar chaves', () => {
    expect(apis).toContain('Testar ligação')
    expect(apis).toContain('Nunca coles as chaves aqui nem no chat')
    expect(brain).toContain('export async function testBrainConnection')
    expect(brain).toContain("'/api/texto'")
  })

  it('Definições já não misturam as APIs — só apontam para o menu', () => {
    expect(config).toContain('Menu → Cérebro / APIs')
    expect(config).not.toContain('fetchBrainStatus')
  })
})
