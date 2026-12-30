/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.30.14'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    '🌾🐄 Quintas Agrícolas e Pecuárias ampliadas no mapa 3D: campos de cereais e legumes bem visíveis, e vacas, ovelhas e galinhas maiores no cercado.',
  ],
}
