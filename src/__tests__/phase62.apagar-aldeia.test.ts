import { afterEach, describe, expect, it, vi } from 'vitest'
import app from '../App.tsx?raw'
import landing from '../components/LandingPage.tsx?raw'
import { deleteCloudVillage, type CloudIdentity } from '../engine/cloud'

const identity: CloudIdentity = {
  userId: 'utilizador_teste', token: 'segredo_teste_1234567890', villageId: 'aldeia_teste',
}

describe('Fase 62 — apagar aldeia na página principal', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('DELETE na nuvem com token do dono; 404/local não bloqueiam', async () => {
    const fetchMock = vi.fn(async () => new Response(
      JSON.stringify({ ok: true, configured: true }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(deleteCloudVillage(identity)).resolves.toBe('deleted')
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toContain('/api/aldeias?id=aldeia_teste')
    expect(init.method).toBe('DELETE')
    expect((init.headers as Record<string, string>)['x-village-token']).toBe(identity.token)

    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
    await expect(deleteCloudVillage(identity)).resolves.toBe('not_found')
    await expect(deleteCloudVillage({ ...identity, villageId: null })).resolves.toBe('local')
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    await expect(deleteCloudVillage(identity)).resolves.toBe('error')
  })

  it('confirmação exige escrever o nome; botão desativado sem isso', () => {
    expect(landing).toContain('Apagar aldeia')
    expect(landing).toContain('Escreve o nome da aldeia para confirmar')
    expect(landing).toContain('disabled={!deleteNameOk || deleteBusy}')
    expect(landing).toContain('neste aparelho e na nuvem da tua conta')
    expect(landing).toContain('world && hasSave && !restarting && onDeleteVillage')
  })

  it('nuvem primeiro: erro não apaga local; sucesso vai à configuração', () => {
    const del = app.slice(app.indexOf('const handleDeleteVillage'),
      app.indexOf('const handleCreateVillage'))
    expect(del.indexOf('deleteCloudVillage')).toBeLessThan(del.indexOf('clearSavedWorld'))
    expect(del).toContain("outcome === 'error'")
    expect(del).toContain('Nada foi apagado')
    expect(del).toContain("localStorage.setItem(RESTART_SETUP_KEY, '1')")
    expect(del).toContain('setRestartSetup(true)')
    expect(del).toContain('setHasSave(false)')
    // motor em memória não ressuscita a aldeia apagada
    expect(app).toContain('villageDeletedRef')
    expect(app).toContain('if (!villageDeletedRef.current) void syncToCloud(nextWorld)')
  })
})
