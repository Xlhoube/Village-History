import { Copy, LogOut, RefreshCw, User, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import {
  listMyCloudVillages,
  loginAccount,
  registerAccount,
  type CloudIdentity,
  type CloudVillageSummary,
} from '../engine/cloud'
import { biomeById } from '../engine/biomes'
import { generationForTicks, ordinalGeneration } from '../engine/generations'
import { Modal } from './Modal'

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
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [authMsg, setAuthMsg] = useState<string | null>(null)
  const [authError, setAuthError] = useState<string | null>(null)
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null)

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
        setVillagesError('Não foi possível listar as tuas aldeias agora.')
        setMyVillages([])
      } else {
        setMyVillages(res.villages)
      }
    } catch {
      setVillagesError('Não foi possível listar as tuas aldeias agora.')
      setMyVillages([])
    } finally {
      setLoadingVillages(false)
    }
  }, [])

  useEffect(() => {
    void loadMyVillages(identity)
  }, [identity, loadMyVillages])

  const handleAuth = async (mode: 'login' | 'register') => {
    setAuthBusy(true)
    setAuthError(null)
    setAuthMsg(null)
    setRecoveryCode(null)
    try {
      const outcome =
        mode === 'login'
          ? await loginAccount(email.trim(), password, identity)
          : await registerAccount(email.trim(), password, identity)
      if (outcome.kind === 'error') {
        setAuthError(outcome.message)
        return
      }
      if (outcome.result.recoveryCode) {
        setRecoveryCode(outcome.result.recoveryCode)
      }
      await onAccountAuth(outcome.result.identity)
      setAuthMsg(
        mode === 'login'
          ? 'Sessão iniciada com sucesso!'
          : outcome.result.alreadyRegistered
            ? 'Conta já existente — sessão iniciada!'
            : 'Conta criada! Guarda o código de recuperação abaixo.',
      )
      setPassword('')
      void loadMyVillages(outcome.result.identity)
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Erro ao autenticar.')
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

  const handlePair = async () => {
    if (!pairInput.trim()) return
    setPairBusy(true)
    setPairMsg(null)
    try {
      const err = await onPairCode(pairInput.trim())
      if (err) setPairMsg(`⚠️ ${err}`)
      else {
        setPairMsg('✅ Aldeia ligada neste aparelho!')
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

  return (
    <Modal label="Conta e sincronização" onClose={onClose}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title">👤 Conta & Sincronizar</h2>
          <div className="panel-subtitle">Sincroniza o telemóvel e o PC e alterna entre as tuas aldeias</div>
        </div>
        <button type="button" className="zoom-btn modal-close-btn" aria-label="Fechar" onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      {/* Secção 1: Conta */}
      <div className="info-box" style={{ marginBottom: 12 }}>
        <div className="info-label" style={{ marginBottom: 6 }}>
          {accountEmail ? '🟢 Sessão iniciada' : '⚪ Sem conta associada neste aparelho'}
        </div>
        {accountEmail ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>
              <User size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
              {accountEmail}
            </span>
            <button type="button" className="btn danger" onClick={() => { void onLogout(); setAuthMsg('Sessão terminada neste aparelho.') }}>
              <LogOut size={14} /> Terminar sessão
            </button>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            <input
              type="email"
              className="input"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
            />
            <input
              type="password"
              className="input"
              placeholder="Palavra-passe (mín. 8 caracteres)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
            />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button
                type="button"
                className="btn primary"
                disabled={authBusy || !email.trim() || password.length < 8}
                onClick={() => void handleAuth('login')}
              >
                Iniciar sessão
              </button>
              <button
                type="button"
                className="btn"
                disabled={authBusy || !email.trim() || password.length < 8}
                onClick={() => void handleAuth('register')}
              >
                Criar conta
              </button>
            </div>
          </div>
        )}
        {authMsg && <p style={{ margin: '8px 0 0', fontSize: '0.8rem', color: 'var(--pinhal)' }}>{authMsg}</p>}
        {authError && <p role="alert" style={{ margin: '8px 0 0', fontSize: '0.8rem', color: 'var(--perigo)' }}>{authError}</p>}
        {recoveryCode && (
          <div style={{ marginTop: 8, padding: 8, borderRadius: 8, background: 'var(--ouro-soft)', fontSize: '0.78rem' }}>
            <strong>Guarda este código de recuperação:</strong> <code>{recoveryCode}</code>
          </div>
        )}
      </div>

      {/* Secção 2: As minhas aldeias */}
      <div className="info-box" style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
          <div className="info-label">🏘️ As minhas aldeias</div>
          <button type="button" className="btn" style={{ padding: '3px 8px', fontSize: '0.74rem' }} onClick={() => void loadMyVillages(identity)} disabled={loadingVillages}>
            <RefreshCw size={12} /> Atualizar
          </button>
        </div>
        {loadingVillages ? (
          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>A procurar aldeias…</p>
        ) : villagesError ? (
          <p role="alert" style={{ margin: 0, fontSize: '0.8rem', color: 'var(--perigo)' }}>{villagesError}</p>
        ) : myVillages.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            Ainda não há aldeias associadas a esta conta/identidade na nuvem.
          </p>
        ) : (
          <div style={{ display: 'grid', gap: 6 }}>
            {myVillages.map((v) => {
              const isCurrent = currentVillageId === v.id
              const biome = biomeById(v.biome)
              const timeLabel = typeof v.totalTicks === 'number' && v.totalTicks > 0
                ? (() => {
                    const g = generationForTicks(v.totalTicks)
                    return `${ordinalGeneration(g.generation)} Gen, dia ${g.dayInYear} ano ${g.yearInGeneration}`
                  })()
                : null
              return (
                <div key={v.id} className="list-item" style={{ marginBottom: 0 }}>
                  <div>
                    <strong>{biome.icon} {v.name}</strong>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                      {biome.label} · {v.population} {v.population === 1 ? 'habitante' : 'habitantes'}{timeLabel ? ` · ${timeLabel}` : ''}
                    </div>
                  </div>
                  {isCurrent ? (
                    <span className="badge open">Ativa</span>
                  ) : (
                    <button
                      type="button"
                      className="btn primary"
                      disabled={switchingId === v.id}
                      onClick={() => void handleSwitch(v.id)}
                    >
                      {switchingId === v.id ? 'A abrir…' : 'Abrir'}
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
        <div className="info-label" style={{ marginBottom: 6 }}>🔗 Código de emparelhamento</div>
        {pairingCode && (
          <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
            <input type="text" className="input" readOnly value={pairingCode} style={{ flex: 1, fontSize: '0.74rem' }} />
            <button type="button" className="btn" onClick={() => void handleCopyCode()}>
              <Copy size={13} /> {copied ? 'Copiado' : 'Copiar'}
            </button>
          </div>
        )}
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            type="text"
            className="input"
            placeholder="Colar código de outro aparelho"
            value={pairInput}
            onChange={(e) => setPairInput(e.target.value)}
            style={{ flex: 1, fontSize: '0.78rem' }}
          />
          <button type="button" className="btn" disabled={pairBusy || !pairInput.trim()} onClick={() => void handlePair()}>
            Ligar
          </button>
        </div>
        {pairMsg && <p style={{ margin: '6px 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{pairMsg}</p>}
      </div>
    </Modal>
  )
}
