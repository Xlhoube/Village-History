/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.19'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Os anos da aldeia contam-se agora por gerações: 1.ª geração, ano 1…25, depois a 2.ª, e assim por diante.',
    'A geração aparece na barra do topo, na página de entrada, na Gazeta e em cada entrada da crónica.',
    'De 25 em 25 anos, a mudança de geração fica registada como marco no diário da aldeia.',
  ],
}
