/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.68'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Sem músicas: só som ambiente — pássaros de dia, grilos à noite, festa, sinos de casamento, circo e o comboio a chegar e a partir.',
    'Janela de residentes sem opção de novo residente.',
  ],
}
