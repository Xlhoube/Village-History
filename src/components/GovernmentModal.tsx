import { Landmark, X } from 'lucide-react'
import { Modal } from './Modal'
import { ensureGovernment, juntaPresident } from '../engine/government'
import type { WorldState } from '../types/simulation'

interface GovernmentModalProps {
  world: WorldState
  onResolve: (approve: boolean) => void
  onClose: () => void
}

export function GovernmentModal({ world, onResolve, onClose }: GovernmentModalProps) {
  const gov = ensureGovernment(world)
  const president = juntaPresident(world)
  const card = world.pendingDecision
  const daysLeft = card ? Math.max(0, Math.ceil((card.expiresTick - world.clock.totalTicks) / 24)) : 0

  return (
    <Modal label="Governo Local" onClose={onClose}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Landmark size={18} color="#2f6f4e" /> Governo Local
          </h2>
          <div className="panel-subtitle">
            Junta de Freguesia de {world.villageName}
            {president ? ` · Presidente: ${president.name}` : ''}
          </div>
        </div>
        <button type="button" className="zoom-btn" aria-label="Fechar" onClick={onClose}>
          <X size={15} />
        </button>
      </div>

      <div className="list-item" style={{ alignItems: 'center', marginBottom: 10 }}>
        <div>
          <strong>Orçamento da Junta: {gov.budget}€</strong>
          <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
            Dotação mensal de {gov.monthlyGrant}€ + 10€ por habitante. Aprovadas: {gov.totalApproved} ·
            Recusadas: {gov.totalRejected} · Expiradas: {gov.totalExpired}
          </div>
        </div>
      </div>

      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: 0 }}>
        Os habitantes apresentam pedidos — uma casa nova, um serviço, obras, um subsídio.
        Tu deliberas como Junta: aprovar custa orçamento, recusar é grátis mas desanima quem pediu,
        e cada pedido tem prazo. Nada de magia: as decisões dos habitantes continuam a ser deles.
      </p>

      {card ? (
        <div className="list-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
          <div>
            <strong>🏛️ {card.title}</strong>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
              Pedido de {card.requesterName ?? 'um habitante'} · Custo: {card.budgetCost}€ · Prazo: {daysLeft} dia(s)
            </div>
            <p style={{ fontSize: '0.84rem', margin: '6px 0' }}>{card.body}</p>
            {card.consequence && (
              <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>Se aprovares: {card.consequence}</div>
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
              {card.approveLabel} (−{card.budgetCost}€)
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
              {h.cost > 0 ? ` — ${h.cost}€` : ''}
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}
