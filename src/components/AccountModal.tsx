import { Copy, Eye, EyeOff, KeyRound, LogOut, RefreshCw, ShieldCheck, User, X } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  listMyCloudVillages,
  loginAccount,
  recoverAccount,
  registerAccount,
  type CloudIdentity,
  type CloudVillageSummary,
} from '../engine/cloud'
import { biomeById } from '../engine/biomes'
import { generationForTicks, ordinalGeneration } from '../engine/generations'
import { Modal } from './Modal'
import { useI18n, tBiome } from '../i18n'

type AuthTab = 'login' | 'register' | 'recover'

interface AccountModalProps {
  identity: CloudIdentity | null
  accountEmail: string | null
  pairingCode: string | null
  currentVillageId: string | null
  onAccountAuth: (identity: CloudIdentity) => Promise<void>
  onLogout: () => Promise<void>
  onPairCode: (code: string) => Promise<string | null>
  onSwitchVillage: (villageId: string) => Promise<string | null>
  onClose: () => void
}

export function AccountModal({
  identity,
  accountEmail,
  pairingCode,
  currentVillageId,
  onAccountAuth,
  onLogout,
  onPairCode,
  onSwitchVillage,
  onClose,
}: AccountModalProps) {
  const { t } = useI18n()
  const [authTab, setAuthTab] = useState<AuthTab>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [recoveryInput, setRecoveryInput] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [authBusy, setAuthBusy] = useState(false)
  const [authMsg, setAuthMsg] = useState<string | null>(null)
  const [authError, setAuthError] = useState<string | null>(null)
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null)
  const [copiedRecovery, setCopiedRecovery] = useState(false)

  const [myVillages, setMyVillages] = useState<CloudVillageSummary[]>([])
  const [loadingVillages, setLoadingVillages] = useState(false)
  const [villagesError, setVillagesError] = useState<string | null>(null)
  const [switchingId, setSwitchingId] = useState<string | null>(null)

  const [pairInput, setPairInput] = useState('')
  const [pairBusy, setPairBusy] = useState(false)
  const [pairMsg, setPairMsg] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const loadMyVillages = useCallback(async (id: CloudIdentity | null) => {
    if (!id) {
      setMyVillages([])
      return
    }
    setLoadingVillages(true)
    setVillagesError(null)
    try {
      const res = await listMyCloudVillages(id)
      if (res.error) {
        setVillagesError(t('account.listError'))
        setMyVillages([])
      } else {
        setMyVillages(res.villages)
      }
    } catch {
      setVillagesError(t('account.listError'))
      setMyVillages([])
    } finally {
      setLoadingVillages(false)
    }
  }, [t])

  useEffect(() => {
    void loadMyVillages(identity)
  }, [identity, loadMyVillages])

  const switchTab = (tab: AuthTab) => {
    setAuthTab(tab)
    setAuthError(null)
    setAuthMsg(null)
    setConfirmPassword('')
  }

  const passwordTooShort = password.length > 0 && password.length < 8
  const passwordMismatch =
    (authTab === 'register' || authTab === 'recover')
    && confirmPassword.length > 0
    && password !== confirmPassword

  const canSubmitLogin = email.trim().length >= 5 && password.length >= 8
  const canSubmitRegister = email.trim().length >= 5 && password.length >= 8 && password === confirmPassword
  const canSubmitRecover =
    email.trim().length >= 5
    && recoveryInput.trim().length >= 10
    && password.length >= 8
    && password === confirmPassword

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (authBusy) return
    if (authTab === 'login' && !canSubmitLogin) return
    if (authTab === 'register' && !canSubmitRegister) return
    if (authTab === 'recover' && !canSubmitRecover) return

    setAuthBusy(true)
    setAuthError(null)
    setAuthMsg(null)
    setRecoveryCode(null)
    setCopiedRecovery(false)
    try {
      const cleanEmail = email.trim()
      const outcome =
        authTab === 'login'
          ? await loginAccount(cleanEmail, password, identity)
          : authTab === 'register'
            ? await registerAccount(cleanEmail, password, identity)
            : await recoverAccount(cleanEmail, recoveryInput.trim(), password)
      if (outcome.kind === 'error') {
        setAuthError(outcome.message)
        return
      }
      if (outcome.result.recoveryCode) {
        setRecoveryCode(outcome.result.recoveryCode)
      }
      await onAccountAuth(outcome.result.identity)
      setAuthMsg(
        authTab === 'login'
          ? t('account.loginSuccess')
          : authTab === 'recover'
            ? 'Palavra-passe atualizada e sessão iniciada com sucesso.'
            : outcome.result.alreadyRegistered
              ? t('account.alreadyRegistered')
              : t('account.registerSuccess'),
      )
      setPassword('')
      setConfirmPassword('')
      setRecoveryInput('')
      void loadMyVillages(outcome.result.identity)
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : t('account.authErrorFallback'))
    } finally {
      setAuthBusy(false)
    }
  }

  const handleCopyCode = async () => {
    if (!pairingCode) return
    try {
      await navigator.clipboard.writeText(pairingCode)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Sem clipboard API
    }
  }

  const handleCopyRecovery = async () => {
    if (!recoveryCode) return
    try {
      await navigator.clipboard.writeText(recoveryCode)
      setCopiedRecovery(true)
      setTimeout(() => setCopiedRecovery(false), 2000)
    } catch {
      // Sem clipboard API
    }
  }

  const handlePair = async () => {
    if (!pairInput.trim()) return
    setPairBusy(true)
    setPairMsg(null)
    try {
      const err = await onPairCode(pairInput.trim())
      if (err) setPairMsg(`⚠️ ${err}`)
      else {
        setPairMsg(t('account.pairSuccess'))
        setPairInput('')
      }
    } finally {
      setPairBusy(false)
    }
  }

  const handleSwitch = async (villageId: string) => {
    setSwitchingId(villageId)
    setVillagesError(null)
    try {
      const err = await onSwitchVillage(villageId)
      if (err) setVillagesError(err)
      else onClose()
    } finally {
      setSwitchingId(null)
    }
  }

  const tabItems: { id: AuthTab; label: string }[] = [
    { id: 'login', label: t('account.login') },
    { id: 'register', label: t('account.register') },
    { id: 'recover', label: 'Recuperar' },
  ]

  return (
    <Modal label={t('account.modalLabel')} onClose={onClose}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title">{t('account.title')}</h2>
          <div className="panel-subtitle">{t('account.subtitle')}</div>
        </div>
        <button type="button" className="zoom-btn modal-close-btn" aria-label={t('common.close')} onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      {/* Secção 1: Conta */}
      <div className="info-box" style={{ marginBottom: 12 }}>
        <div className="info-label" style={{ marginBottom: 8 }}>
          {accountEmail ? t('account.signedIn') : t('account.notSignedIn')}
        </div>
        {accountEmail ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>
              <User size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
              {accountEmail}
            </span>
            <button type="button" className="btn danger" onClick={() => { void onLogout(); setAuthMsg(t('account.loggedOutMsg')) }}>
              <LogOut size={14} /> {t('account.logout')}
            </button>
          </div>
        ) : (
          <>
            <div
              role="tablist"
              aria-label="Acesso à conta"
              style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, marginBottom: 10 }}
            >
              {tabItems.map((tab) => {
                const active = authTab === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={active ? 'btn primary' : 'btn'}
                    style={{ fontSize: '0.8rem', padding: '6px 8px' }}
                    onClick={() => switchTab(tab.id)}
                  >
                    {tab.label}
                  </button>
                )
              })}
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'grid', gap: 8 }}>
              <label style={{ display: 'grid', gap: 4, fontSize: '0.78rem' }}>
                <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>Email</span>
                <input
                  type="email"
                  className="input"
                  placeholder={t('account.emailPlaceholder')}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                />
              </label>

              {authTab === 'recover' && (
                <label style={{ display: 'grid', gap: 4, fontSize: '0.78rem' }}>
                  <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                    <KeyRound size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                    Código de recuperação
                  </span>
                  <input
                    type="text"
                    className="input"
                    placeholder="aldeia-xxxx-xxxx-xxxx"
                    value={recoveryInput}
                    onChange={(e) => setRecoveryInput(e.target.value)}
                    autoComplete="one-time-code"
                    required
                  />
                </label>
              )}

              <label style={{ display: 'grid', gap: 4, fontSize: '0.78rem' }}>
                <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                  {authTab === 'recover' ? 'Nova palavra-passe' : 'Palavra-passe'}
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    className="input"
                    style={{ flex: 1 }}
                    placeholder={t('account.passwordPlaceholder')}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={authTab === 'login' ? 'current-password' : 'new-password'}
                    required
                  />
                  <button
                    type="button"
                    className="btn"
                    aria-label={showPassword ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe'}
                    onClick={() => setShowPassword((v) => !v)}
                    style={{ padding: '0 10px' }}
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                {passwordTooShort && (
                  <span style={{ color: 'var(--perigo)', fontSize: '0.74rem' }}>
                    A palavra-passe precisa de pelo menos 8 caracteres.
                  </span>
                )}
              </label>

              {(authTab === 'register' || authTab === 'recover') && (
                <label style={{ display: 'grid', gap: 4, fontSize: '0.78rem' }}>
                  <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                    Confirmar palavra-passe
                  </span>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    className="input"
                    placeholder="Repete a palavra-passe"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    required
                  />
                  {passwordMismatch && (
                    <span style={{ color: 'var(--perigo)', fontSize: '0.74rem' }}>
                      As palavras-passe não coincidem.
                    </span>
                  )}
                </label>
              )}

              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 2 }}>
                <button
                  type="submit"
                  className="btn primary"
                  disabled={
                    authBusy
                    || (authTab === 'login' ? !canSubmitLogin : authTab === 'register' ? !canSubmitRegister : !canSubmitRecover)
                  }
                >
                  {authBusy
                    ? 'A processar...'
                    : authTab === 'login'
                      ? t('account.login')
                      : authTab === 'register'
                        ? t('account.register')
                        : 'Definir nova palavra-passe'}
                </button>
                {authTab === 'login' && (
                  <button
                    type="button"
                    className="btn"
                    style={{ fontSize: '0.74rem', padding: '4px 8px' }}
                    onClick={() => switchTab('recover')}
                  >
                    Esqueceste-te da palavra-passe?
                  </button>
                )}
              </div>
            </form>
          </>
        )}

        {authMsg && <p style={{ margin: '8px 0 0', fontSize: '0.8rem', color: 'var(--pinhal)' }}>{authMsg}</p>}
        {authError && <p role="alert" style={{ margin: '8px 0 0', fontSize: '0.8rem', color: 'var(--perigo)' }}>{authError}</p>}

        {recoveryCode && (
          <div style={{ marginTop: 10, padding: 10, borderRadius: 8, background: 'var(--ouro-soft)', border: '1px solid var(--ouro)', fontSize: '0.78rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6, fontWeight: 700 }}>
              <ShieldCheck size={14} /> {t('account.recoveryCodeLabel')}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <code style={{ flex: 1, padding: '4px 8px', borderRadius: 6, background: 'rgba(0,0,0,0.08)', fontWeight: 700 }}>
                {recoveryCode}
              </code>
              <button type="button" className="btn" style={{ padding: '4px 8px', fontSize: '0.74rem' }} onClick={() => void handleCopyRecovery()}>
                <Copy size={12} /> {copiedRecovery ? t('common.copied') : t('common.copy')}
              </button>
            </div>
            <div style={{ fontSize: '0.72rem', opacity: 0.9 }}>
              Guarda este código em local seguro: é a única forma de recuperar a conta se esqueceres a palavra-passe.
            </div>
          </div>
        )}
      </div>

      {/* Secção 2: As minhas aldeias */}
      <div className="info-box" style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
          <div className="info-label">{t('account.myVillagesTitle')}</div>
          <button type="button" className="btn" style={{ padding: '3px 8px', fontSize: '0.74rem' }} onClick={() => void loadMyVillages(identity)} disabled={loadingVillages}>
            <RefreshCw size={12} /> {t('account.refresh')}
          </button>
        </div>
        {loadingVillages ? (
          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{t('account.searchingVillages')}</p>
        ) : villagesError ? (
          <p role="alert" style={{ margin: 0, fontSize: '0.8rem', color: 'var(--perigo)' }}>{villagesError}</p>
        ) : myVillages.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            {t('account.noVillages')}
          </p>
        ) : (
          <div style={{ display: 'grid', gap: 6 }}>
            {myVillages.map((v) => {
              const isCurrent = currentVillageId === v.id
              const biome = biomeById(v.biome)
              const timeLabel = typeof v.totalTicks === 'number' && v.totalTicks > 0
                ? (() => {
                    const g = generationForTicks(v.totalTicks)
                    return `${ordinalGeneration(g.generation)} Gen, ${g.dayInYear}/${g.yearInGeneration}`
                  })()
                : null
              return (
                <div key={v.id} className="list-item" style={{ marginBottom: 0 }}>
                  <div>
                    <strong>{biome.icon} {v.name}</strong>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                      {tBiome(t, v.biome)} · {v.population} {v.population === 1 ? t('account.residentOne') : t('account.residentMany')}{timeLabel ? ` · ${timeLabel}` : ''}
                    </div>
                  </div>
                  {isCurrent ? (
                    <span className="badge open">{t('account.activeBadge')}</span>
                  ) : (
                    <button
                      type="button"
                      className="btn primary"
                      disabled={switchingId === v.id}
                      onClick={() => void handleSwitch(v.id)}
                    >
                      {switchingId === v.id ? t('account.opening') : t('account.open')}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Secção 3: Emparelhamento rápido entre aparelhos */}
      <div className="info-box">
        <div className="info-label" style={{ marginBottom: 6 }}>{t('account.pairingTitle')}</div>
        {pairingCode && (
          <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
            <input type="text" className="input" readOnly value={pairingCode} style={{ flex: 1, fontSize: '0.74rem' }} />
            <button type="button" className="btn" onClick={() => void handleCopyCode()}>
              <Copy size={13} /> {copied ? t('common.copied') : t('common.copy')}
            </button>
          </div>
        )}
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            type="text"
            className="input"
            placeholder={t('account.pairingPlaceholder')}
            value={pairInput}
            onChange={(e) => setPairInput(e.target.value)}
            style={{ flex: 1, fontSize: '0.78rem' }}
          />
          <button type="button" className="btn" disabled={pairBusy || !pairInput.trim()} onClick={() => void handlePair()}>
            {t('account.pairButton')}
          </button>
        </div>
        {pairMsg && <p style={{ margin: '6px 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{pairMsg}</p>}
      </div>
    </Modal>
  )
}
