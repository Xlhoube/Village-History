// Namespace 'map'. pt is the source of truth; en/es/fr must mirror its keys.
const pt = {
  liveMapOf: 'Mapa vivo de {village}',
  canvasAria: '{label}. Arrasta para navegar, pinça ou roda para zoom, duplo toque aproxima ou volta à aldeia toda.',
  dragHint: 'Arrasta para navegar · pinça ou duplo toque para zoom e ouvir conversas',
  calendarTitle: 'Calendário: {date}',
  exitFullscreenAria: 'Sair do ecrã inteiro',
  exitFullscreen: 'Sair',
  following: 'A seguir {name} (clique para parar)',
  dismissEventAria: 'Dispensar aviso: {title}',
  fullscreen: 'Ecrã inteiro',
  livingResidents: 'residentes vivos',
  openServicesNow: 'serviços abertos agora',
  homes: 'habitações',
  legendOpen: 'aberto',
  legendClosed: 'fechado',
  legendHint: 'Toca num residente ou edifício · Arrasta para navegar',
}

const en: typeof pt = {
  liveMapOf: 'Live map of {village}',
  canvasAria: '{label}. Drag to pan, pinch or scroll to zoom, double-tap to zoom in or reset view.',
  dragHint: 'Drag to pan · pinch or double-tap to zoom and hear conversations',
  calendarTitle: 'Calendar: {date}',
  exitFullscreenAria: 'Exit fullscreen',
  exitFullscreen: 'Exit',
  following: 'Following {name} (click to stop)',
  dismissEventAria: 'Dismiss alert: {title}',
  fullscreen: 'Fullscreen',
  livingResidents: 'living residents',
  openServicesNow: 'services open now',
  homes: 'homes',
  legendOpen: 'open',
  legendClosed: 'closed',
  legendHint: 'Tap a resident or building · Drag to pan',
}

const es: typeof pt = {
  liveMapOf: 'Mapa vivo de {village}',
  canvasAria: '{label}. Arrastra para navegar, pellizca o gira la rueda para zoom, doble toque acerca o vuelve a la vista completa.',
  dragHint: 'Arrastra para navegar · pellizca o haz doble toque para zoom y escuchar conversaciones',
  calendarTitle: 'Calendario: {date}',
  exitFullscreenAria: 'Salir de pantalla completa',
  exitFullscreen: 'Salir',
  following: 'Siguiendo a {name} (clic para dejar de seguir)',
  dismissEventAria: 'Descartar aviso: {title}',
  fullscreen: 'Pantalla completa',
  livingResidents: 'residentes vivos',
  openServicesNow: 'servicios abiertos ahora',
  homes: 'viviendas',
  legendOpen: 'abierto',
  legendClosed: 'cerrado',
  legendHint: 'Toca un residente o edificio · Arrastra para navegar',
}

const fr: typeof pt = {
  liveMapOf: 'Carte vivante de {village}',
  canvasAria: '{label}. Glisse pour naviguer, pince ou utilise la molette pour zoomer, double-tape pour rapprocher ou réinitialiser la vue.',
  dragHint: 'Glisse pour naviguer · pince ou double-tape pour zoomer et écouter les conversations',
  calendarTitle: 'Calendrier : {date}',
  exitFullscreenAria: 'Quitter le plein écran',
  exitFullscreen: 'Quitter',
  following: 'Suivi de {name} (cliquer pour arrêter)',
  dismissEventAria: 'Fermer l’avis : {title}',
  fullscreen: 'Plein écran',
  livingResidents: 'habitants vivants',
  openServicesNow: 'services ouverts',
  homes: 'habitations',
  legendOpen: 'ouvert',
  legendClosed: 'fermé',
  legendHint: 'Touche un habitant ou bâtiment · Glisse pour naviguer',
}

export default { pt, en, es, fr }
