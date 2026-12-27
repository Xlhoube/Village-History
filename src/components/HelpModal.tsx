import { X } from 'lucide-react'
import { Modal } from './Modal'

interface HelpModalProps {
  villageName: string
  onClose: () => void
}

const SECTIONS: ReadonlyArray<{ title: string; body: string }> = [
  {
    title: '🕐 Como funciona o tempo',
    body: 'A aldeia vive sozinha ao ritmo real de 1 hora real = 1 dia na aldeia, mesmo com a app fechada. Ao voltares, surge um resumo do que aconteceu enquanto estiveste fora.',
  },
  {
    title: '🏛️ Governo Local & Marcos (+200€)',
    body: 'A Junta gere pedidos, impostos e contas. Podes deixar em autonomia total (os habitantes votam) ou decidir manualmente. Cada marco conquistado no Diário recebe +200€ do Governo Central para o orçamento da Junta.',
  },
  {
    title: '🏭 Inventário, Serviços & Clima',
    body: 'No separador Inventário acompanhas o armazém do bioma, especialidades, faltas e o stock de cada serviço com alertas abaixo de 25%. A meteorologia é dinâmica e adapta-se à estação e ao bioma da aldeia.',
  },
  {
    title: '🧠 Cérebro da aldeia (IA)',
    body: 'Quando activo em Menu → Cérebro / APIs, o Gemini personaliza diálogos (com rumores, promessas e impacto nas relações), reflexões diárias na ficha de cada residente, o Mural, a Gazeta semanal, notas da Junta e impressões de visitantes.',
  },
  {
    title: '👤 Conta, Telemóvel & PC',
    body: 'Abre Menu → Conta & Sincronizar para criar conta, ligar o telemóvel e o PC, alternar entre as tuas aldeias na Neon ou usar um código de emparelhamento. Em alternativa, usa Exportar/Importar JSON no Menu.',
  },
  {
    title: '💡 Atalhos e dicas',
    body: 'Toca em qualquer habitante ou edifício no mapa para abrir a ficha e seguir o percurso. No Diário → Álbum podes ampliar fotos (lightbox), comparar Antes e Depois e ver o timelapse com controlo de velocidade. No Mural podes filtrar por humor e navegar entre edições da Gazeta.',
  },
]

export function HelpModal({ villageName, onClose }: HelpModalProps) {
  return (
    <Modal label="Ajuda e guia da aldeia" onClose={onClose}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title">❓ Guia de {villageName}</h2>
          <div className="panel-subtitle">Tudo o que precisas para acompanhar e gerir a aldeia</div>
        </div>
        <button type="button" className="zoom-btn modal-close-btn" aria-label="Fechar" onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      <div style={{ display: 'grid', gap: 10 }}>
        {SECTIONS.map((s) => (
          <section key={s.title} className="info-box" style={{ display: 'grid', gap: 4 }}>
            <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--text-primary)' }}>{s.title}</div>
            <p style={{ margin: 0, fontSize: '0.82rem', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
              {s.body}
            </p>
          </section>
        ))}
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
        <button type="button" className="btn primary" onClick={onClose}>
          Percebi
        </button>
      </div>
    </Modal>
  )
}
