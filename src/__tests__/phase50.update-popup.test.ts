import { describe, expect, it } from 'vitest'
import sw from '../../public/sw.js?raw'
import pwa from '../pwa.ts?raw'
import { APP_VERSION, CURRENT_VERSION } from '../version'
import versionJson from '../../public/version.json'

describe('Fase 50 — pop-up de nova versão', () => {
  it('version.json e version.ts estão sincronizados com changelog', () => {
    expect(versionJson.version).toBe(APP_VERSION)
    expect(versionJson.notes).toEqual(CURRENT_VERSION.notes)
    expect(CURRENT_VERSION.notes.length).toBeGreaterThan(0)
  })
  it('pop-up com novidades e Atualizar agora / Mais tarde', () => {
    expect(pwa).toContain('Nova versão da aldeia')
    expect(pwa).toContain('Atualizar agora')
    expect(pwa).toContain('Mais tarde')
    expect(pwa).toContain('/version.json')
    expect(pwa).toContain('updatefound')
  })
  it('uma vez por versão e sem interromper modal/edição', () => {
    expect(pwa).toContain('aldeia-viva-update-adiada')
    expect(pwa).toContain('popupShownFor')
    expect(pwa).toContain('busyNow')
    expect(pwa).toContain('[role="dialog"][aria-modal="true"]')
  })
  it('só aplica após aceitar: SW espera por SKIP_WAITING', () => {
    expect(sw).not.toContain('addAll(SHELL)).then(() => self.skipWaiting())')
    expect(sw).toContain("event.data === 'SKIP_WAITING'")
    expect(pwa).toContain('userAccepted')
    expect(sw).toContain("url.pathname === '/version.json'")
  })
})
