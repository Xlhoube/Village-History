/* Versão da app + changelog curto.
   Em cada deploy com novidades: subir APP_VERSION aqui E em
   public/version.json (mesma versão e notas) — é esse ficheiro que as
   versões antigas consultam para mostrar o pop-up de atualização. */
export const APP_VERSION = '2026.12.22.24'

export interface VersionInfo {
  version: string
  notes: string[]
}

export const CURRENT_VERSION: VersionInfo = {
  version: APP_VERSION,
  notes: [
    'Player de música na barra superior: tocar/pausar, faixa atual, próxima, loop e volume, sem tapar o mapa.',
    'Faixas em ficheiro (dia, noite e festa) preparadas — enquanto não existirem, toca a música generativa da aldeia.',
  ],
}
