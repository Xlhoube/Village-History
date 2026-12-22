/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.22'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'O mapa deixou de parecer parado: habitantes passeiam continuamente à volta do local onde estão, com voltas maiores e visíveis mesmo no telemóvel.',
    'Gato, cão e galinhas mexem-se a sério desde o primeiro dia, pássaros atravessam mais vezes e a erva ondula com mais força ao vento.',
    'Etiquetas dos edifícios já não se sobrepõem: sobem para caber ou omitem-se quando não há espaço.',
  ],
}
