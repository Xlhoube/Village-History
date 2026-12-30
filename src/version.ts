/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.30.6'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    '🪵🪨 Novas fontes locais de materiais: Serraria Local e Pedreira & Olaria em todos os biomas (com capacidade diferente por bioma, sem precisar de acesso externo no arranque).',
  ],
}
