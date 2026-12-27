import { ExternalLink, RefreshCw, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  fetchBrainStatus, isAiEnabled, setAiEnabled, testBrainConnection,
  type BrainStatus,
} from '../engine/aiBrain'
import { Modal } from './Modal'

// Menu próprio das APIs de IA: estado, criação de chaves com links
// diretos e instruções Vercel. As chaves NUNCA passam pela app nem
// pelo chat — vão diretas do fornecedor para as env vars da Vercel.

const PROVIDERS = [
  {
    id: 'gemini' as const,
    name: 'Google Gemini',
    env: 'GEMINI_API_KEY',
    createUrl: 'https://aistudio.google.com/app/apikey',
    createLabel: 'Criar chave Gemini (grátis)',
    steps: 'Google AI Studio → Get API key → Create API key. Copia a chave.',
  },
  {
    id: 'openrouter' as const,
    name: 'OpenRouter (reserva :free)',
    env: 'OPENROUTER_API_KEY',
    createUrl: 'https://openrouter.ai/settings/keys',
    createLabel: 'Criar chave OpenRouter (grátis)',
    steps: 'OpenRouter → Keys → Create key. Copia a chave.',
  },
]

export function ApisModal({ onClose }: { onClose: () => void }) {
  const [brain, setBrain] = useState<BrainStatus | null | undefined>(undefined)
  const [aiOn, setAiOn] = useState(isAiEnabled())
  const [testing, setTesting] = useState(false)
  const [testMsg, setTestMsg] = useState<string | null>(null)

  const refresh = async () => {
    setBrain(undefined)
    setBrain(await fetchBrainStatus().catch(() => null))
  }
  useEffect(() => { void refresh() }, [])

  const toggleAi = (enabled: boolean) => {
    setAiOn(enabled)
    setAiEnabled(enabled)
  }

  const runTest = async () => {
    setTesting(true)
    setTestMsg(null)
    try {
      const result = await testBrainConnection()
      setTestMsg(result.ok
        ? `✅ Ligação a funcionar — respondeu ${result.source === 'gemini' ? 'o Gemini' : 'o OpenRouter'}: «${result.text}»`
        : `⚠️ Sem resposta de IA — ou ainda não há chaves na Vercel, ou o orçamento diário acabou. A aldeia continua com a biblioteca extensa de diálogos.${result.error ? ` (Detalhe: ${result.error})` : ''}`)
      void refresh()
    } finally {
      setTesting(false)
    }
  }

  return (
    <Modal label="Cérebro da aldeia — APIs de IA" onClose={onClose}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title">🧠 Cérebro da aldeia — APIs</h2>
          <div className="panel-subtitle">Gemini principal, OpenRouter reserva, biblioteca de diálogos por último</div>
        </div>
        <button type="button" className="zoom-btn" aria-label="Fechar" onClick={onClose}>
          <X size={15} />
        </button>
      </div>

      <div className="form-row">
        <label style={{ display: 'flex', gap: 8, cursor: 'pointer' }}>
          <input type="checkbox" checked={aiOn} onChange={(e) => toggleAi(e.target.checked)} />
          Diálogos e textos gerados por IA
        </label>
      </div>

      {PROVIDERS.map((p) => {
        const status = brain?.providers[p.id]
        return (
          <div key={p.id} className="info-box" style={{ marginBottom: 12 }}>
            <div className="info-label" style={{ marginBottom: 6 }}>
              {status?.configured ? '🟢' : '⚪'} {p.name}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'grid', gap: 6 }}>
              <span>
                {brain === undefined
                  ? 'A verificar estado…'
                  : brain === null
                    ? 'Estado indisponível — a API da aldeia não respondeu.'
                    : status?.configured
                      ? `Chave configurada · modelo ${status.model} · ${status.usedToday}/${status.budget} pedidos hoje${status.circuitOpen ? ' · em pausa após erros (circuit breaker)' : ''}`
                      : 'Sem chave configurada — segue os passos abaixo.'}
              </span>
              <span>{p.steps}</span>
              <span>
                Depois, na Vercel: projeto <strong>village-history</strong> → Settings →
                Environment Variables → adiciona <code>{p.env}</code> com a chave → Redeploy.
              </span>
              <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <a className="btn primary" href={p.createUrl} target="_blank" rel="noopener noreferrer">
                  {p.createLabel} <ExternalLink size={13} />
                </a>
                <a className="btn" href="https://vercel.com/dashboard" target="_blank" rel="noopener noreferrer">
                  Abrir Vercel <ExternalLink size={13} />
                </a>
              </span>
            </div>
          </div>
        )
      })}

      <div className="info-box" style={{ marginBottom: 12 }}>
        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'grid', gap: 8 }}>
          <span>
            🔒 <strong>Nunca coles as chaves aqui nem no chat.</strong> Vão diretas do
            fornecedor para as Environment Variables da Vercel; a aldeia só vê se
            estão configuradas, nunca os valores. Sem chaves, nada parte: os
            habitantes falam pela biblioteca extensa de diálogos da aldeia,
            com temas por contexto e personalidade e memória anti-repetição.
          </span>
          <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="btn primary" onClick={() => void runTest()} disabled={testing}>
              <RefreshCw size={13} /> {testing ? 'A testar…' : 'Testar ligação'}
            </button>
            <button type="button" className="btn" onClick={() => void refresh()}>
              Atualizar estado
            </button>
          </span>
          {testMsg && <span>{testMsg}</span>}
        </div>
      </div>
    </Modal>
  )
}
