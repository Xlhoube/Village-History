/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.25.114'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    '👨‍👩‍👧 Genealogia corrigida: remove relações familiares fantasma em aldeias de colonos (como um colono adulto aparecer como filho do casal fundador) e valida idades entre pais e filhos.',
  ],
}
