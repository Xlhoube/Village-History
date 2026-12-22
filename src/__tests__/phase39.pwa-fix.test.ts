import { describe, expect, it } from 'vitest'
import manifestRaw from '../../public/manifest.webmanifest?raw'
import sw from '../../public/sw.js?raw'
import pwa from '../pwa.ts?raw'

describe('PWA instalável', () => {
  it('manifest cumpre critérios Chrome', () => {
    const m = JSON.parse(manifestRaw)
    expect(m.name).toBeTruthy(); expect(m.short_name).toBeTruthy()
    expect(m.start_url).toBe('/'); expect(m.scope).toBe('/'); expect(m.id).toBe('/')
    expect(['standalone','fullscreen','minimal-ui']).toContain(m.display)
    const sizes = m.icons.map((i: {sizes:string}) => i.sizes)
    expect(sizes).toContain('192x192'); expect(sizes).toContain('512x512')
    expect(m.icons.some((i: {purpose?:string}) => i.purpose === 'maskable')).toBe(true)
  })
  it('SW regista já e guarda assets da 1.ª visita', () => {
    expect(pwa).toContain('CACHE_URLS'); expect(pwa).toContain('pwaDiagnostics')
    expect(sw).toContain('aldeia-viva-v5'); expect(sw).toContain('CACHE_URLS')
  })
})
