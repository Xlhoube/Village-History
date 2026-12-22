/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.9'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Notificações mesmo com a app fechada: push do servidor (Web Push) para casamentos, nascimentos, falecimentos, nova casa/empresa e propostas de outras aldeias. Ativa em Definições → Notificações e testa com o botão de teste.',
    'Permissão só nas Definições, toggles por tipo também no servidor, rajadas agrupadas e máx. 4 por 15 min. Sem servidor, ficam as notificações locais.',
  ],
}
