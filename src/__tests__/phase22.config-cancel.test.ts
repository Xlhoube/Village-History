import { describe, expect, it } from 'vitest'
import app from '../App.tsx?raw'
import config from '../components/ConfigModal.tsx?raw'

describe('Definições: Cancelar descarta alterações não guardadas', () => {
  it('música é rascunho local com pré-visualização, sem persistir no modal', () => {
    expect(config).toContain('const [draftMusic, setDraftMusic] = useState<MusicPrefs>(music)')
    expect(config).toContain('onMusicPreview(prefs)')
    expect(config).not.toContain('onMusicChange')
    expect(config).not.toContain('storeMusicPrefs')
  })

  it('Cancelar, fechar (X) e Esc/backdrop repõem a música anterior', () => {
    expect(config).toContain('const handleCancel = () => {')
    expect(config).toContain('onMusicCancelPreview()')
    // Modal (Esc/backdrop), X e botão Cancelar passam todos por handleCancel
    expect(config.match(/handleCancel/g)?.length).toBeGreaterThanOrEqual(4)
    expect(config).toContain('<Modal label="Definições da Aldeia" onClose={handleCancel}>')
  })

  it('IA só persiste ao Aplicar, não ao mexer na checkbox', () => {
    expect(config).not.toContain('setAiEnabled(e.target.checked)')
    expect(config).toContain('onApply(draft, villageName, draftMusic, aiOn)')
    expect(app).toContain('setAiEnabled(aiEnabled)')
  })

  it('pré-visualização não guarda; cancelar repõe volume e estado a tocar', () => {
    const preview = app.slice(app.indexOf('const previewMusicPrefs'), app.indexOf('const cancelMusicPreview') + 400)
    expect(preview).not.toContain('storeMusicPrefs')
    expect(preview).not.toContain('setMusic(')
    expect(preview).toContain('wasRunning: Boolean(fileAudioRef.current')
    expect(preview).toContain('syncMusicPlayback(snap.prefs)')
    expect(preview).toContain('snap.wasRunning && snap.prefs.enabled')
  })

  it('testar meteorologia não aplica leitura de coordenadas descartadas', () => {
    expect(config).toContain('await fetchRealWeather(draft.weatherLocation.lat, draft.weatherLocation.lon)')
    expect(config).not.toContain('onRefreshWeather')
  })
})
