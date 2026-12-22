import { describe, expect, it } from 'vitest'
import app from '../App.tsx?raw'
import config from '../components/ConfigModal.tsx?raw'

describe('Definições: Cancelar descarta alterações não guardadas', () => {
  it('som é rascunho local com pré-visualização, sem persistir no modal', () => {
    expect(config).toContain('const [draftSound, setDraftSound] = useState<AmbientPrefs>(sound)')
    expect(config).toContain('onSoundPreview(prefs)')
    expect(config).not.toContain('onSoundChange')
    expect(config).not.toContain('storeAmbientPrefs')
  })

  it('Cancelar, fechar (X) e Esc/backdrop repõem o som anterior', () => {
    expect(config).toContain('const handleCancel = () => {')
    expect(config).toContain('onSoundCancelPreview()')
    // Modal (Esc/backdrop), X e botão Cancelar passam todos por handleCancel
    expect(config.match(/handleCancel/g)?.length).toBeGreaterThanOrEqual(4)
    expect(config).toContain('<Modal label="Definições da Aldeia" onClose={handleCancel}>')
  })

  it('IA só persiste ao Aplicar, não ao mexer na checkbox', () => {
    expect(config).not.toContain('setAiEnabled(e.target.checked)')
    expect(config).toContain('onApply(draft, villageName, draftSound, aiOn)')
    expect(app).toContain('setAiEnabled(aiEnabled)')
  })

  it('pré-visualização não guarda; cancelar repõe volume e estado a tocar', () => {
    const preview = app.slice(app.indexOf('const previewSoundPrefs'), app.indexOf('const cancelSoundPreview') + 400)
    expect(preview).not.toContain('storeAmbientPrefs')
    expect(preview).not.toContain('setSound(')
    expect(preview).toContain('wasRunning: Boolean(soundEngineRef.current?.running)')
    expect(preview).toContain('syncSound(snap.prefs)')
    expect(preview).toContain('snap.wasRunning && snap.prefs.enabled')
  })

  it('testar meteorologia não aplica leitura de coordenadas descartadas', () => {
    expect(config).toContain('await fetchRealWeather(draft.weatherLocation.lat, draft.weatherLocation.lon)')
    expect(config).not.toContain('onRefreshWeather')
  })
})
