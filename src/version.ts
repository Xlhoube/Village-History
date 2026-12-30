/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.30.15'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    '⛏️🔧 Nova cadeia de metal: Prospeção de Ferro (Mineiro/a) → Serralharia & Ferramentas (Serralheiro/a) → Obras, Mercado e Entreposto.',
  ],
}
