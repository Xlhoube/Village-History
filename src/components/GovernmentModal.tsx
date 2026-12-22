import { Landmark, X } from 'lucide-react'
import { useState } from 'react'
import { eur } from '../format'
import { Modal } from './Modal'
import { PRESIDENT_LABEL, TAX_RESIDENT_ALLOWANCE, TAX_SERVICE_ALLOWANCE, estimateLocalTaxes, ensureGovernment, juntaPresident, presidentLabelOf } from '../engine/government'
import type { WorldState } from '../types/simulation'
import { detectVillageProblems } from '../engine/problems'
import { demonymOf } from '../engine/biomes'
import { lodgingCapacity, lodgingOccupied } from '../engine/lodging'

interface GovernmentModalProps {
  world: WorldState
  onResolve: (approve: boolean) => void
  onSetTaxRate?: (rate: number) => void
  onClose: () => void
}

export function GovernmentModal({ world, onResolve, onSetTaxRate, onClose }: GovernmentModalProps) {
  const gov = ensureGovernment(world)
  const president = juntaPresident(world)
  const card = world.pendingDecision
  const [pendingRate, setPendingRate] = useState<number | null>(null)
  const daysLeft = card ? Math.max(0, Math.ceil((card.expiresTick - world.clock.totalTicks) / 24)) : 0

  return (
    <Modal label="Governo Local" onClose={onClose}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Landmark size={18} color="#2f6f4e" /> Governo Local
          </h2>
          <div className="panel-subtitle">
            Junta de Freguesia de {world.villageName} · terra dos {demonymOf(world)}
            {president ? ` · ${presidentLabelOf(world)}: ${president.name}${presidentLabelOf(world) !== PRESIDENT_LABEL && gov.nextElectionYear ? ` (eleições a 12 de outubro de ${gov.nextElectionYear})` : ''}` : ''}
          </div>
        </div>
        <button type="button" className="zoom-btn" aria-label="Fechar" onClick={onClose}>
          <X size={15} />
        </button>
      </div>

      <div className="list-item" style={{ alignItems: 'center', marginBottom: 10 }}>
        <div>
          <strong>Orçamento da Junta: {eur(gov.budget)}</strong>
          <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
            Dotação base de {eur(gov.monthlyGrant)} + 5€ por habitante, mais o imposto local. Aprovadas: {gov.totalApproved} ·
            Recusadas: {gov.totalRejected} · Expiradas: {gov.totalExpired}
          </div>
        </div>
      </div>

      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: 0 }}>
        O teu papel: és a Junta de Freguesia. Os {demonymOf(world)} apresentam pedidos — uma casa nova, um serviço, obras, um subsídio —
        e tu deliberas: aprovar custa orçamento, recusar é grátis mas desanima quem pediu,
        e cada pedido tem prazo. Nada de magia: as decisões dos habitantes continuam a ser deles.
      </p>

      {(() => {
        const rate = gov.taxRate ?? 0.08
        const est = estimateLocalTaxes(world)
        const last = gov.lastTaxReport
        return (
          <div className="list-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8, marginBottom: 10 }}>
            <div>
              <strong>🧾 Imposto local: {Math.round(rate * 100)}%</strong>
              <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                Cobrado uma vez por mês sobre o excedente acima de {eur(TAX_RESIDENT_ALLOWANCE)} (habitantes) e {eur(TAX_SERVICE_ALLOWANCE)} (serviços),
                com tetos por contribuinte. Isentos: crianças, reformados, baixos rendimentos, escola, centro de saúde e igreja.
                Satisfação fiscal: {gov.taxSatisfaction ?? '—'}% · Total cobrado: {eur(gov.totalTaxCollected ?? 0)}
              </div>
              <div style={{ fontSize: '0.78rem', marginTop: 4 }}>
                Próxima cobrança estimada: <strong>{eur(est.total)}</strong> ({eur(est.residentTax)} de {est.taxpayers} habitantes + {eur(est.serviceTax)} de {est.servicesTaxed} serviços · {est.exempt} isentos{est.cappedByBudget ? ' · limitado pelo teto do orçamento' : ''})
              </div>
              {last && (
                <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                  Última cobrança ({last.monthKey}): {eur(last.total)} a {Math.round(last.rate * 100)}% — orçamento ficou em {eur(last.budgetAfter)}.
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} role="group" aria-label="Taxa de imposto local">
              {[0.05, 0.08, 0.1, 0.12, 0.15].map((r) => (
                <button
                  key={r}
                  type="button"
                  className={Math.round(rate * 100) === Math.round(r * 100) ? 'btn primary' : 'btn'}
                  aria-pressed={Math.round(rate * 100) === Math.round(r * 100)}
                  onClick={() => setPendingRate(Math.round(rate*100)===Math.round(r*100) ? null : r)}
                >
                  {Math.round(r * 100)}%
                </button>
              ))}
            </div>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
              Taxa baixa agrada à aldeia mas financia menos pedidos e obras; taxa alta enche o orçamento e custa popularidade.
            </div>
            {pendingRate !== null && (() => {
              const prev = estimateLocalTaxes(world, pendingRate)
              return (
                <div role="alert" style={{ fontSize: '0.8rem', border: '1px solid var(--border)', borderRadius: 8, padding: 8 }}>
                  Alterar o imposto de {Math.round(rate*100)}% para <strong>{Math.round(pendingRate*100)}%</strong>?
                  Próxima cobrança estimada: <strong>{eur(prev.total)}</strong> (agora {eur(est.total)}),
                  de {prev.taxpayers} habitantes e {prev.servicesTaxed} serviços, {prev.exempt} isentos.
                  {pendingRate > rate ? ' A aldeia vai resmungar.' : ' A aldeia agradece; o orçamento aperta.'}
                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <button type="button" className="btn primary" onClick={() => { onSetTaxRate?.(pendingRate); setPendingRate(null) }}>Confirmar {Math.round(pendingRate*100)}%</button>
                    <button type="button" className="btn" onClick={() => setPendingRate(null)}>Cancelar</button>
                  </div>
                </div>
              )
            })()}
          </div>
        )
      })()}

      {(() => {
        const problems = world.villageProblems?.length ? world.villageProblems : detectVillageProblems(world)
        const cap = lodgingCapacity(world); const occ = lodgingOccupied(world)
        return (
          <div className="list-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6, marginBottom: 10 }}>
            <strong>📊 Problemas detetados na aldeia</strong>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
              Indicadores monitorizados a partir dos dados — geram queixas e pedidos à Junta automaticamente.
              Alojamento de visitantes: {cap > 0 ? `${occ}/${cap} quartos ocupados` : 'sem quartos (não há pensão)'}
              {' · '}{world.visitors?.filter((v) => v.lodgingStatus === 'sem_cama').length ?? 0} sem cama agora.
            </div>
            {problems.length === 0 && <div style={{ fontSize: '0.8rem' }}>✅ Sem pressões detetadas: alojamento, habitação, emprego e serviços em equilíbrio.</div>}
            {problems.map((pr) => (
              <div key={pr.id} style={{ fontSize: '0.8rem' }}>
                {pr.severity >= 3 ? '🔴' : pr.severity === 2 ? '🟠' : '🟡'} <strong>{pr.title}</strong>
                <span style={{ color: 'var(--text-secondary)' }}> — {pr.detail} ({pr.metric}: {pr.value})</span>
              </div>
            ))}
          </div>
        )
      })()}

      {card ? (
        <div className="list-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
          <div>
            <strong>🏛️ {card.title}</strong>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
              Pedido de {card.requesterName ?? 'um habitante'} · Custo: {eur(card.budgetCost ?? 0)} · Prazo: {daysLeft} dia(s)
            </div>
            <p style={{ fontSize: '0.84rem', margin: '6px 0' }}>{card.body}</p>
            {card.facts && card.facts.length > 0 && (
              <div style={{ fontSize: '0.8rem', background: 'var(--surface-muted, rgba(0,0,0,0.04))', borderRadius: 8, padding: '8px 10px' }}>
                <strong>Porquê este pedido — os números:</strong>
                <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                  {card.facts.map((f, i) => <li key={i}>{f}</li>)}
                </ul>
              </div>
            )}
            {card.publicOpinion && (
              <div style={{ fontSize: '0.8rem', background: 'var(--surface-muted, rgba(0,0,0,0.04))', borderRadius: 8, padding: '8px 10px' }}>
                <strong>🗳️ Consulta pública:</strong> {card.publicOpinion.support} apoiam · {card.publicOpinion.oppose} opõem-se · {card.publicOpinion.undecided} indecisos ({card.publicOpinion.supportPct}% de apoio)
                <div aria-hidden="true" style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', margin: '6px 0' }}>
                  <div style={{ flex: card.publicOpinion.support, background: '#2f855a' }} />
                  <div style={{ flex: card.publicOpinion.undecided, background: '#a0aec0' }} />
                  <div style={{ flex: card.publicOpinion.oppose, background: '#c53030' }} />
                </div>
                <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                  {card.publicOpinion.reasons.map((r, i) => <li key={i}>{r.stance === 'apoia' ? '✅' : '❌'} {r.residentName}: {r.text}</li>)}
                </ul>
              </div>
            )}
            {card.consequence && (
              <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>Se aprovares: {card.consequence}</div>
            )}
            {card.rejectConsequence && (
              <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>Se recusares: {card.rejectConsequence}</div>
            )}
            {gov.budget < (card.budgetCost ?? 0) && (
              <div style={{ fontSize: '0.76rem', color: 'var(--terracota)' }}>
                Orçamento insuficiente para aprovar agora — espera pela dotação mensal ou recusa.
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
            <button type="button" className="btn" onClick={() => { onResolve(false); onClose() }}>
              {card.rejectLabel}
            </button>
          </div>
        </div>
      ) : (
        <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
          Sem pedidos pendentes. Quando um habitante precisar de autorização ou ajuda, o pedido aparece aqui e no Diário.
        </p>
      )}

      {gov.history.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <strong style={{ fontSize: '0.84rem' }}>Deliberações recentes</strong>
          {gov.history.slice(0, 6).map((h, i) => (
            <div key={i} style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', padding: '3px 0' }}>
              {h.outcome === 'aprovada' ? '✅' : h.outcome === 'rejeitada' ? '❌' : '⌛'} {h.title}
              {h.cost > 0 ? ` — ${eur(h.cost)}` : ''}
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}
