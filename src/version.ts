/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.39'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Sem espaço para mais casas, a Junta propõe demolir a moradia mais antiga e erguer um prédio de apartamentos com 4 frações para vários agregados.',
    'Os moradores da casa antiga são realojados no prédio, no mesmo lugar, e o nome antigo fica na história do edifício e no diário.',
  ],
}
