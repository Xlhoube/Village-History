import { BarChart3, BookOpen, CircleHelp, GitFork, Map as MapIcon, Newspaper, Store, Upload, Users, X } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Modal } from './components/Modal'
import { ResidentInspector } from './components/ResidentInspector'
import { ServiceInspector } from './components/ServiceInspector'
import { TopBar } from './components/TopBar'
import { VillageMap } from './components/VillageMap'
import { LandingPage } from './components/LandingPage'
import { AmbientMusicEngine, readMusicPrefs, storeMusicPrefs, MUSIC_PREFS_KEY, type MusicPrefs } from './engine/ambientMusic'
import {
  crossfadeVolumes,
  effectiveTrackId,
  fileVolumeFor,
  MUSIC_CROSSFADE_MS,
  nextTrackId,
  trackById,
  type AutoMusicContext,
} from './engine/musicPlayer'
import {
  clearSavedWorld,
  exportWorldJson,
  loadWorld,
  parseWorldJson,
  saveWorld,
  saveWorldSync,
} from './engine/persistence'
import { isAiEnabled, requestAiDialogue, setAiEnabled } from './engine/aiBrain'
import { applyTheme, readThemePreference, storeThemePreference, type ThemePreference } from './theme'
import { fetchRealWeather } from './engine/realWeather'
import { SimulationBridge } from './engine/simBridge'
import { notificationPermission, readNotificationPrefs, specialEventsFrom, SpecialEventNotifier, storeNotificationPrefs } from './notifications'
import { ensurePushSubscription } from './push'
import { buildSetupConfig } from './engine/biomes'
import {
  clearRevision, decodePairingCode, deleteCloudVillage, encodePairingCode, ensureIdentity, fetchExchangeInbox,
  listCloudVillages, loadCloudVillage, proposeExchange, readIdentity,
  logoutAccount, readRevision, resolveExchange, saveCloudVillage, storeIdentity,
  storeRevision, type CloudIdentity,
} from './engine/cloud'
import {
  applyIncomingExchange, planOutgoingExchanges,
} from './engine/interactions'
import type { PartnerVillage } from './types/simulation'
import type { SetupChoices } from './components/SetupMenu'
import type {
  AwaySummary,
  NewResidentInput,
  PhotoSnapshot,
  SimulationConfig,
  WorldState,
} from './types/simulation'

const StatsPanel = lazy(() => import('./components/StatsPanel').then((m) => ({ default: m.StatsPanel })))
// Auditoria 22dez: painéis secundários fora do bundle inicial (mapa arranca primeiro)
const DiaryPanel = lazy(() => import('./components/DiaryPanel').then((m) => ({ default: m.DiaryPanel })))
const FamilyTreePanel = lazy(() => import('./components/FamilyTreePanel').then((m) => ({ default: m.FamilyTreePanel })))
const NewspaperPanel = lazy(() => import('./components/NewspaperPanel').then((m) => ({ default: m.NewspaperPanel })))
const ResidentsList = lazy(() => import('./components/ResidentsList').then((m) => ({ default: m.ResidentsList })))
const ServicesPanel = lazy(() => import('./components/ServicesPanel').then((m) => ({ default: m.ServicesPanel })))
const VisitorsPanel = lazy(() => import('./components/VisitorsPanel').then((m) => ({ default: m.VisitorsPanel })))
const ConfigModal = lazy(() => import('./components/ConfigModal').then((m) => ({ default: m.ConfigModal })))
const GovernmentModal = lazy(() => import('./components/GovernmentModal').then((m) => ({ default: m.GovernmentModal })))
const ApisModal = lazy(() => import('./components/ApisModal').then((m) => ({ default: m.ApisModal })))

type TabKey = 'mapa' | 'visitantes' | 'residentes' | 'servicos' | 'diario' | 'jornal' | 'estatisticas' | 'familias'

const VALID_TABS: TabKey[] = ['mapa', 'visitantes', 'residentes', 'servicos', 'diario', 'jornal', 'estatisticas', 'familias']
const ONBOARDING_KEY = 'aldeia-viva-onboarding-dismissed-v2'
const FOLLOW_KEY = 'aldeia-viva-follow-resident-id'
const ENTERED_KEY = 'aldeia-viva-entered-v1'
const RESTART_SETUP_KEY = 'aldeia-viva-restart-setup-v1'

function readTabFromHash(): TabKey {
  const hash = window.location.hash.replace('#', '') as TabKey
  return VALID_TABS.includes(hash) ? hash : 'mapa'
}

export function App() {
  const [world, setWorld] = useState<WorldState | null>(null)
  const [activeTab, setActiveTab] = useState<TabKey>(readTabFromHash)
  const [selectedResidentId, setSelectedResidentId] = useState<string | null>(null)
  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(null)
  const [followResidentId, setFollowResidentId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(FOLLOW_KEY)
    } catch {
      return null
    }
  })
  const [configOpen, setConfigOpen] = useState(false)
  const [governmentOpen, setGovernmentOpen] = useState(false)
  const [apisOpen, setApisOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [awaySummary, setAwaySummary] = useState<AwaySummary | null>(null)
  const [showOnboarding, setShowOnboarding] = useState(() => {
    try {
      return localStorage.getItem(ONBOARDING_KEY) !== '1'
    } catch {
      return true
    }
  })
  const [notice, setNotice] = useState<string | null>(null)
  const [theme, setTheme] = useState<ThemePreference>(() => readThemePreference())
  const [aiLines, setAiLines] = useState<Record<string, string>>({})
  const [hasSave, setHasSave] = useState(false)
  // Reinício confirmado: ir direto à página de configuração/fundação,
  // mesmo que a página seja recarregada antes de fundar a nova aldeia.
  const [restartSetup, setRestartSetup] = useState(() => {
    try { return localStorage.getItem(RESTART_SETUP_KEY) === '1' } catch { return false }
  })
  const [showLanding, setShowLanding] = useState(() => {
    try {
      if (localStorage.getItem(RESTART_SETUP_KEY) === '1') return true
      // Primeira visita: página de entrada. Quem já entrou (ou vem por
      // deep-link para um separador) vai direto ao jogo.
      return localStorage.getItem(ENTERED_KEY) !== '1' && !window.location.hash
    } catch { return false }
  })
  const [music, setMusic] = useState<MusicPrefs>(() => {
    const prefs = readMusicPrefs()
    try {
      // Sem preferência guardada + reduced-motion: começa em silêncio.
      if (!localStorage.getItem(MUSIC_PREFS_KEY) && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        return { ...prefs, enabled: false }
      }
    } catch { /* ignore */ }
    return prefs
  })
  const musicEngineRef = useRef<AmbientMusicEngine | null>(null)
  const musicRef = useRef(music)
  musicRef.current = music
  const aiTriedRef = useRef<Set<string>>(new Set())

  const bridgeRef = useRef<SimulationBridge | null>(null)
  const notifierRef = useRef<SpecialEventNotifier | null>(null)
  const seenDiaryIdsRef = useRef<Set<string> | null>(null)
  const lastSaveRef = useRef(0)
  const latestWorldRef = useRef<WorldState | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const showNotice = useCallback((text: string) => {
    setNotice(text)
    setTimeout(() => setNotice((curr) => (curr === text ? null : curr)), 3800)
  }, [])

  const cloudIdentityRef = useRef<CloudIdentity | null>(null)
  const cloudRevisionRef = useRef<number | null>(readRevision())
  const lastCloudSaveRef = useRef(0)
  const cloudBusyRef = useRef(false)
  // Aldeia apagada: o motor em memória não pode ressuscitá-la
  // (autosave/sync/flush ficam bloqueados até fundar outra).
  const villageDeletedRef = useRef(false)
  // Geração da aldeia ativa: fundar/apagar/ligar/conta incrementa.
  // Respostas assíncronas de uma geração antiga (sync, arranque,
  // load da nuvem) nunca podem ressuscitar a aldeia anterior.
  const villageGenerationRef = useRef(0)
  const pendingVillageRef = useRef<{
    rejectProfileId: string | null
    acceptProfileId: string | null
  } | null>(null)
  const lastExchangeRef = useRef(0)
  const [cloudPairingCode, setCloudPairingCode] = useState<string | null>(null)
  const [accountEmail, setAccountEmail] = useState<string | null>(
    () => readIdentity()?.email ?? null)

  // Sincroniza com a nuvem (best-effort): sem DATABASE_URL/rede, fica local.
  const syncToCloud = useCallback(async (state: WorldState, force = false) => {
    if (villageDeletedRef.current || cloudBusyRef.current) return
    const generation = villageGenerationRef.current
    const profileId = state.villageProfile?.id ?? null
    const stillCurrent = () => generation === villageGenerationRef.current &&
      !villageDeletedRef.current &&
      (latestWorldRef.current?.villageProfile?.id ?? profileId) === profileId
    if (!force && Date.now() - lastCloudSaveRef.current < 60_000) return
    // A aldeia ligada manda: um perfil regenerado localmente não deve
    // criar uma segunda linha na nuvem para a mesma aldeia.
    const villageId = cloudIdentityRef.current?.villageId ?? readIdentity()?.villageId ??
      state.villageProfile?.id ?? null
    const identity = ensureIdentity(villageId)
    cloudIdentityRef.current = identity
    cloudBusyRef.current = true
    lastCloudSaveRef.current = Date.now()
    try {
      const outcome = await saveCloudVillage(identity, state, cloudRevisionRef.current)
      if (!stillCurrent()) return
      if (outcome.kind === 'saved') {
        cloudRevisionRef.current = outcome.revision
        const linked = { ...identity, villageId: villageId ?? identity.villageId }
        cloudIdentityRef.current = linked
        setCloudPairingCode(encodePairingCode(linked))
        // Ronda de trocas entre aldeias reais (máx. 1 a cada 5 min):
        // listar parceiras, propor comércio/migração/ideia, receber e
        // aplicar com consentimento local, confirmar/recusar no servidor.
        if (linked.villageId && Date.now() - lastExchangeRef.current > 300_000) {
          lastExchangeRef.current = Date.now()
          try {
            const list = await listCloudVillages()
            const partners: PartnerVillage[] = list.villages
              .filter((v) => v.id !== linked.villageId)
              .map((v) => ({
                id: v.id, name: v.name, biome: v.biome,
                specialties: v.specialties, lacks: v.lacks,
                population: v.population, real: true,
              }))
            const inbox = await fetchExchangeInbox(linked)
            if (!stillCurrent()) return
            const sent: { draft: ReturnType<typeof planOutgoingExchanges>[number]; exchangeId: string }[] = []
            if (partners.length > 0) {
              for (const draft of planOutgoingExchanges(state, partners)) {
                const exchangeId = await proposeExchange(linked, draft)
                if (exchangeId) sent.push({ draft, exchangeId })
              }
            }
            // Veredito local numa cópia; o worker aplica a sério.
            const probe = structuredClone(state)
            const accepted = inbox.incoming.filter(
              (ex) => applyIncomingExchange(probe, ex).accepted)
            const refused = inbox.incoming.filter(
              (ex) => !accepted.some((a) => a.id === ex.id))
            bridgeRef.current?.applyExchanges(partners, accepted, sent)
            for (const ex of accepted) void resolveExchange(linked, ex.id, true)
            for (const ex of refused) void resolveExchange(linked, ex.id, false)
          } catch { /* rede em baixo: vizinhas procedurais tratam localmente */ }
        }
      } else if (outcome.kind === 'conflict') {
        // Outro aparelho vai à frente: adotar a versão da nuvem.
        const cloud = await loadCloudVillage({ ...identity, villageId })
        if (stillCurrent() && cloud && cloud.totalTicks > state.clock.totalTicks) {
          cloudRevisionRef.current = cloud.revision
          storeRevision(cloud.revision)
          await saveWorld(cloud.state)
          bridgeRef.current?.importState(cloud.state)
          showNotice('Aldeia atualizada a partir da nuvem (outro aparelho).')
        }
      }
    } finally {
      cloudBusyRef.current = false
    }
  }, [showNotice])

  // Push de servidor: com permissão já concedida e preferência ativa,
  // refresca a subscrição em silêncio (nunca pede permissão aqui).
  const pushRefreshedRef = useRef(false)
  useEffect(() => {
    if (!world || pushRefreshedRef.current) return
    pushRefreshedRef.current = true
    const prefs = readNotificationPrefs()
    if (prefs.enabled && notificationPermission() === 'granted') {
      void ensurePushSubscription(world, prefs).catch(() => undefined)
    }
    const onSwMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type === 'PUSH_SUBSCRIPTION_CHANGED') {
        const current = readNotificationPrefs()
        if (current.enabled && notificationPermission() === 'granted') {
          void ensurePushSubscription(world, current).catch(() => undefined)
        }
      }
    }
    navigator.serviceWorker?.addEventListener('message', onSwMessage)
    return () => navigator.serviceWorker?.removeEventListener('message', onSwMessage)
  }, [world])

  // Atualizar título do browser quando o utilizador renomeia a aldeia
  useEffect(() => {
    if (world?.villageName) {
      document.title = `Aldeia Viva — ${world.villageName}`
    }
  }, [world?.villageName])

  // Tema claro/escuro/sistema: aplicar, persistir e seguir o sistema em «sistema»
  useEffect(() => {
    applyTheme(theme)
    storeThemePreference(theme)
    if (theme !== 'sistema' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => applyTheme('sistema', mq.matches)
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [theme])

  // Persistir quem estamos a seguir (sobrevive a recarregar a página)
  useEffect(() => {
    try {
      if (followResidentId) localStorage.setItem(FOLLOW_KEY, followResidentId)
      else localStorage.removeItem(FOLLOW_KEY)
    } catch {
      // Ignorar
    }
  }, [followResidentId])

  // Se o residente seguido já não existe/está vivo, parar de seguir
  useEffect(() => {
    if (!world || !followResidentId) return
    const r = world.residents.find((x) => x.id === followResidentId)
    if (!r || !r.alive || r.emigrated) setFollowResidentId(null)
  }, [world, followResidentId])

  const scrollMapIntoView = useCallback((behavior: ScrollBehavior = 'smooth') => {
    requestAnimationFrame(() => {
      setTimeout(() => {
        document.getElementById('mapa-vivo')?.scrollIntoView({ behavior, block: 'start' })
      }, 30)
    })
  }, [])

  // Deep-links via hash na URL (#mapa, #familias, #jornal, etc.).
  // Re-navegar para o mesmo #mapa não repete o scroll.
  const activeTabRef = useRef(activeTab)
  activeTabRef.current = activeTab
  useEffect(() => {
    const onHash = () => {
      const tab = readTabFromHash()
      const changed = tab !== activeTabRef.current
      setActiveTab(tab)
      if (tab === 'mapa' && changed) scrollMapIntoView()
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [scrollMapIntoView])

  // Abrir/recarregar já com #mapa: o mapa nasce abaixo do cabeçalho em
  // móvel, por isso faz scroll uma vez quando o mundo/mapa montam.
  const initialMapScrollRef = useRef(false)
  useEffect(() => {
    if (!world || initialMapScrollRef.current) return
    initialMapScrollRef.current = true
    if (window.location.hash === '#mapa') scrollMapIntoView('auto')
  }, [world, scrollMapIntoView])

  const switchTab = (tab: TabKey) => {
    const changed = tab !== activeTabRef.current
    setActiveTab(tab)
    if (window.location.hash !== `#${tab}`) {
      window.location.hash = tab
    }
    if (tab === 'mapa' && changed) {
      // Em móvel o mapa fica abaixo do cabeçalho/navegação: ao abrir o
      // separador, traz o mapa para a vista em vez de parecer que nada mudou.
      scrollMapIntoView()
    }
  }

  // Inicializar motor, catch-up offline e autosave contínuo anti-rollback
  useEffect(() => {
    let mounted = true
    const bridge = new SimulationBridge((nextWorld, away, toast) => {
      if (!mounted) return
      const pending = pendingVillageRef.current
      if (pending) {
        const profileId = nextWorld.villageProfile?.id ?? null
        const isOld = pending.rejectProfileId !== null &&
          profileId === pending.rejectProfileId
        const isExpected = pending.acceptProfileId === null ||
          profileId === pending.acceptProfileId
        // Mensagens do worker da aldeia antiga, já em fila quando se
        // fundou/apagou/ligou outra, são ignoradas por completo.
        if (isOld || !isExpected) return
        pendingVillageRef.current = null
        villageDeletedRef.current = false
        lastSaveRef.current = 0
        lastCloudSaveRef.current = 0
        seenDiaryIdsRef.current = null
      }
      latestWorldRef.current = nextWorld
      setWorld(nextWorld)
      // Notificações de eventos especiais: só entradas novas do diário.
      // Na primeira entrega, o histórico é a base (sem spam); eventos do
      // catch-up de ausência entram como um lote agrupado.
      if (!notifierRef.current) notifierRef.current = new SpecialEventNotifier()
      if (seenDiaryIdsRef.current === null) {
        seenDiaryIdsRef.current = new Set(nextWorld.diary.map((d) => d.id))
        if (away && away.simulatedHours > 0) {
          const sinceTick = nextWorld.clock.totalTicks - away.simulatedHours
          const fresh = nextWorld.diary.filter((d) => d.tick > sinceTick)
          notifierRef.current.enqueue(
            specialEventsFrom(fresh, readNotificationPrefs()), nextWorld.villageName)
        }
      } else {
        const seen = seenDiaryIdsRef.current
        const fresh = nextWorld.diary.filter((d) => !seen.has(d.id))
        for (const d of fresh) seen.add(d.id)
        if (fresh.length > 0) {
          notifierRef.current.enqueue(
            specialEventsFrom(fresh, readNotificationPrefs()), nextWorld.villageName)
        }
      }
      // Autosave com debounce (não escrever MBs a cada tick horário);
      // flush síncrono em beforeunload/visibilitychange continua a garantir.
      if (!villageDeletedRef.current && Date.now() - lastSaveRef.current > 8000) {
        lastSaveRef.current = Date.now()
        void saveWorld(nextWorld)
      }
      if (!villageDeletedRef.current) void syncToCloud(nextWorld)
      if (away) {
        // Primeira visita: sem modal "Enquanto estiveste fora"
        try {
          if (localStorage.getItem('aldeia-viva-visited')) setAwaySummary(away)
          localStorage.setItem('aldeia-viva-visited', '1')
        } catch {
          setAwaySummary(away)
        }
      } else {
        try { localStorage.setItem('aldeia-viva-visited', '1') } catch { /* ignore */ }
      }
      if (toast) showNotice(toast)
    })
    bridgeRef.current = bridge

    void (async () => {
      const generation = villageGenerationRef.current
      const saved = await loadWorld()
      if (!mounted || generation !== villageGenerationRef.current) return
      // Rede multi-aldeia: se este aparelho já está ligado a uma aldeia
      // na nuvem, comparar progresso e ficar com o mais recente. Sem
      // nuvem (offline/sem DATABASE_URL), arranca local como sempre e
      // o primeiro sync faz a migração do save local.
      let initial = saved
      const identity = readIdentity()
      if (identity?.villageId) {
        cloudIdentityRef.current = identity
        setCloudPairingCode(encodePairingCode(identity))
        const cloud = await loadCloudVillage(identity).catch(() => null)
        if (!mounted || generation !== villageGenerationRef.current) return
        if (cloud && (!saved || cloud.totalTicks > saved.clock.totalTicks)) {
          initial = cloud.state
          cloudRevisionRef.current = cloud.revision
          storeRevision(cloud.revision)
          await saveWorld(cloud.state)
        } else if (cloud) {
          cloudRevisionRef.current = cloud.revision
        }
      }
      if (!mounted || generation !== villageGenerationRef.current) return
      setHasSave(Boolean(initial))
      bridge.init(initial)
      if (initial) void syncToCloud(initial, true)
    })()

    const flushSave = () => {
      if (!villageDeletedRef.current && latestWorldRef.current) {
        saveWorldSync(latestWorldRef.current)
      }
    }
    window.addEventListener('beforeunload', flushSave)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushSave()
    })

    return () => {
      mounted = false
      flushSave()
      window.removeEventListener('beforeunload', flushSave)
      bridge.dispose()
      bridgeRef.current = null
      notifierRef.current?.dispose()
      notifierRef.current = null
      seenDiaryIdsRef.current = null
    }
  }, [showNotice, syncToCloud])

  // Meteorologia real via Open-Meteo (atualiza no arranque e a cada 30 min reais; fallback silencioso)
  const refreshRealWeather = useCallback(async (lat: number, lon: number) => {
    const reading = await fetchRealWeather(lat, lon)
    bridgeRef.current?.applyRealWeather(reading)
  }, [])

  useEffect(() => {
    if (!world?.config.weatherLocation) return
    const { lat, lon } = world.config.weatherLocation
    const run = () => {
      void refreshRealWeather(lat, lon).catch(() => {
        // Fallback silencioso para meteorologia simulada
      })
    }
    run()
    const id = setInterval(run, 30 * 60 * 1000)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world?.config.weatherLocation.lat, world?.config.weatherLocation.lon, refreshRealWeather])

  // Cérebro IA: melhora a conversa mais recente (display), fallback silencioso
  useEffect(() => {
    const d = world?.activeDialogues[0]
    if (!world || !d || !isAiEnabled() || aiTriedRef.current.has(d.id)) return
    aiTriedRef.current.add(d.id)
    const a = world.residents.find(r => r.id === d.speakerId)
    const b = world.residents.find(r => r.id === d.listenerId)
    void requestAiDialogue({
      speakers: [
        { name: d.speakerName, age: a?.age, profession: a?.profession, personality: a?.temperament },
        { name: d.listenerName, age: b?.age, profession: b?.profession, personality: b?.temperament },
      ],
      location: world.locations.find(l => l.id === d.locationId)?.name,
      hour: world.clock.hour, weather: `${world.weather.condition} ${Math.round(world.weather.temperature)}°C`,
      topic: d.topic, news: world.recentNews.slice(0,3),
      memories: a?.memories.slice(0,3).map(m => m.summary),
    }).then(res => {
      if (res?.lines?.length) setAiLines(prev => ({ ...prev, [d.id]: `🤖 ${res.lines.map(l => `${l.speaker}: ${l.text}`).join(' · ')}` }))
    }).catch(() => {})
  }, [world?.activeDialogues[0]?.id])

  const scrollInspectorIntoView = () => {
    if (window.innerWidth <= 980) {
      setTimeout(() => {
        document.getElementById('resident-inspector')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        document.getElementById('service-inspector')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 60)
    }
  }

  const handleSelectResident = (id: string) => {
    setSelectedResidentId(id)
    setSelectedLocationId(null)
    switchTab('mapa')
    scrollInspectorIntoView()
  }

  // Na genealogia, abrir a ficha sem sair de Famílias
  const handleSelectResidentKeepTab = (id: string) => {
    setSelectedResidentId(id)
    setSelectedLocationId(null)
  }

  const handleSelectLocation = (id: string) => {
    setSelectedLocationId(id)
    setSelectedResidentId(null)
    switchTab('mapa')
    scrollInspectorIntoView()
  }

  const handleExport = () => {
    if (!world) return
    exportWorldJson(world)
    showNotice('Backup JSON exportado com sucesso!')
  }

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text()
      const imported = parseWorldJson(text, world)
      bridgeRef.current?.importState(imported)
      await saveWorld(imported)
      setImportOpen(false)
      showNotice('Aldeia importada com sucesso!')
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Erro ao importar JSON.')
    }
  }

  const handleApplyConfig = (cfg: SimulationConfig, villageName: string, musicDraft: MusicPrefs, aiEnabled: boolean) => {
    musicPreviewSnapshotRef.current = null
    setAiEnabled(aiEnabled)
    if (musicDraft.enabled) musicStartedRef.current = true
    applyMusicPrefs(musicDraft)
    bridgeRef.current?.updateConfig(cfg)
    bridgeRef.current?.setVillageName(villageName)
    setConfigOpen(false)
    showNotice('Definições atualizadas e guardadas.')
  }

  // Reiniciar NÃO cria logo uma aldeia vazia nem volta à antiga:
  // vai direto à página de configuração/fundação (formulário aberto).
  // A aldeia antiga só é substituída quando a nova for fundada
  // (handleCreateVillage), por isso nada se perde se a página fechar
  // a meio — ao reabrir, volta-se à configuração (RESTART_SETUP_KEY).
  const handleResetWorld = (_cfg: SimulationConfig, _villageName: string, musicDraft: MusicPrefs, aiEnabled: boolean) => {
    musicPreviewSnapshotRef.current = null
    setAiEnabled(aiEnabled)
    if (musicDraft.enabled) musicStartedRef.current = true
    applyMusicPrefs(musicDraft)
    setSelectedResidentId(null)
    setSelectedLocationId(null)
    setFollowResidentId(null)
    setAwaySummary(null)
    setConfigOpen(false)
    setGovernmentOpen(false)
    try { localStorage.setItem(RESTART_SETUP_KEY, '1') } catch { /* ignore */ }
    setRestartSetup(true)
    setShowLanding(true)
    window.scrollTo({ top: 0 })
  }

  const handleCapturePhoto = useCallback((photo: PhotoSnapshot) => {
    bridgeRef.current?.addPhoto(photo)
  }, [])

  const dismissOnboarding = () => {
    setShowOnboarding(false)
    try {
      localStorage.setItem(ONBOARDING_KEY, '1')
    } catch {
      // Ignorar
    }
  }

  const getMusicEngine = useCallback(() => {
    if (!musicEngineRef.current) musicEngineRef.current = new AmbientMusicEngine()
    return musicEngineRef.current
  }, [])

  const fileAudioRef = useRef<HTMLAudioElement | null>(null)
  const fadingAudioRef = useRef<HTMLAudioElement | null>(null)
  const fadeTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  // Altura atual da aldeia para o modo automático (atualizado no efeito
  // de contexto da música, quando a hora/festa muda).
  const autoMusicCtxRef = useRef<AutoMusicContext>({ hour: 10, festival: false })
  // Geração de reprodução: invalida play() pendentes de trocas rápidas.
  const musicGenRef = useRef(0)

  const cancelFade = useCallback(() => {
    if (fadeTimerRef.current) { clearInterval(fadeTimerRef.current); fadeTimerRef.current = null }
    const fading = fadingAudioRef.current
    if (fading) { fading.pause(); fadingAudioRef.current = null }
  }, [])

  /** Crossfade de potência constante da faixa atual para `next` (ou silêncio). */
  const crossfadeTo = useCallback((next: HTMLAudioElement | null, targetVolume: number) => {
    const from = fileAudioRef.current
    cancelFade()
    // Sem próxima faixa, guarda o deck em pausa para retomar depois.
    fileAudioRef.current = next ?? from
    const fading = from && from !== next && !from.paused ? from : null
    if (!fading && !next) return
    fadingAudioRef.current = fading
    const fromVolume = fading?.volume ?? 0
    const startedAt = Date.now()
    fadeTimerRef.current = setInterval(() => {
      const progress = (Date.now() - startedAt) / MUSIC_CROSSFADE_MS
      const [outGain, inGain] = crossfadeVolumes(progress)
      if (fading) fading.volume = fromVolume * outGain
      if (next) next.volume = targetVolume * inGain
      if (progress >= 1) cancelFade()
    }, 50)
  }, [cancelFade])

  // Player da barra: em modo automático a faixa segue a altura da aldeia
  // (dia/noite/festa) com crossfade; a escolha manual sobrepõe-se.
  // Generativa — ou ficheiro em falta — cai para o motor WebAudio.
  const syncMusicPlayback = useCallback((prefs: MusicPrefs, startIfEnabled = true) => {
    const engine = getMusicEngine()
    engine.setVolume(prefs.volume)
    const track = trackById(effectiveTrackId(prefs, autoMusicCtxRef.current))
    const targetVolume = fileVolumeFor(prefs.volume)
    if (track.kind === 'ficheiro' && track.src && prefs.enabled && startIfEnabled) {
      const current = fileAudioRef.current
      if (current && current.dataset.trackId === track.id && !current.paused) {
        // Já é esta faixa: só volume/loop (sem reiniciar nem crossfade).
        current.loop = prefs.auto !== false || prefs.loop !== false
        if (!fadeTimerRef.current) current.volume = targetVolume
        engine.stop()
        return
      }
      // Retoma o deck em pausa se for a mesma faixa (não recomeça).
      const audio = current && current.dataset.trackId === track.id ? current : new Audio()
      audio.preload = 'auto'
      audio.dataset.trackId = track.id
      const wanted = new URL(track.src, window.location.href).href
      if (audio.src !== wanted) audio.src = wanted
      // Em automático a faixa repete sempre; em manual manda o loop.
      audio.loop = prefs.auto !== false || prefs.loop !== false
      audio.volume = 0
      audio.onended = () => {
        if (musicRef.current.auto === false && musicRef.current.loop === false) {
          const next = { ...musicRef.current, trackId: nextTrackId(musicRef.current.trackId) }
          setMusic(next); storeMusicPrefs(next); syncMusicPlayback(next)
        }
      }
      engine.stop()
      const gen = ++musicGenRef.current
      void audio.play().then(() => {
        if (gen !== musicGenRef.current) { audio.pause(); return }
        // Crossfade a partir da faixa anterior (se houver).
        crossfadeTo(audio, targetVolume)
      }).catch(() => {
        if (gen !== musicGenRef.current) return
        // Ficheiro ainda não existe: generativa em vez de silêncio.
        crossfadeTo(null, 0)
        if (musicRef.current.enabled) void engine.start().catch(() => {})
      })
      return
    }
    musicGenRef.current += 1
    crossfadeTo(null, 0)
    if (prefs.enabled && startIfEnabled) void engine.start().catch(() => {})
    else if (!prefs.enabled) engine.stop()
  }, [getMusicEngine, crossfadeTo])

  const applyMusicPrefs = useCallback((prefs: MusicPrefs, startIfEnabled = true) => {
    setMusic(prefs)
    storeMusicPrefs(prefs)
    syncMusicPlayback(prefs, startIfEnabled)
  }, [syncMusicPlayback])

  // Pré-visualização da música nas Definições: ouve-se o rascunho, mas
  // nada é persistido nem entra no estado até «Aplicar». Cancelar (ou
  // fechar/Esc) repõe volume/ligado e se estava a tocar, tal como antes.
  const musicPreviewSnapshotRef = useRef<{ prefs: MusicPrefs; wasRunning: boolean; startedBefore: boolean } | null>(null)
  const previewMusicPrefs = useCallback((prefs: MusicPrefs) => {
    const engine = getMusicEngine()
    if (!musicPreviewSnapshotRef.current) {
      musicPreviewSnapshotRef.current = {
        prefs: musicRef.current,
        wasRunning: engine.isRunning,
        startedBefore: musicStartedRef.current,
      }
    }
    engine.setVolume(prefs.volume)
    if (prefs.enabled) void engine.start().catch(() => {})
    else engine.stop()
  }, [getMusicEngine])
  const cancelMusicPreview = useCallback(() => {
    const snap = musicPreviewSnapshotRef.current
    musicPreviewSnapshotRef.current = null
    if (!snap) return
    const engine = getMusicEngine()
    musicStartedRef.current = snap.startedBefore
    if (snap.wasRunning && snap.prefs.enabled) syncMusicPlayback(snap.prefs)
    else { engine.stop(); cancelFade(); fileAudioRef.current?.pause() }
  }, [getMusicEngine, syncMusicPlayback])

  // A música segue a aldeia: hora, estação, meteorologia e festa.
  // Em modo automático, mudar de altura (dia→noite, festa) troca a
  // faixa com crossfade; em manual, a escolha do utilizador manda.
  useEffect(() => {
    if (!world) return
    const festival = Boolean(world.clock.activeHoliday && !world.clock.holidayPostponed)
    autoMusicCtxRef.current = { hour: world.clock.hour, festival }
    getMusicEngine().setContext({
      hour: world.clock.hour,
      season: world.clock.season,
      condition: world.weather.condition,
      windKmh: world.weather.windKmh,
      holiday: festival,
    })
    if (musicRef.current.auto !== false && musicRef.current.enabled && musicStartedRef.current) {
      syncMusicPlayback(musicRef.current)
    }
  }, [world?.clock.hour, world?.clock.season, world?.weather.condition, world?.weather.windKmh, world?.clock.activeHoliday, world?.clock.holidayPostponed, getMusicEngine, syncMusicPlayback])

  // Aba escondida: pausa o som (bateria); volta ao regressar, se estava ligado.
  useEffect(() => {
    const onVis = () => {
      const engine = musicEngineRef.current
      if (!engine) return
      if (document.visibilityState === 'hidden') { engine.stop(); cancelFade(); fileAudioRef.current?.pause() }
      else if (musicRef.current.enabled && engine.isRunning === false && localStorage.getItem(ENTERED_KEY) === '1') {
        // só retoma se já tinha arrancado por gesto nesta sessão
        if (musicStartedRef.current) syncMusicPlayback(musicRef.current)
      }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [syncMusicPlayback, cancelFade])
  const musicStartedRef = useRef(false)

  const clearRestartSetup = useCallback(() => {
    setRestartSetup(false)
    try { localStorage.removeItem(RESTART_SETUP_KEY) } catch { /* ignore */ }
  }, [])

  const enterVillage = () => {
    clearRestartSetup()
    try { localStorage.setItem(ENTERED_KEY, '1') } catch { /* ignore */ }
    setShowLanding(false)
    window.scrollTo({ top: 0 })
    if (musicRef.current.enabled) {
      musicStartedRef.current = true
      syncMusicPlayback(musicRef.current)
    }
  }

  const handleLinkCode = async (code: string): Promise<string | null> => {
    const identity = decodePairingCode(code)
    if (!identity) return 'Código inválido. Copia o código completo do outro aparelho.'
    const cloud = await loadCloudVillage(identity).catch(() => null)
    if (!cloud) return 'Não encontrei essa aldeia na nuvem (código errado ou sem ligação).'
    villageGenerationRef.current += 1
    pendingVillageRef.current = {
      rejectProfileId: latestWorldRef.current?.villageProfile?.id ?? null,
      acceptProfileId: cloud.state.villageProfile?.id ?? identity.villageId,
    }
    villageDeletedRef.current = true
    storeIdentity(identity)
    cloudIdentityRef.current = identity
    cloudRevisionRef.current = cloud.revision
    storeRevision(cloud.revision)
    setCloudPairingCode(encodePairingCode(identity))
    await saveWorld(cloud.state)
    setHasSave(true)
    clearRestartSetup()
    bridgeRef.current?.importState(cloud.state)
    showNotice(`Aldeia «${cloud.state.villageName}» ligada neste aparelho.`)
    return null
  }

  // Login/registo: a sessão deste aparelho passa a ser a da conta.
  // Se a conta já tem aldeia na nuvem, ela vem para este aparelho;
  // se não tem, a aldeia local sobe e fica ligada à conta.
  const handleAccount = async (identity: CloudIdentity) => {
    const generation = villageGenerationRef.current
    cloudIdentityRef.current = identity
    setAccountEmail(identity.email ?? null)
    if (identity.villageId) {
      const cloud = await loadCloudVillage(identity).catch(() => null)
      if (generation !== villageGenerationRef.current) return
      if (!cloud) {
        // Conta/sessão OK, mas não sobrescrever a aldeia da conta com
        // a local só porque a leitura falhou agora.
        throw new Error(
          'Sessão iniciada, mas não consegui carregar a aldeia da conta agora. ' +
          'Nada foi substituído — verifica a ligação e entra outra vez.')
      }
      villageGenerationRef.current += 1
      pendingVillageRef.current = {
        rejectProfileId: latestWorldRef.current?.villageProfile?.id ?? null,
        acceptProfileId: cloud.state.villageProfile?.id ?? identity.villageId,
      }
      villageDeletedRef.current = true
      cloudRevisionRef.current = cloud.revision
      storeRevision(cloud.revision)
      setCloudPairingCode(encodePairingCode(identity))
      await saveWorld(cloud.state)
      setHasSave(true)
      clearRestartSetup()
      bridgeRef.current?.importState(cloud.state)
      showNotice(`Sessão iniciada. Aldeia «${cloud.state.villageName}» neste aparelho.`)
      return
    }
    showNotice('Sessão iniciada. A aldeia fica ligada à tua conta.')
    if (latestWorldRef.current && !villageDeletedRef.current) {
      void syncToCloud(latestWorldRef.current, true)
    }
  }

  const handleLogout = async () => {
    const identity = cloudIdentityRef.current ?? readIdentity()
    if (identity) await logoutAccount(identity)
    setAccountEmail(null)
    showNotice('Sessão fechada neste aparelho. A aldeia continua aqui guardada.')
  }

  // Apagar a aldeia (página principal, confirmação pelo nome lá):
  // primeiro a nuvem/conta — se falhar, NÃO apaga local e devolve o
  // erro. Só depois limpa o aparelho e vai para a configuração.
  const handleDeleteVillage = async (): Promise<string | null> => {
    const current = latestWorldRef.current ?? world
    const villageId = cloudIdentityRef.current?.villageId ??
      readIdentity()?.villageId ?? current?.villageProfile?.id ?? null
    const identity = ensureIdentity(villageId)
    cloudIdentityRef.current = identity
    villageGenerationRef.current += 1
    pendingVillageRef.current = {
      rejectProfileId: current?.villageProfile?.id ?? villageId,
      acceptProfileId: null,
    }
    villageDeletedRef.current = true
    const outcome = await deleteCloudVillage(identity)
    if (outcome === 'error') {
      villageDeletedRef.current = false
      pendingVillageRef.current = null
      return 'Não consegui apagar a aldeia na nuvem. Nada foi apagado — tenta outra vez com ligação.'
    }
    await clearSavedWorld()
    const unlinked = { ...identity, villageId: null }
    cloudIdentityRef.current = unlinked
    storeIdentity(unlinked)
    cloudRevisionRef.current = null
    clearRevision()
    setCloudPairingCode(null)
    setSelectedResidentId(null); setSelectedLocationId(null); setFollowResidentId(null)
    setAwaySummary(null); setHasSave(false)
    try { localStorage.setItem(RESTART_SETUP_KEY, '1') } catch { /* ignore */ }
    setRestartSetup(true)
    setShowLanding(true)
    window.scrollTo({ top: 0 })
    showNotice('Aldeia apagada neste aparelho e na nuvem.')
    return null
  }

  const handleCreateVillage = async (choices: SetupChoices) => {
    const { setup } = choices
    const oldProfileId = latestWorldRef.current?.villageProfile?.id ??
      world?.villageProfile?.id ?? null
    // Bloquear já autosave/sync da aldeia antiga e invalidar respostas
    // assíncronas dela; só o primeiro estado da nova aldeia desbloqueia.
    villageGenerationRef.current += 1
    pendingVillageRef.current = { rejectProfileId: oldProfileId, acceptProfileId: null }
    villageDeletedRef.current = true
    try {
      setTheme(choices.theme)
      applyMusicPrefs(choices.music, false)
      const prefs = readNotificationPrefs()
      storeNotificationPrefs({ ...prefs, enabled: choices.notifications })
      // A permissão de notificações só é pedida nas Definições; aqui fica
      // só a preferência guardada.
      await clearSavedWorld()
      // Nova aldeia = nova linha na nuvem (mesmo utilizador/conta, outro id).
      const identity = cloudIdentityRef.current ?? readIdentity()
      if (identity) {
        cloudIdentityRef.current = { ...identity, villageId: null }
        storeIdentity(cloudIdentityRef.current)
      }
      cloudRevisionRef.current = null
      clearRevision()
      setCloudPairingCode(null)
      setSelectedResidentId(null); setSelectedLocationId(null); setFollowResidentId(null)
      setAwaySummary(null); setHasSave(true)
      clearRestartSetup()
      if (!bridgeRef.current) throw new Error('O motor da aldeia ainda está a arrancar.')
      bridgeRef.current.reset(
        buildSetupConfig(setup.biome), Date.now(), setup.villageName, setup)
      enterVillage()
      showNotice(`«${setup.villageName}» fundada. Que comece a crónica!`)
    } catch (err) {
      pendingVillageRef.current = null
      villageDeletedRef.current = false
      throw err instanceof Error ? err
        : new Error('Não consegui fundar a aldeia. Tenta outra vez.')
    }
  }

  if (showLanding) {
    return (
      <LandingPage
        world={world}
        hasSave={hasSave}
        restarting={restartSetup}
        music={music}
        onMusicChange={(prefs) => { if (prefs.enabled) musicStartedRef.current = true; applyMusicPrefs(prefs) }}
        theme={theme}
        onThemeChange={setTheme}
        onEnter={enterVillage}
        onCreateVillage={handleCreateVillage}
        cloudPairingCode={cloudPairingCode}
        onLinkCode={handleLinkCode}
        accountEmail={accountEmail}
        onAccount={handleAccount}
        onLogout={handleLogout}
        onDeleteVillage={handleDeleteVillage}
        notice={notice}
      />
    )
  }

  if (!world) {
    return (
      <div className="app-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div className="card" style={{ textAlign: 'center', maxWidth: 320 }}>
          <h1 className="brand-title" style={{ marginBottom: 6 }}>Aldeia Viva</h1>
          <div style={{ color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
            A acordar os residentes…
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
      <a className="skip-link" href="#conteudo">Saltar para o conteúdo</a>
      <TopBar
        world={world}
        onExport={handleExport}
        onOpenImport={() => setImportOpen(true)}
        onOpenConfig={() => setConfigOpen(true)}
        onOpenApis={() => setApisOpen(true)}
        onOpenGovernment={() => setGovernmentOpen(true)}
        theme={theme}
        onThemeChange={setTheme}
        music={music}
        onMusicChange={(prefs) => { if (prefs.enabled) musicStartedRef.current = true; applyMusicPrefs(prefs) }}
        onOpenLanding={() => setShowLanding(true)}
      />

      {world.pendingDecision && (
        <section className="card" role="alertdialog" aria-label="Pedido ao Governo Local" style={{borderColor:'var(--accent,#2f6f4e)',margin:'10px 0'}}>
          <div style={{fontSize:'0.72rem',textTransform:'uppercase',letterSpacing:'0.08em',color:'var(--text-muted)'}}>🏛️ Pedido à Junta · Governo Local (orçamento: {world.government?.budget ?? 0}€)</div>
          <h2 className="panel-title">{world.pendingDecision.title}</h2>
          <p style={{color:'var(--text-secondary)'}}>{world.pendingDecision.body}</p>
          {world.pendingDecision.consequence && <p style={{color:'var(--text-secondary)',fontSize:'0.85rem'}}>Se aprovares: {world.pendingDecision.consequence}</p>}
          <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
            <button type="button" className="btn primary" disabled={(world.government?.budget ?? 0)<(world.pendingDecision.budgetCost ?? 0)} onClick={()=>bridgeRef.current?.resolveDecision(true)}>{world.pendingDecision.approveLabel} (−{world.pendingDecision.budgetCost}€)</button>
            <button type="button" className="btn" onClick={()=>bridgeRef.current?.resolveDecision(false)}>{world.pendingDecision.rejectLabel}</button>
          </div>
        </section>
      )}
      <nav className="nav-tabs" aria-label="Secções da aldeia">
        <button id="tab-mapa" type="button" className={`nav-tab ${activeTab === 'mapa' ? 'active' : ''}`} aria-current={activeTab === 'mapa' ? 'page' : undefined} onClick={() => switchTab('mapa')}>
          <MapIcon size={15} /> Mapa Vivo
        </button>
        <button id="tab-visitantes" type="button" className={`nav-tab ${activeTab === 'visitantes' ? 'active' : ''}`} aria-current={activeTab === 'visitantes' ? 'page' : undefined} onClick={() => switchTab('visitantes')}>
          <Users size={15} /> Visitantes{(world.visitors?.length ?? 0) > 0 ? ` (${world.visitors.length})` : ''}
        </button>
        <button id="tab-residentes" type="button" className={`nav-tab ${activeTab === 'residentes' ? 'active' : ''}`} aria-current={activeTab === 'residentes' ? 'page' : undefined} onClick={() => switchTab('residentes')}>
          <Users size={15} /> Residentes
        </button>
        <button id="tab-servicos" type="button" className={`nav-tab ${activeTab === 'servicos' ? 'active' : ''}`} aria-current={activeTab === 'servicos' ? 'page' : undefined} onClick={() => switchTab('servicos')}>
          <Store size={15} /> Serviços
        </button>
        <button id="tab-diario" type="button" className={`nav-tab ${activeTab === 'diario' ? 'active' : ''}`} aria-current={activeTab === 'diario' ? 'page' : undefined} onClick={() => switchTab('diario')}>
          <BookOpen size={15} /> Diário
        </button>
        <button id="tab-jornal" type="button" className={`nav-tab ${activeTab === 'jornal' ? 'active' : ''}`} aria-current={activeTab === 'jornal' ? 'page' : undefined} onClick={() => switchTab('jornal')}>
          <Newspaper size={15} /> Mural/Jornal
        </button>
        <button id="tab-estatisticas" type="button" className={`nav-tab ${activeTab === 'estatisticas' ? 'active' : ''}`} aria-current={activeTab === 'estatisticas' ? 'page' : undefined} onClick={() => switchTab('estatisticas')}>
          <BarChart3 size={15} /> Estatísticas
        </button>
        <button id="tab-familias" type="button" className={`nav-tab ${activeTab === 'familias' ? 'active' : ''}`} aria-current={activeTab === 'familias' ? 'page' : undefined} onClick={() => switchTab('familias')}>
          <GitFork size={15} /> Famílias
        </button>
        <button type="button" className="nav-tab" onClick={() => setShowOnboarding(true)} aria-label="Reabrir ajuda">
          <CircleHelp size={15} /> Ajuda
        </button>
      </nav>

      <main className="main-content" id="conteudo">
        {showOnboarding && (
          <div className="onboarding-banner" id="onboarding-banner">
            <div>
              <strong>Bem-vindo à {world.villageName}!</strong> Esta aldeia vive sozinha ao ritmo real de{' '}
              <strong>1 hora real = 1 dia na aldeia</strong> (mesmo com a página fechada — tudo fica guardado).
              Não há pausa nem acelerar: volta mais tarde e vê o que mudou. Clique em qualquer morador ou
              edifício para observar relações, memórias e economia.
            </div>
            <button type="button" className="btn primary" onClick={dismissOnboarding}>Percebi</button>
          </div>
        )}

        {notice && (
          <div className="card" role="status" aria-live="polite" style={{ marginBottom: 12, padding: '8px 12px', background: 'var(--azulejo-soft)', borderColor: 'var(--azulejo)', color: 'var(--azulejo-dark)', fontWeight: 600 }}>
            {notice}
          </div>
        )}

        {activeTab === 'mapa' && (
          <div className="map-workspace">
            <VillageMap
              world={world}
              selectedResidentId={selectedResidentId}
              selectedLocationId={selectedLocationId}
              followResidentId={followResidentId}
              resetCameraSignal={0}
              onSelectResident={(id) => {
                setSelectedResidentId(id)
                setSelectedLocationId(null)
              }}
              onSelectLocation={(id) => {
                setSelectedLocationId(id)
                setSelectedResidentId(null)
              }}
              onStopFollow={() => setFollowResidentId(null)}
              onCapturePhoto={handleCapturePhoto}
            />

            {selectedResident ? (
              <ResidentInspector
                resident={selectedResident}
                world={world}
                isFollowing={followResidentId === selectedResident.id}
                onClose={() => setSelectedResidentId(null)}
                onToggleFollow={() =>
                  setFollowResidentId((curr) => (curr === selectedResident.id ? null : selectedResident.id))
                }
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
                        <div>{aiLines[d.id] ?? `“${d.lines[0]?.text}”`}</div>
                        {d.consequence && (
                          <div style={{ fontSize: '0.72rem', color: 'var(--azulejo)', marginTop: 2 }}>
                            → {d.consequence}
                          </div>
                        )}
                      </div>
                    ))}
                  </>
                )}

                {world.activeDialogues.length === 0 && (
                  <p className="empty-state">{world.clock.hour >= 22 || world.clock.hour < 6
                    ? 'A aldeia dorme. As conversas voltam de manhã.'
                    : 'Sem conversas neste momento — a vida segue, cada um no seu afazer.'}</p>
                )}
                <div className="section-heading">Crónica recente</div>
                {world.diary.length === 0 && <p className="empty-state">A crónica ainda está em branco. O primeiro acontecimento está para chegar.</p>}
                {world.diary.slice(0, 5).map((entry) => (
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
                    <button type="button" key={r.id} className="list-item clickable" onClick={() => setSelectedResidentId(r.id)}>
                      <div>
                        <strong>{r.firstName}</strong>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{r.currentAction}</div>
                      </div>
                      <span className="badge">{r.age}a</span>
                    </button>
                  ))}
              </aside>
            )}
          </div>
        )}

        <Suspense fallback={<div className="card" role="status">A carregar…</div>}>
        {activeTab === 'visitantes' && <VisitorsPanel world={world} />}
        {activeTab === 'residentes' && (
          <>
          <ResidentsList
            world={world}
            onSelectResident={handleSelectResidentKeepTab}
            onAddResident={(input: NewResidentInput) => bridgeRef.current?.addResident(input)}
          />
          {selectedResident && (
            <div style={{ marginTop: 12 }}>
              <ResidentInspector
                resident={selectedResident}
                world={world}
                isFollowing={followResidentId === selectedResident.id}
                onClose={() => setSelectedResidentId(null)}
                onToggleFollow={() => setFollowResidentId((curr) => (curr === selectedResident.id ? null : selectedResident.id))}
                onSelectResident={handleSelectResidentKeepTab}
                onSelectLocation={handleSelectLocation}
              />
            </div>
          )}
          </>
        )}
        {activeTab === 'servicos' && <ServicesPanel world={world} onInspectLocation={handleSelectLocation} />}
        {activeTab === 'diario' && <DiaryPanel world={world} onSelectResident={handleSelectResident} />}
        {activeTab === 'jornal' && <NewspaperPanel world={world} />}
        {activeTab === 'estatisticas' && <StatsPanel world={world} />}
        {activeTab === 'familias' && (
          <>
            <FamilyTreePanel world={world} onSelectResident={handleSelectResidentKeepTab} />
            {selectedResident && (
              <div style={{ marginTop: 12 }}>
                <ResidentInspector
                  resident={selectedResident}
                  world={world}
                  isFollowing={followResidentId === selectedResident.id}
                  onClose={() => setSelectedResidentId(null)}
                  onToggleFollow={() =>
                    setFollowResidentId((curr) => (curr === selectedResident.id ? null : selectedResident.id))
                  }
                  onSelectResident={handleSelectResidentKeepTab}
                  onSelectLocation={handleSelectLocation}
                />
              </div>
            )}
          </>
        )}
        </Suspense>
      </main>

      {configOpen && (
        <Suspense fallback={null}><ConfigModal
          world={world}
          onApply={handleApplyConfig}
          onResetWorld={handleResetWorld}
          onExportBackup={handleExport}
          music={music}
          onMusicPreview={previewMusicPrefs}
          onMusicCancelPreview={cancelMusicPreview}
          onClose={() => setConfigOpen(false)}
        /></Suspense>
      )}

      {apisOpen && (
        <Suspense fallback={null}><ApisModal onClose={() => setApisOpen(false)} /></Suspense>
      )}

      {governmentOpen && (
        <Suspense fallback={null}><GovernmentModal
          world={world}
          onResolve={(approve: boolean) => bridgeRef.current?.resolveDecision(approve)}
          onSetTaxRate={(rate: number) => bridgeRef.current?.setTaxRate(rate)}
          onClose={() => setGovernmentOpen(false)}
        /></Suspense>
      )}

      {importOpen && (
        <Modal label="Importar backup JSON" onClose={() => setImportOpen(false)}>
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Importar backup JSON</h2>
                <div className="panel-subtitle">Restaurar uma aldeia previamente exportada</div>
              </div>
              <button type="button" className="zoom-btn" aria-label="Fechar" onClick={() => setImportOpen(false)}>
                <X size={15} />
              </button>
            </div>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: 0 }}>
              Selecione um ficheiro <code>.json</code> exportado pela <strong>Aldeia Viva</strong> (v1 ou v2 — saves antigos são migrados automaticamente).
              Deve conter os campos <code>clock</code>, <code>weather</code>, <code>locations</code>, <code>services</code>, <code>residents</code>, <code>diary</code> e <code>config</code>.
            </p>
            <p role="alert" style={{ fontSize: '0.84rem', color: 'var(--perigo)', marginTop: 0 }}>
              ⚠️ Importar <strong>substitui a aldeia atual</strong> ({world.villageName}) pela do ficheiro.
              O progresso atual perde-se — exporta um backup antes, se o quiseres guardar.
            </p>
            <input
              ref={fileRef}
              type="file"
              accept="application/json"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void handleImportFile(file)
                e.target.value = ''
              }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn" onClick={() => setImportOpen(false)}>
                Cancelar
              </button>
              <button type="button" className="btn primary" onClick={() => fileRef.current?.click()}>
                <Upload size={14} /> Escolher ficheiro JSON
              </button>
            </div>
        </Modal>
      )}

      {awaySummary && (
        <Modal label="Enquanto estiveste fora" onClose={() => setAwaySummary(null)}>
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Enquanto estiveste fora…</h2>
                <div className="panel-subtitle">
                  Passaram {awaySummary.simulatedDays > 0 ? `${awaySummary.simulatedDays} dias` : `${awaySummary.simulatedHours} horas`} em {world.villageName}
                </div>
              </div>
              <button type="button" className="zoom-btn" aria-label="Fechar" onClick={() => setAwaySummary(null)}>
                <X size={15} />
              </button>
            </div>

            {awaySummary.births.length === 0 && awaySummary.marriages.length === 0 &&
              awaySummary.deaths.length === 0 && awaySummary.highlights.length === 0 && (
              <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                Dias calmos em {world.villageName}: sem nascimentos, casamentos ou despedidas.
                Agora são {String(world.clock.hour).padStart(2,'0')}:00, com {world.residents.filter(r=>r.alive&&!r.emigrated).length} residentes
                e {world.services.filter(x=>x.isOpen&&!x.permanentlyClosed).length} serviços abertos neste momento.
                {world.pendingDecision ? ` Há um pedido à Junta à espera da tua deliberação: «${world.pendingDecision.title}».` : ' Sem pedidos pendentes na Junta.'}
                {world.newspapers[0] ? ` Última Gazeta: «${world.newspapers[0].leadHeadline}».` : ''}
              </p>
            )}
            {awaySummary.births.length > 0 && (
              <div style={{ marginBottom: 8 }}>
                <strong>Nascimentos:</strong> {awaySummary.births.join(', ')}
              </div>
            )}
            {awaySummary.marriages.length > 0 && (
              <div style={{ marginBottom: 8 }}>
                <strong>Casamentos:</strong> {awaySummary.marriages.join(', ')}
              </div>
            )}
            {awaySummary.deaths.length > 0 && (
              <div style={{ marginBottom: 8 }}>
                <strong>Despedidas:</strong> {awaySummary.deaths.join(', ')}
              </div>
            )}
            {awaySummary.highlights.length > 0 && (
              <div style={{ marginBottom: 12 }}>
                <strong>Destaques:</strong>
                <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
                  {awaySummary.highlights.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn primary" onClick={() => setAwaySummary(null)}>
                Continuar a observar
              </button>
            </div>
        </Modal>
      )}
    </div>
  )
}

export default App
