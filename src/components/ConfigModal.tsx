import { Download, RotateCcw, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { isAiEnabled } from '../engine/aiBrain'
import { readMotionPref, writeMotionPref, systemReducedMotion, type MotionPref } from '../engine/motionPref'
import type { SimulationConfig, VisitorFrequency, WorldState } from '../types/simulation'
import type { AmbientPrefs } from '../engine/ambientSound'
import { Modal } from './Modal'
import { InstallButton } from './InstallButton'
import { pwaDiagnostics } from '../pwa'
import {
  notificationPermission, readNotificationPrefs, requestNotificationPermission,
  SPECIAL_EVENT_LABELS, storeNotificationPrefs,
  type NotificationPrefs, type SpecialEventType,
} from '../notifications'
import {
  ensurePushSubscription, fetchPushPublicKey, pushSupported,
  removePushSubscription, sendTestPush, syncPushPrefs,
} from '../push'
import { useI18n } from '../i18n'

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
  const { t } = useI18n()
  const [draft, setDraft] = useState<SimulationConfig>({
    ...world.config,
    weatherLocation: { ...world.config.weatherLocation },
  })
  const [villageName, setVillageName] = useState(world.villageName)
  const [confirmReset, setConfirmReset] = useState(false)
  const [resetTyped, setResetTyped] = useState('')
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
      ? t('config.pushStatusOk')
      : status === 'local'
        ? t('config.pushStatusLocal')
        : status === 'unsupported'
          ? t('config.pushStatusUnsupported')
          : t('config.pushStatusError'))
  }
  const disableNotifications = () => {
    updateNotifPrefs({ ...notifPrefs, enabled: false })
    void removePushSubscription(world)
    setPushMsg(null)
  }
  const testPush = async () => {
    setPushMsg(t('config.testPushSending'))
    const { sent, status } = await sendTestPush(world)
    setPushMsg(status === 'ok' && sent > 0
      ? t('config.testPushSent')
      : status === 'local'
        ? t('config.testPushLocal')
        : t('config.testPushFailed'))
  }

  return (
    <Modal label={t('config.modalLabel')} onClose={handleCancel}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title">{t('config.title')}</h2>
          <div className="panel-subtitle">{t('config.subtitle')}</div>
        </div>
        <button type="button" className="zoom-btn" aria-label={t('common.close')} onClick={handleCancel}>
          <X size={15} />
        </button>
      </div>

      <div className="form-row">
        <label htmlFor="cfg-name">{t('config.villageName')}</label>
        <input
          id="cfg-name"
          className="input"
          value={villageName}
          onChange={(e) => setVillageName(e.target.value)}
        />
      </div>

      <div className="info-box" style={{ marginBottom: 12 }}>
        <div className="info-label" style={{ marginBottom: 6 }}>{t('config.paceTitle')}</div>
        <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
          <strong>{t('config.paceStrong')}</strong>{t('config.paceBody')}
        </div>
      </div>

      <div className="info-box" style={{ marginBottom: 12 }}>
        <div className="info-label" style={{ marginBottom: 6 }}>{t('config.motionTitle')}</div>
        <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: 8 }}>
          {t('config.motionIntro')}
          {systemReducedMotion() ? t('config.motionReducedNote') : t('config.motionDefaultNote')}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {([
            ['sempre', t('config.motionAlways')],
            ['sistema', t('config.motionSystem')],
            ['calmo', t('config.motionCalm')],
          ] as [MotionPref, string][]).map(([value, text]) => (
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
        <div className="info-label" style={{ marginBottom: 6 }}>{t('config.weatherTitle')}</div>
        <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
          {t('config.weatherPrefix')}<strong>{t('config.weatherBiome')}</strong>{t('config.weatherMid')}<strong>{t('config.weatherSeason')}</strong>{t('config.weatherSuffix')}
        </div>
      </div>

      <div className="info-box" style={{ marginBottom: 12 }}>
        <div className="info-label" style={{ marginBottom: 6 }}>{t('config.visitorsTitle')}</div>
        <div className="form-row"><label>{t('config.frequency')}</label>
          <select className="select" value={draft.visitorFrequency ?? 'normal'} onChange={(e) => setDraft({ ...draft, visitorFrequency: e.target.value as VisitorFrequency })}>
            <option value="raro">{t('config.freqRare')}</option>
            <option value="normal">{t('config.freqNormal')}</option>
            <option value="frequente">{t('config.freqFrequent')}</option>
          </select></div>
        <div className="form-row"><label>{t('config.maxSimultaneous', { count: draft.maxVisitors ?? 8 })}</label>
          <input type="range" min={1} max={20} value={draft.maxVisitors ?? 8} onChange={(e) => setDraft({ ...draft, maxVisitors: Number(e.target.value) })} /></div>
        <div className="form-row"><label style={{ display: 'flex', gap: 8, cursor: 'pointer' }}><input type="checkbox" checked={draft.circusEnabled ?? true} onChange={(e) => setDraft({ ...draft, circusEnabled: e.target.checked })} /> {t('config.circusEnabled')}</label></div>
        <div className="form-row"><label style={{ display: 'flex', gap: 8, cursor: 'pointer' }}><input type="checkbox" checked={draft.touristsEnabled ?? true} onChange={(e) => setDraft({ ...draft, touristsEnabled: e.target.checked })} /> {t('config.touristsEnabled')}</label></div>
      </div>
      <div className="info-box" style={{ marginBottom: 12 }}>
        <div className="info-label" style={{ marginBottom: 6 }}>{t('config.appTitle')}</div>
        <div className="form-row" style={{ display: 'grid', gap: 6, justifyItems: 'start' }}>
          <InstallButton />
          <span style={{ fontSize: '.82rem', color: 'var(--text-muted)' }}>
            {t('config.appInstallNote')}
          </span>
          <span style={{ fontSize: '.78rem', color: 'var(--text-muted)' }}>
            {(() => {
              const d = pwaDiagnostics()
              return d.standalone
                ? t('config.pwaStandalone')
                : t('config.pwaStatus', {
                    browser: d.browser,
                    sw: d.controlled ? t('config.swActive') : d.serviceWorker ? t('config.swRegistering') : t('config.swUnavailable'),
                    prompt: d.canPrompt ? t('config.promptAvailable') : t('config.promptNotOffered'),
                  })
            })()}
          </span>
        </div>
        <div className="info-label" style={{ marginBottom: 6 }}>{t('config.notifTitle')}</div>
        <div className="form-row" style={{ display: 'grid', gap: 6, justifyItems: 'start' }}>
          {notifPermission === 'unsupported' ? (
            <span style={{ fontSize: '.82rem', color: 'var(--text-muted)' }}>
              {t('config.notifUnsupported')}
            </span>
          ) : notifPermission === 'denied' ? (
            <span style={{ fontSize: '.82rem', color: 'var(--text-muted)' }}>
              {t('config.notifDenied')}
            </span>
          ) : (
            <>
              <label style={{ display: 'flex', gap: 8, cursor: 'pointer' }}>
                <input type="checkbox" checked={notifPrefs.enabled && notifPermission === 'granted'}
                  onChange={(e) => e.target.checked
                    ? void enableNotifications()
                    : disableNotifications()} />
                {t('config.notifEnableLabel')}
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
                {pushServer ? t('config.pushServerOn') : t('config.pushServerOff')}
              </span>
              {notifPrefs.enabled && notifPermission === 'granted' && pushSupported() && (
                <button type="button" className="btn" onClick={() => void testPush()}>
                  {t('config.sendTestPush')}
                </button>
              )}
              {pushMsg && (
                <span style={{ fontSize: '.78rem', color: 'var(--text-muted)' }}>{pushMsg}</span>
              )}
            </>
          )}
        </div>
        <div className="info-label" style={{ marginBottom: 6 }}>{t('config.soundTitle')}</div>
        <div className="form-row"><label style={{ display: 'flex', gap: 8, cursor: 'pointer' }}>
          <input type="checkbox" checked={draftSound.enabled}
            onChange={(e) => handleSoundDraft({ ...draftSound, enabled: e.target.checked })} />
          {t('config.soundDesc')}</label></div>
        <div className="form-row">
          <label htmlFor="cfg-sound-volume">{t('config.volumeLabel', { pct: Math.round(draftSound.volume * 100) })}</label>
          <input id="cfg-sound-volume" type="range" min={0} max={100} value={Math.round(draftSound.volume * 100)}
            disabled={!draftSound.enabled}
            onChange={(e) => handleSoundDraft({ ...draftSound, volume: Number(e.target.value) / 100 })} />
        </div>
      </div>
      {confirmReset && (
        <div className="info-box" style={{ background: 'var(--perigo-soft)', borderColor: '#f3c1bd', marginBottom: 12 }}>
          <div style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--perigo)', marginBottom: 4 }}>
            {t('config.resetConfirmTitle')}
          </div>
          <div style={{ fontSize: '0.77rem', color: 'var(--text-secondary)', marginBottom: 8 }}>
            {t('config.resetConfirmBody')}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="btn" onClick={onExportBackup}>
              <Download size={13} /> {t('config.exportBackup')}
            </button>
            <label style={{ fontSize: '0.78rem', width: '100%' }}>{t('config.resetTypePrompt', { village: world.villageName })}
              <input className="input" value={resetTyped} onChange={(e) => setResetTyped(e.target.value)} autoComplete="off" />
            </label>
            <button type="button" className="btn danger" disabled={resetTyped.trim().toLowerCase() !== world.villageName.trim().toLowerCase()} onClick={() => onResetWorld(draft, villageName, draftSound, aiOn)}>
              {t('config.resetConfirmBtn')}
            </button>
            <button type="button" className="btn" onClick={() => setConfirmReset(false)}>
              {t('config.back')}
            </button>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
        {!confirmReset ? (
          <button type="button" className="btn danger" onClick={() => setConfirmReset(true)}>
            <RotateCcw size={14} /> {t('config.resetVillageBtn')}
          </button>
        ) : (
          <span />
        )}
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn" onClick={handleCancel}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn primary" onClick={() => onApply(draft, villageName, draftSound, aiOn)}>
            {t('config.apply')}
          </button>
        </div>
      </div>
    </Modal>
  )
}
