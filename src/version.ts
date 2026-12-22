/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.46'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'A janela de visitar aldeias já tem botão ✕ bem visível para fechar (também fecha com Esc ou tocando fora). Dentro de uma visita, Esc ou tocar fora volta à lista.',
  ],
}
