import { BarChart3, BookOpen, CircleHelp, GitFork, Map as MapIcon, Newspaper, Package, Store, Upload, Users, X } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Modal } from './components/Modal'
import { ResidentInspector } from './components/ResidentInspector'
import { ServiceInspector } from './components/ServiceInspector'
import { CemeteryPanel } from './components/CemeteryPanel'
import { TopBar } from './components/TopBar'
import { VillageMap } from './components/VillageMap'
import { LandingPage } from './components/LandingPage'
import { InstallBanner } from './components/InstallBanner'
import { VisitNeighborsModal } from './components/VisitNeighborsModal'
import {
  AmbientSoundEngine, ambientSceneFor, readAmbientPrefs, storeAmbientPrefs,
  AMBIENT_PREFS_KEY, LEGACY_MUSIC_PREFS_KEY,
  type AmbientPrefs, type AmbientSceneId,
} from './engine/ambientSound'
import { eur } from './format'
import {
  clearSavedWorld,
  exportWorldJson,
  loadWorld,
  parseWorldJson,
  saveWorld,
  saveWorldSync,
} from './engine/persistence'
import { buildVillageAiContext, isAiEnabled, requestAiDialogue, requestAiText, setAiEnabled } from './engine/aiBrain'
import { applyTheme, readThemePreference, storeThemePreference, type ThemePreference } from './theme'
import { SimulationBridge } from './engine/simBridge'
import { notificationPermission, readNotificationPrefs, specialEventsFrom, SpecialEventNotifier, storeNotificationPrefs } from './notifications'
import { ensurePushSubscription } from './push'
import { buildSetupConfig } from './engine/biomes'
import { ensureAutoEntreposto } from './engine/evolution'
import { ensureGovernment, PRESIDENT_INTERIM_LABEL, PRESIDENT_LABEL, BUDGET_CAP, isInterimPresident, juntaPresidentIdOf, recordLedger } from './engine/government'
import { earlyObjectiveView } from './engine/earlyGame'
import { isPracaFestivalActive } from './engine/festival'
import {
  GAME_UPDATES,
  UPDATES_SEEN_KEY,
  getLatestUpdateId,
  getUnseenUpdates,
  type GameUpdate,
} from './data/updates'
import {
  clearRevision, decodePairingCode, deleteCloudVillage, encodePairingCode, ensureIdentity, fetchExchangeInbox,
  fetchAccountLang, listCloudVillages, listMyCloudVillages, loadCloudVillage, proposeExchange, readIdentity,
  logoutAccount, readRevision, resolveExchange, saveAccountLang, saveCloudVillage, storeIdentity,
  storeRevision, type CloudIdentity,
} from './engine/cloud'
import {
  applyIncomingExchange, planOutgoingExchanges,
} from './engine/interactions'
import type { DispatchShipmentParams } from './components/InterVillageMarketModal'
import type { PartnerVillage } from './types/simulation'
import type { SetupChoices } from './components/SetupMenu'
import type {
  AwaySummary,
  PhotoSnapshot,
  SimulationConfig,
  WorldState,
} from './types/simulation'
import { useI18n } from './i18n'

const StatsPanel = lazy(() => import('./components/StatsPanel').then((m) => ({ default: m.StatsPanel })))
// Auditoria 22dez: painéis secundários fora do bundle inicial (mapa arranca primeiro)
const DiaryPanel = lazy(() => import('./components/DiaryPanel').then((m) => ({ default: m.DiaryPanel })))
const FamilyTreePanel = lazy(() => import('./components/FamilyTreePanel').then((m) => ({ default: m.FamilyTreePanel })))
const NewspaperPanel = lazy(() => import('./components/NewspaperPanel').then((m) => ({ default: m.NewspaperPanel })))
const ResidentsList = lazy(() => import('./components/ResidentsList').then((m) => ({ default: m.ResidentsList })))
const ServicesPanel = lazy(() => import('./components/ServicesPanel').then((m) => ({ default: m.ServicesPanel })))
const InventoryPanel = lazy(() => import('./components/InventoryPanel').then((m) => ({ default: m.InventoryPanel })))
const VisitorsPanel = lazy(() => import('./components/VisitorsPanel').then((m) => ({ default: m.VisitorsPanel })))
const ConfigModal = lazy(() => import('./components/ConfigModal').then((m) => ({ default: m.ConfigModal })))
const GovernmentModal = lazy(() => import('./components/GovernmentModal').then((m) => ({ default: m.GovernmentModal })))
const ApisModal = lazy(() => import('./components/ApisModal').then((m) => ({ default: m.ApisModal })))
const AccountModal = lazy(() => import('./components/AccountModal').then((m) => ({ default: m.AccountModal })))
const HelpModal = lazy(() => import('./components/HelpModal').then((m) => ({ default: m.HelpModal })))
const UpdatesModal = lazy(() => import('./components/UpdatesModal').then((m) => ({ default: m.UpdatesModal })))
const InterVillageMarketModal = lazy(() => import('./components/InterVillageMarketModal').then((m) => ({ default: m.InterVillageMarketModal })))

type TabKey = 'mapa' | 'visitantes' | 'residentes' | 'servicos' | 'inventario' | 'diario' | 'jornal' | 'estatisticas' | 'familias'

const VALID_TABS: TabKey[] = ['mapa', 'visitantes', 'residentes', 'servicos', 'inventario', 'diario', 'jornal', 'estatisticas', 'familias']
const ONBOARDING_KEY = 'aldeia-viva-onboarding-dismissed-v2'
const FOLLOW_KEY = 'aldeia-viva-follow-resident-id'
const ENTERED_KEY = 'aldeia-viva-entered-v1'
const RESTART_SETUP_KEY = 'aldeia-viva-restart-setup-v1'

function readTabFromHash(): TabKey {
  const hash = window.location.hash.replace('#', '') as TabKey
  return VALID_TABS.includes(hash) ? hash : 'mapa'
}

export function App() {
  const { t, lang, setLang } = useI18n()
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
  const [accountOpen, setAccountOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [updatesModal, setUpdatesModal] = useState<{ items: GameUpdate[]; showAll: boolean } | null>(null)
  const updatesCheckedRef = useRef(false)
  const [marketOpen, setMarketOpen] = useState(false)
  const [visitNeighborsOpen, setVisitNeighborsOpen] = useState(false)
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
  const [aiConsequences, setAiConsequences] = useState<Record<string, string>>({})
  const [aiAwayNarrative, setAiAwayNarrative] = useState<string | null>(null)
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
  const [sound, setSound] = useState<AmbientPrefs>(() => {
    const prefs = readAmbientPrefs()
    try {
      // Sem preferência guardada + reduced-motion: começa em silêncio.
      if (!localStorage.getItem(AMBIENT_PREFS_KEY) && !localStorage.getItem(LEGACY_MUSIC_PREFS_KEY)
        && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        return { ...prefs, enabled: false }
      }
    } catch { /* ignore */ }
    return prefs
  })
  const soundRef = useRef(sound)
  soundRef.current = sound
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
  const accountLangLoadedRef = useRef(false)
  const lastSavedAccountLangRef = useRef<string | null>(null)

  // Hydrate preferred language from the signed-in email account once on load
  useEffect(() => {
    const identity = readIdentity()
    if (!accountEmail || !identity?.token || accountLangLoadedRef.current) return
    accountLangLoadedRef.current = true
    void fetchAccountLang(identity).then((remoteLang) => {
      if (remoteLang) {
        lastSavedAccountLangRef.current = remoteLang
        setLang(remoteLang)
      }
    })
  }, [accountEmail, setLang])

  // Sync language changes back to the signed-in email account
  useEffect(() => {
    const identity = cloudIdentityRef.current ?? readIdentity()
    if (!accountEmail || !identity?.token) return
    if (lastSavedAccountLangRef.current === lang) return
    lastSavedAccountLangRef.current = lang
    void saveAccountLang(identity, lang)
  }, [lang, accountEmail])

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
      } else if (outcome.kind === 'max_villages_reached') {
        showNotice(t('app.maxVillagesReached'))
      } else if (outcome.kind === 'conflict') {
        // Outro aparelho vai à frente: adotar a versão da nuvem.
        const cloud = await loadCloudVillage({ ...identity, villageId })
        if (stillCurrent() && cloud && cloud.totalTicks > state.clock.totalTicks) {
          cloudRevisionRef.current = cloud.revision
          storeRevision(cloud.revision)
          await saveWorld(cloud.state)
          bridgeRef.current?.importState(cloud.state)
          showNotice(t('app.cloudUpdated'))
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
      village: buildVillageAiContext(world),
    }).then(res => {
      if (res?.lines?.length) setAiLines(prev => ({ ...prev, [d.id]: `🤖 ${res.lines.map(l => `${l.speaker}: ${l.text}`).join(' · ')}` }))
      if (res?.consequence) {
        const parts: string[] = []
        if (res.consequence.rumor) parts.push(`Rumor: ${res.consequence.rumor}`)
        if (res.consequence.promise) parts.push(`Promessa: ${res.consequence.promise}`)
        if (res.consequence.invite) parts.push(`Convite: ${res.consequence.invite}`)
        if (res.consequence.relationshipDelta !== 0) {
          const sign = res.consequence.relationshipDelta > 0 ? '+' : ''
          parts.push(t('app.relationDelta', { delta: `${sign}${res.consequence.relationshipDelta}` }))
        }
        if (parts.length > 0) {
          setAiConsequences(prev => ({ ...prev, [d.id]: parts.join(' · ') }))
        }
      }
    }).catch(() => {})
  }, [world?.activeDialogues[0]?.id])

  // Cérebro IA: resumo personalizado ao regressar à aldeia (fallback silencioso)
  useEffect(() => {
    if (!awaySummary || !world || !isAiEnabled()) {
      setAiAwayNarrative(null)
      return
    }
    let cancelled = false
    setAiAwayNarrative(null)
    const facts: string[] = [
      awaySummary.simulatedDays > 0
        ? `Passaram ${awaySummary.simulatedDays} dias na aldeia.`
        : `Passaram ${awaySummary.simulatedHours} horas na aldeia.`,
    ]
    if (awaySummary.births.length > 0) facts.push(`Nascimentos: ${awaySummary.births.join(', ')}.`)
    if (awaySummary.marriages.length > 0) facts.push(`Casamentos: ${awaySummary.marriages.join(', ')}.`)
    if (awaySummary.deaths.length > 0) facts.push(`Despedidas: ${awaySummary.deaths.join(', ')}.`)
    for (const h of awaySummary.highlights.slice(0, 6)) facts.push(h)
    void requestAiText('resumo', {
      facts,
      context: `O utilizador voltou a ${world.villageName}. Resume o que aconteceu em 2 a 4 frases naturais.`, // i18n-ignore
      village: buildVillageAiContext(world),
    }).then(res => {
      if (!cancelled && res?.text) setAiAwayNarrative(res.text)
    }).catch(() => {})
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [awaySummary])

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
    showNotice(t('app.backupExported'))
  }

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text()
      const imported = parseWorldJson(text, world)
      bridgeRef.current?.importState(imported)
      await saveWorld(imported)
      setImportOpen(false)
      showNotice(t('app.importSuccess'))
    } catch (err) {
      showNotice(err instanceof Error ? err.message : t('app.importError'))
    }
  }

  const handleApplyConfig = (cfg: SimulationConfig, villageName: string, soundDraft: AmbientPrefs, aiEnabled: boolean) => {
    soundPreviewSnapshotRef.current = null
    setAiEnabled(aiEnabled)
    if (soundDraft.enabled) soundStartedRef.current = true
    applySoundPrefs(soundDraft)
    bridgeRef.current?.updateConfig(cfg)
    bridgeRef.current?.setVillageName(villageName)
    setConfigOpen(false)
    showNotice(t('app.settingsSaved'))
  }

  // Reiniciar NÃO cria logo uma aldeia vazia nem volta à antiga:
  // vai direto à página de configuração/fundação (formulário aberto).
  // A aldeia antiga só é substituída quando a nova for fundada
  // (handleCreateVillage), por isso nada se perde se a página fechar
  // a meio — ao reabrir, volta-se à configuração (RESTART_SETUP_KEY).
  const handleResetWorld = (_cfg: SimulationConfig, _villageName: string, soundDraft: AmbientPrefs, aiEnabled: boolean) => {
    soundPreviewSnapshotRef.current = null
    setAiEnabled(aiEnabled)
    if (soundDraft.enabled) soundStartedRef.current = true
    applySoundPrefs(soundDraft)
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

  // Som ambiente procedural (sem músicas): cena conforme a vida da
  // aldeia — dia, noite, festa, casamento, circo — e comboio pontual.
  const soundEngineRef = useRef<AmbientSoundEngine | null>(null)
  const soundStartedRef = useRef(false)
  const soundPreviewSnapshotRef = useRef<{ prefs: AmbientPrefs; wasRunning: boolean; startedBefore: boolean } | null>(null)
  const lastTrainHourRef = useRef<number | null>(null)

  const currentScene = useCallback((): AmbientSceneId => {
    const w = latestWorldRef.current
    if (!w) return ambientSceneFor({ hour: new Date().getHours(), festival: false, wedding: false, circus: false })
    const wedding = w.diary.some((d) => d.category === 'casamento'
      && d.day === w.clock.day && d.month === w.clock.month && d.year === w.clock.year)
    const circus = w.visitors.some((v) => v.kind === 'circo')
    return ambientSceneFor({
      hour: w.clock.hour,
      festival: isPracaFestivalActive(w),
      wedding,
      circus,
    })
  }, [])

  const syncSound = useCallback((prefs: AmbientPrefs, startIfEnabled = true) => {
    if (!soundEngineRef.current) soundEngineRef.current = new AmbientSoundEngine()
    const engine = soundEngineRef.current
    if (!prefs.enabled || !startIfEnabled) {
      engine.stop()
      return
    }
    engine.start(currentScene(), prefs.volume)
  }, [currentScene])

  const applySoundPrefs = useCallback((prefs: AmbientPrefs, startIfEnabled = true) => {
    setSound(prefs)
    storeAmbientPrefs(prefs)
    syncSound(prefs, startIfEnabled)
  }, [syncSound])

  // Pré-visualização nas Definições: ouve-se o rascunho, nada persiste
  // até «Aplicar»; cancelar repõe o que estava.
  const previewSoundPrefs = useCallback((prefs: AmbientPrefs) => {
    if (!soundPreviewSnapshotRef.current) {
      soundPreviewSnapshotRef.current = {
        prefs: soundRef.current,
        wasRunning: Boolean(soundEngineRef.current?.running),
        startedBefore: soundStartedRef.current,
      }
    }
    syncSound(prefs)
  }, [syncSound])
  const cancelSoundPreview = useCallback(() => {
    const snap = soundPreviewSnapshotRef.current
    soundPreviewSnapshotRef.current = null
    if (!snap) return
    soundStartedRef.current = snap.startedBefore
    if (snap.wasRunning && snap.prefs.enabled) syncSound(snap.prefs)
    else soundEngineRef.current?.stop()
  }, [syncSound])

  // Cena segue a aldeia; comboio chega às 09h/15h e parte logo depois.
  useEffect(() => {
    if (!world || !sound.enabled || !soundStartedRef.current) return
    syncSound(soundRef.current)
    const hour = world.clock.hour
    if (lastTrainHourRef.current !== null && lastTrainHourRef.current !== hour
      && (hour === 9 || hour === 15)
      && world.locations.some((l) => l.type === 'estacao_comboio')) {
      const engine = soundEngineRef.current
      engine?.playTrainArrival()
      window.setTimeout(() => {
        if (soundRef.current.enabled && soundStartedRef.current) engine?.playTrainDeparture()
      }, 26000)
    }
    lastTrainHourRef.current = hour
  }, [world, sound.enabled, syncSound])

  // Aba escondida: pausa o som (bateria); volta ao regressar.
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        soundEngineRef.current?.stop()
      } else if (soundRef.current.enabled && soundStartedRef.current
        && localStorage.getItem(ENTERED_KEY) === '1') {
        syncSound(soundRef.current)
      }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [syncSound])

  const clearRestartSetup = useCallback(() => {
    setRestartSetup(false)
    try { localStorage.removeItem(RESTART_SETUP_KEY) } catch { /* ignore */ }
  }, [])

  const enterVillage = () => {
    clearRestartSetup()
    try { localStorage.setItem(ENTERED_KEY, '1') } catch { /* ignore */ }
    setShowLanding(false)
    window.scrollTo({ top: 0 })
    if (soundRef.current.enabled) {
      soundStartedRef.current = true
      syncSound(soundRef.current)
    }
  }

  const handleLinkCode = async (code: string): Promise<string | null> => {
    const identity = decodePairingCode(code)
    if (!identity) return t('app.invalidPairingCode')
    const cloud = await loadCloudVillage(identity).catch(() => null)
    if (!cloud) return t('app.cloudVillageNotFound')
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
    if (identity.lang) {
      lastSavedAccountLangRef.current = identity.lang
      setLang(identity.lang)
    } else if (identity.email && identity.token) {
      lastSavedAccountLangRef.current = lang
      void saveAccountLang(identity, lang)
    }
    if (identity.villageId) {
      const cloud = await loadCloudVillage(identity).catch(() => null)
      if (generation !== villageGenerationRef.current) return
      if (!cloud) {
        // Conta/sessão OK, mas não sobrescrever a aldeia da conta com
        // a local só porque a leitura falhou agora.
        throw new Error(t('app.loginLoadError'))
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
      showNotice(t('app.loginLoadedVillage', { village: cloud.state.villageName }))
      return
    }
    showNotice(t('app.loginLinkedVillage'))
    if (latestWorldRef.current && !villageDeletedRef.current) {
      void syncToCloud(latestWorldRef.current, true)
    }
  }

  const handleLogout = async () => {
    const identity = cloudIdentityRef.current ?? readIdentity()
    if (identity) await logoutAccount(identity)
    setAccountEmail(null)
    showNotice(t('app.loggedOutNotice'))
  }

  const handleSwitchCloudVillage = async (villageId: string): Promise<string | null> => {
    const current = cloudIdentityRef.current ?? readIdentity()
    if (!current) return t('app.noCloudIdentity')
    const nextIdentity: CloudIdentity = { ...current, villageId }
    const cloud = await loadCloudVillage(nextIdentity).catch(() => null)
    if (!cloud) return t('app.switchVillageError')
    villageGenerationRef.current += 1
    pendingVillageRef.current = {
      rejectProfileId: latestWorldRef.current?.villageProfile?.id ?? null,
      acceptProfileId: cloud.state.villageProfile?.id ?? villageId,
    }
    villageDeletedRef.current = true
    storeIdentity(nextIdentity)
    cloudIdentityRef.current = nextIdentity
    cloudRevisionRef.current = cloud.revision
    storeRevision(cloud.revision)
    setCloudPairingCode(encodePairingCode(nextIdentity))
    await saveWorld(cloud.state)
    setHasSave(true)
    clearRestartSetup()
    bridgeRef.current?.importState(cloud.state)
    showNotice(`Aldeia «${cloud.state.villageName}» aberta neste aparelho.`)
    return null
  }

  const handleOpenMarket = () => {
    const base = latestWorldRef.current
    const currentMgrId = base?.interVillage?.managerResidentId
    const currentMgr = currentMgrId ? base?.residents.find((r) => r.id === currentMgrId) : null
    if (
      base &&
      (!currentMgrId ||
        !base.locations.some((l) => l.id === 'entreposto') ||
        currentMgr?.workplaceServiceId !== 'srv_entreposto')
    ) {
      const next: WorldState = structuredClone(base)
      const res = ensureAutoEntreposto(next)
      if (res) {
        void saveWorld(next)
        bridgeRef.current?.importState(next)
        if (res.created) {
          showNotice(t('app.entrepostoBuilt', { name: res.location.name }))
        }
      }
    }
    setMarketOpen(true)
  }

  const handleDispatchShipment = async (params: DispatchShipmentParams): Promise<string | null> => {
    const base = latestWorldRef.current
    if (!base) return t('app.villageStillLoading')
    const next: WorldState = structuredClone(base)
    const resources = next.villageProfile?.resources
    if (!resources || (resources[params.good] ?? 0) < params.quantity) {
      return t('app.insufficientStock', { good: params.good })
    }
    resources[params.good] = Math.max(0, Math.round((resources[params.good] - params.quantity) * 100) / 100)
    const gov = ensureGovernment(next)
    gov.budget = Math.min(BUDGET_CAP, Math.round((gov.budget + params.price) * 100) / 100)
    recordLedger(next, `Entreposto — Exportação (${params.quantity} ${params.good} → ${params.partner.name})`, params.price) // i18n-ignore
    next.interVillage = next.interVillage ?? {
      partners: [],
      processedExchangeIds: [],
      lastTradeDayKey: '',
      lastMigrationDayKey: '',
      lastIdeaDayKey: '',
      log: [],
      totalTradeRevenue: 0,
      totalTradeSpent: 0,
      migrantsIn: 0,
      migrantsOut: 0,
    }
    next.interVillage.totalTradeRevenue = Math.round(((next.interVillage.totalTradeRevenue ?? 0) + params.price) * 100) / 100
    next.interVillage.log.unshift({
      tick: next.clock.totalTicks,
      text: `${params.managerName} despachou ${params.quantity} un. de ${params.good} para ${params.partner.name} (${eur(params.price)}).`,
    })
    next.diary.unshift({
      id: `mkt_${Date.now()}`,
      tick: next.clock.totalTicks,
      year: next.clock.year,
      month: next.clock.month,
      day: next.clock.day,
      hour: next.clock.hour,
      category: 'economia',
      title: `Remessa para ${params.partner.name}`,
      text: `Gerido por ${params.managerName}, o Entreposto enviou ${params.quantity} un. de ${params.good} (${eur(params.price)}).`,
      residentIds: next.interVillage.managerResidentId ? [next.interVillage.managerResidentId] : [],
      locationId: 'praca',
      isMilestone: false,
    })
    const identity = cloudIdentityRef.current ?? readIdentity()
    if (params.partner.real && identity) {
      void proposeExchange(identity, {
        id: `ex_${Date.now()}`,
        kind: 'comercio',
        fromVillageId: identity.villageId ?? next.villageProfile?.id ?? 'local',
        fromVillageName: next.villageName,
        fromBiome: next.villageProfile?.biome ?? next.config.biome ?? 'costa',
        toVillageId: params.partner.id,
        toVillageName: params.partner.name,
        good: params.good,
        quantity: params.quantity,
        price: params.price,
        transport: params.transport,
        originName: `Entreposto (${params.managerName})`,
      }).catch(() => {})
    }
    await saveWorld(next)
    bridgeRef.current?.importState(next)
    showNotice(t('app.shipmentSent', { partner: params.partner.name, price: eur(params.price) }))
    return null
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
      return t('app.deleteCloudError')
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
    showNotice(t('app.villageDeleted'))
    return null
  }

  const handleCreateVillage = async (choices: SetupChoices) => {
    const { setup } = choices
    const existingIdentity = cloudIdentityRef.current ?? readIdentity()
    if (existingIdentity) {
      const mine = await listMyCloudVillages(existingIdentity)
      if (!mine.error && mine.configured && mine.villages.length >= 2) {
        const msg = t('app.maxVillagesReached')
        showNotice(msg)
        throw new Error(msg)
      }
    }
    const oldProfileId = latestWorldRef.current?.villageProfile?.id ??
      world?.villageProfile?.id ?? null
    // Bloquear já autosave/sync da aldeia antiga e invalidar respostas
    // assíncronas dela; só o primeiro estado da nova aldeia desbloqueia.
    villageGenerationRef.current += 1
    pendingVillageRef.current = { rejectProfileId: oldProfileId, acceptProfileId: null }
    villageDeletedRef.current = true
    try {
      setTheme(choices.theme)
      applySoundPrefs(choices.sound, false)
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
      if (!bridgeRef.current) throw new Error(t('app.engineStarting'))
      bridgeRef.current.reset(
        buildSetupConfig(setup.biome), Date.now(), setup.villageName, setup)
      enterVillage()
      showNotice(t('app.villageFounded', { village: setup.villageName }))
    } catch (err) {
      pendingVillageRef.current = null
      villageDeletedRef.current = false
      throw err instanceof Error ? err
        : new Error(t('app.foundError'))
    }
  }

  const handleCloseUpdates = useCallback(() => {
    try { localStorage.setItem(UPDATES_SEEN_KEY, getLatestUpdateId()) } catch { /* ignore */ }
    setUpdatesModal(null)
  }, [])

  useEffect(() => {
    if (showLanding || awaySummary || updatesCheckedRef.current) return
    updatesCheckedRef.current = true
    let lastSeen: string | null = null
    try { lastSeen = localStorage.getItem(UPDATES_SEEN_KEY) } catch { /* ignore */ }
    const unseen = getUnseenUpdates(lastSeen)
    if (unseen.length > 0) {
      setUpdatesModal({ items: unseen, showAll: false })
    }
  }, [showLanding, awaySummary])

  if (showLanding) {
    return (
      <>
      <LandingPage
        world={world}
        hasSave={hasSave}
        restarting={restartSetup}
        sound={sound}
        onSoundChange={(prefs) => { if (prefs.enabled) soundStartedRef.current = true; applySoundPrefs(prefs) }}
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
      <InstallBanner />
      </>
    )
  }

  if (!world) {
    return (
      <div className="app-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div className="card" style={{ textAlign: 'center', maxWidth: 320 }}>
          <h1 className="brand-title" style={{ marginBottom: 6 }}>Aldeia Viva</h1>
          <div style={{ color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
            {t('app.wakingResidents')}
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
  // «Aguardar»: aviso removido do ecrã principal — o pedido continua
  // na lista do Governo, só não aparece aqui nem é reapresentado.
  const pendingSnoozed = !!world.pendingDecision && (world.government?.requests ?? [])
    .some((r) => r.id === world.pendingDecision!.id && r.noticeSnoozedTick != null)
  const autonomyOn = world.government?.autonomyMode !== false
  const visiblePending = pendingSnoozed ? null : world.pendingDecision

  return (
    <div className="app-shell">
      <a className="skip-link" href="#conteudo">{t('app.skipToContent')}</a>
      <TopBar
        world={world}
        onExport={handleExport}
        onOpenImport={() => setImportOpen(true)}
        onOpenConfig={() => setConfigOpen(true)}
        onOpenApis={() => setApisOpen(true)}
        onOpenAccount={() => setAccountOpen(true)}
        accountEmail={accountEmail}
        onOpenMarket={handleOpenMarket}
        onOpenUpdates={() => setUpdatesModal({ items: GAME_UPDATES, showAll: true })}
        onOpenGovernment={() => setGovernmentOpen(true)}
        onOpenVisitNeighbors={() => setVisitNeighborsOpen(true)}
        theme={theme}
        onThemeChange={setTheme}
        sound={sound}
        onSoundChange={(prefs) => { if (prefs.enabled) soundStartedRef.current = true; applySoundPrefs(prefs) }}
        onOpenLanding={() => setShowLanding(true)}
      />

      {(() => {
        const objective = earlyObjectiveView(world)
        if (!objective?.active) return null
        const item = (done: boolean, label: string) => (
          <span key={label} style={{ opacity: done ? 1 : 0.65 }}>{done ? '✅' : '⬜'} {label}</span>
        )
        return (
          <section className="card" aria-label={t('app.earlyGoalAria')} style={{ borderColor: 'var(--accent,#2f6f4e)', margin: '10px 0' }}>
            <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
              {t('app.earlyGoalEyebrow', { day: objective.ageDays + 1 })}
            </div>
            <h2 className="panel-title">
              {objective.completed
                ? t('app.earlyGoalComplete')
                : t('app.earlyGoalProgress', { done: objective.done, total: objective.total })}
            </h2>
            <div
              role="progressbar"
              aria-valuenow={objective.done}
              aria-valuemin={0}
              aria-valuemax={objective.total}
              aria-label={t('app.earlyGoalProgressAria')}
              style={{ height: 10, borderRadius: 5, background: 'var(--border,#e2e8f0)', overflow: 'hidden', margin: '6px 0' }}
            >
              <div style={{ height: '100%', width: `${(objective.done / objective.total) * 100}%`, background: 'var(--accent,#2f6f4e)', transition: 'width 0.4s' }} />
            </div>
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: '0.88rem' }}>
              {item(objective.water, t('app.earlyWater'))}
              {item(objective.power, t('app.earlyPower'))}
              {item(objective.health, t('app.earlyHealth'))}
            </div>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.86rem', margin: '6px 0 0' }}>
              {objective.completed
                ? objective.bonusPaid && objective.onTime
                  ? t('app.earlyBonusPaid', { bonus: eur(objective.bonus) })
                  : t('app.earlyDoneNoBonus')
                : objective.daysLeft > 0
                  ? t('app.earlyDaysLeft', { days: objective.daysLeft, bonus: eur(objective.bonus), nextStep: objective.nextStep })
                  : t('app.earlyOverdue', { nextStep: objective.nextStep })}
            </p>
          </section>
        )
      })()}

      {!autonomyOn && visiblePending && (
        <section className="card junta-request" role="alertdialog" aria-label={t('app.govRequestAria')} style={{ borderColor: 'var(--accent,#2f6f4e)', margin: '10px 0' }}>
          <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
            {t('app.govRequestHeader', { budget: eur(world.government?.budget ?? 0) })}
          </div>
          <h2 className="panel-title">{visiblePending.title}</h2>
          <p style={{ color: 'var(--text-secondary)' }}>{visiblePending.body}</p>
          {visiblePending.consequence && <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>{visiblePending.kind === 'evento_inicial' ? t('app.optionA') : t('app.ifApproved')}: {visiblePending.consequence}</p>}
          {visiblePending.kind === 'evento_inicial' && visiblePending.rejectConsequence && <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>{t('app.optionB', { text: visiblePending.rejectConsequence })}</p>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn primary" disabled={(world.government?.budget ?? 0) < (visiblePending.budgetCost ?? 0)} onClick={() => bridgeRef.current?.resolveDecision(true)}>{visiblePending.approveLabel} (−{eur(visiblePending.budgetCost ?? 0)})</button>
            <button type="button" className="btn" disabled={visiblePending.kind === 'evento_inicial' && (world.government?.budget ?? 0) < (visiblePending.rejectBudgetCost ?? 0)} onClick={() => bridgeRef.current?.resolveDecision(false)}>{visiblePending.rejectLabel}{visiblePending.kind === 'evento_inicial' ? ` (−${eur(visiblePending.rejectBudgetCost ?? 0)})` : ''}</button>
            <button type="button" className="btn" aria-label={t('app.snoozeAria', { title: visiblePending.title })} onClick={() => bridgeRef.current?.snoozeDecision(visiblePending.id)}>{t('app.snoozeBtn')}</button>
          </div>
        </section>
      )}
      {!autonomyOn && !visiblePending && (() => {
        const waiting = (world.government?.requests ?? []).find((r) => (r.status === 'aguardar' || r.status === 'por_aprovar') && r.noticeSnoozedTick == null)
        return waiting ? (
          <section className="card junta-request" role="alert" aria-label={t('app.govWaitingAria')} style={{ borderColor: 'var(--accent,#2f6f4e)', margin: '10px 0' }}>
            <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)' }}>{t('app.govWaitingHeader')}</div>
            <h2 className="panel-title">{waiting.title}</h2>
            <p style={{ color: 'var(--text-secondary)' }}>{waiting.requesterName ? t('app.govWaitingRequester', { name: waiting.requesterName }) : ''}{t('app.govWaitingBody')}</p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn primary" onClick={() => setGovernmentOpen(true)}>{t('app.answerInGov')}</button>
              <button type="button" className="btn" aria-label={t('app.snoozeAria', { title: waiting.title })} onClick={() => bridgeRef.current?.snoozeDecision(waiting.id)}>{t('app.snoozeBtn')}</button>
            </div>
          </section>
        ) : null
      })()}
      <nav className="nav-tabs" aria-label={t('app.navAria')}>
        <button id="tab-mapa" type="button" className={`nav-tab ${activeTab === 'mapa' ? 'active' : ''}`} aria-current={activeTab === 'mapa' ? 'page' : undefined} onClick={() => switchTab('mapa')}>
          <MapIcon size={15} /> {t('app.tabMap')}
        </button>
        <button id="tab-visitantes" type="button" className={`nav-tab ${activeTab === 'visitantes' ? 'active' : ''}`} aria-current={activeTab === 'visitantes' ? 'page' : undefined} onClick={() => switchTab('visitantes')}>
          <Users size={15} /> {t('app.tabVisitors')}{(world.visitors?.length ?? 0) > 0 ? ` (${world.visitors.length})` : ''}
        </button>
        <button id="tab-residentes" type="button" className={`nav-tab ${activeTab === 'residentes' ? 'active' : ''}`} aria-current={activeTab === 'residentes' ? 'page' : undefined} onClick={() => switchTab('residentes')}>
          <Users size={15} /> {t('app.tabResidents')}
        </button>
        <button id="tab-servicos" type="button" className={`nav-tab ${activeTab === 'servicos' ? 'active' : ''}`} aria-current={activeTab === 'servicos' ? 'page' : undefined} onClick={() => switchTab('servicos')}>
          <Store size={15} /> {t('app.tabServices')}
        </button>
        <button id="tab-inventario" type="button" className={`nav-tab ${activeTab === 'inventario' ? 'active' : ''}`} aria-current={activeTab === 'inventario' ? 'page' : undefined} onClick={() => switchTab('inventario')}>
          <Package size={15} /> {t('app.tabInventory')}
        </button>
        <button id="tab-diario" type="button" className={`nav-tab ${activeTab === 'diario' ? 'active' : ''}`} aria-current={activeTab === 'diario' ? 'page' : undefined} onClick={() => switchTab('diario')}>
          <BookOpen size={15} /> {t('app.tabDiary')}
        </button>
        <button id="tab-jornal" type="button" className={`nav-tab ${activeTab === 'jornal' ? 'active' : ''}`} aria-current={activeTab === 'jornal' ? 'page' : undefined} onClick={() => switchTab('jornal')}>
          <Newspaper size={15} /> {t('app.tabNewspaper')}
        </button>
        <button id="tab-estatisticas" type="button" className={`nav-tab ${activeTab === 'estatisticas' ? 'active' : ''}`} aria-current={activeTab === 'estatisticas' ? 'page' : undefined} onClick={() => switchTab('estatisticas')}>
          <BarChart3 size={15} /> {t('app.tabStats')}
        </button>
        <button id="tab-familias" type="button" className={`nav-tab ${activeTab === 'familias' ? 'active' : ''}`} aria-current={activeTab === 'familias' ? 'page' : undefined} onClick={() => switchTab('familias')}>
          <GitFork size={15} /> {t('app.tabFamilies')}
        </button>
        <button type="button" className="nav-tab" onClick={() => setHelpOpen(true)} aria-label={t('app.openHelpAria')}>
          <CircleHelp size={15} /> {t('app.tabHelp')}
        </button>
      </nav>

      <main className="main-content" id="conteudo">
        {showOnboarding && (
          <div className="onboarding-banner" id="onboarding-banner">
            <div>
              <strong>{t('app.onboardingWelcome', { village: world.villageName })}</strong>{t('app.onboardingBody1')}
              <strong>{t('app.onboardingPace')}</strong>{t('app.onboardingBody2')}
            </div>
            <button type="button" className="btn primary" onClick={dismissOnboarding}>{t('app.understood')}</button>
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
            ) : selectedLocation?.type === 'cemiterio' ? (
              <CemeteryPanel
                location={selectedLocation}
                world={world}
                onClose={() => setSelectedLocationId(null)}
                onSelectResident={handleSelectResident}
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
                    <h2 className="panel-title">{t('app.summaryTitle')}</h2>
                    <div className="panel-subtitle">{t('app.summarySubtitle')}</div>
                  </div>
                </div>

                {world.activeDialogues.length > 0 && (
                  <>
                    <div className="section-heading">{t('app.conversationsNow')}</div>
                    {world.activeDialogues.slice(0, 3).map((d) => (
                      <div key={d.id} className="memory-item pos">
                        <div style={{ fontWeight: 700, fontSize: '0.76rem' }}>
                          {d.speakerName} & {d.listenerName} · {d.topic}
                        </div>
                        <div>{aiLines[d.id] ?? `“${d.lines[0]?.text}”`}</div>
                        {(aiConsequences[d.id] ?? d.consequence) && (
                          <div style={{ fontSize: '0.72rem', color: 'var(--azulejo)', marginTop: 2 }}>
                            → {aiConsequences[d.id] ?? d.consequence}
                          </div>
                        )}
                      </div>
                    ))}
                  </>
                )}

                {world.activeDialogues.length === 0 && (
                  <p className="empty-state">{world.clock.hour >= 22 || world.clock.hour < 6
                    ? t('app.villageSleeps')
                    : t('app.noConversationsNow')}</p>
                )}
                <div className="section-heading">{t('app.recentChronicle')}</div>
                {world.diary.length === 0 && <p className="empty-state">{t('app.emptyChronicle')}</p>}
                {world.diary.slice(0, 5).map((entry) => (
                  <div key={entry.id} className="list-item" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
                    <strong style={{ fontSize: '0.78rem' }}>{entry.title}</strong>
                    <span style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>{entry.text}</span>
                  </div>
                ))}

                <div className="section-heading">{t('app.featuredResidents')}</div>
                {world.residents
                  .filter((r) => r.alive)
                  .slice(0, 5)
                  .map((r) => (
                    <button type="button" key={r.id} className="list-item clickable" onClick={() => setSelectedResidentId(r.id)}>
                      <div>
                        <strong>{r.firstName}</strong>
                        {r.id === juntaPresidentIdOf(world) && <span className="badge open" style={{ marginLeft: 6 }}>🏛️ {isInterimPresident(world, r.id) ? PRESIDENT_INTERIM_LABEL : PRESIDENT_LABEL}</span>}
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{r.currentAction}</div>
                      </div>
                      <span className="badge">{t('services.ageShort', { age: r.age })}</span>
                    </button>
                  ))}
              </aside>
            )}
          </div>
        )}

        <Suspense fallback={<div className="card" role="status">{t('common.loading')}</div>}>
        {activeTab === 'visitantes' && <VisitorsPanel world={world} />}
        {activeTab === 'residentes' && (
          <>
          <ResidentsList
            world={world}
            onSelectResident={handleSelectResidentKeepTab}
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
        {activeTab === 'inventario' && <InventoryPanel world={world} onOpenMarket={() => setMarketOpen(true)} />}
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
          sound={sound}
          onSoundPreview={previewSoundPrefs}
          onSoundCancelPreview={cancelSoundPreview}
          onClose={() => setConfigOpen(false)}
        /></Suspense>
      )}

      {apisOpen && (
        <Suspense fallback={null}><ApisModal onClose={() => setApisOpen(false)} /></Suspense>
      )}

      {accountOpen && (
        <Suspense fallback={null}><AccountModal
          identity={cloudIdentityRef.current ?? readIdentity()}
          accountEmail={accountEmail}
          pairingCode={cloudPairingCode}
          currentVillageId={cloudIdentityRef.current?.villageId ?? world.villageProfile?.id ?? null}
          onAccountAuth={handleAccount}
          onLogout={handleLogout}
          onPairCode={handleLinkCode}
          onSwitchVillage={handleSwitchCloudVillage}
          onClose={() => setAccountOpen(false)}
        /></Suspense>
      )}

      {helpOpen && (
        <Suspense fallback={null}><HelpModal
          villageName={world.villageName}
          onClose={() => setHelpOpen(false)}
        /></Suspense>
      )}

      {updatesModal && (
        <Suspense fallback={null}><UpdatesModal
          updates={updatesModal.items}
          isShowingAll={updatesModal.showAll}
          hasOlder={!updatesModal.showAll && updatesModal.items.length < GAME_UPDATES.length}
          onShowAll={() => setUpdatesModal({ items: GAME_UPDATES, showAll: true })}
          onClose={handleCloseUpdates}
        /></Suspense>
      )}

      {marketOpen && (
        <Suspense fallback={null}><InterVillageMarketModal
          world={world}
          onDispatchShipment={handleDispatchShipment}
          onClose={() => setMarketOpen(false)}
        /></Suspense>
      )}

      {visitNeighborsOpen && (
        <VisitNeighborsModal
          ownVillageId={world.villageProfile?.id ?? null}
          onClose={() => setVisitNeighborsOpen(false)}
        />
      )}

      {governmentOpen && (
        <Suspense fallback={null}><GovernmentModal
          world={world}
          onResolve={(approve: boolean, requestId?: string) => bridgeRef.current?.resolveDecision(approve, requestId)}
          onSetTaxRate={(rate: number) => bridgeRef.current?.setTaxRate(rate)}
          onSetAutonomyMode={(enabled: boolean) => bridgeRef.current?.setAutonomyMode(enabled)}
          onClose={() => setGovernmentOpen(false)}
        /></Suspense>
      )}

      {importOpen && (
        <Modal label={t('app.importTitle')} onClose={() => setImportOpen(false)}>
          <div className="panel-header">
            <div>
              <h2 className="panel-title">{t('app.importTitle')}</h2>
              <div className="panel-subtitle">{t('app.importSubtitle')}</div>
            </div>
            <button type="button" className="zoom-btn" aria-label={t('common.close')} onClick={() => setImportOpen(false)}>
              <X size={15} />
            </button>
          </div>
          <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: 0 }}>
            {t('app.importDesc1')}<code>{'.json'}</code>{t('app.importDesc2')}<strong>Aldeia Viva</strong>{t('app.importDesc3')}
            <code>{'clock'}</code>, <code>{'weather'}</code>, <code>{'locations'}</code>, <code>{'services'}</code>, <code>{'residents'}</code>, <code>{'diary'}</code>, <code>{'config'}</code>.
          </p>
          <p role="alert" style={{ fontSize: '0.84rem', color: 'var(--perigo)', marginTop: 0 }}>
            {t('app.importWarn1')}<strong>{t('app.importWarnStrong')}</strong>{t('app.importWarn2', { village: world.villageName })}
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
              {t('common.cancel')}
            </button>
            <button type="button" className="btn primary" onClick={() => fileRef.current?.click()}>
              <Upload size={14} /> {t('app.chooseJsonFile')}
            </button>
          </div>
        </Modal>
      )}

      {awaySummary && (
        <Modal label={t('app.awayTitle')} onClose={() => setAwaySummary(null)}>
          <div className="panel-header">
            <div>
              <h2 className="panel-title">{t('app.awayHeading')}</h2>
              <div className="panel-subtitle">
                {awaySummary.simulatedDays > 0
                  ? t('app.awayDays', { count: awaySummary.simulatedDays, village: world.villageName })
                  : t('app.awayHours', { count: awaySummary.simulatedHours, village: world.villageName })}
              </div>
            </div>
            <button type="button" className="zoom-btn" aria-label={t('common.close')} onClick={() => setAwaySummary(null)}>
              <X size={15} />
            </button>
          </div>

          {aiAwayNarrative && (
            <p style={{ fontSize: '0.88rem', color: 'var(--text-primary)', marginBottom: 10 }}>
              {aiAwayNarrative}
            </p>
          )}

          {awaySummary.births.length === 0 && awaySummary.marriages.length === 0 &&
            awaySummary.deaths.length === 0 && awaySummary.highlights.length === 0 && (
            <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
              {t('app.awayCalm', {
                village: world.villageName,
                hour: String(world.clock.hour).padStart(2, '0'),
                residents: world.residents.filter((r) => r.alive && !r.emigrated).length,
                services: world.services.filter((x) => x.isOpen && !x.permanentlyClosed).length,
              })}
              {autonomyOn
                ? t('app.awayAutonomy')
                : world.pendingDecision
                  ? t('app.awayPendingDecision', { title: world.pendingDecision.title })
                  : t('app.awayNoPending')}
              {world.newspapers[0] ? t('app.awayLastGazette', { headline: world.newspapers[0].leadHeadline }) : ''}
            </p>
          )}
          {awaySummary.births.length > 0 && (
            <div style={{ marginBottom: 8 }}>
              <strong>{t('app.awayBirths')}</strong> {awaySummary.births.join(', ')}
            </div>
          )}
          {awaySummary.marriages.length > 0 && (
            <div style={{ marginBottom: 8 }}>
              <strong>{t('app.awayMarriages')}</strong> {awaySummary.marriages.join(', ')}
            </div>
          )}
          {awaySummary.deaths.length > 0 && (
            <div style={{ marginBottom: 8 }}>
              <strong>{t('app.awayDeaths')}</strong> {awaySummary.deaths.join(', ')}
            </div>
          )}
          {awaySummary.highlights.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <strong>{t('app.awayHighlights')}</strong>
              <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
                {awaySummary.highlights.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="button" className="btn primary" onClick={() => setAwaySummary(null)}>
              {t('app.continueObserving')}
            </button>
          </div>
        </Modal>
      )}
      <InstallBanner />
    </div>
  )
}

export default App
