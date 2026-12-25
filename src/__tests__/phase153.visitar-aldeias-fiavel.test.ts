import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { getBrainConfig, isRequestAllowed, type ApiRequest } from '../../api/_brain'

function req(method: string, headers: Record<string, string>): ApiRequest {
  return { method, headers }
}

function zIndexOf(css: string, selector: string): number {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const block = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))
  expect(block, `bloco CSS de ${selector}`).toBeTruthy()
  const z = block![1].match(/z-index:\s*(\d+)/)
  expect(z, `z-index de ${selector}`).toBeTruthy()
  return Number(z![1])
}

describe('Fase 153 — visitar outras aldeias fiável', () => {
  it('isRequestAllowed aceita GET same-origin sem Origin/Referer e continua a rejeitar o resto', () => {
    const config = getBrainConfig({})
    expect(isRequestAllowed(req('GET', { 'sec-fetch-site': 'same-origin', host: 'village-history.vercel.app' }), config)).toBe(true)
    expect(isRequestAllowed(req('GET', { 'sec-fetch-site': 'cross-site', host: 'village-history.vercel.app' }), config)).toBe(false)
    expect(isRequestAllowed(req('POST', { 'sec-fetch-site': 'same-origin', host: 'village-history.vercel.app' }), config)).toBe(false)
    expect(isRequestAllowed(req('GET', { origin: 'https://evil.example', 'sec-fetch-site': 'same-origin', host: 'village-history.vercel.app' }), config)).toBe(false)
  })

  it('api/aldeias inclui aldeias recém-fundadas (population >= 1)', () => {
    const src = readFileSync('api/aldeias.ts', 'utf8')
    expect(src).toContain('WHERE population >= 1')
    expect(src).not.toContain('population >= 5')
  })

  it('main.tsx recupera de chunks lazy obsoletos e App importa VisitNeighborsModal diretamente', () => {
    const main = readFileSync('src/main.tsx', 'utf8')
    expect(main).toContain('vite:preloadError')
    expect(main).toContain('aldeia-viva-preload-reload')
    const app = readFileSync('src/App.tsx', 'utf8')
    expect(app).toContain("import { VisitNeighborsModal } from './components/VisitNeighborsModal'")
    expect(app).not.toContain("lazy(() => import('./components/VisitNeighborsModal')")
  })

  it('VisitNeighborsModal mostra erros/retry e abre VisitVillage fora de </Modal>', () => {
    const modal = readFileSync('src/components/VisitNeighborsModal.tsx', 'utf8')
    expect(modal).toContain('Tentar novamente')
    expect(modal).toContain('role="alert"')
    expect(modal).toContain('visitError')
    const closeModalIdx = modal.indexOf('</Modal>')
    const visitIdx = modal.indexOf('<VisitVillage')
    expect(closeModalIdx).toBeGreaterThan(-1)
    expect(visitIdx).toBeGreaterThan(closeModalIdx)
  })

  it('.visit-overlay fica acima de .modal-backdrop', () => {
    const css = readFileSync('src/index.css', 'utf8')
    expect(zIndexOf(css, '.visit-overlay')).toBeGreaterThan(zIndexOf(css, '.modal-backdrop'))
  })
})
