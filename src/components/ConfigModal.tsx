import { Download, RefreshCw, RotateCcw, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { isAiEnabled } from '../engine/aiBrain'
import { readMotionPref, writeMotionPref, systemReducedMotion, type MotionPref } from '../engine/motionPref'
import { fetchRealWeather } from '../engine/realWeather'
import type { SimulationConfig, VisitorFrequency, WorldState } from '../types/simulation'
import type { AmbientPrefs } from '../engine/ambientSound'
import { Modal } from './Modal'
import { num } from '../format'
import { InstallButton } from './InstallButton'
import { pwaDiagnostics } from '../pwa'
import {
  notificationPermission, readNotificationPrefs, requestNotificationPermission,
  SPECIAL_EVENT_LABELS, storeNotificationPrefs,
  type NotificationPrefs, type SpecialEventType,
} from '../notifications'
import {
  ensurePushSubscription, fetchPushPublicKey, identityForWorld, pushSupported,
  removePushSubscription, sendTestPush, syncPushPrefs,
} from '../push'
import {
  fetchServerSimStatus, readRevision, saveCloudVillage, setServerSimEnabled,
  type ServerSimStatus,
} from '../engine/cloud'

interface ConfigModalProps {
  world: WorldState
  onApply: (config: SimulationConfig, villageName: string, sound: AmbientPrefs, aiEnabled: boolean) => void
  onResetWorld: (config: SimulationConfig, villageName: string, sound: AmbientPrefs, aiEnabled: boolean) => void
  onExportBackup: () => void
  sound: AmbientPrefs
  /** Pré-visualização audível sem persistir; só «Aplicar» guarda. */
  onSoundPreview: (prefs: AmbientPrefs) => void
  /** Repõe o som como estava antes de abrir o modal. */
  onSoundCancelPreview: () => void
  onClose: () => void
}

export function ConfigModal({
  world,
  onApply,
  onResetWorld,
  onExportBackup,
  sound,
  onSoundPreview,
  onSoundCancelPreview,
  onClose,
}: ConfigModalProps) {
  const [draft, setDraft] = useState<SimulationConfig>({
    ...world.config,
    weatherLocation: { ...world.config.weatherLocation },
  })
  const [villageName, setVillageName] = useState(world.villageName)
  const [confirmReset, setConfirmReset] = useState(false)
  const [resetTyped, setResetTyped] = useState('')
  const [weatherTesting, setWeatherTesting] = useState(false)
  const [weatherMsg, setWeatherMsg] = useState<string | null>(null)
  const [aiOn] = useState(isAiEnabled()) // interruptor vive no menu Cérebro/APIs
  // Movimento do mapa: preferência do aparelho, aplicada de imediato.
  const [motionPref, setMotionPref] = useState<MotionPref>(() => readMotionPref())
  const changeMotionPref = (pref: MotionPref) => { setMotionPref(pref); writeMotionPref(pref) }
  // Rascunho local: nada (som, IA, config, nome) é guardado até «Aplicar».
  const [draftSound, setDraftSound] = useState<AmbientPrefs>(sound)
  const handleCancel = () => {
    onSoundCancelPreview()
    onClose()
  }
  const handleSoundDraft = (prefs: AmbientPrefs) => {
    setDraftSound(prefs)
    onSoundPreview(prefs)
  }
  // Notificações: preferência do aparelho, aplicada de imediato (não é
  // rascunho do modal — a permissão do browser também é imediata).
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>(() => readNotificationPrefs())
  const [notifPermission, setNotifPermission] = useState(notificationPermission())
  const [pushMsg, setPushMsg] = useState<string | null>(null)
  const [pushServer, setPushServer] = useState<boolean | null>(null)
  useEffect(() => {
    void fetchPushPublicKey().then((key) => setPushServer(key !== null)).catch(() => setPushServer(false))
  }, [])
  const updateNotifPrefs = (prefs: NotificationPrefs) => {
    setNotifPrefs(prefs)
    storeNotificationPrefs(prefs)
    // Toggles por tipo também mandam no servidor push.
    if (prefs.enabled) void syncPushPrefs(world, prefs)
  }
  const enableNotifications = async () => {
    // A permissão só é pedida aqui, nas Definições, por gesto do utilizador.
    const result = await requestNotificationPermission()
    setNotifPermission(result)
    if (result !== 'granted') return
    const prefs = { ...notifPrefs, enabled: true }
    updateNotifPrefs(prefs)
    const status = await ensurePushSubscription(world, prefs)
    setPushMsg(status === 'ok'
      ? '✅ Push do servidor ativo neste aparelho — chega mesmo com a app fechada.'
      : status === 'local'
        ? 'Servidor push indisponível — ficam as notificações locais (app aberta/segundo plano).'
        : status === 'unsupported'
          ? 'Este browser não suporta Web Push — ficam as notificações locais.'
          : 'Não consegui registar o push agora — as notificações locais continuam ativas.')
  }
  const disableNotifications = () => {
    updateNotifPrefs({ ...notifPrefs, enabled: false })
    void removePushSubscription(world)
    setPushMsg(null)
  }
  const testPush = async () => {
    setPushMsg('A enviar teste…')
    const { sent, status } = await sendTestPush(world)
    setPushMsg(status === 'ok' && sent > 0
      ? '✅ Teste enviado — deve chegar já, mesmo que feches a app.'
      : status === 'local'
        ? 'Servidor push indisponível — sem teste.'
        : 'Teste não entregue — confirma que o push está ativo neste aparelho.')
  }
  // Simulação no servidor (opt-in, desligada por defeito): aplicada de
  // imediato como as notificações — é uma escolha sobre a aldeia na
  // nuvem, não um rascunho do modal.
  const [serverSim, setServerSim] = useState<ServerSimStatus | null>(null)
  const [serverSimMsg, setServerSimMsg] = useState<string | null>(null)
  const [serverSimBusy, setServerSimBusy] = useState(false)
  useEffect(() => {
    void fetchServerSimStatus(identityForWorld(world)).then(setServerSim)
      .catch(() => setServerSim(null))
    // Só no abrir do modal; world muda a cada tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const toggleServerSim = async (enabled: boolean) => {
    setServerSimBusy(true)
    setServerSimMsg(null)
    try {
      const identity = identityForWorld(world)
      let status = await setServerSimEnabled(identity, enabled)
      if (!status) {
        // Aldeia ainda não sincronizada: sobe-a e repete.
        await saveCloudVillage(identity, world, readRevision()).catch(() => null)
        status = await setServerSimEnabled(identity, enabled)
      }
      if (status) {
        setServerSim(status)
        setServerSimMsg(status.enabled
          ? '✅ Ligado: o servidor avança a aldeia 1 dia por hora real, mesmo com a app fechada durante dias.'
          : 'Desligado: a aldeia só avança nos teus aparelhos (com catch-up ao reabrir).')
      } else {
        setServerSimMsg('Não consegui falar com o servidor — a aldeia continua como estava.')
      }
    } finally {
      setServerSimBusy(false)
    }
  }
  const handleTestWeather = async () => {
    setWeatherTesting(true)
    setWeatherMsg(null)
    try {
      // Só testa a ligação: aplicar a leitura ao mundo é ao «Aplicar»
      // (senão Cancelar deixava meteorologia de coordenadas descartadas).
      await fetchRealWeather(draft.weatherLocation.lat, draft.weatherLocation.lon)
      setWeatherMsg('Ligação à Open-Meteo OK — prime «Aplicar» para usar esta localização.')
    } catch {
      setWeatherMsg('Sem ligação à Open-Meteo — a manter meteorologia simulada suave.')
    } finally {
      setWeatherTesting(false)
    }
  }

  return (
    <Modal label="Definições da Aldeia" onClose={handleCancel}>
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Definições da Aldeia</h2>
            <div className="panel-subtitle">Nome, meteorologia real e probabilidades</div>
          </div>
          <button type="button" className="zoom-btn" aria-label="Fechar" onClick={handleCancel}>
            <X size={15} />
          </button>
        </div>

        <div className="form-row">
          <label htmlFor="cfg-name">Nome da aldeia</label>
          <input
            id="cfg-name"
            className="input"
            value={villageName}
            onChange={(e) => setVillageName(e.target.value)}
          />
        </div>

        <div className="info-box" style={{ marginBottom: 12 }}>
          <div className="info-label" style={{ marginBottom: 6 }}>🕐 Ritmo da aldeia</div>
          <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            <strong>1 hora real = 1 dia na aldeia</strong>, sempre — mesmo com a app fechada.
            Não há pausa, velocidades nem saltos de tempo: a essência é voltar mais tarde
            e descobrir o que mudou enquanto estiveste fora.
          </div>
        </div>

        <div className="info-box" style={{ marginBottom: 12 }}>
          <div className="info-label" style={{ marginBottom: 6 }}>🎞️ Movimento do mapa</div>
          <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: 8 }}>
            Nuvens, ondas, árvores, colonos e veículos a mexer.
            {systemReducedMotion()
              ? ' Este telemóvel está a pedir movimento reduzido (acessibilidade ou poupança de bateria) — por defeito a aldeia mexe na mesma; muda aqui se preferires.'
              : ' Por defeito a aldeia mexe sempre.'}
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {([['sempre', 'Sempre a mexer'], ['sistema', 'Seguir o telemóvel'], ['calmo', 'Calmo']] as [MotionPref, string][]).map(([value, text]) => (
              <button
                key={value}
                type="button"
                className="btn"
                aria-pressed={motionPref === value}
                style={motionPref === value ? { fontWeight: 700, outline: '2px solid currentColor' } : undefined}
                onClick={() => changeMotionPref(value)}
              >
                {text}
              </button>
            ))}
          </div>
        </div>

        <div className="info-box" style={{ marginBottom: 12 }}>
          <div className="info-label" style={{ marginBottom: 6 }}>Meteorologia real (Open-Meteo, grátis e sem chave)</div>
          <div className="form-row" style={{ marginBottom: 8 }}>
            <label>Localidade</label>
            <input
              className="input"
              value={draft.weatherLocation.name}
              onChange={(e) =>
                setDraft({ ...draft, weatherLocation: { ...draft.weatherLocation, name: e.target.value } })
              }
            />
          </div>
          <div className="info-grid">
            <div className="form-row" style={{ marginBottom: 4 }}>
              <label>Latitude</label>
              <input
                className="input"
                type="number"
                step="0.0001"
                value={draft.weatherLocation.lat}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    weatherLocation: { ...draft.weatherLocation, lat: Number(e.target.value) },
                  })
                }
              />
            </div>
            <div className="form-row" style={{ marginBottom: 4 }}>
              <label>Longitude</label>
              <input
                className="input"
                type="number"
                step="0.0001"
                value={draft.weatherLocation.lon}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    weatherLocation: { ...draft.weatherLocation, lon: Number(e.target.value) },
                  })
                }
              />
            </div>
          </div>
          <button type="button" className="btn" style={{ marginTop: 6 }} onClick={handleTestWeather} disabled={weatherTesting}>
            <RefreshCw size={13} /> {weatherTesting ? 'A consultar…' : 'Testar ligação à Open-Meteo'}
          </button>
          {weatherMsg && <div style={{ fontSize: '0.74rem', marginTop: 6, color: 'var(--text-secondary)' }}>{weatherMsg}</div>}
        </div>

        <div className="form-row">
          <label htmlFor="cfg-pop">Residentes iniciais (ao reiniciar): {draft.initialResidentCount}</label>
          <input
            id="cfg-pop"
            type="range"
            min={12}
            max={16}
            value={draft.initialResidentCount}
            onChange={(e) => setDraft({ ...draft, initialResidentCount: Number(e.target.value) })}
          />
        </div>

        <div className="form-row">
          <label htmlFor="cfg-birth">Multiplicador de natalidade: {num(draft.birthRateMultiplier)}×</label>
          <input
            id="cfg-birth"
            type="range"
            min={0.2}
            max={3.0}
            step={0.1}
            value={draft.birthRateMultiplier}
            onChange={(e) => setDraft({ ...draft, birthRateMultiplier: Number(e.target.value) })}
          />
        </div>

        <div className="form-row">
          <label htmlFor="cfg-mort">Multiplicador de mortalidade: {num(draft.mortalityRateMultiplier)}×</label>
          <input
            id="cfg-mort"
            type="range"
            min={0.2}
            max={3.0}
            step={0.1}
            value={draft.mortalityRateMultiplier}
            onChange={(e) => setDraft({ ...draft, mortalityRateMultiplier: Number(e.target.value) })}
          />
        </div>

        <div className="form-row">
          <label htmlFor="cfg-event">Probabilidade diária de eventos: {Math.round(draft.eventProbability * 100)}%</label>
          <input
            id="cfg-event"
            type="range"
            min={0.01}
            max={0.4}
            step={0.01}
            value={draft.eventProbability}
            onChange={(e) => setDraft({ ...draft, eventProbability: Number(e.target.value) })}
          />
        </div>

        <div className="form-row">
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={Boolean(draft.destinyCooldownDisabled)}
              onChange={(e) => setDraft({ ...draft, destinyCooldownDisabled: e.target.checked })}
            />
            Desativar prazos das propostas do Governo Local (apenas para testes)
          </label>
        </div>

        <div className="info-box" style={{ marginBottom: 12 }}>
          <div className="info-label" style={{ marginBottom: 6 }}>Visitantes externos (comboio e barco)</div>
          <div className="form-row"><label>Frequência</label>
            <select className="select" value={draft.visitorFrequency ?? 'normal'} onChange={(e)=>setDraft({...draft, visitorFrequency: e.target.value as VisitorFrequency})}>
              <option value="raro">Raro</option><option value="normal">Normal</option><option value="frequente">Frequente</option>
            </select></div>
          <div className="form-row"><label>Máximo simultâneo: {draft.maxVisitors ?? 8}</label>
            <input type="range" min={1} max={20} value={draft.maxVisitors ?? 8} onChange={(e)=>setDraft({...draft, maxVisitors: Number(e.target.value)})} /></div>
          <div className="form-row"><label style={{display:'flex',gap:8,cursor:'pointer'}}><input type="checkbox" checked={draft.circusEnabled ?? true} onChange={(e)=>setDraft({...draft, circusEnabled:e.target.checked})} /> Circo itinerante</label></div>
          <div className="form-row"><label style={{display:'flex',gap:8,cursor:'pointer'}}><input type="checkbox" checked={draft.touristsEnabled ?? true} onChange={(e)=>setDraft({...draft, touristsEnabled:e.target.checked})} /> Turistas</label></div>
        </div>
        <div className="info-box" style={{ marginBottom: 12 }}>
          <div className="info-label" style={{ marginBottom: 6 }}>🧠 Cérebro da aldeia (IA)</div>
          <div style={{fontSize:'0.8rem',color:'var(--text-secondary)'}}>
            As APIs têm menu próprio: <strong>Menu → Cérebro / APIs</strong> — estado do
            Gemini/OpenRouter, links diretos para criar as chaves e teste de ligação.
          </div>
        </div>
        <div className="info-box" style={{ marginBottom: 12 }}>
          <div className="info-label" style={{ marginBottom: 6 }}>📱 App neste aparelho</div>
          <div className="form-row" style={{ display: 'grid', gap: 6, justifyItems: 'start' }}>
            <InstallButton />
            <span style={{ fontSize: '.82rem', color: 'var(--text-muted)' }}>
              Instalada, abre em ecrã inteiro a partir do ícone e atualiza-se automaticamente sempre que houver uma versão nova — o progresso da aldeia mantém-se.
            </span>
            <span style={{ fontSize: '.78rem', color: 'var(--text-muted)' }}>
              {(() => { const d = pwaDiagnostics(); return d.standalone
                ? '✅ App instalada e a correr em ecrã inteiro.'
                : `Estado: browser ${d.browser} · service worker ${d.controlled ? 'ativo' : d.serviceWorker ? 'a registar' : 'indisponível'} · prompt de instalação ${d.canPrompt ? 'disponível' : 'ainda não oferecido pelo browser'}.` })()}
            </span>
          </div>
          <div className="info-label" style={{ marginBottom: 6 }}>🔔 Notificações de eventos especiais</div>
          <div className="form-row" style={{ display: 'grid', gap: 6, justifyItems: 'start' }}>
            {notifPermission === 'unsupported' ? (
              <span style={{ fontSize: '.82rem', color: 'var(--text-muted)' }}>
                Este browser não suporta notificações. Instala a app (Chrome) para as receberes.
              </span>
            ) : notifPermission === 'denied' ? (
              <span style={{ fontSize: '.82rem', color: 'var(--text-muted)' }}>
                Notificações bloqueadas pelo browser — desbloqueia nas definições do site/app para as ativares.
              </span>
            ) : (
              <>
                <label style={{ display: 'flex', gap: 8, cursor: 'pointer' }}>
                  <input type="checkbox" checked={notifPrefs.enabled && notifPermission === 'granted'}
                    onChange={(e) => e.target.checked
                      ? void enableNotifications()
                      : disableNotifications()} />
                  Avisar-me de casamentos, nascimentos, falecimentos, nova casa e nova empresa
                </label>
                {(Object.keys(SPECIAL_EVENT_LABELS) as SpecialEventType[]).map((type) => (
                  <label key={type} style={{ display: 'flex', gap: 8, cursor: 'pointer', marginLeft: 24 }}>
                    <input type="checkbox" checked={notifPrefs.types[type]}
                      disabled={!notifPrefs.enabled}
                      onChange={(e) => updateNotifPrefs({
                        ...notifPrefs, types: { ...notifPrefs.types, [type]: e.target.checked },
                      })} />
                    {SPECIAL_EVENT_LABELS[type].icon} {SPECIAL_EVENT_LABELS[type].label}
                  </label>
                ))}
                <span style={{ fontSize: '.78rem', color: 'var(--text-muted)' }}>
                  {pushServer
                    ? 'Push do servidor ligado: casamentos, nascimentos, falecimentos, nova casa/empresa e propostas de outras aldeias chegam mesmo com a app totalmente fechada. Eventos em rajada são agrupados num resumo (máx. 4 por 15 min).'
                    : 'Servidor push indisponível: notificações locais, com a app aberta ou em segundo plano. Eventos em rajada são agrupados num resumo.'}
                </span>
                {notifPrefs.enabled && notifPermission === 'granted' && pushSupported() && (
                  <button type="button" className="btn" onClick={() => void testPush()}>
                    🔔 Enviar notificação de teste
                  </button>
                )}
                {pushMsg && (
                  <span style={{ fontSize: '.78rem', color: 'var(--text-muted)' }}>{pushMsg}</span>
                )}
              </>
            )}
          </div>
          <div className="info-label" style={{ marginBottom: 6 }}>🌙 Aldeia viva no servidor</div>
          <div className="form-row" style={{ display: 'grid', gap: 6, justifyItems: 'start' }}>
            <label style={{ display: 'flex', gap: 8, cursor: 'pointer' }}>
              <input type="checkbox"
                checked={serverSim?.enabled === true}
                disabled={serverSimBusy || serverSim?.configured === false}
                onChange={(e) => void toggleServerSim(e.target.checked)} />
              Avançar a aldeia no servidor mesmo com a app fechada
            </label>
            <span style={{ fontSize: '.78rem', color: 'var(--text-muted)' }}>
              {serverSim?.configured === false
                ? 'Servidor/nuvem indisponível: a aldeia avança nos aparelhos, com catch-up ao reabrir.'
                : 'Desligado por defeito. Ligado, o servidor avança a aldeia 1 dia por hora real (de hora em hora) e manda push dos eventos especiais, mesmo com tudo fechado durante dias. Com a app aberta, o aparelho continua a mandar — o servidor só avança o tempo devido, nunca a dobrar.'}
              {serverSim?.enabled && serverSim.lastServerSimAt
                ? ` Último avanço do servidor: ${new Date(serverSim.lastServerSimAt).toLocaleString('pt-PT')}.`
                : ''}
            </span>
            {serverSimMsg && (
              <span style={{ fontSize: '.78rem', color: 'var(--text-muted)' }}>{serverSimMsg}</span>
            )}
          </div>
          <div className="info-label" style={{ marginBottom: 6 }}>🎧 Som ambiente da aldeia</div>
          <div className="form-row"><label style={{display:'flex',gap:8,cursor:'pointer'}}>
            <input type="checkbox" checked={draftSound.enabled}
              onChange={(e)=>handleSoundDraft({ ...draftSound, enabled: e.target.checked })} />
            Pássaros de dia, grilos à noite, multidão na festa, sinos no casamento, circo e o comboio a chegar e a partir — sem músicas</label></div>
          <div className="form-row">
            <label htmlFor="cfg-sound-volume">Volume: {Math.round(draftSound.volume * 100)}%</label>
            <input id="cfg-sound-volume" type="range" min={0} max={100} value={Math.round(draftSound.volume * 100)}
              disabled={!draftSound.enabled}
              onChange={(e)=>handleSoundDraft({ ...draftSound, volume: Number(e.target.value) / 100 })} />
          </div>
        </div>
        {confirmReset && (
          <div className="info-box" style={{ background: 'var(--perigo-soft)', borderColor: '#f3c1bd', marginBottom: 12 }}>
            <div style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--perigo)', marginBottom: 4 }}>
              Tens a certeza que queres reiniciar a aldeia?
            </div>
            <div style={{ fontSize: '0.77rem', color: 'var(--text-secondary)', marginBottom: 8 }}>
              Vais direto para a página de configuração, para fundar a nova aldeia (nome, bioma e habitantes). A aldeia atual só é substituída quando fundares a nova. Recomendamos guardar backup primeiro.
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" className="btn" onClick={onExportBackup}>
                <Download size={13} /> Exportar backup JSON
              </button>
              <label style={{fontSize:'0.78rem',width:'100%'}}>Para confirmar, escreve o nome da aldeia ({world.villageName}):
                <input className="input" value={resetTyped} onChange={(e)=>setResetTyped(e.target.value)} autoComplete="off" />
              </label>
              <button type="button" className="btn danger" disabled={resetTyped.trim().toLowerCase() !== world.villageName.trim().toLowerCase()} onClick={() => onResetWorld(draft, villageName, draftSound, aiOn)}>
                Confirmar e ir para a configuração
              </button>
              <button type="button" className="btn" onClick={() => setConfirmReset(false)}>
                Voltar
              </button>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
          {!confirmReset ? (
            <button type="button" className="btn danger" onClick={() => setConfirmReset(true)}>
              <RotateCcw size={14} /> Reiniciar aldeia
            </button>
          ) : (
            <span />
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" onClick={handleCancel}>
              Cancelar
            </button>
            <button type="button" className="btn primary" onClick={() => onApply(draft, villageName, draftSound, aiOn)}>
              Aplicar
            </button>
          </div>
        </div>
    </Modal>
  )
}
