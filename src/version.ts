/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.45'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Visitar outra aldeia já mostra o bioma dela: montanha com cordilheira nevada, pastos, rochas e vedações; floresta com pinhal denso e clareira; planície com searas douradas e oliveiras; mar e praia só na costa. O nome do bioma aparece no topo do mapa.',
  ],
}
