/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.29'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Nova faixa «Aldeia à noite» no player da barra: piano esparso e pads quentes gerados no Stable Audio, em loop suave sem emenda audível.',
    'Escolhe-a com o botão de próxima faixa; dia, noite e festa já têm faixa própria, além do ambiente generativo.',
  ],
}
