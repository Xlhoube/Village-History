// Namespace 'cemetery'. pt is the source of truth; en/es/fr must mirror its keys.
const pt = {
  emptySubtitle: 'Ainda ninguém está sepultado aqui.',
  buriedOne: '1 pessoa sepultada em {village}. Toca numa lápide para ver a ficha completa.',
  buriedMany: '{count} pessoas sepultadas em {village}. Toca numa lápide para ver a ficha completa.',
  closeAria: 'Fechar cemitério',
  searchPlaceholder: 'Pesquisar falecido, profissão ou causa…',
  searchAria: 'Pesquisar no cemitério',
  emptyCard: 'O cemitério de {village} está vazio — que assim continue por muito tempo. 🌿',
  noMatches: 'Nenhum falecido corresponde à pesquisa.',
  viewProfileAria: 'Ver ficha de {name}',
  causePrefix: ' · causa: {cause}',
  arrivedFrom: 'Chegou de {origin} — {reason}',
  lifeGoal: 'Objetivo de vida: {goal}',
}

const en: typeof pt = {
  emptySubtitle: 'No one is buried here yet.',
  buriedOne: '1 person buried in {village}. Tap a headstone to view their full profile.',
  buriedMany: '{count} people buried in {village}. Tap a headstone to view their full profile.',
  closeAria: 'Close cemetery',
  searchPlaceholder: 'Search deceased, profession, or cause…',
  searchAria: 'Search cemetery',
  emptyCard: 'The cemetery of {village} is empty — may it stay that way for a long time. 🌿',
  noMatches: 'No deceased residents match your search.',
  viewProfileAria: 'View profile of {name}',
  causePrefix: ' · cause: {cause}',
  arrivedFrom: 'Arrived from {origin} — {reason}',
  lifeGoal: 'Life goal: {goal}',
}

const es: typeof pt = {
  emptySubtitle: 'Todavía no hay nadie sepultado aquí.',
  buriedOne: '1 persona sepultada en {village}. Toca una lápida para ver la ficha completa.',
  buriedMany: '{count} personas sepultadas en {village}. Toca una lápida para ver la ficha completa.',
  closeAria: 'Cerrar cementerio',
  searchPlaceholder: 'Buscar fallecido, profesión o causa…',
  searchAria: 'Buscar en el cementerio',
  emptyCard: 'El cementerio de {village} está vacío — que siga así durante mucho tiempo. 🌿',
  noMatches: 'Ningún fallecido coincide con la búsqueda.',
  viewProfileAria: 'Ver ficha de {name}',
  causePrefix: ' · causa: {cause}',
  arrivedFrom: 'Llegó de {origin} — {reason}',
  lifeGoal: 'Objetivo de vida: {goal}',
}

const fr: typeof pt = {
  emptySubtitle: 'Personne n’est encore enterré ici.',
  buriedOne: '1 personne enterrée à {village}. Touche une pierre tombale pour voir la fiche complète.',
  buriedMany: '{count} personnes enterrées à {village}. Touche une pierre tombale pour voir la fiche complète.',
  closeAria: 'Fermer le cimetière',
  searchPlaceholder: 'Rechercher un défunt, une profession ou une cause…',
  searchAria: 'Rechercher dans le cimetière',
  emptyCard: 'Le cimetière de {village} est vide — puisse-t-il le rester longtemps. 🌿',
  noMatches: 'Aucun défunt ne correspond à la recherche.',
  viewProfileAria: 'Voir la fiche de {name}',
  causePrefix: ' · cause : {cause}',
  arrivedFrom: 'Arrivé de {origin} — {reason}',
  lifeGoal: 'Objectif de vie : {goal}',
}

export default { pt, en, es, fr }
