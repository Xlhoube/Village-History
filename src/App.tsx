import { BarChart3, BookOpen, GitFork, Map as MapIcon, Store, Users } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ConfigModal } from './components/ConfigModal'
import { DiaryPanel } from './components/DiaryPanel'
import { FamilyTreePanel } from './components/FamilyTreePanel'
import { ResidentInspector } from './components/ResidentInspector'
import { ResidentsList } from './components/ResidentsList'
import { ServiceInspector } from './components/ServiceInspector'
import { ServicesPanel } from './components/ServicesPanel'
import { StatsPanel } from './components/StatsPanel'
import { TopBar } from './components/TopBar'
import { VillageMap } from './components/VillageMap'
import {
  clearSavedWorld,
  exportWorldJson,
  loadWorld,
  parseWorldJson,
  saveWorld,
} from './engine/persistence'
import { SimulationBridge } from './engine/simBridge'
import type { SimSpeed, SimulationConfig, WorldState } from './types/simulation'

type TabKey = 'mapa' | 'residentes' | 'servicos' | 'diario' | 'estatisticas' | 'familia'

export function App() {
  const [world, setWorld] = useState<WorldState | null>(null)
  const [speed, setSpeed] = useState<SimSpeed>(1)
  const [activeTab, setActiveTab] = useState<TabKey>('mapa')
  const [selectedResidentId, setSelectedResidentId] = useState<string | null>(null)
  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(null)
  const [configOpen, setConfigOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const bridgeRef = useRef<SimulationBridge | null>(null)
  const saveTickRef = useRef(0)

  useEffect(() => {
    let mounted = true
    const bridge = new SimulationBridge((nextWorld) => {
      if (!mounted) return
      setWorld(nextWorld)
      // Guardar automaticamente a cada 6 ticks simulados
      if (Math.abs(nextWorld.clock.totalTicks - saveTickRef.current) >= 6) {
        saveTickRef.current = nextWorld.clock.totalTicks
        void saveWorld(nextWorld)
      }
    })
    bridgeRef.current = bridge

    void loadWorld().then((saved) => {
      if (!mounted) return
      bridge.init(saved)
    })

    return () => {
      mounted = false
      bridge.dispose()
      bridgeRef.current = null
    }
  }, [])

  const showNotice = (text: string) => {
    setNotice(text)
    setTimeout(() => setNotice((curr) => (curr === text ? null : curr)), 3200)
  }

  const handleSpeedChange = (nextSpeed: SimSpeed) => {
    setSpeed(nextSpeed)
    bridgeRef.current?.setSpeed(nextSpeed)
  }

  const handleStepHours = (hours: number) => {
    bridgeRef.current?.stepHours(hours)
  }

  const handleSelectResident = (id: string) => {
    setSelectedResidentId(id)
    setSelectedLocationId(null)
    setActiveTab('mapa')
  }

  const handleSelectLocation = (id: string) => {
    setSelectedLocationId(id)
    setSelectedResidentId(null)
    setActiveTab('mapa')
  }

  const handleImport = async (file: File) => {
    try {
      const text = await file.text()
      const imported = parseWorldJson(text)
      bridgeRef.current?.importState(imported)
      await saveWorld(imported)
      showNotice('Aldeia importada com sucesso.')
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Erro ao importar JSON.')
    }
  }

  const handleApplyConfig = (cfg: SimulationConfig) => {
    bridgeRef.current?.updateConfig(cfg)
    setConfigOpen(false)
    showNotice('Parâmetros atualizados.')
  }

  const handleResetWorld = async (cfg: SimulationConfig) => {
    await clearSavedWorld()
    setSelectedResidentId(null)
    setSelectedLocationId(null)
    bridgeRef.current?.reset(cfg, Date.now())
    setConfigOpen(false)
    showNotice('Nova aldeia de Valadares criada.')
  }

  if (!world) {
    return (
      <div className="app-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div className="card" style={{ textAlign: 'center', maxWidth: 320 }}>
          <h1 className="brand-title" style={{ marginBottom: 6 }}>Aldeia Viva</h1>
          <div style={{ color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
            A acordar os residentes de Valadares…
          </div>
        </div>
      </div>
    )
  }

  const selectedResident = selectedResidentId
    ? world.residents.find((r) => r.id === selectedResidentId) ?? null
    : null
  const selectedLocation = selectedLocationId
    ? world.locations.find((l) => l.id === selectedLocationId) ?? null
    : null

  return (
    <div className="app-shell">
      <TopBar
        world={world}
        speed={speed}
        onSpeedChange={handleSpeedChange}
        onStepHours={handleStepHours}
        onExport={() => exportWorldJson(world)}
        onImport={handleImport}
        onOpenConfig={() => setConfigOpen(true)}
      />

      <nav className="nav-tabs" aria-label="Secções da aldeia">
        <button id="tab-mapa" type="button" className={`nav-tab ${activeTab === 'mapa' ? 'active' : ''}`} onClick={() => setActiveTab('mapa')}>
          <MapIcon size={15} /> Mapa Vivo
        </button>
        <button id="tab-residentes" type="button" className={`nav-tab ${activeTab === 'residentes' ? 'active' : ''}`} onClick={() => setActiveTab('residentes')}>
          <Users size={15} /> Residentes
        </button>
        <button id="tab-servicos" type="button" className={`nav-tab ${activeTab === 'servicos' ? 'active' : ''}`} onClick={() => setActiveTab('servicos')}>
          <Store size={15} /> Serviços
        </button>
        <button id="tab-diario" type="button" className={`nav-tab ${activeTab === 'diario' ? 'active' : ''}`} onClick={() => setActiveTab('diario')}>
          <BookOpen size={15} /> Diário
        </button>
        <button id="tab-estatisticas" type="button" className={`nav-tab ${activeTab === 'estatisticas' ? 'active' : ''}`} onClick={() => setActiveTab('estatisticas')}>
          <BarChart3 size={15} /> Estatísticas
        </button>
        <button id="tab-familia" type="button" className={`nav-tab ${activeTab === 'familia' ? 'active' : ''}`} onClick={() => setActiveTab('familia')}>
          <GitFork size={15} /> Família
        </button>
      </nav>

      <main className="main-content">
        {notice && (
          <div className="card" style={{ marginBottom: 12, padding: '8px 12px', background: 'var(--azulejo-soft)', borderColor: 'var(--azulejo)', color: 'var(--azulejo-dark)', fontWeight: 600 }}>
            {notice}
          </div>
        )}

        {activeTab === 'mapa' && (
          <div className="map-workspace">
            <VillageMap
              world={world}
              selectedResidentId={selectedResidentId}
              selectedLocationId={selectedLocationId}
              onSelectResident={(id) => {
                setSelectedResidentId(id)
                setSelectedLocationId(null)
              }}
              onSelectLocation={(id) => {
                setSelectedLocationId(id)
                setSelectedResidentId(null)
              }}
            />

            {selectedResident ? (
              <ResidentInspector
                resident={selectedResident}
                world={world}
                onClose={() => setSelectedResidentId(null)}
                onSelectResident={handleSelectResident}
                onSelectLocation={handleSelectLocation}
              />
            ) : selectedLocation ? (
              <ServiceInspector
                location={selectedLocation}
                world={world}
                onClose={() => setSelectedLocationId(null)}
                onSelectResident={handleSelectResident}
              />
            ) : (
              <aside className="side-panel">
                <div className="panel-header">
                  <div>
                    <h2 className="panel-title">Resumo da Aldeia</h2>
                    <div className="panel-subtitle">Últimas conversas, notícias e moradores ativos</div>
                  </div>
                </div>

                {world.activeDialogues.length > 0 && (
                  <>
                    <div className="section-heading">Conversas agora</div>
                    {world.activeDialogues.slice(0, 3).map((d) => (
                      <div key={d.id} className="memory-item pos">
                        <div style={{ fontWeight: 700, fontSize: '0.76rem' }}>
                          {d.speakerName} & {d.listenerName} · {d.topic}
                        </div>
                        <div>“{d.lines[0]?.text}”</div>
                        {d.consequence && (
                          <div style={{ fontSize: '0.72rem', color: 'var(--azulejo)', marginTop: 2 }}>
                            → {d.consequence}
                          </div>
                        )}
                      </div>
                    ))}
                  </>
                )}

                <div className="section-heading">Crónica recente</div>
                {world.diary.slice(0, 6).map((entry) => (
                  <div key={entry.id} className="list-item" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
                    <strong style={{ fontSize: '0.78rem' }}>{entry.title}</strong>
                    <span style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>{entry.text}</span>
                  </div>
                ))}

                <div className="section-heading">Residentes em destaque</div>
                {world.residents
                  .filter((r) => r.alive)
                  .slice(0, 5)
                  .map((r) => (
                    <div key={r.id} className="list-item clickable" onClick={() => setSelectedResidentId(r.id)}>
                      <div>
                        <strong>{r.firstName}</strong>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{r.currentAction}</div>
                      </div>
                      <span className="badge">{r.age}a</span>
                    </div>
                  ))}
              </aside>
            )}
          </div>
        )}

        {activeTab === 'residentes' && <ResidentsList world={world} onSelectResident={handleSelectResident} />}
        {activeTab === 'servicos' && <ServicesPanel world={world} onInspectLocation={handleSelectLocation} />}
        {activeTab === 'diario' && <DiaryPanel world={world} onSelectResident={handleSelectResident} />}
        {activeTab === 'estatisticas' && <StatsPanel world={world} />}
        {activeTab === 'familia' && <FamilyTreePanel world={world} onSelectResident={handleSelectResident} />}
      </main>

      {configOpen && (
        <ConfigModal
          config={world.config}
          onApply={handleApplyConfig}
          onResetWorld={handleResetWorld}
          onClose={() => setConfigOpen(false)}
        />
      )}
    </div>
  )
}

export default App
