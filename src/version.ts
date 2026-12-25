/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.25.113'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    '🧭 Visitar aldeias mais fiável: abre logo ao primeiro clique, inclui aldeias recém-fundadas, mostra erros com botão de repetir e recupera automaticamente após atualizações.',
  ],
}
