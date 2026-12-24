import { Landmark, X } from 'lucide-react'
import { useState } from 'react'
import { eur } from '../format'
import { Modal } from './Modal'
import { ensureGovernment, estimateLocalTaxes, juntaPresident, legislativeSubsidyDaily, presidentLabelOf, serviceDailyAccount, utilityConnections, PUBLIC_DAILY_FUNDING, UTILITY_DAILY_TARIFF, UTILITY_BUILDING_DAILY_TARIFF, UTILITY_PROFIT_SHARE_RATE } from '../engine/government'
import { residentConcerns } from '../engine/problems'
import type { WorldState } from '../types/simulation'

interface GovernmentModalProps {
  world: WorldState
  onResolve: (approve: boolean, requestId?: string) => void
  onSetTaxRate?: (rate: number) => void
  onClose: () => void
}

/** Governo Local simples: preocupações dos habitantes, saldo,
 *  entradas e saídas de dinheiro, pedido pendente e imposto. */
export function GovernmentModal({ world, onResolve, onSetTaxRate, onClose }: GovernmentModalProps) {
  const gov = ensureGovernment(world)
  const president = juntaPresident(world)
  const card = world.pendingDecision
  const [pendingRate, setPendingRate] = useState<number | null>(null)
  const daysLeft = card ? Math.max(0, Math.ceil((card.expiresTick - world.clock.totalTicks) / 24)) : 0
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
  const concerns = residentConcerns(world)
  const requests = [...(gov.requests ?? [])].sort((a, b) => {
    const rank = { por_aprovar: 0, aguardar: 1, aprovado: 2, recusado: 3 } as const
    return rank[a.status] - rank[b.status] || b.updatedTick - a.updatedTick
  })
  const statusBadge = {
    por_aprovar: { label: '🟡 Por aprovar', color: '#975a16' },
    aguardar: { label: '⏳ A aguardar', color: '#4a5568' },
    aprovado: { label: '🟢 Aprovado', color: '#2f855a' },
    recusado: { label: '🔴 Recusado', color: '#c53030' },
  } as const
  const findService = (type: string) => world.services.find((x) => x.type === type && !x.permanentlyClosed)
  const managerName = (type: string) => {
    const svc = findService(type)
    const owner = svc?.ownerId ? world.residents.find((r) => r.id === svc.ownerId) : null
    return svc ? (owner ? `gere ${owner.firstName}` : 'sem gestor') : 'ainda não existe'
  }
  // Cartão curto de um serviço essencial: quem paga + conta corrente do mês.
  const essentialCard = (icon: string, title: string, type: string, payerLine: string, footer: string) => {
    const svc = findService(type)
    const acc = svc ? serviceDailyAccount(svc) : null
    const conn = svc && (type === 'agua' || type === 'luz') ? utilityConnections(world, svc) : null
    const row = (label: string, value: number, color?: string) => (
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
        <strong style={{ color, whiteSpace: 'nowrap' }}>{value > 0 ? '+' : value < 0 ? '−' : ''}{eur(Math.abs(value))}</strong>
      </div>
    )
    return (
      <div key={type} style={{ border: '1px solid var(--border, #e2e8f0)', borderRadius: 10, padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 3 }}>
        <strong>{icon} {title}</strong>
        <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>{payerLine}</span>
        <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
          {managerName(type)}{conn ? ` · ${conn.households + conn.buildings} clientes ligados${conn.arrears > 0 ? ` · ${eur(conn.arrears)} em atraso` : ''}` : ''}
        </span>
        {svc && acc ? (
          <div style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>Conta corrente — hoje</span>
            {row('Entradas', acc.revenue, '#2f855a')}
            {row('Despesas', -acc.expenses, '#c53030')}
            {row('Resultado', acc.result, acc.result >= 0 ? '#2f855a' : '#c53030')}
          </div>
        ) : (
          <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Ainda não existe na aldeia.</span>
        )}
        <span style={{ color: 'var(--text-secondary)', fontSize: '0.76rem', marginTop: 2 }}>{footer}</span>
      </div>
    )
  }

  return (
    <Modal label="Governo Local" onClose={onClose}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Landmark size={18} color="#2f6f4e" /> Governo Local
          </h2>
          <div className="panel-subtitle">
            Junta de {world.villageName}
            {president ? ` · ${presidentLabelOf(world)}: ${president.name}` : ''}
          </div>
        </div>
        <button type="button" className="zoom-btn" aria-label="Fechar" onClick={onClose}>
          <X size={15} />
        </button>
      </div>

      {/* Preocupações dos habitantes: lista curta e direta */}
      <div className="list-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6, marginBottom: 10 }}>
        <strong style={{ fontSize: '0.95rem' }}>💬 Preocupações dos habitantes</strong>
        {concerns.length === 0 ? (
          <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            Sem preocupações de momento — os habitantes estão tranquilos.
          </div>
        ) : (
          concerns.map((c) => (
            <div key={c.id} style={{ display: 'flex', gap: 8, fontSize: '0.84rem' }}>
              <span aria-hidden="true">{c.severity === 3 ? '🔴' : c.severity === 2 ? '🟠' : '🟡'}</span>
              <span>
                <strong>{c.title}.</strong>{' '}
                <span style={{ color: 'var(--text-secondary)' }}>{c.detail}</span>
              </span>
            </div>
          ))
        )}
      </div>

      {/* Lista de pedidos: nenhum se perde, cada um com o seu estado */}
      <div className="list-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6, marginBottom: 10 }}>
        <strong style={{ fontSize: '0.95rem' }}>📋 Pedidos à Junta</strong>
        {requests.length === 0 ? (
          <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            Ainda sem pedidos. Quando um habitante pedir alguma coisa, aparece aqui.
          </div>
        ) : (
          requests.slice(0, 12).map((r) => {
            const actionable = r.status === 'por_aprovar' || r.status === 'aguardar'
            const blockedByOther = actionable && !!card && card.id !== r.id
            const noBudget = actionable && gov.budget < r.cost
            return (
            <div key={r.id} style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.84rem', padding: '4px 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                <span>
                  <strong>{r.title}</strong>
                  {r.requesterName ? <span style={{ color: 'var(--text-secondary)' }}> · {r.requesterName}</span> : null}
                  {r.cost > 0 ? <span style={{ color: 'var(--text-secondary)' }}> · {eur(r.cost)}</span> : null}
                  {r.note ? <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>{r.note}</div> : null}
                </span>
                <strong style={{ color: statusBadge[r.status].color, whiteSpace: 'nowrap' }}>{statusBadge[r.status].label}</strong>
              </div>
              {actionable && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={blockedByOther || noBudget}
                    aria-label={`Aprovar pedido: ${r.title}`}
                    onClick={() => onResolve(true, r.id)}
                  >
                    {r.kind === 'evento_inicial' && r.card ? r.card.approveLabel : 'Aprovar'}{r.cost > 0 ? ` (−${eur(r.cost)})` : ''}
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
                    <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>Responde primeiro ao pedido atual, abaixo.</span>
                  ) : noBudget ? (
                    <span style={{ fontSize: '0.76rem', color: 'var(--terracota)' }}>Saldo insuficiente para {r.kind === 'evento_inicial' ? 'a opção A' : 'aprovar'} agora — podes {r.kind === 'evento_inicial' ? 'escolher a opção B' : 'recusar'} ou esperar.</span>
                  ) : null}
                </div>
              )}
            </div>
            )
          })
        )}
      </div>

      {/* Saldo + entradas/saídas */}
      <div className="list-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6, marginBottom: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
          <strong style={{ fontSize: '1.05rem' }}>Conta corrente da Junta · Saldo da Junta: {eur(gov.budget)}</strong>
          <span style={{ fontSize: '0.82rem' }}>
            <span style={{ color: '#2f855a' }}>▲ Entradas {eur(entradas)}</span>
            {' · '}
            <span style={{ color: '#c53030' }}>▼ Saídas {eur(saidas)}</span>
          </span>
        </div>
        <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
          🏛️ Subsídio legislativo do Governo: {eur(legislativeSubsidyDaily(world.residents.filter((r) => r.alive && !r.emigrated).length))}/dia
          {' '}(base + por habitante)
          {(gov.legislativeSubsidy?.foundingGrant ?? 0) > 0
            ? ` · instalação da fundação: ${eur(gov.legislativeSubsidy!.foundingGrant)}`
            : ''}
          {' '}· total recebido: {eur(gov.legislativeSubsidy?.totalReceived ?? 0)}
          {(gov.legislativeSubsidy?.objectiveBonus ?? 0) > 0
            ? ` (inclui prémio do objetivo inicial: ${eur(gov.legislativeSubsidy!.objectiveBonus!)})`
            : ''}
        </div>
        {ledger.length === 0 ? (
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            Ainda sem movimentos. A dotação, o subsídio legislativo e o imposto entram todos os dias; os pedidos aprovados saem daqui.
          </div>
        ) : (
          <div>
            {ledger.slice(0, 8).map((l, i) => (
              <div
                key={i}
                style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: '0.82rem', padding: '3px 0' }}
              >
                <span>{l.label}</span>
                <strong style={{ color: l.amount > 0 ? '#2f855a' : '#c53030', whiteSpace: 'nowrap' }}>
                  {l.amount > 0 ? '+' : '−'}{eur(Math.abs(l.amount))}
                </strong>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Empréstimos a negócios: reembolso diário, essenciais a fundo perdido */}
      <div className="list-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4, marginBottom: 10, fontSize: '0.84rem' }}>
        <strong>🏦 Empréstimos a negócios</strong>
        <span style={{ color: 'var(--text-secondary)' }}>
          Construir ou salvar um negócio já não é subsídio: a Junta empresta sem juros e o negócio reembolsa todos os dias. Subsídio a fundo perdido é só para serviços essenciais (água, luz, saúde, educação).
        </span>
        {(gov.loans ?? []).filter((l) => l.status !== 'liquidado').length === 0 ? (
          <span style={{ color: 'var(--text-secondary)' }}>Sem empréstimos por liquidar.</span>
        ) : (
          (gov.loans ?? []).filter((l) => l.status !== 'liquidado').slice(0, 8).map((l) => (
            <div key={l.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
              <span>
                <strong>{l.serviceName}</strong>
                <span style={{ color: 'var(--text-secondary)' }}> · prestação {eur(l.dailyPayment ?? l.monthlyPayment / 30)}/dia</span>
                {l.missedPayments > 0 ? <span style={{ color: '#c53030' }}> · {l.missedPayments} dias em falta{l.status === 'incumprimento' ? ' — incumprimento grave' : ''}</span> : null}
              </span>
              <strong style={{ whiteSpace: 'nowrap' }}>deve {eur(l.outstanding)}</strong>
            </div>
          ))
        )}
      </div>

      {/* Serviços essenciais: um cartão curto por serviço, com a conta corrente do mês */}
      <div className="list-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8, marginBottom: 10, fontSize: '0.84rem' }}>
        <strong>💧⚡ Água e luz: pagas por casa e por edifício</strong>
        <strong>✚🎒 Saúde e educação: grátis</strong>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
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
        <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
          Educação igual à saúde: grátis, Junta paga {eur(PUBLIC_DAILY_FUNDING.srv_escola)}/dia dos impostos.
        </span>
      </div>

      {/* Pedido pendente */}
      {card ? (
        <div className="list-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8, marginBottom: 10 }}>
          <div>
            <strong>🏛️ {card.title}</strong>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              Pedido de {card.requesterName ?? 'um habitante'} · {card.kind === 'evento_inicial'
                ? `Opção A: ${eur(card.budgetCost ?? 0)} · Opção B: ${eur(card.rejectBudgetCost ?? 0)}`
                : `Custo: ${eur(card.budgetCost ?? 0)}`} · Prazo: {daysLeft} dia(s)
            </div>
            <p style={{ fontSize: '0.84rem', margin: '6px 0' }}>{card.body}</p>
            {card.facts && card.facts.length > 0 && (
              <ul style={{ fontSize: '0.8rem', margin: '4px 0', paddingLeft: 18 }}>
                {card.facts.map((f, i) => <li key={i}>{f}</li>)}
              </ul>
            )}
            {card.publicOpinion && (
              <div style={{ fontSize: '0.8rem' }}>
                🗳️ {card.publicOpinion.support} apoiam · {card.publicOpinion.oppose} opõem-se · {card.publicOpinion.undecided} indecisos
                <div aria-hidden="true" style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', margin: '6px 0' }}>
                  <div style={{ flex: card.publicOpinion.support, background: '#2f855a' }} />
                  <div style={{ flex: card.publicOpinion.undecided, background: '#a0aec0' }} />
                  <div style={{ flex: card.publicOpinion.oppose, background: '#c53030' }} />
                </div>
              </div>
            )}
            {gov.budget < (card.budgetCost ?? 0) && (
              <div style={{ fontSize: '0.78rem', color: 'var(--terracota)' }}>
                Saldo insuficiente para aprovar agora.
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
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
        </div>
      ) : (
        <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: 0 }}>
          Sem pedidos pendentes.
        </p>
      )}

      {/* Imposto: uma linha + taxa */}
      <div className="list-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
        <div style={{ fontSize: '0.84rem' }}>
          <strong>🧾 Imposto local: {Math.round(rate * 100)}%</strong>
          <span style={{ color: 'var(--text-secondary)' }}> · cobrança diária ≈ {eur(est.total)}/dia</span>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} role="group" aria-label="Taxa de imposto local">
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
          <div role="alert" style={{ fontSize: '0.82rem' }}>
            Mudar para <strong>{Math.round(pendingRate * 100)}%</strong>? Cobrança diária ≈ {eur(estimateLocalTaxes(world, pendingRate).total)}/dia.
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button type="button" className="btn primary" onClick={() => { onSetTaxRate?.(pendingRate); setPendingRate(null) }}>Confirmar {Math.round(pendingRate*100)}%</button>
              <button type="button" className="btn" onClick={() => setPendingRate(null)}>Cancelar</button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
