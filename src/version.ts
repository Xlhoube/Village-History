/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.30.12'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    '📦 Entreposto entre aldeias atualizado: todos os novos bens produzidos e transformados (ervas medicinais, medicamentos, madeira, pedra/tijolo, materiais de obra, roupa de lã, pão e farinha) já podem ser trocados entre aldeias.',
  ],
}
