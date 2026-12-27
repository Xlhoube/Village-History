export interface GameUpdate {
  id: string
  version: string
  date: string
  title: string
  highlights: string[]
}

export const UPDATES_SEEN_KEY = 'aldeia-viva-last-seen-update'

export const GAME_UPDATES: GameUpdate[] = [
  {
    id: '2026-12-27-mobile-header',
    version: 'v0.9.8',
    date: '27/12/2026',
    title: 'Cabeçalho mobile renovado',
    highlights: [
      'Nome da aldeia sempre visível na barra superior em telemóvel.',
      'Relógio e indicadores numa faixa horizontal sem cortes.',
      'Barra do Governo compacta numa única linha.',
      'Separadores de navegação numa só faixa deslizável.',
    ],
  },
  {
    id: '2026-12-27-visitors-access',
    version: 'v0.9.7',
    date: '27/12/2026',
    title: 'Acessos externos e galinhas 3D',
    highlights: [
      'Os visitantes chegam assim que a aldeia tenha pelo menos um acesso externo (comboio, autocarro ou estrada).',
      'Modelo 3D das galinhas melhorado com corpo arredondado, asas, olhos e pernas amarelas.',
    ],
  },
  {
    id: '2026-12-27-night-glow-ui',
    version: 'v0.9.6',
    date: '27/12/2026',
    title: 'Novo visual de jogo e luzes nocturnas',
    highlights: [
      'Novo ícone de aplicação e estilo táctil de jogo no HUD.',
      'Brilho suave à volta dos candeeiros do mapa durante a noite.',
      'Lista de pedidos da Junta movida para o topo, acima das preocupações.',
    ],
  },
  {
    id: '2026-12-27-seasons-biomes',
    version: 'v0.9.5',
    date: '27/12/2026',
    title: '4 estações próprias e ilustrações de biomas',
    highlights: [
      'Novas estações — Florada, Sol Alto, Folhas e Brumas — com impacto visual no mapa 2D e 3D.',
      'Calendário próprio de feriados adaptado aos dias do ano da aldeia.',
      'Ilustrações exclusivas para Costa, Montanha, Planície e Floresta.',
    ],
  },
  {
    id: '2026-12-27-market-inventory',
    version: 'v0.9.4',
    date: '27/12/2026',
    title: 'Mercado Inter-Aldeias, Inventário e Ajuda',
    highlights: [
      'Entreposto comercial inter-aldeias gerido por um habitante.',
      'Novo ecrã dedicado ao inventário da aldeia.',
      'Guia de ajuda renovado e prémio de +200€ do Governo Central por cada marco conquistado.',
    ],
  },
]

export function getLatestUpdateId(): string {
  return GAME_UPDATES[0]?.id ?? ''
}

export function getUnseenUpdates(lastSeenId: string | null): GameUpdate[] {
  if (!lastSeenId) return GAME_UPDATES
  const idx = GAME_UPDATES.findIndex((u) => u.id === lastSeenId)
  if (idx === -1) return GAME_UPDATES
  return GAME_UPDATES.slice(0, idx)
}
