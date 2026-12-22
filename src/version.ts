/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.54'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Mapa novo em Three.js: aldeia 3D com colonos a andar pelas ruas e a passear, cão/gato/galinhas, mar e fonte a mexer, nuvens e pássaros — navegação clássica (arrastar, pinça, botões) e, se o WebGL falhar no telemóvel, volta sozinho ao mapa 2D leve.',
  ],
}
