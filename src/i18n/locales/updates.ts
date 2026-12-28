// Namespace 'updates'. pt is the source of truth; en/es/fr must mirror its keys.
const pt = {
  title: 'Novidades da aldeia',
  closeAria: 'Fechar novidades',
  subtitleAll: 'Histórico das últimas atualizações',
  subtitleOne: '1 novidade desde a tua última visita',
  subtitleMany: '{count} novidades desde a tua última visita',
  showAll: 'Ver histórico completo',
  understood: 'Entendido',
}

const en: typeof pt = {
  title: 'Village news & updates',
  closeAria: 'Close updates',
  subtitleAll: 'History of recent updates',
  subtitleOne: '1 new update since your last visit',
  subtitleMany: '{count} new updates since your last visit',
  showAll: 'View full history',
  understood: 'Got it',
}

const es: typeof pt = {
  title: 'Novedades de la aldea',
  closeAria: 'Cerrar novedades',
  subtitleAll: 'Historial de las últimas actualizaciones',
  subtitleOne: '1 novedad desde tu última visita',
  subtitleMany: '{count} novedades desde tu última visita',
  showAll: 'Ver historial completo',
  understood: 'Entendido',
}

const fr: typeof pt = {
  title: 'Nouveautés du village',
  closeAria: 'Fermer les nouveautés',
  subtitleAll: 'Historique des dernières mises à jour',
  subtitleOne: '1 nouveauté depuis ta dernière visite',
  subtitleMany: '{count} nouveautés depuis ta dernière visite',
  showAll: 'Voir l’historique complet',
  understood: 'Compris',
}

export default { pt, en, es, fr }
