/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.30.4'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    '✨ Visual 3D Diorama, Lotaria da Aldeia (entradas e saídas), Marcos por Tiers, Farmacêutico & Herbalista, Roda Económica atualizada e menu mobile compacto.',
  ],
}
