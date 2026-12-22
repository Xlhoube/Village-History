/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.28'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Nova faixa «Festa na praça» no player da barra: acordeão e bandolim gerados no Stable Audio, em loop suave sem emenda audível.',
    'Escolhe-a com o botão de próxima faixa; a noite continua a cair para o ambiente generativo até ter faixa própria.',
  ],
}
