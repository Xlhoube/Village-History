/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.23.78'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Bebé a caminho na árvore: a gravidez já não é anunciada como nascimento — o diário diz que o bebé nasce daqui a cerca de 9 meses (tempo da aldeia), a árvore genealógica mostra «👶 Bebé a caminho» ligado aos pais durante a gravidez e o marco «Primeiro bebé» só desbloqueia no nascimento a sério. Saves antigos são corrigidos sozinhos.',
  ],
}
