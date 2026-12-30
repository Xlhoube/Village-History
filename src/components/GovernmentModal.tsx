import {
  Building2,
  ClipboardList,
  Coins,
  Landmark,
  MessageSquareWarning,
  Scale,
  Trophy,
  Users,
  Vote,
  Wallet,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { eur } from '../format'
import { buildVillageAiContext, isAiEnabled, requestAiText } from '../engine/aiBrain'
import { Modal } from './Modal'
import { EconomicWheel } from './EconomicWheel'
import { getFinanceHealthReport } from '../engine/financeEngine'
import { getJuntaStrategicPlan } from '../engine/juntaEngine'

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
import { nextBusinessAvailable, villageVocationOf } from '../engine/evolution'
import { residentConcerns } from '../engine/problems'
import { ACHIEVEMENT_DEFS, ACHIEVEMENT_TIER_LABEL, type AchievementTier } from '../engine/achievements'
import type { WorldState } from '../types/simulation'
import { useI18n } from '../i18n'

type GovTab = 'pedidos' | 'contas' | 'assembleia' | 'marcos'
type RequestFilter = 'todos' | 'ativos' | 'historico'

interface GovernmentModalProps {
  world: WorldState
  onResolve: (approve: boolean, requestId?: string) => void
  onSetTaxRate?: (rate: number) => void
  onSetAutonomyMode?: (enabled: boolean) => void
  onClose: () => void
}

export function GovernmentModal({ world, onResolve, onSetTaxRate, onSetAutonomyMode, onClose }: GovernmentModalProps) {
  const { t } = useI18n()
  const giniLabel = (gini: number): string => (gini < 0.25 ? t('government.giniLow') : gini < 0.4 ? t('government.giniModerate') : t('government.giniHigh'))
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
      context: `Breve nota ou discurso (2 frases) na Junta de Freguesia de ${world.villageName} sobre este pedido, com a voz local da comunidade.`, // i18n-ignore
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
          ? [{ tick: 0, label: t('government.taxCollectedSoFar'), amount: gov.totalTaxCollected ?? 0 }]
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
  const vocation = villageVocationOf(world)
  const nextPriority = nextBusinessAvailable(world)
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
    por_aprovar: { label: t('government.statusPending'), cls: 'warn' },
    aguardar: { label: t('government.statusWaiting'), cls: 'neutral' },
    aprovado: { label: t('government.statusApproved'), cls: 'pos' },
    recusado: { label: t('government.statusRejected'), cls: 'neg' },
  } as const

  const findService = (type: string) => world.services.find((x) => x.type === type && !x.permanentlyClosed)
  const managerName = (type: string) => {
    const svc = findService(type)
    const owner = svc?.ownerId ? world.residents.find((r) => r.id === svc.ownerId) : null
    return svc ? (owner ? t('government.managerPrefix', { name: owner.firstName }) : t('government.noManager')) : t('government.notBuiltYet')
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
            {conn ? `${t('government.connectedClients', { count: conn.households + conn.buildings })}${conn.arrears > 0 ? t('government.arrearsSuffix', { amount: eur(conn.arrears) }) : ''}` : ''}
          </span>
        )}
        {svc && acc ? (
          <div className="gov-essential-ledger">
            <span className="gov-metric-tile-label">{t('services.currentAccountToday')}</span>
            {row(t('services.entries'), acc.revenue, 'gov-pos')}
            {row(t('services.expenses'), -acc.expenses, 'gov-neg')}
            {row(t('services.result'), acc.result, acc.result >= 0 ? 'gov-pos' : 'gov-neg')}
          </div>
        ) : (
          <span className="gov-row-meta">{t('government.notBuiltInVillage')}</span>
        )}
        <span className="gov-row-meta" style={{ marginTop: 2 }}>{footer}</span>
      </div>
    )
  }

  const tabs: { id: GovTab; label: string; icon: typeof ClipboardList; badge?: number | string; badgeKind?: 'default' | 'warm' | 'alert' }[] = [
    {
      id: 'pedidos',
      label: t('government.tabRequests'),
      icon: ClipboardList,
      badge: attentionCount > 0 ? attentionCount : undefined,
      badgeKind: card ? 'warm' : 'default',
    },
    {
      id: 'contas',
      label: t('government.tabAccounts'),
      icon: Wallet,
      badge: activeLoans.length > 0 ? activeLoans.length : undefined,
    },
    {
      id: 'assembleia',
      label: t('government.tabAssembly'),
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
    <Modal label={t('government.title')} className="gov-modal" onClose={onClose}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title gov-header-title">
            <span className="gov-header-icon" aria-hidden="true">
              <Landmark size={17} />
            </span>
            {t('government.title')}
          </h2>
          <div className="panel-subtitle">
            {t('government.subtitle', { village: world.villageName })}
            {president ? ` · ${presidentLabelOf(world)}: ${president.name}` : ''}
          </div>
        </div>
        <button type="button" className="zoom-btn modal-close-btn" aria-label={t('common.close')} onClick={onClose}>
          <X size={18} />
        </button>
      </div>

      {/* Resumo rápido sempre visível */}
      <div className="gov-kpi-grid" aria-label={t('government.summaryAria')}>
        <div className="gov-kpi">
          <span className="gov-kpi-label"><Coins size={13} aria-hidden="true" /> {t('government.kpiBudget')}</span>
          <span className="gov-kpi-value">{eur(gov.budget)}</span>
          <span className="gov-kpi-sub">{t('government.kpiTaxSub', { rate: Math.round(rate * 100), daily: eur(est.total) })}</span>
        </div>
        <div className="gov-kpi">
          <span className="gov-kpi-label"><Users size={13} aria-hidden="true" /> {t('government.kpiApproval')}</span>
          <span className={`gov-kpi-value ${approvalTextClass}`}>{approval}%</span>
          <div
            role="progressbar"
            aria-valuenow={approval}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={t('government.approvalAria')}
            className="gov-progress"
            style={{ marginTop: 2 }}
          >
            <div className="gov-progress-fill" style={{ width: `${approval}%`, background: approvalVar }} />
          </div>
          <span className="gov-kpi-sub">{president ? platformInfo.short : t('government.noPresident')}</span>
        </div>
        <div className="gov-kpi">
          <span className="gov-kpi-label"><ClipboardList size={13} aria-hidden="true" /> {t('government.kpiActiveRequests')}</span>
          <span className="gov-kpi-value">{attentionCount}</span>
          <span className="gov-kpi-sub">
            {concerns.length === 0 ? t('government.calmVillage') : concerns.length === 1 ? t('government.concernOne') : t('government.concernMany', { count: concerns.length })}
          </span>
        </div>
      </div>

      {/* Modo de governação */}
      <div className="gov-mode-strip">
        <div className="gov-mode-info">
          <div className="gov-mode-title">
            <span className={`gov-pill ${autonomyOn ? 'pos' : 'warn'}`}>
              {autonomyOn ? t('government.autonomyActive') : t('government.manualActive')}
            </span>
          </div>
          <span className="gov-mode-desc">
            {autonomyOn ? t('government.autonomyDesc') : t('government.manualDesc')}
          </span>
        </div>
        {onSetAutonomyMode && (
          <button
            type="button"
            className={autonomyOn ? 'btn' : 'btn primary'}
            onClick={() => onSetAutonomyMode(!autonomyOn)}
          >
            {autonomyOn ? t('government.switchToManual') : t('government.enableAutonomy')}
          </button>
        )}
      </div>

      {/* Navegação por 3 separadores */}
      <div
        className="gov-tabs"
        role="tablist"
        aria-label={t('government.tabsAria')}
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
          {(() => {
            const plan = getJuntaStrategicPlan(world)
            return (
              <section className="gov-section" style={{ marginBottom: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 4 }}>
                  <strong style={{ fontSize: '0.9rem' }}>🏛️ Plano Estratégico da Junta: {plan.overallScore}/100</strong>
                  <span className="gov-pill info">
                    {plan.readyToExpand ? 'Pronta para expandir' : 'Modo estabilização'}
                  </span>
                </div>
                {plan.topPriorities.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: '0.82rem' }}>
                    {plan.topPriorities.slice(0, 3).map((p) => (
                      <div key={p.id}>
                        {p.severity === 'alta' ? '🔴' : '🟡'} <strong>{p.title}:</strong> {p.detail}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontSize: '0.82rem' }}>✅ Sem prioridades críticas pendentes — aldeia em equilíbrio.</div>
                )}
              </section>
            )
          })()}
          {/* Pedido pendente em destaque no topo */}
          {card ? (
            <section className="gov-section gov-section--featured" aria-label={t('government.pendingAria')}>
              <div className="gov-section-head">
                <h3 className="gov-section-title">{card.title}</h3>
                <span className="gov-pill info">{t('government.deadlineDays', { days: daysLeft })}</span>
              </div>
              <div className="gov-row-meta">
                {t('government.requestedBy')}<strong>{card.requesterName ?? t('government.aResident')}</strong>
                {' · '}
                {card.kind === 'evento_inicial'
                  ? t('government.optionsCost', { costA: eur(card.budgetCost ?? 0), costB: eur(card.rejectBudgetCost ?? 0) })
                  : t('government.singleCost', { cost: eur(card.budgetCost ?? 0) })}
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
                    <span className="gov-pos"><strong>{card.publicOpinion.support}</strong> {t('government.opinionSupport')}</span>
                    {' · '}
                    <span><strong>{card.publicOpinion.undecided}</strong> {t('government.opinionUndecided')}</span>
                    {' · '}
                    <span className="gov-neg"><strong>{card.publicOpinion.oppose}</strong> {t('government.opinionOppose')}</span>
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
                  {t('government.insufficientBudget')}
                </div>
              )}
              {autonomyOn ? (
                <div className="gov-debate-note">
                  <Vote size={14} aria-hidden="true" />
                  {t('government.assemblyDebate', { hours: hoursToVote })}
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
                <h3 className="gov-section-title">{t('government.currentDecision')}</h3>
                <span className={`gov-pill ${activeRequestsCount > 0 ? 'warn' : 'neutral'}`}>
                  {activeRequestsCount > 0 ? t('government.inList', { count: activeRequestsCount }) : t('government.free')}
                </span>
              </div>
              <p className="gov-empty">
                {activeRequestsCount > 0
                  ? (activeRequestsCount === 1 ? t('government.noImmediateDecisionOne') : t('government.noImmediateDecisionMany', { count: activeRequestsCount }))
                  : t('government.noPendingRequests')}
              </p>
            </section>
          )}

          {/* Pedidos à Junta com filtros */}
          <section className="gov-section">
            <div className="gov-section-head">
              <h3 className="gov-section-title">
                <ClipboardList size={15} aria-hidden="true" /> {t('government.requestsHeading')}
              </h3>
              {requests.length > 0 && (
                <div className="gov-filter-row" role="group" aria-label={t('government.filterRequestsAria')}>
                  {([
                    { id: 'todos', label: t('government.filterAll', { count: requests.length }) },
                    { id: 'ativos', label: t('government.filterActive', { count: activeRequestsCount }) },
                    { id: 'historico', label: t('government.filterHistory', { count: requests.length - activeRequestsCount }) },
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
              <p className="gov-empty">{t('government.emptyRequests')}</p>
            ) : filteredRequests.length === 0 ? (
              <p className="gov-empty">{t('government.emptyFilterRequests')}</p>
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
                            aria-label={t('government.approveRequestAria', { title: r.title })}
                            onClick={() => onResolve(true, r.id)}
                          >
                            {r.kind === 'evento_inicial' && r.card ? r.card.approveLabel : t('government.approve')}
                            {r.cost > 0 ? ` (−${eur(r.cost)})` : ''}
                          </button>
                          <button
                            type="button"
                            className="btn"
                            disabled={blockedByOther || (r.kind === 'evento_inicial' && gov.budget < (r.card?.rejectBudgetCost ?? 0))}
                            aria-label={t('government.rejectRequestAria', { title: r.title })}
                            onClick={() => onResolve(false, r.id)}
                          >
                            {r.kind === 'evento_inicial' && r.card
                              ? `${r.card.rejectLabel} (−${eur(r.card.rejectBudgetCost ?? 0)})`
                              : t('government.reject')}
                          </button>
                          {blockedByOther ? (
                            <span className="gov-row-meta">{t('government.answerFeaturedFirst')}</span>
                          ) : noBudget ? (
                            <span className="gov-row-meta gov-neg">
                              {r.kind === 'evento_inicial' ? t('government.noBudgetOptionA') : t('government.noBudgetApprove')}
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

          {/* Preocupações dos habitantes */}
          <section className="gov-section">
            <div className="gov-section-head">
              <h3 className="gov-section-title">
                <MessageSquareWarning size={15} aria-hidden="true" /> {t('government.concernsHeading')}
              </h3>
              {concerns.length > 0 && (
                <span className="gov-pill warn">{concerns.length}</span>
              )}
            </div>
            <div className="gov-row" style={{ marginBottom: 8 }}>
              <div className="gov-row-top">
                <span><strong>{t('government.vocationLabel')}:</strong> {t(`government.vocation_${vocation}`)}</span>
                {nextPriority && (
                  <span className="gov-pill info">{t('government.nextPriorityLabel')}: {nextPriority.name}</span>
                )}
              </div>
            </div>
            {concerns.length === 0 ? (
              <p className="gov-empty">{t('government.noConcerns')}</p>
            ) : (
              <div>
                {concerns.map((c) => (
                  <div key={c.id} className="gov-row">
                    <div className="gov-row-top">
                      <strong>{c.title}</strong>
                      <span className={`gov-pill ${c.severity === 3 ? 'neg' : c.severity === 2 ? 'warn' : 'info'}`}>
                        {c.severity === 3 ? t('government.sevHigh') : c.severity === 2 ? t('government.sevMed') : t('government.sevLow')}
                      </span>
                    </div>
                    <span className="gov-row-meta">{c.detail}</span>
                  </div>
                ))}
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
              <h3 className="gov-balance-total">{t('government.juntaAccount')}<span className="gov-num">{eur(gov.budget)}</span></h3>
              <span className="gov-balance-flows">
                <span className="gov-pos gov-num">{t('government.inflows', { amount: eur(entradas) })}</span>
                <span className="gov-neg gov-num">{t('government.outflows', { amount: eur(saidas) })}</span>
              </span>
            </div>
            <div className="gov-subsidy-box">
              <strong>{t('government.subsidyTitle')}</strong>{' '}
              <span className="gov-num">{t('government.subsidyDaily', { amount: eur(legislativeSubsidyDaily(population)) })}</span>{t('government.subsidyBaseNote')}
              {(gov.legislativeSubsidy?.foundingGrant ?? 0) > 0
                ? t('government.subsidyFounding', { amount: eur(gov.legislativeSubsidy!.foundingGrant) })
                : ''}
              {t('government.subsidyTotal')}<span className="gov-num">{eur(gov.legislativeSubsidy?.totalReceived ?? 0)}</span>
              {(gov.legislativeSubsidy?.objectiveBonus ?? 0) > 0
                ? t('government.subsidyBonus', { amount: eur(gov.legislativeSubsidy!.objectiveBonus!) })
                : ''}
              <br />
              <strong>🏆 Marcos:</strong>{' '}
              <span className="gov-num gov-pos">
                +{eur(ledger.filter((l) => l.label.startsWith('Governo Central — Marco:')).reduce((a, l) => a + l.amount, 0))}
              </span>
              {' · '}
              <strong>🎰 Lotaria (cofres):</strong>{' '}
              <span className="gov-num gov-pos">+{eur(world.lottery?.totalCouncilNet ?? 0)}</span>
            </div>
            {(() => {
              const fin = getFinanceHealthReport(world)
              const statusLabel = fin.juntaStatus === 'saudavel' ? 'Saudável' : fin.juntaStatus === 'atencao' ? 'Atenção' : 'Crítico'
              return (
                <div className="gov-subsidy-box" style={{ marginTop: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginBottom: 4 }}>
                    <strong>💰 Saúde Económica e Fiscal: {fin.healthScore}/100 ({statusLabel})</strong>
                    <span className="gov-num">
                      Massa monetária: {eur(fin.totalMoneySupply)} · Reserva mín.: {eur(fin.safetyReserve)}
                    </span>
                  </div>
                  {fin.alerts.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: '0.82rem' }}>
                      {fin.alerts.map((a) => (
                        <div key={a.id}>{a.severity === 'alta' ? '⚠️' : 'ℹ️'} {a.message}</div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: '0.82rem' }}>✅ Cofres acima da reserva de segurança e negócios estáveis.</div>
                  )}
                </div>
              )
            })()}
            {ledger.length === 0 ? (
              <p className="gov-empty">{t('government.emptyLedger')}</p>
            ) : (
              <div>
                {ledger.slice(0, 15).map((l, i) => (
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
                <Scale size={15} aria-hidden="true" /> {t('government.localTaxHeading')}<span className="gov-num">{Math.round(rate * 100)}%</span>
              </h3>
              <span className="gov-row-meta gov-num">{t('government.dailyCollection', { amount: eur(est.total) })}</span>
            </div>
            {autonomyOn ? (
              <p className="gov-section-note">{t('government.taxAutonomyNote')}</p>
            ) : (
              <>
                <div className="gov-tax-group" role="group" aria-label={t('government.taxRateAria')}>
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
                      {t('government.confirmTaxPrefix')}<strong>{Math.round(pendingRate * 100)}%</strong>{t('government.confirmTaxMid')}
                      <strong className="gov-num">{t('government.subsidyDaily', { amount: eur(estimateLocalTaxes(world, pendingRate).total) })}</strong>.
                    </span>
                    <div className="gov-actions">
                      <button
                        type="button"
                        className="btn primary"
                        onClick={() => { onSetTaxRate?.(pendingRate); setPendingRate(null) }}
                      >
                        {t('government.confirmTaxBtn', { rate: Math.round(pendingRate * 100) })}
                      </button>
                      <button type="button" className="btn" onClick={() => setPendingRate(null)}>
                        {t('common.cancel')}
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
                <Building2 size={15} aria-hidden="true" /> {t('government.essentialsHeading')}
              </h3>
            </div>
            <div className="gov-essential-rules">
              <span className="gov-pill info">{t('government.essentialsRuleUtilities')}</span>
              <span className="gov-pill pos">{t('government.essentialsRulePublic')}</span>
            </div>
            <div className="gov-essential-grid">
              {essentialCard('💧', t('government.essentialWater'), 'agua',
                t('government.utilityTariffLine', { home: eur(UTILITY_DAILY_TARIFF.agua), building: eur(UTILITY_BUILDING_DAILY_TARIFF.agua) }),
                t('government.utilityProfitShare', { pct: Math.round(UTILITY_PROFIT_SHARE_RATE * 100) }))}
              {essentialCard('⚡', t('government.essentialPower'), 'luz',
                t('government.utilityTariffLine', { home: eur(UTILITY_DAILY_TARIFF.luz), building: eur(UTILITY_BUILDING_DAILY_TARIFF.luz) }),
                t('government.utilityProfitShare', { pct: Math.round(UTILITY_PROFIT_SHARE_RATE * 100) }))}
              {essentialCard('✚', t('government.essentialHealth'), 'centro_saude',
                t('government.healthFreeLine', { amount: eur(PUBLIC_DAILY_FUNDING.srv_saude) }),
                t('government.healthFooter'))}
            </div>
            <p className="gov-section-note">
              {t('government.educationNote', { amount: eur(PUBLIC_DAILY_FUNDING.srv_escola) })}
            </p>
          </section>

          {/* Roda Económica */}
          <section className="gov-section">
            <div className="gov-section-head">
              <h3 className="gov-section-title">
                <Scale size={15} aria-hidden="true" /> Roda Económica
              </h3>
            </div>
            <EconomicWheel world={world} />
          </section>

          {/* Empréstimos a negócios */}
          <section className="gov-section">
            <div className="gov-section-head">
              <h3 className="gov-section-title">
                <Coins size={15} aria-hidden="true" /> {t('government.loansHeading')}
              </h3>
              {activeLoans.length > 0 && <span className="gov-pill info">{t('government.loansActive', { count: activeLoans.length })}</span>}
            </div>
            <p className="gov-section-note">{t('government.loansNote')}</p>
            {activeLoans.length === 0 ? (
              <p className="gov-empty">{t('government.noLoans')}</p>
            ) : (
              <div>
                {activeLoans.slice(0, 8).map((l) => (
                  <div key={l.id} className="gov-ledger-row">
                    <span>
                      <strong>{l.serviceName}</strong>
                      <span className="gov-muted">{t('government.loanInstallment', { amount: eur(l.dailyPayment ?? l.monthlyPayment / 30) })}</span>
                      {l.missedPayments > 0 ? (
                        <span className="gov-neg">
                          {t('government.loanMissed', { count: l.missedPayments })}{l.status === 'incumprimento' ? t('government.loanDefault') : ''}
                        </span>
                      ) : null}
                    </span>
                    <strong className="gov-num">{t('government.loanOwes', { amount: eur(l.outstanding), total: eur(l.principal) })}</strong>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Lotaria da Aldeia */}
          <section className="gov-section">
            <div className="gov-section-head">
              <h3 className="gov-section-title">🎰 Lotaria da Aldeia</h3>
              <span className="gov-pill positive">
                Jackpot: {eur(world.lottery?.jackpot ?? 0)}
              </span>
            </div>
            <p className="gov-row-meta" style={{ margin: '2px 0 8px' }}>
              Participação voluntária (2€/bilhete). 45% reverte sempre para os cofres da Junta e 55% alimenta o jackpot; quando ninguém acerta no sorteio de domingo, o prémio acumula.
            </p>
            <div className="gov-list">
              <div className="gov-row">
                <div className="gov-row-top">
                  <span>Bilhetes esta semana</span>
                  <strong className="gov-num">
                    {world.lottery?.currentTickets.length ?? 0} ({eur((world.lottery?.currentTickets.length ?? 0) * 2)})
                  </strong>
                </div>
              </div>
              <div className="gov-row">
                <div className="gov-row-top">
                  <span>Entradas (receita de bilhetes)</span>
                  <strong className="gov-num gov-pos">+{eur(world.lottery?.totalRevenue ?? 0)}</strong>
                </div>
              </div>
              <div className="gov-row">
                <div className="gov-row-top">
                  <span>Saídas (prémios pagos)</span>
                  <strong className="gov-num gov-neg">−{eur(world.lottery?.totalPrizesPaid ?? 0)}</strong>
                </div>
              </div>
              <div className="gov-row">
                <div className="gov-row-top">
                  <span>Saldo líquido (cofres da Junta)</span>
                  <strong className="gov-num gov-pos">+{eur(world.lottery?.totalCouncilNet ?? 0)}</strong>
                </div>
              </div>
              {(world.lottery?.history ?? []).slice(0, 5).map((d) => (
                <div key={d.drawNumber} className="gov-row">
                  <div className="gov-row-top">
                    <span>
                      Sorteio #{d.drawNumber} ({String(d.day).padStart(2, '0')}/{String(d.month).padStart(2, '0')}/{d.year}) · [{d.drawnNumbers.join(' - ')}]
                    </span>
                    <span className={`gov-pill ${d.winnerName ? 'positive' : 'neutral'}`}>
                      {d.winnerName ? `🏆 ${d.winnerName}` : `Acumulou (${eur(d.jackpotAfter)})`}
                    </span>
                  </div>
                  <div className="gov-row-meta" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <span className="gov-pos gov-num">Entrada: +{eur(d.revenue)} ({d.ticketsSold} bilhetes)</span>
                    <span className={d.prizePaid > 0 ? 'gov-neg gov-num' : 'gov-num'}>
                      Saída: {d.prizePaid > 0 ? `−${eur(d.prizePaid)}` : eur(0)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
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
                {president ? `${presidentLabelOf(world)}: ${president.name}` : t('government.juntaNoPresident')}
              </h3>
              {gov.nextElectionYear ? (
                <span className="gov-pill info">{t('government.nextElections', { year: gov.nextElectionYear })}</span>
              ) : null}
            </div>
            <p className="gov-section-note">
              <strong>{platformInfo.name}:</strong> {platformInfo.description}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div className="gov-row-top" style={{ alignItems: 'center' }}>
                <span className="gov-row-meta">{t('government.kpiApproval')}</span>
                <strong className={`gov-num ${approvalTextClass}`}>{approval}%</strong>
              </div>
              <div className="gov-progress" aria-hidden="true">
                <div className="gov-progress-fill" style={{ width: `${approval}%`, background: approvalVar }} />
              </div>
            </div>
            <div className="gov-metrics-3">
              <div className="gov-metric-tile">
                <span className="gov-metric-tile-label">{t('government.successes')}</span>
                <span className="gov-metric-tile-value gov-pos">{gov.presidentGoodDecisions ?? 0}</span>
              </div>
              <div className="gov-metric-tile">
                <span className="gov-metric-tile-label">{t('government.failures')}</span>
                <span className="gov-metric-tile-value gov-neg">{gov.presidentBadDecisions ?? 0}</span>
              </div>
              <div className="gov-metric-tile">
                <span className="gov-metric-tile-label">{t('government.inequalityGini')}</span>
                <span className="gov-metric-tile-value">
                  {gini.toFixed(2).replace('.', ',')}
                  <span className="gov-row-meta" style={{ marginLeft: 5, fontWeight: 500 }}>({giniLabel(gini)})</span>
                </span>
              </div>
            </div>
            {censureRisk && (
              <div className="gov-alert">{t('government.censureRisk')}</div>
            )}
            <p className="gov-section-note">
              {autonomyOn ? t('government.assemblyAutonomyNote') : t('government.assemblyManualNote')}
            </p>
          </section>

          {/* Votações & Avaliações da Aldeia */}
          <section className="gov-section">
            <div className="gov-section-head">
              <h3 className="gov-section-title">
                <Vote size={15} aria-hidden="true" /> {t('government.votesHeading')}
              </h3>
              {votes.length > 0 && <span className="gov-pill neutral">{votes.length}</span>}
            </div>
            {votes.length === 0 ? (
              <p className="gov-empty">{t('government.emptyVotes')}</p>
            ) : (
              <div>
                {votes.slice(0, 6).map((v) => {
                  const decisionLabel =
                    v.decision === 'opcao_a'
                      ? t('government.decisionOptionA')
                      : v.decision === 'opcao_b'
                        ? t('government.decisionOptionB')
                        : v.decision === 'aprovado'
                          ? t('government.statusApproved')
                          : t('government.statusRejected')
                  const evalBadge = !v.evaluation
                    ? { label: t('government.evalPending'), cls: 'neutral' }
                    : v.evaluation.verdict === 'sucesso'
                      ? { label: t('government.evalSuccess'), cls: 'pos' }
                      : v.evaluation.verdict === 'falha'
                        ? { label: t('government.evalFailure'), cls: 'neg' }
                        : { label: t('government.evalMixed'), cls: 'warn' }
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
                        <span>{t('government.turnout', { pct: v.turnoutPct })}</span>
                      </div>
                      {v.evaluation ? (
                        <div className="gov-row-meta">
                          {v.evaluation.summary}{' '}
                          <span className={`gov-num ${v.evaluation.approvalDelta >= 0 ? 'gov-pos' : 'gov-neg'}`}>
                            {t('government.approvalDelta', { delta: `${v.evaluation.approvalDelta >= 0 ? '+' : ''}${v.evaluation.approvalDelta}` })}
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
                <Scale size={15} aria-hidden="true" /> {t('government.electionsHeading')}
              </h3>
            </div>
            {elections.length === 0 ? (
              <p className="gov-empty">
                {gov.nextElectionYear ? t('government.noElectionsNext', { year: gov.nextElectionYear }) : t('government.noElections')}
              </p>
            ) : (
              <div>
                {elections.slice(0, 5).map((e) => (
                  <div key={e.id} className="gov-row">
                    <div className="gov-row-top">
                      <strong>
                        {e.kind === 'mocao_censura'
                          ? t('government.motionOfCensure')
                          : e.kind === 'eleicao_antecipada'
                            ? t('government.earlyElections', { year: e.year })
                            : t('government.regularElections', { year: e.year })}
                      </strong>
                      <span className="gov-pill neutral">{t('government.turnout', { pct: e.turnoutPct })}</span>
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

      {activeTab === 'marcos' && (() => {
        const unlockedIds = new Set((world.achievements ?? []).map((a) => a.id))
        const earnedTotal = ACHIEVEMENT_DEFS.filter((d) => unlockedIds.has(d.id)).reduce((s, d) => s + d.reward, 0)
        const remainingTotal = ACHIEVEMENT_DEFS.filter((d) => !unlockedIds.has(d.id)).reduce((s, d) => s + d.reward, 0)
        const tiers: AchievementTier[] = [1, 2, 3, 4]
        return (
          <div
            id="gov-panel-marcos"
            role="tabpanel"
            aria-labelledby="gov-tab-marcos"
            className="gov-stack"
          >
            <section className="gov-section">
              <div className="gov-section-head">
                <span className="gov-section-title">
                  <Trophy size={15} /> Marcos da Aldeia ({unlockedIds.size}/{ACHIEVEMENT_DEFS.length})
                </span>
                <span className="gov-pill positive">+{eur(earnedTotal)} recebidos</span>
              </div>
              <p className="gov-row-meta" style={{ margin: '4px 0 0' }}>
                Cada marco conquistado desbloqueia um prémio do Governo Central para o orçamento da Junta. Ainda há <strong>+{eur(remainingTotal)}</strong> por conquistar nos próximos tiers.
              </p>
            </section>

            {tiers.map((tier) => {
              const defs = ACHIEVEMENT_DEFS.filter((d) => d.tier === tier)
              const tierDone = defs.filter((d) => unlockedIds.has(d.id)).length
              return (
                <section key={tier} className="gov-section">
                  <div className="gov-section-head">
                    <span className="gov-section-title">{ACHIEVEMENT_TIER_LABEL[tier]}</span>
                    <span className="gov-pill neutral">{tierDone}/{defs.length}</span>
                  </div>
                  <div className="gov-list">
                    {defs.map((def) => {
                      const unlocked = unlockedIds.has(def.id)
                      const [current, target] = def.progress(world)
                      const pct = Math.min(100, Math.round((Math.min(current, target) / Math.max(1, target)) * 100))
                      const shown = target >= 1000 ? `${eur(Math.floor(current))} / ${eur(target)}` : `${Math.min(current, target)} / ${target}`
                      return (
                        <div key={def.id} className="gov-row" style={{ opacity: unlocked ? 1 : 0.85 }}>
                          <div className="gov-row-top">
                            <strong>{unlocked ? '🏆' : '🔒'} {def.title}</strong>
                            <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                              <span className={`gov-pill ${unlocked ? 'positive' : 'neutral'}`}>+{def.reward}€</span>
                              <span className={`gov-pill ${unlocked ? 'positive' : 'neutral'}`}>
                                {unlocked ? 'Conquistado' : shown}
                              </span>
                            </span>
                          </div>
                          <span className="gov-row-meta">{def.description}</span>
                          {!unlocked && (
                            <div style={{ height: 5, borderRadius: 99, background: 'var(--border)', overflow: 'hidden', marginTop: 4 }}>
                              <div style={{ width: `${pct}%`, height: '100%', background: 'var(--accent)', borderRadius: 99 }} />
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </section>
              )
            })}
          </div>
        )
      })()}
    </Modal>
  )
}
