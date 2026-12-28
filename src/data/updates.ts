import type { Lang } from '../i18n/core'

export interface UpdateContent {
  title: string
  highlights: string[]
}

/** `title`/`highlights` are the canonical PT-PT content; `i18n` holds the other languages. */
export interface GameUpdate extends UpdateContent {
  id: string
  version: string
  date: string
  i18n: Record<Exclude<Lang, 'pt'>, UpdateContent>
}

export const UPDATES_SEEN_KEY = 'aldeia-viva-last-seen-update'

export const GAME_UPDATES: GameUpdate[] = [
  {
    id: '2026-12-27-languages',
    version: 'v0.9.9',
    date: '27/12/2026',
    title: 'A aldeia fala a tua língua',
    highlights: [
      'Novo seletor de idioma: Português, English, Español e Français.',
      'Toda a interface — menus, janelas, painéis e avisos — traduzida.',
      'Os textos gerados pela IA seguem o idioma escolhido.',
      'Escolhe o idioma no ecrã inicial ou no Menu, em «Som e aspeto».',
    ],
    i18n: {
      en: {
        title: 'The village speaks your language',
        highlights: [
          'New language selector: Português, English, Español and Français.',
          'The whole interface — menus, windows, panels and notices — is translated.',
          'AI-generated texts follow the chosen language.',
          'Pick your language on the start screen or in the Menu, under “Sound & look”.',
        ],
      },
      es: {
        title: 'La aldea habla tu idioma',
        highlights: [
          'Nuevo selector de idioma: Português, English, Español y Français.',
          'Toda la interfaz —menús, ventanas, paneles y avisos— está traducida.',
          'Los textos generados por la IA siguen el idioma elegido.',
          'Elige el idioma en la pantalla inicial o en el Menú, en «Sonido y aspecto».',
        ],
      },
      fr: {
        title: 'Le village parle ta langue',
        highlights: [
          'Nouveau sélecteur de langue : Português, English, Español et Français.',
          'Toute l’interface — menus, fenêtres, panneaux et notifications — est traduite.',
          'Les textes générés par l’IA suivent la langue choisie.',
          'Choisis la langue sur l’écran d’accueil ou dans le Menu, rubrique « Son et apparence ».',
        ],
      },
    },
  },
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
    i18n: {
      en: {
        title: 'Refreshed mobile header',
        highlights: [
          'Village name always visible in the top bar on mobile.',
          'Clock and indicators in a clean horizontal strip.',
          'Compact single-line Government bar.',
          'Navigation tabs in a single scrollable strip.',
        ],
      },
      es: {
        title: 'Cabecera móvil renovada',
        highlights: [
          'Nombre de la aldea siempre visible en la barra superior en el móvil.',
          'Reloj e indicadores en una franja horizontal sin cortes.',
          'Barra del Gobierno compacta en una sola línea.',
          'Pestañas de navegación en una sola franja deslizable.',
        ],
      },
      fr: {
        title: 'En-tête mobile renouvelé',
        highlights: [
          'Nom du village toujours visible dans la barre supérieure sur mobile.',
          'Horloge et indicateurs dans une bande horizontale sans coupure.',
          'Barre du Gouvernement compacte sur une seule ligne.',
          'Onglets de navigation sur une seule bande défilante.',
        ],
      },
    },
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
    i18n: {
      en: {
        title: 'External access & 3D chickens',
        highlights: [
          'Visitors arrive as soon as the village has at least one external link (train, bus or road).',
          'Improved 3D chicken model with rounded body, wings, eyes and yellow legs.',
        ],
      },
      es: {
        title: 'Accesos externos y gallinas 3D',
        highlights: [
          'Los visitantes llegan en cuanto la aldea tiene al menos un acceso externo (tren, autobús o carretera).',
          'Modelo 3D de las gallinas mejorado con cuerpo redondeado, alas, ojos y patas amarillas.',
        ],
      },
      fr: {
        title: 'Accès externes et poules 3D',
        highlights: [
          'Les visiteurs arrivent dès que le village dispose d’au moins un accès externe (train, bus ou route).',
          'Modèle 3D des poules amélioré avec corps arrondi, ailes, yeux et pattes jaunes.',
        ],
      },
    },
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
    i18n: {
      en: {
        title: 'New game look & night lights',
        highlights: [
          'New app icon and tactile game styling on the HUD.',
          'Soft glow around street lamps on the map at night.',
          'Council requests list moved to the top, above concerns.',
        ],
      },
      es: {
        title: 'Nuevo aspecto de juego y luces nocturnas',
        highlights: [
          'Nuevo icono de aplicación y estilo táctil de juego en el HUD.',
          'Resplandor suave alrededor de las farolas del mapa por la noche.',
          'Lista de peticiones del Consejo movida arriba, sobre las preocupaciones.',
        ],
      },
      fr: {
        title: 'Nouveau look de jeu et lumières nocturnes',
        highlights: [
          'Nouvelle icône d’application et style tactile de jeu sur le HUD.',
          'Lueur douce autour des lampadaires de la carte pendant la nuit.',
          'Liste des demandes du Conseil déplacée en haut, au-dessus des préoccupations.',
        ],
      },
    },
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
    i18n: {
      en: {
        title: '4 custom seasons & biome art',
        highlights: [
          'New seasons — Bloom, High Sun, Leaves and Mists — with visual effects on the 2D and 3D maps.',
          'Custom holiday calendar adapted to the village year.',
          'Exclusive illustrations for Coast, Mountain, Plains and Forest.',
        ],
      },
      es: {
        title: '4 estaciones propias e ilustraciones de biomas',
        highlights: [
          'Nuevas estaciones — Floración, Sol Alto, Hojas y Brumas — con impacto visual en el mapa 2D y 3D.',
          'Calendario propio de festivos adaptado a los días del año de la aldea.',
          'Ilustraciones exclusivas para Costa, Montaña, Llanura y Bosque.',
        ],
      },
      fr: {
        title: '4 saisons propres et illustrations de biomes',
        highlights: [
          'Nouvelles saisons — Floraison, Haut Soleil, Feuilles et Brumes — avec impact visuel sur la carte 2D et 3D.',
          'Calendrier de jours fériés adapté aux jours de l’année du village.',
          'Illustrations exclusives pour Côte, Montagne, Plaine et Forêt.',
        ],
      },
    },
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
    i18n: {
      en: {
        title: 'Inter-Village Market, Inventory & Help',
        highlights: [
          'Inter-village trading post managed by a resident.',
          'New dedicated village inventory screen.',
          'Refreshed help guide and +200€ Central Government bonus for each milestone reached.',
        ],
      },
      es: {
        title: 'Mercado Inter-Aldeas, Inventario y Ayuda',
        highlights: [
          'Puesto comercial inter-aldeas gestionado por un habitante.',
          'Nueva pantalla dedicada al inventario de la aldea.',
          'Guía de ayuda renovada y premio de +200€ del Gobierno Central por cada hito logrado.',
        ],
      },
      fr: {
        title: 'Marché Inter-Villages, Inventaire et Aide',
        highlights: [
          'Comptoir commercial inter-villages géré par un habitant.',
          'Nouvel écran dédié à l’inventaire du village.',
          'Guide d’aide renouvelé et prime de +200€ du Gouvernement Central pour chaque jalon atteint.',
        ],
      },
    },
  },
]

/** Returns the update content in the requested language (PT is the fallback). */
export function localizeUpdate(update: GameUpdate, lang: Lang): UpdateContent {
  if (lang === 'pt') return { title: update.title, highlights: update.highlights }
  return update.i18n[lang] ?? { title: update.title, highlights: update.highlights }
}

export function getLatestUpdateId(): string {
  return GAME_UPDATES[0]?.id ?? ''
}

export function getUnseenUpdates(lastSeenId: string | null): GameUpdate[] {
  if (!lastSeenId) return GAME_UPDATES
  const idx = GAME_UPDATES.findIndex((u) => u.id === lastSeenId)
  if (idx === -1) return GAME_UPDATES
  return GAME_UPDATES.slice(0, idx)
}
