/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.47'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'O tempo da aldeia passa a ler-se «1ª Gen, dia 1 ano 1» na barra, no mapa, no diário, na Gazeta e nas visitas — contado desde a fundação, com a data do calendário como informação secundária.',
  ],
}
