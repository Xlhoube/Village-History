import {
  Building2,
  ClipboardList,
  Coins,
  Landmark,
  MessageSquareWarning,
  Scale,
  Users,
  Vote,
  Wallet,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { eur } from '../format'
import { buildVillageAiContext, isAiEnabled, requestAiText } from '../engine/aiBrain'
import { Modal } from './Modal'

const aiGovCache = new Map<string, string>()
import {
  ensureGovernment,
  estimateLocalTaxes,
  juntaPresident,
  legislativeSubsidyDaily,
  presidentLabelOf,
  serviceDailyAccount,
  utilityConnections,
  PUBLIC_DAILY_FUNDING,
  UTILITY_DAILY_TARIFF,
  UTILITY_BUILDING_DAILY_TARIFF,
  UTILITY_PROFIT_SHARE_RATE,
} from '../engine/government'
import { PLATFORM_LABELS, computeGini, inferPlatformForResident } from '../engine/autonomy'
import { residentConcerns } from '../engine/problems'
import type { WorldState } from '../types/simulation'

type GovTab = 'pedidos' | 'contas' | 'assembleia'
type RequestFilter = 'todos' | 'ativos' | 'historico'

interface GovernmentModalProps {
  world: WorldState
  onResolve: (approve: boolean, requestId?: string) => void
  onSetTaxRate?: (rate: number) => void
  onSetAutonomyMode?: (enabled: boolean) => void
  onClose: () => void
}

function giniLabel(gini: number): string {
  if (gini < 0.25) return 'Baixa'
  if (gini < 0.4) return 'Moderada'
  return 'Elevada'
}

/** Governo Local organizado por separadores (Pedidos, Contas e Assembleia),
 *  com resumo no topo e destaque claro para o pedido que aguarda decisão. */
export function GovernmentModal({ world, onResolve, onSetTaxRate, onSetAutonomyMode, onClose }: GovernmentModalProps) {
  const gov = ensureGovernment(world)
  const president = juntaPresident(world)
  const card = world.pendingDecision
  const govCacheKey = card ? `${world.villageName}:gov:${card.id}` : null
  const [aiGovNote, setAiGovNote] = useState<string | null>(
    () => (govCacheKey ? aiGovCache.get(govCacheKey) ?? null : null),
  )

  useEffect(() => {
    if (!card || !govCacheKey) {
      setAiGovNote(null)
      return
    }
    const cached = aiGovCache.get(govCacheKey)
    if (cached) {
      setAiGovNote(cached)
      return
    }
    setAiGovNote(null)
    if (!isAiEnabled()) return
    let cancelled = false
    const facts = [
      `Pedido: ${card.title}.`,
      card.body,
      card.requesterName ? `Apresentado por: ${card.requesterName}.` : '',
      ...(card.facts ?? []).slice(0, 4),
    ].filter(Boolean)
    void requestAiText('resumo', {
      facts,
      context: `Breve nota ou discurso (2 frases) na Junta de Freguesia de ${world.villageName} sobre este pedido, com a voz local da comunidade.`,
      village: buildVillageAiContext(world),
    }).then((res) => {
      if (cancelled || !res?.text) return
      aiGovCache.set(govCacheKey, res.text)
      setAiGovNote(res.text)
    }).catch(() => {})
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [govCacheKey])
  const [activeTab, setActiveTab] = useState<GovTab>('pedidos')
  const [requestFilter, setRequestFilter] = useState<RequestFilter>('todos')
  const [pendingRate, setPendingRate] = useState<number | null>(null)

  const autonomyOn = gov.autonomyMode !== false
  const approval = Math.round(gov.presidentApproval ?? 60)
  const approvalVar = approval >= 60 ? 'var(--pinhal)' : approval >= 40 ? 'var(--ouro)' : 'var(--perigo)'
  const approvalTextClass = approval >= 60 ? 'gov-pos' : approval >= 40 ? 'gov-warn' : 'gov-neg'
  const censureRisk = Boolean(world.juntaPresidentId && approval < 40)

  const platform = gov.presidentPlatform ?? (president ? inferPlatformForResident(world, president) : 'comunitario')
  const platformInfo = PLATFORM_LABELS[platform]
  const gini = computeGini(world)
  const votes = gov.autonomousVotes ?? []
  const elections = gov.electionHistory ?? []
  const daysLeft = card ? Math.max(0, Math.ceil((card.expiresTick - world.clock.totalTicks) / 24)) : 0
  const hoursToVote = card ? Math.max(0, Math.ceil(((card.voteTick ?? card.tick + 36) - world.clock.totalTicks))) : 0
  const rate = gov.taxRate ?? 0.08
  const est = estimateLocalTaxes(world)

  // Livro de caixa; saves antigos sem registo mostram o que se sabe.
  const ledger = gov.ledger?.length
    ? gov.ledger
    : [
        ...((gov.totalTaxCollected ?? 0) > 0
          ? [{ tick: 0, label: 'Imposto local cobrado até agora', amount: gov.totalTaxCollected ?? 0 }]
          : []),
        ...gov.history
          .filter((h) => h.outcome === 'aprovada' && h.cost > 0)
          .map((h) => ({ tick: h.tick, label: h.title, amount: -h.cost })),
      ]
  const entradas = ledger.filter((l) => l.amount > 0).reduce((a, l) => a + l.amount, 0)
  const saidas = -ledger.filter((l) => l.amount < 0).reduce((a, l) => a + l.amount, 0)
  const population = world.residents.filter((r) => r.alive && !r.emigrated).length
  const activeLoans = (gov.loans ?? []).filter((l) => l.status !== 'liquidado')

  const concerns = residentConcerns(world)
  const requests = [...(gov.requests ?? [])].sort((a, b) => {
    const rank = { por_aprovar: 0, aguardar: 1, aprovado: 2, recusado: 3 } as const
    return rank[a.status] - rank[b.status] || b.updatedTick - a.updatedTick
  })
  const activeRequestsCount = requests.filter((r) => r.status === 'por_aprovar' || r.status === 'aguardar').length
  const attentionCount = Math.max(card ? 1 : 0, activeRequestsCount)

  const filteredRequests = requests.filter((r) => {
    if (requestFilter === 'ativos') return r.status === 'por_aprovar' || r.status === 'aguardar'
    if (requestFilter === 'historico') return r.status === 'aprovado' || r.status === 'recusado'
    return true
  })

  const statusBadge = {
    por_aprovar: { label: 'Por aprovar', cls: 'warn' },
    aguardar: { label: 'A aguardar', cls: 'neutral' },
    aprovado: { label: 'Aprovado', cls: 'pos' },
    recusado: { label: 'Recusado', cls: 'neg' },
  } as const

  const findService = (type: string) => world.services.find((x) => x.type === type && !x.permanentlyClosed)
  const managerName = (type: string) => {
    const svc = findService(type)
    const owner = svc?.ownerId ? world.residents.find((r) => r.id === svc.ownerId) : null
    return svc ? (owner ? `gere ${owner.firstName}` : 'sem gestor') : 'ainda não existe'
  }

  // Cartão curto de um serviço essencial: quem paga + conta corrente do dia.
  const essentialCard = (icon: string, title: string, type: string, payerLine: string, footer: string) => {
    const svc = findService(type)
    const acc = svc ? serviceDailyAccount(svc) : null
    const conn = svc && (type === 'agua' || type === 'luz') ? utilityConnections(world, svc) : null
    const row = (label: string, value: number, cls?: string) => (
      <div className="gov-essential-ledger-row">
        <span className="gov-muted">{label}</span>
        <strong className={`gov-num ${cls ?? ''}`}>{value > 0 ? '+' : value < 0 ? '−' : ''}{eur(Math.abs(value))}</strong>
      </div>
    )
    return (
      <div key={type} className="gov-essential-card">
        <span className="gov-essential-title">{icon} {title}</span>
        <span className="gov-row-meta">{payerLine}</span>
        {svc && (
          <span className="gov-row-meta">
            {managerName(type)}
            {conn ? ` · ${conn.households + conn.buildings} clientes ligados${conn.arrears > 0 ? ` · ${eur(conn.arrears)} em atraso` : ''}` : ''}
          </span>
        )}
        {svc && acc ? (
          <div className="gov-essential-ledger">
            <span className="gov-metric-tile-label">Conta corrente — hoje</span>
            {row('Entradas', acc.revenue, 'gov-pos')}
            {row('Despesas', -acc.expenses, 'gov-neg')}
            {row('Resultado', acc.result, acc.result >= 0 ? 'gov-pos' : 'gov-neg')}
          </div>
        ) : (
          <span className="gov-row-meta">Ainda não existe na aldeia.</span>
        )}
        <span className="gov-row-meta" style={{ marginTop: 2 }}>{footer}</span>
      </div>
    )
  }

  const tabs: { id: GovTab; label: string; icon: typeof ClipboardList; badge?: number | string; badgeKind?: 'default' | 'warm' | 'alert' }[] = [
    {
      id: 'pedidos',
      label: 'Pedidos',
      icon: ClipboardList,
      badge: attentionCount > 0 ? attentionCount : undefined,
      badgeKind: card ? 'warm' : 'default',
    },
    {
      id: 'contas',
      label: 'Contas',
      icon: Wallet,
      badge: activeLoans.length > 0 ? activeLoans.length : undefined,
    },
    {
      id: 'assembleia',
      label: 'Assembleia',
      icon: Vote,
      badge: censureRisk ? '!' : undefined,
      badgeKind: censureRisk ? 'alert' : 'default',
    },
  ]

  const onTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const idx = tabs.findIndex((t) => t.id === activeTab)
    if (e.key === 'ArrowRight') {
      e.preventDefault()
      setActiveTab(tabs[(idx + 1) % tabs.length].id)
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      setActiveTab(tabs[(idx - 1 + tabs.length) % tabs.length].id)
    }
  }

  return (
    <Modal label="Governo Local" className="gov-modal" onClose={onClose}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title gov-header-title">
            <span className="gov-header-icon" aria-hidden="true">
              <Landmark size={17} />
            </span>
            Governo Local
          </h2>
          <div className="panel-subtitle">
            Junta de {world.villageName}
            {president ? ` · ${presidentLabelOf(world)}: ${president.name}` : ''}
          </div>
        </div>
        <button type="button" className="zoom-btn modal-close-btn" aria-label="Fechar" onClick={onClose}>
          <X size={18} />
        </button>
      </div>

      {/* Resumo rápido sempre visível */}
      <div className="gov-kpi-grid" aria-label="Resumo do Governo Local">
        <div className="gov-kpi">
          <span className="gov-kpi-label"><Coins size={13} aria-hidden="true" /> Saldo da Junta</span>
          <span className="gov-kpi-value">{eur(gov.budget)}</span>
          <span className="gov-kpi-sub">Imposto {Math.round(rate * 100)}% · ≈ {eur(est.total)}/dia</span>
        </div>
        <div className="gov-kpi">
          <span className="gov-kpi-label"><Users size={13} aria-hidden="true" /> Aprovação popular</span>
          <span className={`gov-kpi-value ${approvalTextClass}`}>{approval}%</span>
          <div
            role="progressbar"
            aria-valuenow={approval}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Aprovação popular do Presidente da Junta"
            className="gov-progress"
            style={{ marginTop: 2 }}
          >
            <div className="gov-progress-fill" style={{ width: `${approval}%`, background: approvalVar }} />
          </div>
          <span className="gov-kpi-sub">{president ? platformInfo.short : 'Sem presidente'}</span>
        </div>
        <div className="gov-kpi">
          <span className="gov-kpi-label"><ClipboardList size={13} aria-hidden="true" /> Pedidos ativos</span>
          <span className="gov-kpi-value">{attentionCount}</span>
          <span className="gov-kpi-sub">
            {concerns.length === 0 ? 'Aldeia tranquila' : `${concerns.length} preocupaç${concerns.length === 1 ? 'ão' : 'ões'}`}
          </span>
        </div>
      </div>

      {/* Modo de governação */}
      <div className="gov-mode-strip">
        <div className="gov-mode-info">
          <div className="gov-mode-title">
            <span className={`gov-pill ${autonomyOn ? 'pos' : 'warn'}`}>
              {autonomyOn ? 'Autonomia total: Ativa' : 'Modo manual ativo'}
            </span>
          </div>
          <span className="gov-mode-desc">
            {autonomyOn
              ? 'A Assembleia vota pedidos e impostos e avalia o Presidente.'
              : 'Decides manualmente os pedidos da Junta e a taxa de imposto.'}
          </span>
        </div>
        {onSetAutonomyMode && (
          <button
            type="button"
            className={autonomyOn ? 'btn' : 'btn primary'}
            onClick={() => onSetAutonomyMode(!autonomyOn)}
          >
            {autonomyOn ? 'Passar a manual' : 'Ativar autonomia total'}
          </button>
        )}
      </div>

      {/* Navegação por 3 separadores */}
      <div
        className="gov-tabs"
        role="tablist"
        aria-label="Secções do Governo Local"
        onKeyDown={onTabKeyDown}
      >
        {tabs.map((tab) => {
          const Icon = tab.icon
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              id={`gov-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`gov-panel-${tab.id}`}
              className={`gov-tab${isActive ? ' active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              <Icon size={15} aria-hidden="true" />
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span
                  className={`gov-tab-badge${tab.badgeKind === 'alert' ? ' alert' : tab.badgeKind === 'warm' ? ' warm' : ''}`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* Separador 1: Pedidos */}
      {activeTab === 'pedidos' && (
        <div
          id="gov-panel-pedidos"
          role="tabpanel"
          aria-labelledby="gov-tab-pedidos"
          className="gov-panel"
        >
          {/* Pedido pendente em destaque no topo */}
          {card ? (
            <section className="gov-section gov-section--featured" aria-label="Pedido pendente">
              <div className="gov-section-head">
                <h3 className="gov-section-title">{card.title}</h3>
                <span className="gov-pill info">Prazo: {daysLeft} dia(s)</span>
              </div>
              <div className="gov-row-meta">
                Pedido de <strong>{card.requesterName ?? 'um habitante'}</strong>
                {' · '}
                {card.kind === 'evento_inicial'
                  ? `Opção A: ${eur(card.budgetCost ?? 0)} · Opção B: ${eur(card.rejectBudgetCost ?? 0)}`
                  : `Custo: ${eur(card.budgetCost ?? 0)}`}
              </div>
              <p className="gov-body-text">{card.body}</p>
              {aiGovNote && (
                <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', fontStyle: 'italic', margin: '4px 0 8px' }}>
                  🗣️ “{aiGovNote}”
                </p>
              )}
              {card.facts && card.facts.length > 0 && (
                <ul className="gov-facts">
                  {card.facts.map((f, i) => <li key={i}>{f}</li>)}
                </ul>
              )}
              {card.publicOpinion && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div className="gov-row-meta">
                    <span className="gov-pos"><strong>{card.publicOpinion.support}</strong> apoiam</span>
                    {' · '}
                    <span><strong>{card.publicOpinion.undecided}</strong> indecisos</span>
                    {' · '}
                    <span className="gov-neg"><strong>{card.publicOpinion.oppose}</strong> opõem-se</span>
                  </div>
                  <div aria-hidden="true" className="gov-split-bar">
                    <div style={{ flex: card.publicOpinion.support, background: 'var(--pinhal)' }} />
                    <div style={{ flex: card.publicOpinion.undecided, background: 'var(--border-strong)' }} />
                    <div style={{ flex: card.publicOpinion.oppose, background: 'var(--perigo)' }} />
                  </div>
                </div>
              )}
              {gov.budget < (card.budgetCost ?? 0) && (
                <div className="gov-alert">
                  Saldo insuficiente para aprovar agora.
                </div>
              )}
              {autonomyOn ? (
                <div className="gov-debate-note">
                  <Vote size={14} aria-hidden="true" />
                  Em debate na Assembleia — votação automática em ~{hoursToVote}h
                </div>
              ) : (
                <div className="gov-actions">
                  <button
                    type="button"
                    className="btn primary"
                    disabled={gov.budget < (card.budgetCost ?? 0)}
                    onClick={() => { onResolve(true); onClose() }}
                  >
                    {card.approveLabel}{(card.budgetCost ?? 0) > 0 ? ` (−${eur(card.budgetCost ?? 0)})` : ''}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={card.kind === 'evento_inicial' && gov.budget < (card.rejectBudgetCost ?? 0)}
                    onClick={() => { onResolve(false); onClose() }}
                  >
                    {card.rejectLabel}{card.kind === 'evento_inicial' ? ` (−${eur(card.rejectBudgetCost ?? 0)})` : ''}
                  </button>
                </div>
              )}
            </section>
          ) : (
            <section className="gov-section">
              <div className="gov-section-head">
                <h3 className="gov-section-title">Decisão em curso</h3>
                <span className={`gov-pill ${activeRequestsCount > 0 ? 'warn' : 'neutral'}`}>
                  {activeRequestsCount > 0 ? `${activeRequestsCount} em lista` : 'Livre'}
                </span>
              </div>
              <p className="gov-empty">
                {activeRequestsCount > 0
                  ? `Sem decisão imediata — tens ${activeRequestsCount} ${activeRequestsCount === 1 ? 'pedido em curso' : 'pedidos em curso'} na lista abaixo.`
                  : 'Sem pedidos pendentes.'}
              </p>
            </section>
          )}

          {/* Preocupações dos habitantes */}
          <section className="gov-section">
            <div className="gov-section-head">
              <h3 className="gov-section-title">
                <MessageSquareWarning size={15} aria-hidden="true" /> Preocupações dos habitantes
              </h3>
              {concerns.length > 0 && (
                <span className="gov-pill warn">{concerns.length}</span>
              )}
            </div>
            {concerns.length === 0 ? (
              <p className="gov-empty">Sem preocupações de momento — os habitantes estão tranquilos.</p>
            ) : (
              <div>
                {concerns.map((c) => (
                  <div key={c.id} className="gov-row">
                    <div className="gov-row-top">
                      <strong>{c.title}</strong>
                      <span className={`gov-pill ${c.severity === 3 ? 'neg' : c.severity === 2 ? 'warn' : 'info'}`}>
                        {c.severity === 3 ? 'Alta' : c.severity === 2 ? 'Média' : 'Baixa'}
                      </span>
                    </div>
                    <span className="gov-row-meta">{c.detail}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Pedidos à Junta com filtros */}
          <section className="gov-section">
            <div className="gov-section-head">
              <h3 className="gov-section-title">
                <ClipboardList size={15} aria-hidden="true" /> Pedidos à Junta
              </h3>
              {requests.length > 0 && (
                <div className="gov-filter-row" role="group" aria-label="Filtrar pedidos">
                  {([
                    { id: 'todos', label: `Todos (${requests.length})` },
                    { id: 'ativos', label: `Ativos (${activeRequestsCount})` },
                    { id: 'historico', label: `Histórico (${requests.length - activeRequestsCount})` },
                  ] as const).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className={`gov-filter-btn${requestFilter === f.id ? ' active' : ''}`}
                      aria-pressed={requestFilter === f.id}
                      onClick={() => setRequestFilter(f.id)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {requests.length === 0 ? (
              <p className="gov-empty">Ainda sem pedidos. Quando um habitante pedir alguma coisa, aparece aqui.</p>
            ) : filteredRequests.length === 0 ? (
              <p className="gov-empty">Sem pedidos neste filtro.</p>
            ) : (
              <div>
                {filteredRequests.slice(0, 12).map((r) => {
                  const actionable = r.status === 'por_aprovar' || r.status === 'aguardar'
                  const blockedByOther = actionable && !!card && card.id !== r.id
                  const noBudget = actionable && gov.budget < r.cost
                  return (
                    <div key={r.id} className="gov-row">
                      <div className="gov-row-top">
                        <span>
                          <strong>{r.title}</strong>
                          {r.requesterName ? <span className="gov-muted"> · {r.requesterName}</span> : null}
                          {r.cost > 0 ? <span className="gov-num gov-muted"> · {eur(r.cost)}</span> : null}
                        </span>
                        <span className={`gov-pill ${statusBadge[r.status].cls}`}>
                          {statusBadge[r.status].label}
                        </span>
                      </div>
                      {r.note ? <div className="gov-row-meta">{r.note}</div> : null}
                      {!autonomyOn && actionable && (
                        <div className="gov-actions" style={{ marginTop: 2 }}>
                          <button
                            type="button"
                            className="btn primary"
                            disabled={blockedByOther || noBudget}
                            aria-label={`Aprovar pedido: ${r.title}`}
                            onClick={() => onResolve(true, r.id)}
                          >
                            {r.kind === 'evento_inicial' && r.card ? r.card.approveLabel : 'Aprovar'}
                            {r.cost > 0 ? ` (−${eur(r.cost)})` : ''}
                          </button>
                          <button
                            type="button"
                            className="btn"
                            disabled={blockedByOther || (r.kind === 'evento_inicial' && gov.budget < (r.card?.rejectBudgetCost ?? 0))}
                            aria-label={`Recusar pedido: ${r.title}`}
                            onClick={() => onResolve(false, r.id)}
                          >
                            {r.kind === 'evento_inicial' && r.card
                              ? `${r.card.rejectLabel} (−${eur(r.card.rejectBudgetCost ?? 0)})`
                              : 'Recusar'}
                          </button>
                          {blockedByOther ? (
                            <span className="gov-row-meta">Responde primeiro ao pedido em destaque acima.</span>
                          ) : noBudget ? (
                            <span className="gov-row-meta gov-neg">
                              Saldo insuficiente para {r.kind === 'evento_inicial' ? 'a opção A' : 'aprovar'} agora — podes {r.kind === 'evento_inicial' ? 'escolher a opção B' : 'recusar'} ou esperar.
                            </span>
                          ) : null}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Separador 2: Contas */}
      {activeTab === 'contas' && (
        <div
          id="gov-panel-contas"
          role="tabpanel"
          aria-labelledby="gov-tab-contas"
          className="gov-panel"
        >
          {/* Conta corrente da Junta */}
          <section className="gov-section">
            <div className="gov-balance-summary">
              <h3 className="gov-balance-total">Conta corrente da Junta · Saldo da Junta: <span className="gov-num">{eur(gov.budget)}</span></h3>
              <span className="gov-balance-flows">
                <span className="gov-pos gov-num">▲ Entradas {eur(entradas)}</span>
                <span className="gov-neg gov-num">▼ Saídas {eur(saidas)}</span>
              </span>
            </div>
            <div className="gov-subsidy-box">
              <strong>Subsídio legislativo do Governo:</strong>{' '}
              <span className="gov-num">{eur(legislativeSubsidyDaily(population))}/dia</span> (base + por habitante)
              {(gov.legislativeSubsidy?.foundingGrant ?? 0) > 0
                ? ` · instalação da fundação: ${eur(gov.legislativeSubsidy!.foundingGrant)}`
                : ''}
              {' · total recebido: '}<span className="gov-num">{eur(gov.legislativeSubsidy?.totalReceived ?? 0)}</span>
              {(gov.legislativeSubsidy?.objectiveBonus ?? 0) > 0
                ? ` (inclui prémio do objetivo inicial: ${eur(gov.legislativeSubsidy!.objectiveBonus!)})`
                : ''}
            </div>
            {ledger.length === 0 ? (
              <p className="gov-empty">
                Ainda sem movimentos. A dotação, o subsídio legislativo e o imposto entram todos os dias; os pedidos aprovados saem daqui.
              </p>
            ) : (
              <div>
                {ledger.slice(0, 8).map((l, i) => (
                  <div key={i} className="gov-ledger-row">
                    <span>{l.label}</span>
                    <strong className={`gov-num ${l.amount > 0 ? 'gov-pos' : 'gov-neg'}`}>
                      {l.amount > 0 ? '+' : '−'}{eur(Math.abs(l.amount))}
                    </strong>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Imposto local */}
          <section className="gov-section">
            <div className="gov-section-head">
              <h3 className="gov-section-title">
                <Scale size={15} aria-hidden="true" /> Imposto local: <span className="gov-num">{Math.round(rate * 100)}%</span>
              </h3>
              <span className="gov-row-meta gov-num">cobrança diária ≈ {eur(est.total)}/dia</span>
            </div>
            {autonomyOn ? (
              <p className="gov-section-note">
                Ajustado autonomamente pela Assembleia conforme o orçamento e a vontade dos habitantes.
              </p>
            ) : (
              <>
                <div className="gov-tax-group" role="group" aria-label="Taxa de imposto local">
                  {[0.05, 0.08, 0.1, 0.12, 0.15].map((r) => (
                    <button
                      key={r}
                      type="button"
                      className={Math.round(rate * 100) === Math.round(r * 100) ? 'btn primary' : 'btn'}
                      aria-pressed={Math.round(rate * 100) === Math.round(r * 100)}
                      onClick={() => setPendingRate(Math.round(rate * 100) === Math.round(r * 100) ? null : r)}
                    >
                      {Math.round(r * 100)}%
                    </button>
                  ))}
                </div>
                {pendingRate !== null && (
                  <div role="alert" className="gov-confirm-box">
                    <span>
                      Mudar para <strong>{Math.round(pendingRate * 100)}%</strong>? Cobrança diária ≈{' '}
                      <strong className="gov-num">{eur(estimateLocalTaxes(world, pendingRate).total)}/dia</strong>.
                    </span>
                    <div className="gov-actions">
                      <button
                        type="button"
                        className="btn primary"
                        onClick={() => { onSetTaxRate?.(pendingRate); setPendingRate(null) }}
                      >
                        Confirmar {Math.round(pendingRate*100)}%
                      </button>
                      <button type="button" className="btn" onClick={() => setPendingRate(null)}>
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>

          {/* Serviços essenciais */}
          <section className="gov-section">
            <div className="gov-section-head">
              <h3 className="gov-section-title">
                <Building2 size={15} aria-hidden="true" /> Serviços essenciais
              </h3>
            </div>
            <div className="gov-essential-rules">
              <span className="gov-pill info">Água e luz: pagas por casa e por edifício</span>
              <span className="gov-pill pos">Saúde e educação: grátis</span>
            </div>
            <div className="gov-essential-grid">
              {essentialCard('💧', 'Água', 'agua',
                `Casa ${eur(UTILITY_DAILY_TARIFF.agua)}/dia · edifício ${eur(UTILITY_BUILDING_DAILY_TARIFF.agua)}/dia`,
                `${Math.round(UTILITY_PROFIT_SHARE_RATE * 100)}% do lucro diário reverte para a Junta.`)}
              {essentialCard('⚡', 'Luz', 'luz',
                `Casa ${eur(UTILITY_DAILY_TARIFF.luz)}/dia · edifício ${eur(UTILITY_BUILDING_DAILY_TARIFF.luz)}/dia`,
                `${Math.round(UTILITY_PROFIT_SHARE_RATE * 100)}% do lucro diário reverte para a Junta.`)}
              {essentialCard('✚', 'Saúde', 'centro_saude',
                `Grátis para os habitantes · Junta paga ${eur(PUBLIC_DAILY_FUNDING.srv_saude)}/dia`,
                'Sai da conta corrente da Junta (impostos), nas saídas acima.')}
            </div>
            <p className="gov-section-note">
              Educação igual à saúde: grátis, Junta paga {eur(PUBLIC_DAILY_FUNDING.srv_escola)}/dia dos impostos.
            </p>
          </section>

          {/* Empréstimos a negócios */}
          <section className="gov-section">
            <div className="gov-section-head">
              <h3 className="gov-section-title">
                <Coins size={15} aria-hidden="true" /> Empréstimos a negócios
              </h3>
              {activeLoans.length > 0 && <span className="gov-pill info">{activeLoans.length} ativo(s)</span>}
            </div>
            <p className="gov-section-note">
              Construir ou salvar um negócio é financiado sem juros com reembolso diário. Subsídio a fundo perdido aplica-se só a serviços essenciais (água, luz, saúde e educação).
            </p>
            {activeLoans.length === 0 ? (
              <p className="gov-empty">Sem empréstimos por liquidar.</p>
            ) : (
              <div>
                {activeLoans.slice(0, 8).map((l) => (
                  <div key={l.id} className="gov-ledger-row">
                    <span>
                      <strong>{l.serviceName}</strong>
                      <span className="gov-muted"> · prestação {eur(l.dailyPayment ?? l.monthlyPayment / 30)}/dia</span>
                      {l.missedPayments > 0 ? (
                        <span className="gov-neg">
                          {' '}· {l.missedPayments} dias em falta{l.status === 'incumprimento' ? ' — incumprimento grave' : ''}
                        </span>
                      ) : null}
                    </span>
                    <strong className="gov-num">deve {eur(l.outstanding)}</strong>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Separador 3: Assembleia */}
      {activeTab === 'assembleia' && (
        <div
          id="gov-panel-assembleia"
          role="tabpanel"
          aria-labelledby="gov-tab-assembleia"
          className="gov-panel"
        >
          {/* Presidente & Mandato */}
          <section className="gov-section">
            <div className="gov-section-head">
              <h3 className="gov-section-title">
                <Landmark size={15} aria-hidden="true" />{' '}
                {president ? `${presidentLabelOf(world)}: ${president.name}` : 'Junta sem presidente'}
              </h3>
              {gov.nextElectionYear ? (
                <span className="gov-pill info">Eleições: 12 out {gov.nextElectionYear}</span>
              ) : null}
            </div>
            <p className="gov-section-note">
              <strong>{platformInfo.name}:</strong> {platformInfo.description}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div className="gov-row-top" style={{ alignItems: 'center' }}>
                <span className="gov-row-meta">Aprovação popular</span>
                <strong className={`gov-num ${approvalTextClass}`}>{approval}%</strong>
              </div>
              <div className="gov-progress" aria-hidden="true">
                <div className="gov-progress-fill" style={{ width: `${approval}%`, background: approvalVar }} />
              </div>
            </div>
            <div className="gov-metrics-3">
              <div className="gov-metric-tile">
                <span className="gov-metric-tile-label">Sucessos</span>
                <span className="gov-metric-tile-value gov-pos">{gov.presidentGoodDecisions ?? 0}</span>
              </div>
              <div className="gov-metric-tile">
                <span className="gov-metric-tile-label">Falhas</span>
                <span className="gov-metric-tile-value gov-neg">{gov.presidentBadDecisions ?? 0}</span>
              </div>
              <div className="gov-metric-tile">
                <span className="gov-metric-tile-label">Desigualdade (Gini)</span>
                <span className="gov-metric-tile-value">
                  {gini.toFixed(2).replace('.', ',')}
                  <span className="gov-row-meta" style={{ marginLeft: 5, fontWeight: 500 }}>({giniLabel(gini)})</span>
                </span>
              </div>
            </div>
            {censureRisk && (
              <div className="gov-alert">
                Risco de Moção de Censura — os habitantes podem destituir o Presidente.
              </div>
            )}
            <p className="gov-section-note">
              {autonomyOn
                ? 'Os habitantes debatem e votam pedidos e impostos, assumem sucessos e falhas, e elegem ou destituem o Presidente.'
                : 'Em modo manual decides os pedidos diretamente. Podes devolver a autonomia total à Assembleia quando quiseres.'}
            </p>
          </section>

          {/* Votações & Avaliações da Aldeia */}
          <section className="gov-section">
            <div className="gov-section-head">
              <h3 className="gov-section-title">
                <Vote size={15} aria-hidden="true" /> Votações & Avaliações da Aldeia
              </h3>
              {votes.length > 0 && <span className="gov-pill neutral">{votes.length}</span>}
            </div>
            {votes.length === 0 ? (
              <p className="gov-empty">
                Ainda sem votações concluídas. Assim que um pedido for a Assembleia, o resultado e a avaliação real aparecem aqui.
              </p>
            ) : (
              <div>
                {votes.slice(0, 6).map((v) => {
                  const decisionLabel =
                    v.decision === 'opcao_a'
                      ? 'Opção A'
                      : v.decision === 'opcao_b'
                        ? 'Opção B'
                        : v.decision === 'aprovado'
                          ? 'Aprovado'
                          : 'Recusado'
                  const evalBadge = !v.evaluation
                    ? { label: 'Em avaliação', cls: 'neutral' }
                    : v.evaluation.verdict === 'sucesso'
                      ? { label: 'Sucesso', cls: 'pos' }
                      : v.evaluation.verdict === 'falha'
                        ? { label: 'Falha', cls: 'neg' }
                        : { label: 'Misto', cls: 'warn' }
                  const totalBallots = v.votesFor + v.votesAgainst + v.abstentions
                  return (
                    <div key={v.id} className="gov-row">
                      <div className="gov-row-top">
                        <span>
                          <strong>{v.title}</strong>
                          <span className="gov-muted"> · {decisionLabel}</span>
                        </span>
                        <span className={`gov-pill ${evalBadge.cls}`}>{evalBadge.label}</span>
                      </div>
                      {totalBallots > 0 && (
                        <div aria-hidden="true" className="gov-split-bar" style={{ height: 6 }}>
                          <div style={{ flex: v.votesFor, background: 'var(--pinhal)' }} />
                          <div style={{ flex: v.abstentions, background: 'var(--border-strong)' }} />
                          <div style={{ flex: v.votesAgainst, background: 'var(--perigo)' }} />
                        </div>
                      )}
                      <div className="gov-row-meta">
                        <span className="gov-pos">👍 {v.votesFor}</span>
                        {' · '}
                        <span className="gov-neg">👎 {v.votesAgainst}</span>
                        {' · '}
                        <span>⚪ {v.abstentions}</span>
                        {' · '}
                        <span>{v.turnoutPct}% participação</span>
                      </div>
                      {v.evaluation ? (
                        <div className="gov-row-meta">
                          {v.evaluation.summary}{' '}
                          <span className={`gov-num ${v.evaluation.approvalDelta >= 0 ? 'gov-pos' : 'gov-neg'}`}>
                            ({v.evaluation.approvalDelta >= 0 ? '+' : ''}{v.evaluation.approvalDelta} pts aprovação)
                          </span>
                        </div>
                      ) : v.topVoices[0] ? (
                        <div className="gov-row-quote">
                          «{v.topVoices[0].reason}» — {v.topVoices[0].residentName}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            )}
          </section>

          {/* Eleições & Moções de Censura */}
          <section className="gov-section">
            <div className="gov-section-head">
              <h3 className="gov-section-title">
                <Scale size={15} aria-hidden="true" /> Eleições & Moções de Censura
              </h3>
            </div>
            {elections.length === 0 ? (
              <p className="gov-empty">
                Ainda sem eleições registadas{gov.nextElectionYear ? ` — próximas previstas para 12 out ${gov.nextElectionYear}.` : '.'}
              </p>
            ) : (
              <div>
                {elections.slice(0, 5).map((e) => (
                  <div key={e.id} className="gov-row">
                    <div className="gov-row-top">
                      <strong>
                        {e.kind === 'mocao_censura'
                          ? 'Moção de Censura'
                          : e.kind === 'eleicao_antecipada'
                            ? `Eleições antecipadas (${e.year})`
                            : `Eleições (${e.year})`}
                      </strong>
                      <span className="gov-pill neutral">{e.turnoutPct}% participação</span>
                    </div>
                    <span className="gov-row-meta">{e.summary}</span>
                    {e.candidates.length > 0 && (
                      <div className="gov-row-meta">
                        {e.candidates.map((c) => `${c.name} (${PLATFORM_LABELS[c.platform].short}): ${c.votePct}%`).join(' · ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </Modal>
  )
}
