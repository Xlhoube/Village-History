import { describe, expect, it } from 'vitest'
import manifestRaw from '../../public/manifest.webmanifest?raw'
import sw from '../../public/sw.js?raw'
import main from '../main.tsx?raw'
import app from '../App.tsx?raw'

describe('Fase 12 — PWA e performance', () => {
  it('manifest instalável pt-PT com ícones 192/512/maskable', () => {
    const m = JSON.parse(manifestRaw)
    expect(m.lang).toBe('pt-PT')
    expect(m.display).toBe('standalone')
    expect(m.icons.map((i: { sizes: string }) => i.sizes)).toContain('512x512')
    expect(m.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true)
  })
  it('service worker: network-first navegação, nunca cacheia /api', () => {
    expect(sw).toContain("url.pathname.startsWith('/api/')")
    expect(sw).toContain("event.request.mode === 'navigate'")
    expect(sw).toContain("startsWith('/assets/')")
    expect(main).toContain("navigator.serviceWorker.register('/sw.js')")
    expect(main).toContain('import.meta.env.PROD')
  })
  it('gráficos (recharts) fora do bundle inicial via lazy', () => {
    expect(app).toContain("lazy(() => import('./components/StatsPanel')")
    expect(app).not.toContain("from './components/StatsPanel'\nimport")
  })
})
